import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import express from 'express';
import {
  computeAffiliateBalances,
  escapeCsvCell,
  evaluateSelfReferral,
  getWhopIntegrationStatus,
  mountAffiliates,
  normalizeEmail,
  normalizePhone,
  buildReferralLinks,
} from '../affiliates.mjs';
import {
  handleWhopWebhook,
  processStripeWebhookEvent,
  processWhopWebhookEvent,
  verifyWhopWebhookSignature,
} from '../billing.mjs';

function signWhop({ rawBody, webhookId, timestamp, secret }) {
  const key = secret.startsWith('whsec_')
    ? Buffer.from(secret.slice('whsec_'.length), 'base64')
    : Buffer.from(secret, 'utf8');
  const sig = crypto.createHmac('sha256', key).update(`${webhookId}.${timestamp}.${rawBody}`).digest('base64');
  return `v1,${sig}`;
}

test('normalizeEmail collapses Gmail dot and plus aliases', () => {
  assert.equal(normalizeEmail('Jane.Doe+aff@gmail.com'), 'janedoe@gmail.com');
  assert.equal(normalizeEmail('janedoe@googlemail.com'), 'janedoe@gmail.com');
  assert.equal(normalizeEmail('Bob+test@Agency.com'), 'bob@agency.com');
  assert.equal(normalizePhone('+1 (555) 234-5678'), '5552345678');
});

test('evaluateSelfReferral blocks self/email/phone/customer and only flags shared IP', () => {
  assert.equal(
    evaluateSelfReferral({ affiliate: { id: 'u1', email: 'a@b.com' }, referred: { id: 'u1', email: 'a@b.com' } }).blocked,
    true
  );
  assert.equal(
    evaluateSelfReferral({
      affiliate: { id: 'u1', email: 'j.doe@gmail.com' },
      referred: { id: 'u2', email: 'jdoe+2@gmail.com' },
    }).blocked,
    true
  );
  assert.equal(
    evaluateSelfReferral({
      affiliate: { id: 'u1', email: 'a@x.com', phone: '555-123-4567' },
      referred: { id: 'u2', email: 'b@y.com', phone: '(555) 123-4567' },
    }).blocked,
    true
  );
  assert.equal(
    evaluateSelfReferral({
      affiliate: { id: 'u1', email: 'a@x.com' },
      referred: { id: 'u2', email: 'b@y.com' },
      affiliateBillingCustomerId: 'cus_123',
      referredBillingCustomerId: 'cus_123',
    }).blocked,
    true
  );
  const sharedIp = evaluateSelfReferral({
    affiliate: { id: 'u1', email: 'a@x.com' },
    referred: { id: 'u2', email: 'b@y.com' },
    affiliateIp: '203.0.113.10',
    referredIp: '203.0.113.10',
  });
  assert.equal(sharedIp.blocked, false);
  assert.equal(sharedIp.flag, 'shared_ip');
});

test('escapeCsvCell neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+1+1'), `'+1+1`);
  assert.equal(escapeCsvCell('-100'), `'-100`);
  assert.equal(escapeCsvCell('@SUM(A1)'), `'@SUM(A1)`);
  assert.equal(escapeCsvCell('Acme, LLC'), `"Acme, LLC"`);
  assert.equal(escapeCsvCell('Clean Value'), 'Clean Value');
});

test('computeAffiliateBalances separates Whop-native vs iAgent payable balances and recovery', () => {
  const balances = computeAffiliateBalances(
    [
      { status: 'pending', payout_owner: 'whop', amount_cents: 5000 },
      { status: 'available', payout_owner: 'iagent', amount_cents: 7000 },
      { status: 'available', payout_owner: 'whop', amount_cents: 3000 },
      { status: 'paid', payout_owner: 'whop', amount_cents: 10000 },
      { status: 'reversed', payout_owner: 'iagent', amount_cents: 1980 },
      { status: 'clawed_back', payout_owner: 'iagent', amount_cents: -1000 },
    ],
    [{ status: 'paid', amount_cents: 10000 }]
  );
  assert.equal(balances.pendingCents, 5000);
  assert.equal(balances.availableCents, 10000);
  assert.equal(balances.iagentAvailableCents, 6000);
  assert.equal(balances.whopNativePendingCents, 8000);
  assert.equal(balances.whopNativePaidCents, 10000);
  assert.equal(balances.recoveryCents, 1000);
  assert.equal(balances.eligibleForPayout, true);
});

test('verifyWhopWebhookSignature validates Standard Webhooks ws_ secret and rejects bad/stale requests', () => {
  const secret = 'ws_test_secret_123456';
  const rawBody = JSON.stringify({ action: 'payment.succeeded', data: { id: 'pay_1' } });
  const now = 1_760_000_000;
  const sig = signWhop({ rawBody, webhookId: 'msg_1', timestamp: String(now), secret });

  assert.equal(
    verifyWhopWebhookSignature(rawBody, { 'webhook-id': 'msg_1', 'webhook-timestamp': String(now), 'webhook-signature': sig }, secret, now).ok,
    true
  );
  assert.equal(
    verifyWhopWebhookSignature(rawBody, { 'webhook-id': 'msg_1', 'webhook-timestamp': String(now), 'webhook-signature': 'v1,bad' }, secret, now).reason,
    'signature_mismatch'
  );
  assert.equal(
    verifyWhopWebhookSignature(rawBody, { 'webhook-id': 'msg_1', 'webhook-timestamp': String(now - 900), 'webhook-signature': sig }, secret, now).reason,
    'timestamp_out_of_range'
  );
  assert.equal(
    verifyWhopWebhookSignature(rawBody, {}, secret, now).reason,
    'missing_headers'
  );
  assert.equal(
    verifyWhopWebhookSignature(rawBody, {}, '', now).reason,
    'missing_secret'
  );
});

test('getWhopIntegrationStatus reports missing keys without exposing secrets', () => {
  const status = getWhopIntegrationStatus({
    WHOP_API_KEY: 'super-secret',
    WHOP_PLAN_STARTER_URL: 'https://whop.com/starter',
  });
  assert.equal(status.apiConfigured, false);
  assert.equal(status.webhookSecretConfigured, false);
  assert.equal(status.checkoutUrlsConfigured, 1);
  assert.deepEqual(status.missing, ['WHOP_COMPANY_ID', 'WHOP_WEBHOOK_SECRET', 'WHOP_AFFILIATE_PROGRAM_URL']);
  assert.equal(JSON.stringify(status).includes('super-secret'), false);

  const links = buildReferralLinks({
    referralCode: 'REF-AB-123',
    whopUsername: 'partner1',
    baseUrl: 'https://iagentsystem.com',
    env: { WHOP_PLAN_GROWTH_URL: 'https://whop.com/checkout/plan_growth' },
  });
  assert.equal(links.platformLink, 'https://iagentsystem.com/?ref=REF-AB-123');
  assert.equal(links.whopPlanLinks.growth, 'https://whop.com/checkout/plan_growth?a=partner1');
});

test('handleWhopWebhook fails closed (503) when WHOP_WEBHOOK_SECRET is missing', async () => {
  const prevSecret = process.env.WHOP_WEBHOOK_SECRET;
  const prevAllow = process.env.ALLOW_UNSIGNED_WEBHOOKS;
  delete process.env.WHOP_WEBHOOK_SECRET;
  delete process.env.ALLOW_UNSIGNED_WEBHOOKS;
  try {
    let statusCode = 0;
    let body = null;
    const res = {
      status(code) { statusCode = code; return this; },
      json(data) { body = data; return this; },
    };
    await handleWhopWebhook({ body: Buffer.from('{}'), headers: {} }, res, { query: async () => ({ rowCount: 0, rows: [] }) });
    assert.equal(statusCode, 503);
    assert.match(body.error, /WHOP_WEBHOOK_SECRET/);
  } finally {
    if (prevSecret !== undefined) process.env.WHOP_WEBHOOK_SECRET = prevSecret;
    if (prevAllow !== undefined) process.env.ALLOW_UNSIGNED_WEBHOOKS = prevAllow;
  }
});

// Lightweight in-memory mock Postgres pool for webhook idempotency & refund tests
function createMockPool() {
  const events = new Map();
  const commissions = [];
  const referrals = [
    {
      id: 'ref_1',
      affiliate_user_id: 'usr_aff',
      referred_user_id: 'usr_ref',
      status: 'signed_up',
      provider: 'pending',
      plan_id: '',
      commission_rate: 20,
      aff_status: 'active',
      aff_opted_in: true,
      aff_active: true,
      aff_email: 'aff@example.com',
      aff_phone: '',
      ref_email: 'buyer@example.com',
      ref_phone: '',
      aff_stripe_cid: 'cus_aff',
      aff_whop_mid: 'mem_aff',
    },
  ];
  const billing = new Map([
    ['usr_ref', { user_id: 'usr_ref', plan_id: 'pro', status: 'inactive', monthly_credits: 2000, credits_used: 0, addon_credits: 0, stripe_customer_id: 'cus_ref', stripe_subscription_id: 'sub_ref', whop_membership_id: 'mem_ref' }],
  ]);

  return {
    events,
    commissions,
    referrals,
    billing,
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('INSERT INTO billing_webhook_events')) {
        const key = `${params[0]}:${params[1]}`;
        if (events.has(key)) return { rowCount: 0, rows: [] };
        events.set(key, { provider: params[0], event_id: params[1], event_type: params[2], status: 'processing' });
        return { rowCount: 1, rows: [{ event_id: params[1] }] };
      }
      if (s.startsWith('SELECT status FROM billing_webhook_events')) {
        const e = events.get(`${params[0]}:${params[1]}`);
        return { rowCount: e ? 1 : 0, rows: e ? [e] : [] };
      }
      if (s.startsWith('UPDATE billing_webhook_events')) {
        const key = `${params[4]}:${params[5]}`;
        const e = events.get(key) || {};
        events.set(key, { ...e, status: params[0], user_id: params[1] });
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('SELECT id, role, email FROM users WHERE id =')) {
        return params[0] === 'usr_ref' ? { rowCount: 1, rows: [{ id: 'usr_ref', role: 'agent', email: 'buyer@example.com' }] } : { rowCount: 0, rows: [] };
      }
      if (s.startsWith('SELECT id, role, email FROM users WHERE LOWER(email) =')) {
        return params[0] === 'buyer@example.com' ? { rowCount: 1, rows: [{ id: 'usr_ref', role: 'agent', email: 'buyer@example.com' }] } : { rowCount: 0, rows: [] };
      }
      if (s.startsWith('INSERT INTO user_billing')) return { rowCount: 1, rows: [] };
      if (s.startsWith('SELECT * FROM user_billing WHERE user_id =')) {
        const row = billing.get(params[0]);
        return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
      }
      if (s.startsWith('UPDATE user_billing SET status = \'active\'')) {
        const row = billing.get('usr_ref');
        row.status = 'active';
        return { rowCount: 1, rows: [{ user_id: 'usr_ref', plan_id: row.plan_id }] };
      }
      if (s.startsWith('UPDATE user_billing SET status = \'inactive\'')) {
        const row = billing.get('usr_ref');
        row.status = 'inactive';
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('UPDATE user_billing SET plan_id =') && s.includes("status = 'active'")) {
        const row = billing.get(params[5]) || billing.get('usr_ref');
        row.plan_id = params[0];
        row.monthly_credits = params[1];
        row.status = 'active';
        if (params[3]) row.whop_membership_id = params[3];
        if (params[4]) row.whop_user_email = params[4];
        return { rowCount: 1, rows: [row] };
      }
      if (s.startsWith('UPDATE user_billing SET addon_credits = addon_credits +')) {
        const row = billing.get(params[2]);
        row.addon_credits += params[0];
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('SELECT user_id FROM user_billing WHERE stripe_customer_id =')) {
        return params[0] === 'cus_ref' ? { rowCount: 1, rows: [{ user_id: 'usr_ref' }] } : { rowCount: 0, rows: [] };
      }
      if (s.includes('FROM affiliate_referrals r')) {
        const ref = referrals.find((r) => r.referred_user_id === params[0]);
        return { rowCount: ref ? 1 : 0, rows: ref ? [ref] : [] };
      }
      if (s.startsWith('INSERT INTO affiliate_commissions')) {
        const dup = commissions.find((c) => c.provider === params[4] && c.source_event_id === params[6]);
        if (dup) return { rowCount: 0, rows: [] };
        const isRecovery = s.includes("'clawed_back'");
        const row = isRecovery
          ? {
              id: params[0], affiliate_user_id: params[1], referred_user_id: params[2], referral_id: params[3],
              provider: params[4], payout_owner: params[5], source_event_id: params[6], invoice_or_payment_id: params[7],
              plan_id: params[8], gross_amount_cents: params[9], commission_rate: params[10], amount_cents: params[11],
              currency: params[12], status: 'clawed_back', notes: params[13],
            }
          : {
              id: params[0], affiliate_user_id: params[1], referred_user_id: params[2], referral_id: params[3],
              provider: params[4], payout_owner: params[5], source_event_id: params[6], invoice_or_payment_id: params[7],
              plan_id: params[8], gross_amount_cents: params[9], commission_rate: params[10], amount_cents: params[11],
              currency: params[12], status: 'pending', notes: params[13],
            };
        commissions.push(row);
        return { rowCount: 1, rows: [row] };
      }
      if (s.startsWith('UPDATE affiliate_referrals')) {
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('SELECT * FROM affiliate_commissions WHERE provider =')) {
        const rows = commissions.filter(
          (c) => c.provider === params[0] && c.invoice_or_payment_id === params[1] && c.amount_cents > 0 && !['reversed', 'clawed_back'].includes(c.status)
        );
        return { rowCount: rows.length, rows };
      }
      if (s.startsWith('UPDATE affiliate_commissions SET status =')) {
        const c = commissions.find((x) => x.id === params[2]);
        if (c) c.status = params[0];
        return { rowCount: c ? 1 : 0, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };
}

test('Stripe webhook idempotency prevents duplicate commission & credit reset, and refunds reconcile', async () => {
  const pool = createMockPool();
  const invEvent = {
    id: 'evt_stripe_inv_1',
    type: 'invoice.paid',
    data: { object: { id: 'inv_1', subscription: 'sub_ref', customer: 'cus_ref', amount_paid: 17900, currency: 'usd' } },
  };
  const first = await processStripeWebhookEvent(pool, invEvent);
  const second = await processStripeWebhookEvent(pool, invEvent);
  assert.equal(first.received, true);
  assert.equal(second.duplicate, true);
  assert.equal(pool.commissions.length, 1);
  assert.equal(pool.commissions[0].amount_cents, 3580); // 20% of $179.00
  assert.equal(pool.commissions[0].payout_owner, 'iagent');

  // Refund reverses unpaid pending commission
  const refEvent = {
    id: 'evt_stripe_ref_1',
    type: 'charge.refunded',
    data: { object: { id: 'ch_1', invoice: 'inv_1', customer: 'cus_ref', amount: 17900, amount_refunded: 17900 } },
  };
  const rec = await processStripeWebhookEvent(pool, refEvent);
  assert.equal(rec.reversed, 1);
  assert.equal(pool.commissions[0].status, 'reversed');
  assert.equal(pool.billing.get('usr_ref').status, 'inactive');

  // Re-test post-payout clawback creates negative recovery ledger row
  pool.commissions[0].status = 'paid';
  const refEvent2 = {
    id: 'evt_stripe_ref_2',
    type: 'charge.refunded',
    data: { object: { id: 'ch_2', invoice: 'inv_1', customer: 'cus_ref', amount: 17900, amount_refunded: 17900 } },
  };
  const rec2 = await processStripeWebhookEvent(pool, refEvent2);
  assert.equal(rec2.recoveryCreated, 1);
  assert.equal(pool.commissions.length, 2);
  assert.equal(pool.commissions[1].amount_cents, -3580);
  assert.equal(pool.commissions[1].status, 'clawed_back');
});

test('Whop webhook skips unmapped plans and deduplicates credit pack grants', async () => {
  const pool = createMockPool();
  const unmapped = await processWhopWebhookEvent(
    pool,
    { action: 'membership.went_valid', data: { id: 'mem_1', email: 'buyer@example.com', plan_id: 'plan_unknown_xyz' } },
    { eventId: 'msg_unmapped_1' }
  );
  assert.equal(unmapped.skipped, 'unmapped_plan');
  assert.equal(pool.events.get('whop:msg_unmapped_1').status, 'unmapped_plan');

  const packEvt = { action: 'payment.succeeded', data: { id: 'pay_pack_1', email: 'buyer@example.com', plan_id: 'pack_250' } };
  const p1 = await processWhopWebhookEvent(pool, packEvt, { eventId: 'msg_pack_1' });
  const p2 = await processWhopWebhookEvent(pool, packEvt, { eventId: 'msg_pack_1' });
  assert.equal(p1.credited, 250);
  assert.equal(p2.duplicate, true);
  assert.equal(pool.billing.get('usr_ref').addon_credits, 250);
  assert.equal(pool.commissions.length, 0); // credit packs excluded from affiliate commission
});

test('Whop webhook activates on membership.activated and deactivates on membership.deactivated/terminated', async () => {
  const pool = createMockPool();
  const actRes = await processWhopWebhookEvent(
    pool,
    { action: 'membership.activated', data: { id: 'mem_live_1', email: 'buyer@example.com', plan_id: 'starter' } },
    { eventId: 'msg_act_1' }
  );
  assert.equal(actRes.ok, true);
  assert.equal(pool.billing.get('usr_ref').status, 'active');
  assert.equal(pool.billing.get('usr_ref').plan_id, 'starter');

  const deactRes = await processWhopWebhookEvent(
    pool,
    { action: 'membership.deactivated', data: { id: 'mem_live_1', email: 'buyer@example.com', plan_id: 'starter' } },
    { eventId: 'msg_deact_1' }
  );
  assert.equal(deactRes.ok, true);
  assert.equal(deactRes.status, 'inactive');
  assert.equal(pool.billing.get('usr_ref').status, 'inactive');

  // Re-activate then test membership.terminated
  await processWhopWebhookEvent(
    pool,
    { action: 'membership.activated', data: { id: 'mem_live_2', email: 'buyer@example.com', plan_id: 'starter' } },
    { eventId: 'msg_act_2' }
  );
  assert.equal(pool.billing.get('usr_ref').status, 'active');
  const termRes = await processWhopWebhookEvent(
    pool,
    { action: 'membership.terminated', data: { id: 'mem_live_2', email: 'buyer@example.com', plan_id: 'starter' } },
    { eventId: 'msg_term_1' }
  );
  assert.equal(termRes.ok, true);
  assert.equal(termRes.status, 'inactive');
  assert.equal(pool.billing.get('usr_ref').status, 'inactive');
});

test('Admin affiliate endpoints enforce server-side 401/403 while affiliate-only users can access /me', async () => {
  const app = express();
  app.use(express.json());

  const fakePool = {
    async query(sql) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.includes('FROM affiliate_profiles WHERE user_id')) {
        return {
          rowCount: 1,
          rows: [{
            user_id: 'usr_aff_only',
            referral_code: 'REF-AO-1',
            commission_rate: 20,
            tier: 'standard',
            status: 'active',
            suspend_reason: '',
            whop_username: '',
            whop_affiliate_id: '',
            whop_referral_url: '',
            payout_method: 'whop',
            payout_destination: '',
            tax_form_status: 'not_submitted',
            admin_notes: '',
          }],
        };
      }
      return { rowCount: 0, rows: [] };
    },
  };

  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, res, next) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ error: 'Authentication required' });
    req.user = {
      id: role === 'admin' ? 'usr_admin' : 'usr_aff_only',
      email: role === 'admin' ? 'admin@iagent.test' : 'affonly@iagent.test',
      name: 'Test User',
      isAdmin: role === 'admin',
      affiliateOnly: role === 'aff_only',
      inviteCode: 'REF-AO-1',
    };
    next();
  };
  const requireAdmin = (req, res, next) => {
    if (!req.user?.isAdmin) return res.status(403).json({ error: 'Admin access required' });
    next();
  };

  mountAffiliates(app, fakePool, requireDb, requireAuth, requireAdmin);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // Unauthenticated
    assert.equal((await fetch(`${base}/api/affiliates/me`)).status, 401);
    assert.equal((await fetch(`${base}/api/affiliates/admin/overview`)).status, 401);

    // Affiliate-only user CAN access /api/affiliates/me
    const meRes = await fetch(`${base}/api/affiliates/me`, { headers: { 'x-test-role': 'aff_only' } });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.profile.referralCode, 'REF-AO-1');

    // Non-admin CANNOT access ANY admin affiliate route
    const adminChecks = [
      ['GET', '/api/affiliates/admin/overview'],
      ['GET', '/api/affiliates/admin/members/usr_aff_only'],
      ['PATCH', '/api/affiliates/admin/members/usr_aff_only'],
      ['POST', '/api/affiliates/admin/attribute'],
      ['POST', '/api/affiliates/admin/commissions'],
      ['PATCH', '/api/affiliates/admin/commissions/comm_1'],
      ['POST', '/api/affiliates/admin/payouts'],
      ['PATCH', '/api/affiliates/admin/payouts/pay_1'],
      ['GET', '/api/affiliates/admin/audit-logs'],
      ['GET', '/api/affiliates/admin/export/members'],
      ['POST', '/api/affiliates/admin/whop/sync'],
    ];
    for (const [method, path] of adminChecks) {
      const r = await fetch(`${base}${path}`, {
        method,
        headers: { 'x-test-role': 'aff_only', 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(r.status, 403, `Expected 403 for ${method} ${path}, got ${r.status}`);
    }
  } finally {
    server.close();
  }
});
