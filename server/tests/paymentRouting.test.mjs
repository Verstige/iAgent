import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {
  getWhopPayoutsUrl,
  mountAffiliates,
  resolveBillingProvider,
} from '../affiliates.mjs';
import {
  finalizeStripeToWhopMigration,
  formatBilling,
  mountBilling,
  processStripeWebhookEvent,
  processWhopWebhookEvent,
  publicPacks,
  publicPlans,
} from '../billing.mjs';

test('resolveBillingProvider enforces default Stripe, affiliate Whop, and top-ups always Stripe', () => {
  // Default (not opted in) subscriber -> Stripe
  assert.equal(resolveBillingProvider({ kind: 'subscription', affiliateOptedIn: false }), 'stripe');
  assert.equal(resolveBillingProvider({ kind: 'subscription' }), 'stripe');

  // Opted-in affiliate subscriber -> Whop
  assert.equal(resolveBillingProvider({ kind: 'subscription', affiliateOptedIn: true }), 'whop');

  // Credit top-ups -> ALWAYS Stripe for everyone
  assert.equal(resolveBillingProvider({ kind: 'credit_pack', affiliateOptedIn: false }), 'stripe');
  assert.equal(resolveBillingProvider({ kind: 'credit_pack', affiliateOptedIn: true }), 'stripe');
  assert.equal(resolveBillingProvider({ kind: 'top_up', affiliateOptedIn: true }), 'stripe');
});

test('publicPlans and publicPacks never leak Whop choice by default or on credit packs', () => {
  const prevPlan = process.env.WHOP_PLAN_STARTER_URL;
  const prevPack = process.env.WHOP_PACK_250_URL;
  process.env.WHOP_PLAN_STARTER_URL = 'https://whop.com/checkout/plan_starter';
  process.env.WHOP_PACK_250_URL = 'https://whop.com/checkout/pack_250';
  try {
    const defaultPlans = publicPlans();
    const defaultStarter = defaultPlans.find((p) => p.id === 'starter');
    assert.equal(defaultPlans[0].id, 'free');
    assert.equal(defaultStarter.checkoutUrl, '');

    const affiliatePlans = publicPlans({ includeWhopUrls: true });
    const affiliateStarter = affiliatePlans.find((p) => p.id === 'starter');
    assert.equal(affiliateStarter.checkoutUrl, 'https://whop.com/checkout/plan_starter');

    const packs = publicPacks();
    assert.ok(packs.every((p) => p.checkoutUrl === '' && p.provider === 'stripe'));
  } finally {
    if (prevPlan === undefined) delete process.env.WHOP_PLAN_STARTER_URL;
    else process.env.WHOP_PLAN_STARTER_URL = prevPlan;
    if (prevPack === undefined) delete process.env.WHOP_PACK_250_URL;
    else process.env.WHOP_PACK_250_URL = prevPack;
  }
});

test('formatBilling exposes routing metadata and detects split Stripe + affiliate state', () => {
  const stripeSubRow = {
    plan_id: 'growth',
    status: 'active',
    monthly_credits: 900,
    credits_used: 100,
    addon_credits: 250,
    stripe_subscription_id: 'sub_123',
    stripe_cancel_at_period_end: false,
    whop_membership_id: '',
    cycle_started_at: '2026-12-01T00:00:00.000Z',
    cycle_ends_at: '2026-12-31T00:00:00.000Z',
  };
  const user = { role: 'agent', email: 'agent@example.com' };

  const traditional = formatBilling(stripeSubRow, user, { optedIn: false, status: 'not_opted_in' });
  assert.equal(traditional.subscriptionProvider, 'stripe');
  assert.equal(traditional.topUpProvider, 'stripe');
  assert.equal(traditional.affiliateOptedIn, false);
  assert.equal(traditional.hasSplitSetup, false);

  const optedInSplit = formatBilling(stripeSubRow, user, { optedIn: true, status: 'active' });
  assert.equal(optedInSplit.subscriptionProvider, 'whop');
  assert.equal(optedInSplit.topUpProvider, 'stripe');
  assert.equal(optedInSplit.affiliateOptedIn, true);
  assert.equal(optedInSplit.hasSplitSetup, true);
  assert.equal(optedInSplit.whopPayoutsUrl, getWhopPayoutsUrl());
});

test('billing checkout endpoints block Stripe subscriptions for affiliates and block Whop for non-affiliates & top-ups', async () => {
  const prevStripe = process.env.STRIPE_SECRET_KEY;
  const prevWhopPlan = process.env.WHOP_PLAN_GROWTH_URL;
  delete process.env.STRIPE_SECRET_KEY; // We test routing guards BEFORE Stripe network call
  process.env.WHOP_PLAN_GROWTH_URL = 'https://whop.com/checkout/plan_growth';

  const profiles = new Map([
    ['u_default', { opted_in: false, status: 'active', migration_status: 'none' }],
    ['u_aff', { opted_in: true, status: 'active', migration_status: 'none' }],
    ['u_aff_referred', { opted_in: true, status: 'active', migration_status: 'none' }],
  ]);

  const fakePool = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.includes('FROM affiliate_referrals r') && s.includes('WHERE r.referred_user_id = $1')) {
        if (params[0] === 'u_aff_referred') {
          return {
            rowCount: 1,
            rows: [{
              affiliate_user_id: 'u_referrer',
              referral_code_used: 'IAG-REF-99',
              referral_status: 'signed_up',
              whop_username: '@partner_whop',
              opted_in: true,
              affiliate_status: 'active',
              commission_rate: 20,
            }],
          };
        }
        return { rowCount: 0, rows: [] };
      }
      if (s.includes('FROM affiliate_profiles') && s.includes('WHERE user_id = $1')) {
        const p = profiles.get(params[0]);
        return { rowCount: p ? 1 : 0, rows: p ? [p] : [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };

  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, _res, next) => {
    const id = String(req.headers['x-user-id'] || 'u_default');
    req.user = { id, email: `${id}@iagent.test`, name: id, role: 'agent', isAdmin: false };
    next();
  };
  mountBilling(app, fakePool, requireDb, requireAuth);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1) Opted-in affiliate attempting Stripe subscription -> 409 affiliate_requires_whop
    const affStripeSub = await fetch(`${base}/api/billing/stripe/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'u_aff' },
      body: JSON.stringify({ planId: 'growth' }),
    });
    assert.equal(affStripeSub.status, 409);
    const affStripeJson = await affStripeSub.json();
    assert.equal(affStripeJson.code, 'affiliate_requires_whop');

    // 2) Opted-in affiliate buying credit pack via Stripe -> passes routing guard (hits missing STRIPE_SECRET_KEY = 400)
    const affStripePack = await fetch(`${base}/api/billing/stripe/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'u_aff' },
      body: JSON.stringify({ packId: 'pack_250' }),
    });
    assert.equal(affStripePack.status, 400);
    const affPackJson = await affStripePack.json();
    assert.match(affPackJson.error, /temporarily unavailable/i);

    // 3) Default user attempting Stripe subscription -> passes routing guard (hits missing STRIPE_SECRET_KEY = 400)
    const defStripeSub = await fetch(`${base}/api/billing/stripe/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'u_default' },
      body: JSON.stringify({ planId: 'growth' }),
    });
    assert.equal(defStripeSub.status, 400);

    // 4) Default user attempting Whop subscription -> 409 stripe_default
    const defWhopSub = await fetch(`${base}/api/billing/whop/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'u_default' },
      body: JSON.stringify({ planId: 'growth' }),
    });
    assert.equal(defWhopSub.status, 409);
    assert.equal((await defWhopSub.json()).code, 'stripe_default');

    // 5) Opted-in affiliate attempting Whop credit pack -> 400 topups_stripe_only
    const affWhopPack = await fetch(`${base}/api/billing/whop/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'u_aff' },
      body: JSON.stringify({ packId: 'pack_250' }),
    });
    assert.equal(affWhopPack.status, 400);
    assert.equal((await affWhopPack.json()).code, 'topups_stripe_only');

    // 6) Opted-in affiliate starting Whop subscription -> 200 with Whop URL
    const affWhopSub = await fetch(`${base}/api/billing/whop/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'u_aff' },
      body: JSON.stringify({ planId: 'growth' }),
    });
    assert.equal(affWhopSub.status, 200);
    const affWhopJson = await affWhopSub.json();
    assert.equal(affWhopJson.provider, 'whop');
    assert.equal(affWhopJson.url, 'https://whop.com/checkout/plan_growth');
    assert.equal(affWhopJson.attributedWhopUsername, '');

    // 7) Attributed signup opted into affiliate -> Whop checkout appends ?a=<referrer_whop_username>
    const refWhopSub = await fetch(`${base}/api/billing/whop/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'u_aff_referred' },
      body: JSON.stringify({ planId: 'growth' }),
    });
    assert.equal(refWhopSub.status, 200);
    const refWhopJson = await refWhopSub.json();
    assert.equal(refWhopJson.provider, 'whop');
    assert.equal(refWhopJson.url, 'https://whop.com/checkout/plan_growth?a=partner_whop');
    assert.equal(refWhopJson.attributedReferralCode, 'IAG-REF-99');
    assert.equal(refWhopJson.attributedWhopUsername, 'partner_whop');
  } finally {
    server.close();
    if (prevStripe !== undefined) process.env.STRIPE_SECRET_KEY = prevStripe;
    if (prevWhopPlan === undefined) delete process.env.WHOP_PLAN_GROWTH_URL;
    else process.env.WHOP_PLAN_GROWTH_URL = prevWhopPlan;
  }
});

function createMigrationPool() {
  const billing = new Map([
    ['u_mig', {
      user_id: 'u_mig',
      plan_id: 'growth',
      status: 'active',
      monthly_credits: 900,
      credits_used: 120,
      addon_credits: 500,
      cycle_ends_at: '2027-01-15T00:00:00.000Z',
      stripe_customer_id: 'cus_mig',
      stripe_subscription_id: 'sub_mig_old',
      stripe_cancel_at_period_end: false,
      whop_membership_id: '',
    }],
  ]);
  const profiles = new Map([
    ['u_mig', {
      user_id: 'u_mig',
      referral_code: 'REF-MIG-1',
      commission_rate: 20,
      tier: 'standard',
      status: 'active',
      opted_in: false,
      opted_in_at: null,
      migration_status: 'none',
      migration_target_plan_id: '',
      migration_stripe_sub_id: '',
      migration_effective_at: null,
      migration_blocker: '',
      whop_username: '',
      payout_method: 'whop',
      payout_destination: '',
    }],
  ]);
  const events = new Map();
  const auditLogs = [];

  return {
    billing,
    profiles,
    events,
    auditLogs,
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('INSERT INTO billing_webhook_events')) {
        const key = `${params[0]}:${params[1]}`;
        if (events.has(key)) return { rowCount: 0, rows: [] };
        events.set(key, { status: 'processing' });
        return { rowCount: 1, rows: [{ event_id: params[1] }] };
      }
      if (s.startsWith('SELECT status FROM billing_webhook_events')) {
        const e = events.get(`${params[0]}:${params[1]}`);
        return { rowCount: e ? 1 : 0, rows: e ? [e] : [] };
      }
      if (s.startsWith('UPDATE billing_webhook_events')) {
        events.set(`${params[4]}:${params[5]}`, { status: params[0], user_id: params[1] });
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('SELECT id, role, email FROM users WHERE id =')) {
        return params[0] === 'u_mig'
          ? { rowCount: 1, rows: [{ id: 'u_mig', role: 'agent', email: 'mig@iagent.test' }] }
          : { rowCount: 0, rows: [] };
      }
      if (s.startsWith('SELECT * FROM affiliate_profiles WHERE user_id =')) {
        const p = profiles.get(params[0]);
        return { rowCount: p ? 1 : 0, rows: p ? [p] : [] };
      }
      if (s.startsWith('INSERT INTO affiliate_audit_logs')) {
        auditLogs.push({ action: params[4], reason: params[9] });
        return { rowCount: 1, rows: [] };
      }
      if (s.includes('FROM user_billing') && s.includes('WHERE user_id = $1')) {
        const b = billing.get(params[0]);
        return { rowCount: b ? 1 : 0, rows: b ? [b] : [] };
      }
      if (s.startsWith('INSERT INTO user_billing')) return { rowCount: 1, rows: [] };
      if (s.startsWith('SELECT user_id, status, whop_membership_id FROM user_billing WHERE stripe_subscription_id =')) {
        for (const b of billing.values()) {
          if (b.stripe_subscription_id === params[0]) return { rowCount: 1, rows: [b] };
        }
        return { rowCount: 0, rows: [] };
      }
      if (s.startsWith('UPDATE user_billing SET stripe_cancel_at_period_end = TRUE')) {
        const b = billing.get(params[1]);
        if (b) {
          b.stripe_cancel_at_period_end = true;
          if (params[0]) b.cycle_ends_at = params[0];
        }
        return { rowCount: b ? 1 : 0, rows: [] };
      }
      if (s.startsWith('UPDATE user_billing SET stripe_cancel_at_period_end = FALSE')) {
        const b = billing.get(params[0]);
        if (b) b.stripe_cancel_at_period_end = false;
        return { rowCount: b ? 1 : 0, rows: [] };
      }
      if (s.startsWith('UPDATE user_billing SET stripe_subscription_id = \'\', stripe_cancel_at_period_end = FALSE')) {
        const b = billing.get(params[0]);
        if (b) {
          b.stripe_subscription_id = '';
          b.stripe_cancel_at_period_end = false;
        }
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('UPDATE user_billing SET plan_id = $1')) {
        const b = billing.get(params[5]);
        if (b) {
          b.plan_id = params[0];
          b.monthly_credits = params[1];
          b.status = 'active';
          b.credits_used = 0;
          b.whop_membership_id = params[3] || b.whop_membership_id;
          // addon_credits MUST remain untouched!
        }
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('UPDATE user_billing SET status = $1')) {
        for (const b of billing.values()) {
          if (b.stripe_subscription_id === params[1]) {
            b.status = params[0];
            if (params[3] === 'customer.subscription.deleted') b.stripe_subscription_id = '';
            return { rowCount: 1, rows: [{ user_id: b.user_id }] };
          }
        }
        return { rowCount: 0, rows: [] };
      }
      if (s.startsWith('UPDATE affiliate_profiles SET migration_status = $1, migration_blocker = $2')) {
        const p = profiles.get(params[3]);
        if (p) {
          p.migration_status = params[0];
          p.migration_blocker = params[1];
        }
        return { rowCount: p ? 1 : 0, rows: [] };
      }
      if (s.startsWith('UPDATE affiliate_profiles SET opted_in = TRUE') && s.includes("migration_status = 'scheduled_at_renewal'")) {
        const p = profiles.get(params[4]);
        if (p) {
          p.opted_in = true;
          p.migration_status = 'scheduled_at_renewal';
          p.migration_target_plan_id = params[0];
          p.migration_stripe_sub_id = params[1];
          p.migration_effective_at = params[2];
          p.migration_blocker = params[3];
        }
        return { rowCount: 1, rows: [p] };
      }
      if (s.startsWith('UPDATE affiliate_profiles SET opted_in = FALSE')) {
        const p = profiles.get(params[0]);
        if (p) {
          p.opted_in = false;
          p.migration_status = 'canceled';
          p.migration_blocker = '';
        }
        return { rowCount: 1, rows: [p] };
      }
      if (s.startsWith('UPDATE affiliate_profiles SET migration_status = \'manual_cancel_required\'')) {
        const p = profiles.get(params[3]);
        if (p) {
          p.migration_status = 'manual_cancel_required';
          p.migration_blocker = params[2];
        }
        return { rowCount: 1, rows: [p] };
      }
      if (s.includes('FROM affiliate_referrals r')) {
        return { rowCount: 0, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };
}

test('Stripe -> Whop migration prevents double charge, preserves credits, and survives delayed Stripe deletion webhook', async () => {
  const prevGrowthId = process.env.WHOP_PLAN_GROWTH_ID;
  const prevGrowthUrl = process.env.WHOP_PLAN_GROWTH_URL;
  process.env.WHOP_PLAN_GROWTH_ID = 'plan_growth_whop';
  process.env.WHOP_PLAN_GROWTH_URL = 'https://whop.com/checkout/plan_growth';

  const pool = createMigrationPool();
  const canceledStripeSubs = [];
  const mockCancelStripe = async (subId) => {
    canceledStripeSubs.push(subId);
    return { ok: true, canceled: true };
  };

  try {
    // 1) Whop membership activates for migrating Stripe subscriber
    const whopRes = await processWhopWebhookEvent(
      pool,
      {
        action: 'membership.went_valid',
        data: {
          id: 'mem_whop_new',
          metadata: { iagent_user_id: 'u_mig' },
          plan_id: 'plan_growth_whop',
        },
      },
      { eventId: 'evt_whop_mig_1', cancelStripeSubscription: mockCancelStripe }
    );
    assert.equal(whopRes.ok, true);
    assert.deepEqual(canceledStripeSubs, ['sub_mig_old']);
    const afterWhop = pool.billing.get('u_mig');
    assert.equal(afterWhop.status, 'active');
    assert.equal(afterWhop.addon_credits, 500); // preserved!
    assert.equal(afterWhop.stripe_subscription_id, ''); // cleared after Stripe confirmed cancel!
    assert.equal(afterWhop.whop_membership_id, 'mem_whop_new');
    assert.equal(pool.profiles.get('u_mig').migration_status, 'completed');

    // 2) Replaying the same Whop webhook does NOT cancel Stripe twice
    const replay = await processWhopWebhookEvent(
      pool,
      {
        action: 'membership.went_valid',
        data: { id: 'mem_whop_new', metadata: { iagent_user_id: 'u_mig' }, plan_id: 'plan_growth_whop' },
      },
      { eventId: 'evt_whop_mig_1', cancelStripeSubscription: mockCancelStripe }
    );
    assert.equal(replay.duplicate, true);
    assert.equal(canceledStripeSubs.length, 1);

    // 3) Delayed Stripe customer.subscription.deleted webhook does NOT deactivate active Whop access
    pool.billing.get('u_mig').stripe_subscription_id = 'sub_mig_old';
    const delRes = await processStripeWebhookEvent(pool, {
      id: 'evt_stripe_del_late',
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_mig_old', status: 'canceled' } },
    });
    assert.equal(delRes.preservedWhop, true);
    assert.equal(pool.billing.get('u_mig').status, 'active');
    assert.equal(pool.billing.get('u_mig').addon_credits, 500);
  } finally {
    if (prevGrowthId === undefined) delete process.env.WHOP_PLAN_GROWTH_ID;
    else process.env.WHOP_PLAN_GROWTH_ID = prevGrowthId;
    if (prevGrowthUrl === undefined) delete process.env.WHOP_PLAN_GROWTH_URL;
    else process.env.WHOP_PLAN_GROWTH_URL = prevGrowthUrl;
  }
});

test('finalizeStripeToWhopMigration surfaces honest manual_cancel_required blocker when Stripe cancel fails', async () => {
  const pool = createMigrationPool();
  const res = await finalizeStripeToWhopMigration(pool, 'u_mig', {
    whopMembershipId: 'mem_whop_new',
    cancelStripeSubscription: async () => ({
      ok: false,
      reason: 'stripe_not_configured',
      message: 'STRIPE_SECRET_KEY is not configured; cancel manually in Stripe.',
    }),
  });
  assert.equal(res.ok, false);
  assert.equal(res.manualCancelRequired, true);
  assert.equal(pool.billing.get('u_mig').stripe_subscription_id, 'sub_mig_old'); // NOT falsely cleared!
  assert.equal(pool.profiles.get('u_mig').migration_status, 'manual_cancel_required');
  assert.match(pool.profiles.get('u_mig').migration_blocker, /STRIPE_SECRET_KEY/);
});

test('opt-in schedules Stripe cancel_at_period_end, blocks cleanly when missing Stripe key, and supports canceling migration', async () => {
  const prevGrowthUrl = process.env.WHOP_PLAN_GROWTH_URL;
  process.env.WHOP_PLAN_GROWTH_URL = 'https://whop.com/checkout/plan_growth';

  const pool = createMigrationPool();
  let scheduleShouldSucceed = false;
  let revertCalls = 0;

  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, _res, next) => {
    req.user = { id: 'u_mig', email: 'mig@iagent.test', name: 'Migrator', isAdmin: false };
    next();
  };
  const requireAdmin = (_req, res) => res.status(403).json({ error: 'Admin only' });

  mountAffiliates(app, pool, requireDb, requireAuth, requireAdmin, null, {
    async scheduleStripeCancelAtPeriodEnd(subId) {
      if (!scheduleShouldSucceed) {
        return { ok: false, reason: 'stripe_not_configured', message: 'STRIPE_SECRET_KEY missing' };
      }
      return { ok: true, cancelAtPeriodEnd: true, currentPeriodEndIso: '2027-01-15T00:00:00.000Z', subId };
    },
    async revertStripeCancelAtPeriodEnd() {
      revertCalls += 1;
      return { ok: true, cancelAtPeriodEnd: false };
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1) Missing migrationMode for active Stripe sub -> 409 migration_required
    const reqMode = await fetch(`${base}/api/affiliates/opt-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acceptTerms: true }),
    });
    assert.equal(reqMode.status, 409);
    assert.equal((await reqMode.json()).code, 'migration_required');

    // 2) Stripe not configured -> honest 409 migration_blocker; opted_in stays FALSE (no split setup!)
    const blocked = await fetch(`${base}/api/affiliates/opt-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acceptTerms: true, migrationMode: 'at_renewal' }),
    });
    assert.equal(blocked.status, 409);
    const blockedJson = await blocked.json();
    assert.equal(blockedJson.code, 'migration_blocker');
    assert.equal(pool.profiles.get('u_mig').opted_in, false);
    assert.equal(pool.billing.get('u_mig').stripe_cancel_at_period_end, false);

    // 3) With Stripe enabled -> schedules cancel_at_period_end, preserves credits & activates affiliate
    scheduleShouldSucceed = true;
    const okRes = await fetch(`${base}/api/affiliates/opt-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acceptTerms: true, migrationMode: 'at_renewal' }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(pool.profiles.get('u_mig').opted_in, true);
    assert.equal(pool.profiles.get('u_mig').migration_status, 'scheduled_at_renewal');
    assert.equal(pool.billing.get('u_mig').stripe_cancel_at_period_end, true);
    assert.equal(pool.billing.get('u_mig').addon_credits, 500);

    // 4) Canceling migration reverts Stripe cancel_at_period_end & turns off opt-in
    const cancelRes = await fetch(`${base}/api/affiliates/migration/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(revertCalls, 1);
    assert.equal(pool.profiles.get('u_mig').opted_in, false);
    assert.equal(pool.billing.get('u_mig').stripe_cancel_at_period_end, false);
  } finally {
    server.close();
    if (prevGrowthUrl === undefined) delete process.env.WHOP_PLAN_GROWTH_URL;
    else process.env.WHOP_PLAN_GROWTH_URL = prevGrowthUrl;
  }
});

test('deactivated Whop membership clears whop_membership_id so later Stripe cancellation revokes cleanly', async () => {
  const prevStarterId = process.env.WHOP_PLAN_STARTER_ID;
  process.env.WHOP_PLAN_STARTER_ID = 'plan_starter_test';
  const billing = new Map([
    [
      'u_sw',
      {
        user_id: 'u_sw',
        plan_id: 'starter',
        status: 'active',
        monthly_credits: 300,
        credits_used: 0,
        addon_credits: 0,
        stripe_customer_id: 'cus_sw',
        stripe_subscription_id: '',
        whop_membership_id: 'mem_old_whop',
      },
    ],
  ]);
  const events = new Map();
  const pool = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('INSERT INTO billing_webhook_events')) {
        const key = `${params[0]}:${params[1]}`;
        if (events.has(key)) return { rowCount: 0, rows: [] };
        events.set(key, { status: 'processing' });
        return { rowCount: 1, rows: [{ event_id: params[1] }] };
      }
      if (s.startsWith('SELECT status FROM billing_webhook_events')) {
        const e = events.get(`${params[0]}:${params[1]}`);
        return { rowCount: e ? 1 : 0, rows: e ? [e] : [] };
      }
      if (s.startsWith('UPDATE billing_webhook_events')) {
        events.set(`${params[4]}:${params[5]}`, { status: params[0], user_id: params[1] });
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('SELECT id, role, email FROM users WHERE id =')) {
        return params[0] === 'u_sw'
          ? { rowCount: 1, rows: [{ id: 'u_sw', role: 'agent', email: 'sw@iagent.test' }] }
          : { rowCount: 0, rows: [] };
      }
      if (s.includes('FROM user_billing') && s.includes('WHERE user_id = $1')) {
        const b = billing.get(params[0]);
        return { rowCount: b ? 1 : 0, rows: b ? [b] : [] };
      }
      if (s.startsWith('INSERT INTO user_billing')) return { rowCount: 1, rows: [] };
      if (s.includes("status = 'inactive'") && s.includes("whop_membership_id = ''")) {
        const b = billing.get(params[1]);
        if (b) {
          b.status = 'inactive';
          b.whop_membership_id = '';
        }
        return { rowCount: b ? 1 : 0, rows: [] };
      }
      if (s.startsWith('UPDATE user_billing SET plan_id =') && s.includes("whop_membership_id = ''")) {
        const b = billing.get(params[4]);
        if (b) {
          b.plan_id = params[0];
          b.monthly_credits = params[1];
          b.status = 'active';
          b.stripe_customer_id = params[2];
          b.stripe_subscription_id = params[3];
          b.whop_membership_id = '';
        }
        return { rowCount: b ? 1 : 0, rows: [] };
      }
      if (s.startsWith('SELECT user_id, status, whop_membership_id FROM user_billing WHERE stripe_subscription_id =')) {
        for (const b of billing.values()) {
          if (b.stripe_subscription_id === params[0]) return { rowCount: 1, rows: [b] };
        }
        return { rowCount: 0, rows: [] };
      }
      if (s.startsWith('UPDATE user_billing SET status = $1')) {
        for (const b of billing.values()) {
          if (b.stripe_subscription_id === params[1]) b.status = params[0];
        }
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };
  try {
    const deact = await processWhopWebhookEvent(
      pool,
      { action: 'membership.deactivated', data: { id: 'mem_old_whop', metadata: { iagent_user_id: 'u_sw' } } },
      { eventId: 'evt_whop_deact_sw' }
    );
    assert.equal(deact.status, 'inactive');
    assert.equal(billing.get('u_sw').whop_membership_id, '');

    // Even if a legacy row still had a stale whop_membership_id, Stripe checkout clears it too.
    billing.get('u_sw').whop_membership_id = 'mem_stale_legacy';
    await processStripeWebhookEvent(pool, {
      id: 'evt_stripe_grant_sw',
      type: 'checkout.session.completed',
      data: {
        object: {
          mode: 'subscription',
          customer: 'cus_sw',
          subscription: 'sub_sw_1',
          metadata: { userId: 'u_sw', kind: 'subscription', planId: 'growth' },
        },
      },
    });
    assert.equal(billing.get('u_sw').whop_membership_id, '');
    assert.equal(billing.get('u_sw').status, 'active');

    const del = await processStripeWebhookEvent(pool, {
      id: 'evt_stripe_del_sw',
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_sw_1', status: 'canceled' } },
    });
    assert.equal(del.preservedWhop, undefined);
    assert.equal(del.status, 'inactive');
    assert.equal(billing.get('u_sw').status, 'inactive');
  } finally {
    if (prevStarterId === undefined) delete process.env.WHOP_PLAN_STARTER_ID;
    else process.env.WHOP_PLAN_STARTER_ID = prevStarterId;
  }
});
