import crypto from 'node:crypto';
import Stripe from 'stripe';

function getStripe() {
  const key = String(process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return null;
  return new Stripe(key);
}

function getAppBaseUrl(req) {
  const envUrl = String(process.env.PUBLIC_APP_URL || process.env.APP_URL || '').trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const proto = req?.headers?.['x-forwarded-proto'] || req?.protocol || 'https';
  const host = req?.headers?.host || 'iagentsystem.com';
  return `${proto}://${host}`;
}

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
const CYCLE_DAYS = 30;

// Unit costs (1 credit ≈ $0.02 raw provider cost equivalent)
// ElevenLabs ConvAI (~$0.08/min) + Twilio Voice/Streams (~$0.018/min) + OpenAI (~$0.005) ≈ $0.11/min
// Twilio 10DLC SMS + carrier pass-through + OpenAI ≈ $0.015/msg
export const CREDIT_COSTS = {
  ai_call_per_min: 5,
  ai_call_hd_per_min: 10,
  ai_call_summary: 1,
  ai_sms_send: 1,
  ai_sms_draft: 1,
};

// 4 affordable, margin-healthy tiers benchmarked against Ringy ($119–$199/mo) & GoHighLevel ($97–$497/mo)
export const BILLING_PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    priceMonthly: 49,
    monthlyCredits: 300,
    estimatedCallMinutes: 60,
    badge: 'New Agents',
    whopUrlEnv: 'WHOP_PLAN_STARTER_URL',
    whopPlanIdEnv: 'WHOP_PLAN_STARTER_ID',
    features: [
      'Full iAgent CRM, Walkthrough & Rx Engine',
      '300 AI Outreach credits / 30 days',
      '~60 AI call mins or 300 AI SMS messages',
      'Real-time call recordings & AI summaries',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    priceMonthly: 99,
    monthlyCredits: 900,
    estimatedCallMinutes: 180,
    badge: 'Most Popular',
    whopUrlEnv: 'WHOP_PLAN_GROWTH_URL',
    whopPlanIdEnv: 'WHOP_PLAN_GROWTH_ID',
    features: [
      'Everything in Starter',
      '900 AI Outreach credits / 30 days',
      '~180 AI call mins or mix of calls & SMS',
      'Pipeline-column auto-dialing & auto-reply SMS',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    priceMonthly: 179,
    monthlyCredits: 2000,
    estimatedCallMinutes: 400,
    badge: 'Top Producers',
    whopUrlEnv: 'WHOP_PLAN_PRO_URL',
    whopPlanIdEnv: 'WHOP_PLAN_PRO_ID',
    features: [
      'Everything in Growth',
      '2,000 AI Outreach credits / 30 days',
      '~400 AI call mins + priority summaries',
      'Beats Ringy dialer + AI bundle ($199/mo)',
    ],
  },
  {
    id: 'agency',
    name: 'Agency',
    priceMonthly: 299,
    monthlyCredits: 4500,
    estimatedCallMinutes: 900,
    badge: 'Teams & Leaders',
    whopUrlEnv: 'WHOP_PLAN_AGENCY_URL',
    whopPlanIdEnv: 'WHOP_PLAN_AGENCY_ID',
    features: [
      'Everything in Pro',
      '4,500 AI Outreach credits / 30 days',
      '~900 AI call mins across your agency flow',
      'Priority onboarding & agency team licensing',
    ],
  },
];

export const CREDIT_PACKS = [
  { id: 'pack_250', name: '250 Credits', credits: 250, price: 19, whopUrlEnv: 'WHOP_PACK_250_URL', whopPlanIdEnv: 'WHOP_PACK_250_ID' },
  { id: 'pack_1000', name: '1,000 Credits', credits: 1000, price: 59, whopUrlEnv: 'WHOP_PACK_1000_URL', whopPlanIdEnv: 'WHOP_PACK_1000_ID' },
  { id: 'pack_3000', name: '3,000 Credits', credits: 3000, price: 149, whopUrlEnv: 'WHOP_PACK_3000_URL', whopPlanIdEnv: 'WHOP_PACK_3000_ID' },
];

export function getPlanById(planId) {
  return BILLING_PLANS.find((p) => p.id === planId) || BILLING_PLANS[0];
}

export function publicPlans() {
  return BILLING_PLANS.map((p) => ({
    id: p.id,
    name: p.name,
    priceMonthly: p.priceMonthly,
    monthlyCredits: p.monthlyCredits,
    estimatedCallMinutes: p.estimatedCallMinutes,
    badge: p.badge,
    features: p.features,
    checkoutUrl: process.env[p.whopUrlEnv] || '',
  }));
}

export function publicPacks() {
  return CREDIT_PACKS.map((p) => ({
    id: p.id,
    name: p.name,
    credits: p.credits,
    price: p.price,
    checkoutUrl: process.env[p.whopUrlEnv] || '',
  }));
}

export async function initBillingSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_billing (
      user_id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL DEFAULT 'starter',
      status TEXT NOT NULL DEFAULT 'active',
      monthly_credits INTEGER NOT NULL DEFAULT 300,
      credits_used INTEGER NOT NULL DEFAULT 0,
      addon_credits INTEGER NOT NULL DEFAULT 0,
      cycle_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      cycle_ends_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
      whop_membership_id TEXT NOT NULL DEFAULT '',
      whop_user_email TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS billing_usage_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      action TEXT NOT NULL,
      credits INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'monthly',
      meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE user_billing ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE user_billing ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT NOT NULL DEFAULT '';
  `);
}

function isOwnerUser(user) {
  return (
    user?.role === 'owner' ||
    String(user?.email || '').toLowerCase() === 'julylan.johnson@gmail.com'
  );
}

export async function ensureBillingRow(pool, user) {
  const isOwner = isOwnerUser(user);
  const defaultPlan = isOwner ? getPlanById('agency') : getPlanById('starter');
  await pool.query(
    `
    INSERT INTO user_billing (user_id, plan_id, status, monthly_credits, credits_used, addon_credits, cycle_started_at, cycle_ends_at)
    VALUES ($1, $2, $3, $4, 0, 0, NOW(), NOW() + INTERVAL '30 days')
    ON CONFLICT (user_id) DO NOTHING
    `,
    [
      user.id,
      defaultPlan.id,
      isOwner ? 'active' : 'inactive',
      isOwner ? defaultPlan.monthlyCredits : 0,
    ]
  );

  let q = await pool.query('SELECT * FROM user_billing WHERE user_id = $1', [user.id]);
  let row = q.rows[0];

  // Auto-reset 30-day cycle if expired
  if (row && new Date(row.cycle_ends_at).getTime() <= Date.now() && row.status === 'active') {
    q = await pool.query(
      `
      UPDATE user_billing
      SET credits_used = 0,
          cycle_started_at = NOW(),
          cycle_ends_at = NOW() + INTERVAL '${CYCLE_DAYS} days',
          updated_at = NOW()
      WHERE user_id = $1
      RETURNING *
      `,
      [user.id]
    );
    row = q.rows[0];
  }
  return row;
}

export async function userHasProAccess(pool, user) {
  if (isOwnerUser(user)) return true;
  if (!pool || !user?.id) return false;
  try {
    const q = await pool.query(
      `SELECT status, stripe_subscription_id, whop_membership_id FROM user_billing WHERE user_id = $1 LIMIT 1`,
      [user.id]
    );
    const r = q.rows[0];
    if (!r) return false;
    return (
      r.status === 'active' &&
      (String(r.stripe_subscription_id || '').trim().length > 0 ||
        String(r.whop_membership_id || '').trim().length > 0)
    );
  } catch {
    return false;
  }
}

export function formatBilling(row, user) {
  const isOwner = isOwnerUser(user);
  const isPaid =
    row?.status === 'active' &&
    (String(row?.stripe_subscription_id || '').trim().length > 0 ||
      String(row?.whop_membership_id || '').trim().length > 0);
  const monthlyRemaining = Math.max(0, row.monthly_credits - row.credits_used);
  const totalRemaining = isOwner ? 999999 : monthlyRemaining + row.addon_credits;
  const plan = getPlanById(row.plan_id);
  return {
    planId: row.plan_id,
    planName: plan.name,
    priceMonthly: plan.priceMonthly,
    status: row.status,
    isPaid,
    hasProAccess: isOwner || isPaid,
    unlimited: isOwner,
    monthlyCredits: row.monthly_credits,
    creditsUsed: row.credits_used,
    monthlyRemaining,
    addonCredits: row.addon_credits,
    totalRemaining,
    cycleStartedAt: row.cycle_started_at,
    cycleEndsAt: row.cycle_ends_at,
    limitReached: !isOwner && (row.status !== 'active' || totalRemaining <= 0),
  };
}

/**
 * Checks and deducts credits before running a metered AI action.
 * Owners bypass limits (still logged for visibility).
 */
export async function consumeCredits(pool, user, { action, amount, meta = {} }) {
  const credits = Math.max(1, Math.round(Number(amount) || 1));
  const row = await ensureBillingRow(pool, user);

  if (isOwnerUser(user)) {
    await pool.query(
      `INSERT INTO billing_usage_events (id, user_id, action, credits, source, meta) VALUES ($1,$2,$3,$4,'owner_unlimited',$5::jsonb)`,
      [makeId('use'), user.id, action, credits, JSON.stringify(meta)]
    );
    return { allowed: true, billing: formatBilling(row, user) };
  }

  if (row.status !== 'active') {
    return {
      allowed: false,
      error: 'Your subscription is inactive. Renew or upgrade on Whop to continue using AI Outreach.',
      billing: formatBilling(row, user),
    };
  }

  const monthlyRemaining = Math.max(0, row.monthly_credits - row.credits_used);
  const totalRemaining = monthlyRemaining + row.addon_credits;
  if (totalRemaining < credits) {
    return {
      allowed: false,
      error: `Credit limit reached (${totalRemaining} left, ${credits} needed). Wait for your 30-day cycle reset, upgrade your plan, or add a credit pack.`,
      billing: formatBilling(row, user),
    };
  }

  const fromMonthly = Math.min(monthlyRemaining, credits);
  const fromAddon = credits - fromMonthly;

  const updated = await pool.query(
    `
    UPDATE user_billing
    SET credits_used = credits_used + $1,
        addon_credits = GREATEST(0, addon_credits - $2),
        updated_at = NOW()
    WHERE user_id = $3
    RETURNING *
    `,
    [fromMonthly, fromAddon, user.id]
  );

  await pool.query(
    `INSERT INTO billing_usage_events (id, user_id, action, credits, source, meta) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [
      makeId('use'),
      user.id,
      action,
      credits,
      fromAddon > 0 ? (fromMonthly > 0 ? 'mixed' : 'addon') : 'monthly',
      JSON.stringify(meta),
    ]
  );

  return { allowed: true, billing: formatBilling(updated.rows[0], user) };
}

export function mountBilling(app, pool, requireDb, requireAuth) {
  app.get('/api/billing/plans', (_req, res) => {
    return res.json({
      plans: publicPlans(),
      packs: publicPacks(),
      creditCosts: CREDIT_COSTS,
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    });
  });

  // Stripe Checkout: creates hosted Checkout Session for a subscription plan OR one-time credit pack
  app.post('/api/billing/stripe/checkout', requireDb, requireAuth, async (req, res) => {
    const stripe = getStripe();
    if (!stripe) {
      return res.status(400).json({ error: 'Stripe is not configured yet. Add STRIPE_SECRET_KEY first.' });
    }
    try {
      const planId = req.body?.planId ? String(req.body.planId).trim() : '';
      const packId = req.body?.packId ? String(req.body.packId).trim() : '';
      if (!planId && !packId) {
        return res.status(400).json({ error: 'planId or packId is required.' });
      }
      const row = await ensureBillingRow(pool, req.user);
      const baseUrl = getAppBaseUrl(req);
      let customerId = String(row?.stripe_customer_id || '').trim();
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: req.user.email,
          name: req.user.name || undefined,
          metadata: { userId: req.user.id, agencyName: req.user.agencyName || '' },
        });
        customerId = customer.id;
        await pool.query(
          `UPDATE user_billing SET stripe_customer_id = $1, updated_at = NOW() WHERE user_id = $2`,
          [customerId, req.user.id]
        );
      }

      if (packId) {
        const pack = CREDIT_PACKS.find((p) => p.id === packId);
        if (!pack) return res.status(404).json({ error: 'Credit pack not found.' });
        const envPriceId = String(process.env[`STRIPE_PRICE_${pack.id.toUpperCase()}`] || '').trim();
        const session = await stripe.checkout.sessions.create({
          mode: 'payment',
          customer: customerId,
          line_items: [
            envPriceId
              ? { price: envPriceId, quantity: 1 }
              : {
                  price_data: {
                    currency: 'usd',
                    unit_amount: Math.round(pack.price * 100),
                    product_data: {
                      name: `iAgent ${pack.name} Top-Up`,
                      description: `${pack.credits.toLocaleString()} non-expiring AI Outreach credits`,
                    },
                  },
                  quantity: 1,
                },
          ],
          metadata: {
            kind: 'credit_pack',
            userId: req.user.id,
            packId: pack.id,
            credits: String(pack.credits),
          },
          success_url: `${baseUrl}/?billing=success&pack=${encodeURIComponent(pack.id)}`,
          cancel_url: `${baseUrl}/?billing=canceled`,
        });
        return res.json({ url: session.url, sessionId: session.id });
      }

      const plan = BILLING_PLANS.find((p) => p.id === planId);
      if (!plan) return res.status(404).json({ error: 'Plan not found.' });
      const envPriceId = String(process.env[`STRIPE_PRICE_${plan.id.toUpperCase()}`] || '').trim();
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: customerId,
        allow_promotion_codes: true,
        line_items: [
          envPriceId
            ? { price: envPriceId, quantity: 1 }
            : {
                price_data: {
                  currency: 'usd',
                  unit_amount: Math.round(plan.priceMonthly * 100),
                  recurring: { interval: 'month' },
                  product_data: {
                    name: `iAgent ${plan.name} Plan`,
                    description: `${plan.monthlyCredits.toLocaleString()} AI Outreach credits / month`,
                  },
                },
                quantity: 1,
              },
        ],
        subscription_data: {
          metadata: {
            userId: req.user.id,
            planId: plan.id,
          },
        },
        metadata: {
          kind: 'subscription',
          userId: req.user.id,
          planId: plan.id,
        },
        success_url: `${baseUrl}/?billing=success&plan=${encodeURIComponent(plan.id)}`,
        cancel_url: `${baseUrl}/?billing=canceled`,
      });
      return res.json({ url: session.url, sessionId: session.id });
    } catch (err) {
      console.error('[billing/stripe/checkout]', err);
      return res.status(500).json({ error: err?.message || 'Could not start Stripe checkout.' });
    }
  });

  // Stripe Billing Portal: self-serve card updates, plan changes & cancellation
  app.post('/api/billing/stripe/portal', requireDb, requireAuth, async (req, res) => {
    const stripe = getStripe();
    if (!stripe) {
      return res.status(400).json({ error: 'Stripe is not configured yet.' });
    }
    try {
      const row = await ensureBillingRow(pool, req.user);
      const customerId = String(row?.stripe_customer_id || '').trim();
      if (!customerId) {
        return res.status(400).json({ error: 'No Stripe customer found for this account yet.' });
      }
      const baseUrl = getAppBaseUrl(req);
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: `${baseUrl}/`,
      });
      return res.json({ url: session.url });
    } catch (err) {
      console.error('[billing/stripe/portal]', err);
      return res.status(500).json({ error: err?.message || 'Could not open billing portal.' });
    }
  });

  app.get('/api/billing/me', requireDb, requireAuth, async (req, res) => {
    try {
      const row = await ensureBillingRow(pool, req.user);
      const eventsQ = await pool.query(
        `SELECT id, action, credits, source, meta, created_at FROM billing_usage_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 25`,
        [req.user.id]
      );
      return res.json({
        billing: formatBilling(row, req.user),
        plans: publicPlans(),
        packs: publicPacks(),
        creditCosts: CREDIT_COSTS,
        recentUsage: eventsQ.rows,
      });
    } catch (err) {
      console.error('[billing/me]', err);
      return res.status(500).json({ error: 'Could not load billing status.' });
    }
  });

  // Owner-only: list all users and their live billing / credit balances
  app.get('/api/billing/admin/customers', requireDb, requireAuth, async (req, res) => {
    if (!isOwnerUser(req.user) && !req.user?.isAdmin) {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    try {
      const q = await pool.query(`
        SELECT u.id, u.name, u.email, u.role, u.agency_name,
               b.plan_id, b.status, b.monthly_credits, b.credits_used, b.addon_credits, b.cycle_ends_at,
               b.whop_membership_id, b.stripe_customer_id, b.stripe_subscription_id
        FROM users u
        LEFT JOIN user_billing b ON b.user_id = u.id
        ORDER BY u.created_at DESC
        LIMIT 200
      `);
      return res.json({
        customers: q.rows.map((r) => {
          const isOwner =
            r.role === 'owner' ||
            String(r.email || '').toLowerCase() === 'julylan.johnson@gmail.com';
          const hasBillingRow = r.plan_id !== null && r.plan_id !== undefined;
          const isPaid = Boolean(
            hasBillingRow &&
              r.status === 'active' &&
              (String(r.stripe_subscription_id || '').trim().length > 0 ||
                String(r.whop_membership_id || '').trim().length > 0)
          );
          if (!hasBillingRow) {
            return {
              userId: r.id,
              name: r.name,
              email: r.email,
              role: r.role,
              agencyName: r.agency_name,
              planId: isOwner ? 'owner' : 'free',
              planName: isOwner ? 'Owner' : 'Free',
              monthlyPrice: 0,
              status: isOwner ? 'owner' : 'unpaid',
              isPaid: false,
              monthlyCredits: 0,
              creditsUsed: 0,
              addonCredits: 0,
              remaining: isOwner ? 999999 : 0,
              cycleEndsAt: null,
            };
          }
          const plan = getPlanById(r.plan_id || 'starter');
          const monthlyCredits = Number(r.monthly_credits ?? 0);
          const creditsUsed = Number(r.credits_used ?? 0);
          const addonCredits = Number(r.addon_credits ?? 0);
          return {
            userId: r.id,
            name: r.name,
            email: r.email,
            role: r.role,
            agencyName: r.agency_name,
            planId: plan.id,
            planName: isOwner ? 'Owner' : isPaid ? plan.name : 'Free',
            monthlyPrice: isPaid ? Number(plan.priceMonthly || 0) : 0,
            status: isOwner ? 'owner' : isPaid ? 'active' : 'unpaid',
            isPaid,
            monthlyCredits,
            creditsUsed,
            addonCredits,
            remaining: isOwner ? 999999 : Math.max(0, monthlyCredits - creditsUsed) + addonCredits,
            cycleEndsAt: r.cycle_ends_at,
          };
        }),
      });
    } catch (err) {
      console.error('[billing/admin/customers]', err);
      return res.status(500).json({ error: 'Could not load customers.' });
    }
  });

  // Owner-only: adjust a user's plan or add-on credits
  app.post('/api/billing/admin/adjust', requireDb, requireAuth, async (req, res) => {
    if (!isOwnerUser(req.user)) {
      return res.status(403).json({ error: 'Owner access required.' });
    }
    try {
      const targetUserId = String(req.body?.userId || '').trim();
      if (!targetUserId) return res.status(400).json({ error: 'userId is required.' });
      const planId = req.body?.planId ? String(req.body.planId) : null;
      const addCredits = Number(req.body?.addCredits) || 0;
      const resetCycle = Boolean(req.body?.resetCycle);

      await ensureBillingRow(pool, { id: targetUserId, role: 'agent' });
      if (planId) {
        const plan = getPlanById(planId);
        await pool.query(
          `UPDATE user_billing SET plan_id = $1, monthly_credits = $2, status = 'active', updated_at = NOW() WHERE user_id = $3`,
          [plan.id, plan.monthlyCredits, targetUserId]
        );
      }
      if (addCredits !== 0) {
        await pool.query(
          `UPDATE user_billing SET addon_credits = GREATEST(0, addon_credits + $1), updated_at = NOW() WHERE user_id = $2`,
          [Math.round(addCredits), targetUserId]
        );
      }
      if (resetCycle) {
        await pool.query(
          `UPDATE user_billing SET credits_used = 0, cycle_started_at = NOW(), cycle_ends_at = NOW() + INTERVAL '30 days', updated_at = NOW() WHERE user_id = $1`,
          [targetUserId]
        );
      }
      const q = await pool.query('SELECT * FROM user_billing WHERE user_id = $1', [targetUserId]);
      return res.json({ billing: formatBilling(q.rows[0], { role: 'agent' }) });
    } catch (err) {
      console.error('[billing/admin/adjust]', err);
      return res.status(500).json({ error: 'Could not adjust billing.' });
    }
  });

  // Whop webhook: syncs subscriptions, 30-day renewals, cancellations & one-time credit packs
  app.post('/api/billing/whop/webhook', requireDb, async (req, res) => {
    try {
      const secret = process.env.WHOP_WEBHOOK_SECRET;
      if (secret && req.headers['x-whop-signature'] !== secret && req.headers['x-webhook-secret'] !== secret) {
        return res.status(401).json({ error: 'Invalid Whop webhook signature.' });
      }
      const action = String(req.body?.action || req.body?.type || '').toLowerCase();
      const data = req.body?.data || req.body || {};
      const email = String(data.email || data.user?.email || '').trim().toLowerCase();
      const planKey = String(data.plan_id || data.product_id || data.plan || '').trim();
      const membershipId = String(data.id || data.membership_id || '');

      if (!email) return res.json({ ok: true, skipped: 'no_email' });
      const userQ = await pool.query(`SELECT id, role FROM users WHERE LOWER(email) = $1 LIMIT 1`, [email]);
      if (!userQ.rowCount) return res.json({ ok: true, skipped: 'user_not_found' });
      const user = userQ.rows[0];
      await ensureBillingRow(pool, user);

      // Check if this Whop ID matches an add-on credit pack
      const matchedPack = CREDIT_PACKS.find(
        (p) => p.id === planKey || (process.env[p.whopPlanIdEnv] && process.env[p.whopPlanIdEnv] === planKey)
      );
      if (matchedPack) {
        await pool.query(
          `UPDATE user_billing SET addon_credits = addon_credits + $1, whop_user_email = $2, updated_at = NOW() WHERE user_id = $3`,
          [matchedPack.credits, email, user.id]
        );
        return res.json({ ok: true, credited: matchedPack.credits });
      }

      // Otherwise check subscription tier
      const matchedPlan =
        BILLING_PLANS.find(
          (p) => p.id === planKey || (process.env[p.whopPlanIdEnv] && process.env[p.whopPlanIdEnv] === planKey)
        ) || getPlanById('starter');

      if (action.includes('invalid') || action.includes('cancel') || action.includes('expired')) {
        await pool.query(
          `UPDATE user_billing SET status = 'inactive', whop_membership_id = $1, whop_user_email = $2, updated_at = NOW() WHERE user_id = $3`,
          [membershipId, email, user.id]
        );
        return res.json({ ok: true, status: 'inactive' });
      }

      await pool.query(
        `
        UPDATE user_billing
        SET plan_id = $1,
            monthly_credits = $2,
            status = 'active',
            credits_used = 0,
            cycle_started_at = NOW(),
            cycle_ends_at = NOW() + INTERVAL '30 days',
            whop_membership_id = $3,
            whop_user_email = $4,
            updated_at = NOW()
        WHERE user_id = $5
        `,
        [matchedPlan.id, matchedPlan.monthlyCredits, membershipId, email, user.id]
      );
      return res.json({ ok: true, plan: matchedPlan.id });
    } catch (err) {
      console.error('[billing/whop/webhook]', err);
      return res.status(500).json({ error: 'Whop webhook failed.' });
    }
  });
}

// Raw-body Stripe webhook handler (mounted BEFORE express.json() in server/index.mjs)
export async function handleStripeWebhook(req, res, pool) {
  const stripe = getStripe();
  if (!stripe) return res.status(400).json({ error: 'Stripe not configured.' });
  const sig = req.headers['stripe-signature'];
  const webhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  let event;
  try {
    if (webhookSecret && sig) {
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    } else if (webhookSecret) {
      return res.status(400).json({ error: 'Missing stripe-signature header.' });
    } else {
      event = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '{}'));
    }
  } catch (err) {
    console.error('[stripe/webhook] signature error:', err.message);
    return res.status(400).json({ error: `Webhook signature verification failed: ${err.message}` });
  }

  try {
    const type = event?.type || '';
    const obj = event?.data?.object || {};

    if (type === 'checkout.session.completed') {
      const meta = obj.metadata || {};
      const userId = String(meta.userId || '').trim();
      const customerId = String(obj.customer || '').trim();
      const subId = String(obj.subscription || '').trim();
      if (!userId) return res.json({ received: true, skipped: 'no_userId' });

      await ensureBillingRow(pool, { id: userId, role: 'agent' });

      if (meta.kind === 'credit_pack') {
        const pack = CREDIT_PACKS.find((p) => p.id === meta.packId);
        const credits = pack ? pack.credits : Math.max(0, Number(meta.credits) || 0);
        if (credits > 0) {
          await pool.query(
            `UPDATE user_billing
             SET addon_credits = addon_credits + $1,
                 stripe_customer_id = COALESCE(NULLIF($2, ''), stripe_customer_id),
                 updated_at = NOW()
             WHERE user_id = $3`,
            [credits, customerId, userId]
          );
        }
        return res.json({ received: true, credited: credits });
      }

      if (meta.kind === 'subscription' || obj.mode === 'subscription') {
        const plan = getPlanById(meta.planId || 'starter');
        await pool.query(
          `UPDATE user_billing
           SET plan_id = $1,
               monthly_credits = $2,
               status = 'active',
               credits_used = 0,
               cycle_started_at = NOW(),
               cycle_ends_at = NOW() + INTERVAL '30 days',
               stripe_customer_id = COALESCE(NULLIF($3, ''), stripe_customer_id),
               stripe_subscription_id = COALESCE(NULLIF($4, ''), stripe_subscription_id),
               updated_at = NOW()
           WHERE user_id = $5`,
          [plan.id, plan.monthlyCredits, customerId, subId, userId]
        );
        return res.json({ received: true, plan: plan.id });
      }
    }

    if (type === 'invoice.paid') {
      const subId = String(obj.subscription || '').trim();
      const customerId = String(obj.customer || '').trim();
      if (subId || customerId) {
        await pool.query(
          `UPDATE user_billing
           SET status = 'active',
               credits_used = 0,
               cycle_started_at = NOW(),
               cycle_ends_at = NOW() + INTERVAL '30 days',
               updated_at = NOW()
           WHERE (stripe_subscription_id = $1 AND $1 <> '')
              OR (stripe_customer_id = $2 AND $2 <> '')`,
          [subId, customerId]
        );
      }
      return res.json({ received: true });
    }

    if (type === 'customer.subscription.deleted' || type === 'customer.subscription.updated') {
      const subId = String(obj.id || '').trim();
      const st = String(obj.status || '').toLowerCase();
      const active = type === 'customer.subscription.updated' && (st === 'active' || st === 'trialing');
      if (subId) {
        await pool.query(
          `UPDATE user_billing
           SET status = $1,
               updated_at = NOW()
           WHERE stripe_subscription_id = $2`,
          [active ? 'active' : 'inactive', subId]
        );
      }
      return res.json({ received: true, status: active ? 'active' : 'inactive' });
    }

    return res.json({ received: true, ignored: type });
  } catch (err) {
    console.error('[stripe/webhook] handler error:', err);
    return res.status(500).json({ error: 'Stripe webhook handler failed.' });
  }
}
