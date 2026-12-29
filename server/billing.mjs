import { getAppUrl } from './appUrl.mjs';
import crypto from 'node:crypto';
import Stripe from 'stripe';
import {
  appendWhopAffiliateParam,
  getAffiliateRoutingState,
  getReferringAffiliateForUser,
  getWhopPayoutsUrl,
  markStripeToWhopMigrationResult,
  recordAffiliateCommissionFromPayment,
  reconcileAffiliateRefundOrDispute,
  resolveBillingProvider,
} from './affiliates.mjs';
import { emitNotificationSafely } from './notifications.mjs';
import { FREE_CRM_CONTACT_LIMIT } from './freeTier.mjs';
import { sendTransactionalEmailSafely } from './onboardingEmails.mjs';

export { resolveBillingProvider };

function getStripe() {
  const key = String(process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return null;
  return new Stripe(key);
}

/**
 * Stripe subscription lifecycle helpers for safe Stripe -> Whop migration.
 * Never throws; returns structured { ok, reason, message } so blockers are surfaced honestly.
 */
export function createStripeMigrationActions(stripeFactory = getStripe) {
  return {
    async scheduleStripeCancelAtPeriodEnd(subscriptionId) {
      const subId = String(subscriptionId || '').trim();
      if (!subId) return { ok: false, reason: 'missing_subscription_id', message: 'No Stripe subscription ID on file.' };
      const stripe = stripeFactory();
      if (!stripe) {
        return {
          ok: false,
          reason: 'stripe_not_configured',
          message: 'STRIPE_SECRET_KEY is not configured; cannot automatically schedule Stripe cancellation at renewal.',
        };
      }
      try {
        const sub = await stripe.subscriptions.update(subId, { cancel_at_period_end: true });
        const periodEndSec = sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end ?? null;
        return {
          ok: true,
          cancelAtPeriodEnd: Boolean(sub?.cancel_at_period_end),
          currentPeriodEndIso: periodEndSec ? new Date(Number(periodEndSec) * 1000).toISOString() : null,
        };
      } catch (err) {
        return {
          ok: false,
          reason: err?.code || 'stripe_error',
          message: err?.message || 'Stripe could not schedule cancellation at period end.',
        };
      }
    },

    async revertStripeCancelAtPeriodEnd(subscriptionId) {
      const subId = String(subscriptionId || '').trim();
      if (!subId) return { ok: false, reason: 'missing_subscription_id', message: 'No Stripe subscription ID on file.' };
      const stripe = stripeFactory();
      if (!stripe) {
        return {
          ok: false,
          reason: 'stripe_not_configured',
          message: 'STRIPE_SECRET_KEY is not configured; cannot automatically resume Stripe subscription.',
        };
      }
      try {
        const sub = await stripe.subscriptions.update(subId, { cancel_at_period_end: false });
        return { ok: true, cancelAtPeriodEnd: Boolean(sub?.cancel_at_period_end) };
      } catch (err) {
        return {
          ok: false,
          reason: err?.code || 'stripe_error',
          message: err?.message || 'Stripe could not revert scheduled cancellation.',
        };
      }
    },

    async cancelStripeSubscriptionNow(subscriptionId) {
      const subId = String(subscriptionId || '').trim();
      if (!subId) return { ok: false, reason: 'missing_subscription_id', message: 'No Stripe subscription ID on file.' };
      const stripe = stripeFactory();
      if (!stripe) {
        return {
          ok: false,
          reason: 'stripe_not_configured',
          message: 'STRIPE_SECRET_KEY is not configured; please cancel the old Stripe subscription manually to prevent double-charging.',
        };
      }
      try {
        const sub = await stripe.subscriptions.cancel(subId, { prorate: true, invoice_now: false });
        return { ok: true, canceled: true, status: sub?.status || 'canceled' };
      } catch (err) {
        if (err?.code === 'resource_missing' || /already.*cancel/i.test(String(err?.message || ''))) {
          return { ok: true, alreadyCanceled: true };
        }
        return {
          ok: false,
          reason: err?.code || 'stripe_error',
          message: err?.message || 'Stripe cancellation failed; cancel manually in Stripe to avoid double-charging.',
        };
      }
    },
  };
}

function getAppBaseUrl() { return getAppUrl(); }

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
    priceMonthly: 49.99,
    monthlyCredits: 300,
    estimatedCallMinutes: 60,
    badge: 'New Agents',
    whopUrlEnv: 'WHOP_PLAN_STARTER_URL',
    whopPlanIdEnv: 'WHOP_PLAN_STARTER_ID',
    features: [
      'Full iAgent CRM, Walkthrough & Rx Engine',
      'Gmail + Calendar integration',
      'AI Outreach available with Growth ($99/month)',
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
      'Full Live Coach, including voice',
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
    priceMonthly: 299.99,
    monthlyCredits: 4500,
    estimatedCallMinutes: 900,
    badge: 'Teams & Leaders',
    whopUrlEnv: 'WHOP_PLAN_AGENCY_URL',
    whopPlanIdEnv: 'WHOP_PLAN_AGENCY_ID',
    features: [
      'Everything in Growth',
      '4,500 AI Outreach credits / 30 days',
      '~900 AI call mins across your agency flow',
      'Business & downline views require leadership permission',
      'No bundled seats or shared credit pool',
    ],
  },
];

export const CREDIT_PACKS = [
  { id: 'pack_50', name: '50 Credits', credits: 50, price: 5 },
  { id: 'pack_100', name: '100 Credits', credits: 100, price: 10 },
  { id: 'pack_250', name: '250 Credits', credits: 250, price: 19, whopUrlEnv: 'WHOP_PACK_250_URL', whopPlanIdEnv: 'WHOP_PACK_250_ID' },
  { id: 'pack_1000', name: '1,000 Credits', credits: 1000, price: 59, whopUrlEnv: 'WHOP_PACK_1000_URL', whopPlanIdEnv: 'WHOP_PACK_1000_ID' },
  { id: 'pack_3000', name: '3,000 Credits', credits: 3000, price: 149, whopUrlEnv: 'WHOP_PACK_3000_URL', whopPlanIdEnv: 'WHOP_PACK_3000_ID' },
];

export const FREE_PLAN = Object.freeze({
  id: 'free',
  name: 'Free',
  priceMonthly: 0,
  monthlyCredits: 0,
  estimatedCallMinutes: 0,
  badge: 'Start here',
  features: [
    'Agency chat, tasks, profile and personal affiliate link',
    `CRM and Kanban for up to ${FREE_CRM_CONTACT_LIMIT} contacts`,
  ],
  limits: { crmContacts: FREE_CRM_CONTACT_LIMIT, kanbanContacts: FREE_CRM_CONTACT_LIMIT },
});

export function getPlanById(planId) {
  if (planId === 'free') return FREE_PLAN;
  return BILLING_PLANS.find((p) => p.id === planId) || BILLING_PLANS[0];
}

export function publicPlans({ includeWhopUrls = false, whopAffiliateUsername = '' } = {}) {
  const freePlan = {
    ...FREE_PLAN,
    checkoutUrl: '',
  };
  return [freePlan, ...BILLING_PLANS.map((p) => {
    const rawWhopUrl = String(process.env[p.whopUrlEnv] || '').trim();
    const attributedWhopUrl =
      rawWhopUrl && whopAffiliateUsername
        ? appendWhopAffiliateParam(rawWhopUrl, whopAffiliateUsername) || rawWhopUrl
        : rawWhopUrl;
    return {
      id: p.id,
      name: p.name,
      priceMonthly: p.priceMonthly,
      monthlyCredits: p.monthlyCredits,
      estimatedCallMinutes: p.estimatedCallMinutes,
      badge: p.badge,
      features: p.features,
      checkoutUrl: includeWhopUrls ? attributedWhopUrl : '',
    };
  })];
}

export function publicPacks() {
  // Credit top-ups are ALWAYS Stripe for everyone — never expose Whop URLs on credit packs.
  return CREDIT_PACKS.map((p) => ({
    id: p.id,
    name: p.name,
    credits: p.credits,
    price: p.price,
    provider: 'stripe',
    checkoutUrl: '',
  }));
}

export function activeTierOverride(row, now = Date.now()) {
  return BILLING_PLANS.some(p => p.id === row?.tier_override) &&
    (!row.tier_override_expires_at || new Date(row.tier_override_expires_at).getTime() > now)
    ? row.tier_override : null;
}

function normalizeOverrideSnapshot(val) {
  if (!val || typeof val !== 'object') {
    return { tier: null, reason: '', expiresAt: null };
  }
  const tier = val.tier ?? val.tier_override ?? null;
  const reason = val.reason ?? val.tier_override_reason ?? '';
  const expiresAt = val.expiresAt ?? val.tier_override_expires_at ?? null;
  return {
    tier: tier ? String(tier) : null,
    reason: String(reason || ''),
    expiresAt: expiresAt ? String(expiresAt) : null,
  };
}

export function formatTierOverrideAuditRow(a) {
  return {
    id: a.id,
    userId: a.user_id,
    actorId: a.actor_id,
    actor_id: a.actor_id,
    actorName: a.actor_name || '',
    actorEmail: a.actor_email || '',
    createdAt: a.created_at,
    created_at: a.created_at,
    before: normalizeOverrideSnapshot(a.before_value),
    after: normalizeOverrideSnapshot(a.after_value),
    before_value: a.before_value,
    after_value: a.after_value,
  };
}

export function formatAdminCustomerRow(r, now = Date.now()) {
  const isOwner =
    String(r.email || '').toLowerCase() === 'julylan.johnson@gmail.com';
  const hasBillingRow = r.plan_id !== null && r.plan_id !== undefined;
  const isPaid = Boolean(
    hasBillingRow &&
      r.status === 'active' &&
      (String(r.stripe_subscription_id || '').trim().length > 0 ||
        String(r.whop_membership_id || '').trim().length > 0)
  );
  const override = activeTierOverride(r, now);
  const overridePlan = override ? getPlanById(override) : null;
  const rawOverride = r.tier_override ? String(r.tier_override) : null;
  const tierOverrideExpired = Boolean(rawOverride) && !override;

  if (!hasBillingRow) {
    return {
      userId: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      agencyName: r.agency_name,
      planId: isOwner ? 'owner' : 'free',
      planName: isOwner ? 'Owner' : 'Free',
      paidPlanId: isOwner ? 'owner' : 'free',
      paidPlanName: isOwner ? 'Owner' : 'Free',
      effectivePlanId: override || (isOwner ? 'owner' : 'free'),
      effectivePlanName: isOwner ? 'Owner' : overridePlan ? overridePlan.name : 'Free',
      monthlyPrice: 0,
      status: isOwner ? 'owner' : 'unpaid',
      isPaid: false,
      tierOverride: override,
      tierOverrideRaw: rawOverride,
      tierOverrideExpired,
      tierOverrideReason: r.tier_override_reason || '',
      tierOverrideExpiresAt: r.tier_override_expires_at || null,
      monthlyCredits: 0,
      baseMonthlyCredits: 0,
      creditsUsed: 0,
      addonCredits: 0,
      remaining: isOwner ? 999999 : 0,
      cycleEndsAt: null,
    };
  }

  const plan = getPlanById(r.plan_id || 'starter');
  const baseMonthlyCredits = Number(r.monthly_credits ?? 0);
  const monthlyCredits = r.status === 'active' ? baseMonthlyCredits : 0;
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
    paidPlanId: plan.id,
    paidPlanName: isOwner ? 'Owner' : isPaid ? plan.name : 'Free',
    effectivePlanId: override || plan.id,
    effectivePlanName: isOwner ? 'Owner' : overridePlan ? overridePlan.name : isPaid ? plan.name : 'Free',
    monthlyPrice: isPaid ? Number(plan.priceMonthly || 0) : 0,
    status: isOwner ? 'owner' : isPaid ? 'active' : 'unpaid',
    isPaid,
    tierOverride: override,
    tierOverrideRaw: rawOverride,
    tierOverrideExpired,
    tierOverrideReason: r.tier_override_reason || '',
    tierOverrideExpiresAt: r.tier_override_expires_at || null,
    monthlyCredits,
    baseMonthlyCredits,
    creditsUsed,
    addonCredits,
    remaining: isOwner ? 999999 : Math.max(0, monthlyCredits - creditsUsed) + addonCredits,
    cycleEndsAt: r.cycle_ends_at,
  };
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
    ALTER TABLE user_billing ADD COLUMN IF NOT EXISTS stripe_cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE;

    -- Durable webhook event deduplication & reconciliation log
    CREATE TABLE IF NOT EXISTS billing_webhook_events (
      provider TEXT NOT NULL,
      event_id TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'processing',
      user_id TEXT,
      summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      error_message TEXT NOT NULL DEFAULT '',
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ,
      PRIMARY KEY (provider, event_id)
    );
    ALTER TABLE user_billing ADD COLUMN IF NOT EXISTS tier_override TEXT;
    ALTER TABLE user_billing ADD COLUMN IF NOT EXISTS tier_override_expires_at TIMESTAMPTZ;
    ALTER TABLE user_billing ADD COLUMN IF NOT EXISTS tier_override_reason TEXT NOT NULL DEFAULT '';
    CREATE TABLE IF NOT EXISTS tier_override_audit (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, actor_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), before_value JSONB, after_value JSONB
    );
    ALTER TABLE billing_usage_events ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_usage_idempotency
      ON billing_usage_events(idempotency_key)
      WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_wh_events_status ON billing_webhook_events(status, received_at DESC);
  `);
}

/**
 * Verifies Whop Standard Webhooks HMAC-SHA256 signature.
 * Whop sends:
 *  - webhook-id: msg_...
 *  - webhook-timestamp: unix seconds
 *  - webhook-signature: v1,<base64> (may contain space-delimited multiple signatures)
 * Whop secrets start with `ws_` and are used as raw UTF-8 string bytes (NOT base64-decoded).
 * Standard Webhooks `whsec_` secrets are base64-decoded after the prefix.
 */
export function verifyWhopWebhookSignature(rawBody, headers = {}, secret = '', nowSec = Math.floor(Date.now() / 1000)) {
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret) return { ok: false, reason: 'missing_secret' };

  const getHeader = (name) => {
    const val = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(val) ? String(val[0] || '') : String(val || '');
  };

  const webhookId = getHeader('webhook-id').trim();
  const webhookTimestamp = getHeader('webhook-timestamp').trim();
  const webhookSignature = getHeader('webhook-signature').trim();
  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    return { ok: false, reason: 'missing_headers' };
  }

  const ts = Number(webhookTimestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) {
    return { ok: false, reason: 'timestamp_out_of_range' };
  }

  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
  const signedPayload = `${webhookId}.${webhookTimestamp}.${bodyStr}`;
  const key = cleanSecret.startsWith('whsec_')
    ? Buffer.from(cleanSecret.slice('whsec_'.length), 'base64')
    : Buffer.from(cleanSecret, 'utf8');

  const expectedB64 = crypto.createHmac('sha256', key).update(signedPayload).digest('base64');
  const expectedBuf = Buffer.from(expectedB64, 'utf8');

  const candidates = webhookSignature.split(/\s+/).filter(Boolean);
  for (const cand of candidates) {
    const [version, sigVal] = cand.includes(',') ? cand.split(',', 2) : ['v1', cand];
    if (version !== 'v1' || !sigVal) continue;
    const actualBuf = Buffer.from(sigVal.trim(), 'utf8');
    if (actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return { ok: true, webhookId, timestamp: ts };
    }
  }
  return { ok: false, reason: 'signature_mismatch' };
}

/**
 * Atomically claims a webhook event ID for durable deduplication.
 * Returns { claimed: true } if this worker should process it, or { claimed: false, existingStatus }.
 */
export async function claimWebhookEvent(pool, { provider, eventId, eventType = '' }) {
  if (!pool || !provider || !eventId) return { claimed: true };
  const res = await pool.query(
    `
    INSERT INTO billing_webhook_events (provider, event_id, event_type, status)
    VALUES ($1, $2, $3, 'processing')
    ON CONFLICT (provider, event_id) DO NOTHING
    RETURNING event_id
    `,
    [String(provider), String(eventId), String(eventType)]
  );
  if (res.rowCount > 0) return { claimed: true };

  // Allow safe retry ONLY if a previous attempt explicitly failed
  const existing = await pool.query(
    `SELECT status FROM billing_webhook_events WHERE provider = $1 AND event_id = $2 LIMIT 1`,
    [String(provider), String(eventId)]
  );
  const st = existing.rows[0]?.status || 'processed';
  if (st === 'failed') {
    const retry = await pool.query(
      `UPDATE billing_webhook_events SET status = 'processing', error_message = ''
       WHERE provider = $1 AND event_id = $2 AND status = 'failed'
       RETURNING event_id`,
      [String(provider), String(eventId)]
    );
    if (retry.rowCount > 0) return { claimed: true, retried: true };
  }
  return { claimed: false, existingStatus: st };
}

export async function finishWebhookEvent(pool, { provider, eventId, status = 'processed', userId = null, summary = {}, errorMessage = '' }) {
  if (!pool || !provider || !eventId) return;
  await pool.query(
    `
    UPDATE billing_webhook_events
    SET status = $1,
        user_id = COALESCE($2, user_id),
        summary = $3::jsonb,
        error_message = $4,
        processed_at = NOW()
    WHERE provider = $5 AND event_id = $6
    `,
    [String(status), userId || null, JSON.stringify(summary || {}), String(errorMessage || '').slice(0, 500), String(provider), String(eventId)]
  );
}

function isOwnerUser(user) {
  return (
    String(user?.email || '').toLowerCase() === 'julylan.johnson@gmail.com'
  );
}

export async function ensureBillingRow(pool, user) {
  const isOwner = isOwnerUser(user);
  const defaultPlan = isOwner ? getPlanById('agency') : FREE_PLAN;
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
  if (row && new Date(row.cycle_ends_at).getTime() <= Date.now() && (row.status === 'active' || activeTierOverride(row))) {
    q = await pool.query(
      `
      UPDATE user_billing
      SET credits_used = 0,
          cycle_started_at = NOW(),
          cycle_ends_at = NOW() + INTERVAL '${CYCLE_DAYS} days',
          updated_at = NOW()
      WHERE user_id = $1 AND cycle_ends_at <= NOW()
      RETURNING *
      `,
      [user.id]
    );
    row = q.rows[0] || (await pool.query('SELECT * FROM user_billing WHERE user_id = $1', [user.id])).rows[0];
  }
  return row;
}

export async function userHasProAccess(pool, user) {
  if (isOwnerUser(user)) return true;
  if (!pool || !user?.id) return false;
  try {
    const q = await pool.query(
      `SELECT * FROM user_billing WHERE user_id = $1 LIMIT 1`,
      [user.id]
    );
    const r = q.rows[0];
    if (!r) return false;
    const tier = activeTierOverride(r) || r.plan_id;
    if (!['growth', 'pro', 'agency'].includes(tier)) return false;
    if (activeTierOverride(r)) return true;
    return (
      r.status === 'active' &&
      (String(r.stripe_subscription_id || '').trim().length > 0 ||
        String(r.whop_membership_id || '').trim().length > 0)
    );
  } catch {
    return false;
  }
}

const PAID_TIER_RANK = Object.freeze({ starter: 1, growth: 2, pro: 3, agency: 4 });

export async function userHasStarterAccess(pool, user) {
  if (isOwnerUser(user)) return true;
  if (!pool || !user?.id) return false;
  try {
    const row = (await pool.query('SELECT * FROM user_billing WHERE user_id = $1 LIMIT 1', [user.id])).rows[0];
    if (!row) return false;
    const override = activeTierOverride(row);
    if (override) return (PAID_TIER_RANK[override] || 0) >= PAID_TIER_RANK.starter;
    return Boolean(
      row.status === 'active' &&
      (String(row.stripe_subscription_id || '').trim() || String(row.whop_membership_id || '').trim()) &&
      (PAID_TIER_RANK[row.plan_id] || 0) >= PAID_TIER_RANK.starter
    );
  } catch {
    return false;
  }
}

export function requireStarterAccess(pool, {
  code = 'starter_upgrade_required',
  error = 'This feature requires Starter ($49.99/month) or higher.',
} = {}) {
  return async (req, res, next) => {
    try {
      if (await userHasStarterAccess(pool, req.user)) return next();
      return res.status(403).json({ code, requiredPlan: 'starter', error });
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Strict paid-subscription check for per-use-cost features (AI Outreach sending/provisioning,
 * HD voice, campaign sending, SMS/email volume beyond trial).
 * Overrides NEVER satisfy this check — only the platform owner or an active paid Stripe/Whop subscription.
 */
export async function userHasPaidSubscription(pool, user) {
  if (isOwnerUser(user)) return true;
  if (!pool || !user?.id) return false;
  try {
    const q = await pool.query(
      `SELECT status, stripe_subscription_id, whop_membership_id FROM user_billing WHERE user_id = $1 LIMIT 1`,
      [user.id]
    );
    const r = q.rows[0];
    if (!r || r.status !== 'active') return false;
    return (
      String(r.stripe_subscription_id || '').trim().length > 0 ||
      String(r.whop_membership_id || '').trim().length > 0
    );
  } catch {
    return false;
  }
}

export function requirePaidSubscription(pool, { code = 'paid_subscription_required', error = 'This feature requires an active paid subscription. Tier overrides unlock features without per-use costs.' } = {}) {
  return async (req, res, next) => {
    try {
      if (await userHasPaidSubscription(pool, req.user)) return next();
      return res.status(403).json({ code, error });
    } catch (err) {
      return next(err);
    }
  };
}

export function formatBilling(row, user, affiliateState = null) {
  const isOwner = isOwnerUser(user);
  const hasActiveStripeSubscription =
    row?.status === 'active' && String(row?.stripe_subscription_id || '').trim().length > 0;
  const hasActiveWhopMembership =
    row?.status === 'active' && String(row?.whop_membership_id || '').trim().length > 0;
  const isPaid = hasActiveStripeSubscription || hasActiveWhopMembership;
  const affiliateOptedIn = Boolean(affiliateState?.optedIn);
  const subscriptionProvider = resolveBillingProvider({ kind: 'subscription', affiliateOptedIn });
  const topUpProvider = resolveBillingProvider({ kind: 'credit_pack', affiliateOptedIn });
  const override = activeTierOverride(row);
  const effectivePlanId = isOwner
    ? (override || row.plan_id)
    : (override || (isPaid ? row.plan_id : 'free'));
  const hasStarterAccess = isOwner || Boolean(override && (PAID_TIER_RANK[override] || 0) >= PAID_TIER_RANK.starter) || (isPaid && (PAID_TIER_RANK[row.plan_id] || 0) >= PAID_TIER_RANK.starter);
  const isFree = !isOwner && !hasStarterAccess;
  const effectiveCredits = row.status === 'active' ? Number(row.monthly_credits) || 0 : 0;
  const monthlyRemaining = Math.max(0, effectiveCredits - row.credits_used);
  const totalRemaining = isOwner ? 999999 : monthlyRemaining + row.addon_credits;
  const plan = getPlanById(effectivePlanId);
  return {
    planId: effectivePlanId,
    paidPlanId: row.plan_id,
    tierOverride: override,
    tierOverrideReason: row.tier_override_reason || '',
    tierOverrideExpiresAt: row.tier_override_expires_at || null,
    planName: plan.name,
    priceMonthly: plan.priceMonthly,
    status: row.status,
    isFree,
    isPaid,
    hasPaidSubscription: isOwner || isPaid,
    hasStarterAccess,
    hasBasicCopilotAccess: hasStarterAccess,
    hasCalendarAccess: hasStarterAccess,
    hasGmailAccess: hasStarterAccess,
    hasCampaignViewAccess: hasStarterAccess,
    hasBrandingAccess: hasStarterAccess,
    hasHierarchyAccess: hasStarterAccess,
    hasHdVoiceAccess: isOwner || isPaid,
    hasPhoneProvisioningAccess: isOwner || isPaid,
    hasCampaignSendAccess: isOwner || isPaid,
    hasProAccess: isOwner || isPaid || Boolean(override),
    hasOutreachAccess: isOwner || ((isPaid || Boolean(override)) && ['growth', 'pro', 'agency'].includes(override || row.plan_id)),
    hasCoachAccess: isOwner || ((isPaid || Boolean(override)) && ['growth', 'pro', 'agency'].includes(override || row.plan_id)),
    limits: isFree ? { crmContacts: FREE_CRM_CONTACT_LIMIT, kanbanContacts: FREE_CRM_CONTACT_LIMIT } : null,
    unlimited: isOwner,
    monthlyCredits: effectiveCredits,
    creditsUsed: row.credits_used,
    monthlyRemaining,
    addonCredits: row.addon_credits,
    totalRemaining,
    cycleStartedAt: row.cycle_started_at,
    cycleEndsAt: row.cycle_ends_at,
    limitReached: !isOwner && ((row.status !== 'active' && !override) || totalRemaining <= 0),
    subscriptionProvider,
    topUpProvider,
    affiliateOptedIn,
    affiliateStatus: affiliateState?.status || 'not_opted_in',
    hasActiveStripeSubscription,
    hasActiveWhopMembership,
    hasSplitSetup: affiliateOptedIn && hasActiveStripeSubscription && !hasActiveWhopMembership,
    stripeCancelAtPeriodEnd: Boolean(row?.stripe_cancel_at_period_end),
    migration: affiliateState?.migration || {
      status: 'none',
      targetPlanId: '',
      requestedAt: null,
      effectiveAt: null,
      stripeSubId: '',
      blocker: '',
    },
    whopPayoutsUrl: getWhopPayoutsUrl(),
  };
}

/**
 * Atomically checks and deducts credits inside a row-locked DB transaction.
 * Prevents concurrent overspending and supports optional idempotencyKey deduplication.
 * Owners bypass limits (still logged for visibility).
 */
export async function consumeCredits(pool, user, { action, amount, meta = {}, idempotencyKey = null, allowPartialShortfall = false }) {
  const credits = Math.max(1, Math.round(Number(amount) || 1));
  const cleanKey = idempotencyKey ? String(idempotencyKey).trim() : null;
  const ownerBypass = isOwnerUser(user);

  const client = pool && typeof pool.connect === 'function' ? await pool.connect() : pool;
  const releaseClient = client !== pool && typeof client?.release === 'function';
  let inTx = false;

  try {
    if (releaseClient) {
      await client.query('BEGIN');
      inTx = true;
    }

    if (cleanKey) {
      const prior = await client.query(
        `SELECT id, credits, source, user_id FROM billing_usage_events WHERE idempotency_key = $1 LIMIT 1`,
        [cleanKey]
      );
      if (prior.rowCount > 0) {
        if (prior.rows[0].user_id && prior.rows[0].user_id !== user.id) throw new Error('Credit idempotency key belongs to another user');
        const currentQ = await client.query('SELECT * FROM user_billing WHERE user_id = $1 FOR UPDATE', [user.id]);
        const currentRow = currentQ.rows[0] || (await ensureBillingRow(client, user));
        if (inTx) await client.query('COMMIT');
        return {
          allowed: true,
          duplicate: true,
          deducted: Number(prior.rows[0].credits) || credits,
          shortfall: 0,
          billing: formatBilling(currentRow, user),
        };
      }
    }

    // Ensure row exists before locking it.
    await ensureBillingRow(client, user);
    const lockedQ = await client.query('SELECT * FROM user_billing WHERE user_id = $1 FOR UPDATE', [user.id]);
    let row = lockedQ.rows[0];

    // Another request may have committed this key while we waited for the row lock.
    if (cleanKey) {
      const prior = await client.query(
        'SELECT id, credits, source, user_id FROM billing_usage_events WHERE idempotency_key = $1 LIMIT 1',
        [cleanKey]
      );
      if (prior.rowCount > 0) {
        if (prior.rows[0].user_id && prior.rows[0].user_id !== user.id) throw new Error('Credit idempotency key belongs to another user');
        if (inTx) await client.query('COMMIT');
        return { allowed: true, duplicate: true, deducted: Number(prior.rows[0].credits) || credits, shortfall: 0, billing: formatBilling(row, user) };
      }
    }

    // Re-check cycle reset under lock so concurrent callers cannot double-reset or lose deductions.
    if (row && new Date(row.cycle_ends_at).getTime() <= Date.now() && (row.status === 'active' || activeTierOverride(row))) {
      const resetQ = await client.query(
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
      row = resetQ.rows[0] || row;
    }

    if (ownerBypass) {
      await client.query(
        `INSERT INTO billing_usage_events (id, user_id, action, credits, source, meta, idempotency_key)
         VALUES ($1,$2,$3,$4,'owner_unlimited',$5::jsonb,$6)`,
        [makeId('use'), user.id, action, credits, JSON.stringify(meta), cleanKey]
      );
      if (inTx) await client.query('COMMIT');
      return { allowed: true, deducted: credits, shortfall: 0, billing: formatBilling(row, user) };
    }

    if (row.status !== 'active' && !activeTierOverride(row)) {
      if (inTx) await client.query('ROLLBACK');
      return {
        allowed: false,
        error: 'Your subscription is inactive. Renew or upgrade on Whop to continue using AI Outreach.',
        billing: formatBilling(row, user),
      };
    }

    const effectiveCredits = row.status === 'active' ? Number(row.monthly_credits) || 0 : 0;
    const creditsUsed = Number(row.credits_used) || 0;
    const addonCredits = Number(row.addon_credits) || 0;
    const monthlyRemaining = Math.max(0, effectiveCredits - creditsUsed);
    const totalRemaining = monthlyRemaining + addonCredits;

    if (totalRemaining < credits && !allowPartialShortfall) {
      if (inTx) await client.query('ROLLBACK');
      return {
        allowed: false,
        error: `Credit limit reached (${totalRemaining} left, ${credits} needed). Wait for your 30-day cycle reset, upgrade your plan, or add a credit pack.`,
        billing: formatBilling(row, user),
      };
    }

    const toDeduct = allowPartialShortfall ? Math.min(totalRemaining, credits) : credits;
    const shortfall = Math.max(0, credits - toDeduct);
    const fromMonthly = Math.min(monthlyRemaining, toDeduct);
    const fromAddon = toDeduct - fromMonthly;

    const updated = await client.query(
      `
      UPDATE user_billing
      SET credits_used = credits_used + $1,
          addon_credits = addon_credits - $2,
          updated_at = NOW()
      WHERE user_id = $3
        AND addon_credits >= $2
        AND ($1 = 0 OR credits_used + $1 <= $4)
      RETURNING *
      `,
      [fromMonthly, fromAddon, user.id, effectiveCredits]
    );
    if (updated.rowCount === 0) {
      if (inTx) await client.query('ROLLBACK');
      return {
        allowed: false,
        error: 'Concurrent credit update prevented overspend. Please retry.',
        billing: formatBilling(row, user),
      };
    }

    const source = fromAddon > 0 ? (fromMonthly > 0 ? 'mixed' : 'addon') : 'monthly';
    await client.query(
      `INSERT INTO billing_usage_events (id, user_id, action, credits, source, meta, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
      [
        makeId('use'),
        user.id,
        action,
        toDeduct,
        source,
        JSON.stringify({ ...meta, ...(shortfall > 0 ? { shortfall, requested: credits } : {}) }),
        cleanKey,
      ]
    );

    if (inTx) await client.query('COMMIT');
    return {
      allowed: true,
      deducted: toDeduct,
      fromMonthly,
      fromAddon,
      shortfall,
      billing: formatBilling(updated.rows[0], user),
    };
  } catch (err) {
    if (inTx) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  } finally {
    if (releaseClient) client.release();
  }
}

/**
 * Atomically and idempotently refunds previously reserved credits.
 * Credits return to monthly allowance first (reducing credits_used down to 0) and any remainder to addon_credits.
 */
export async function refundCredits(pool, user, { action = 'credit_refund', amount, meta = {}, idempotencyKey = null, preferMonthly = null, preferAddon = null }) {
  const credits = Math.max(0, Math.round(Number(amount) || 0));
  if (credits <= 0) {
    const row = await ensureBillingRow(pool, user);
    return { refunded: 0, duplicate: false, billing: formatBilling(row, user) };
  }
  const cleanKey = idempotencyKey ? String(idempotencyKey).trim() : null;
  const ownerBypass = isOwnerUser(user);

  const client = pool && typeof pool.connect === 'function' ? await pool.connect() : pool;
  const releaseClient = client !== pool && typeof client?.release === 'function';
  let inTx = false;

  try {
    if (releaseClient) {
      await client.query('BEGIN');
      inTx = true;
    }

    if (cleanKey) {
      const prior = await client.query(
        `SELECT id, credits, user_id FROM billing_usage_events WHERE idempotency_key = $1 LIMIT 1`,
        [cleanKey]
      );
      if (prior.rowCount > 0) {
        if (prior.rows[0].user_id && prior.rows[0].user_id !== user.id) throw new Error('Credit idempotency key belongs to another user');
        const currentQ = await client.query('SELECT * FROM user_billing WHERE user_id = $1 FOR UPDATE', [user.id]);
        const currentRow = currentQ.rows[0] || (await ensureBillingRow(client, user));
        if (inTx) await client.query('COMMIT');
        return { refunded: 0, duplicate: true, billing: formatBilling(currentRow, user) };
      }
    }

    await ensureBillingRow(client, user);
    const lockedQ = await client.query('SELECT * FROM user_billing WHERE user_id = $1 FOR UPDATE', [user.id]);
    const row = lockedQ.rows[0];
    if (cleanKey) {
      const prior = await client.query('SELECT id, credits, user_id FROM billing_usage_events WHERE idempotency_key = $1 LIMIT 1', [cleanKey]);
      if (prior.rowCount > 0) {
        if (prior.rows[0].user_id && prior.rows[0].user_id !== user.id) throw new Error('Credit idempotency key belongs to another user');
        if (inTx) await client.query('COMMIT');
        return { refunded: 0, duplicate: true, billing: formatBilling(row, user) };
      }
    }

    if (ownerBypass) {
      await client.query(
        `INSERT INTO billing_usage_events (id, user_id, action, credits, source, meta, idempotency_key)
         VALUES ($1,$2,$3,$4,'owner_refund',$5::jsonb,$6)`,
        [makeId('use'), user.id, action, -credits, JSON.stringify(meta), cleanKey]
      );
      if (inTx) await client.query('COMMIT');
      return { refunded: credits, duplicate: false, billing: formatBilling(row, user) };
    }

    const used = Math.max(0, Number(row.credits_used) || 0);
    let toAddon = 0;
    let toMonthly = 0;
    if (preferAddon !== null && preferMonthly !== null) {
      const reqAddon = Math.max(0, Math.min(credits, Math.round(Number(preferAddon) || 0)));
      const reqMonthly = Math.max(0, Math.min(credits - reqAddon, Math.round(Number(preferMonthly) || 0)));
      toMonthly = Math.min(used, reqMonthly);
      toAddon = reqAddon + (reqMonthly - toMonthly);
    } else {
      toMonthly = Math.min(used, credits);
      toAddon = credits - toMonthly;
    }

    const updated = await client.query(
      `
      UPDATE user_billing
      SET credits_used = GREATEST(0, credits_used - $1),
          addon_credits = addon_credits + $2,
          updated_at = NOW()
      WHERE user_id = $3
      RETURNING *
      `,
      [toMonthly, toAddon, user.id]
    );

    const source = toAddon > 0 ? (toMonthly > 0 ? 'refund_mixed' : 'refund_addon') : 'refund_monthly';
    await client.query(
      `INSERT INTO billing_usage_events (id, user_id, action, credits, source, meta, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
      [makeId('use'), user.id, action, -credits, source, JSON.stringify(meta), cleanKey]
    );

    if (inTx) await client.query('COMMIT');
    return { refunded: credits, toMonthly, toAddon, duplicate: false, billing: formatBilling(updated.rows[0], user) };
  } catch (err) {
    if (inTx) await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    if (releaseClient) client.release();
  }
}

export function mountBilling(app, pool, requireDb, requireAuth) {
  const overrideAdmin = (req, res, next) => {
    if (!isOwnerUser(req.user) && !req.user?.isAdmin) return res.status(403).json({ error: 'Admin access required.' });
    next();
  };
  app.get('/api/billing/admin/tier-override/:id', requireDb, requireAuth, overrideAdmin, async (req, res) => {
    try {
      const userRes = await pool.query('SELECT id, name, email, role FROM users WHERE id = $1 LIMIT 1', [req.params.id]);
      const targetUser = userRes.rows[0] || { id: req.params.id };
      const row = await ensureBillingRow(pool, targetUser);
      const audit = await pool.query(
        `SELECT a.*, u.name AS actor_name, u.email AS actor_email
         FROM tier_override_audit a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.user_id = $1
         ORDER BY a.created_at DESC
         LIMIT 50`,
        [req.params.id]
      );
      res.json({
        billing: formatBilling(row, targetUser),
        audit: audit.rows.map(formatTierOverrideAuditRow),
      });
    } catch { res.status(500).json({ error: 'Could not load override.' }); }
  });
  app.put('/api/billing/admin/tier-override/:id', requireDb, requireAuth, overrideAdmin, async (req, res) => {
    const tier = req.body?.tier ? String(req.body.tier).trim() : null;
    const expiry = req.body?.expiresAt ? String(req.body.expiresAt).trim() : null;
    if ((tier && !BILLING_PLANS.some(p => p.id === tier)) || (expiry && (!Number.isFinite(Date.parse(expiry)) || Date.parse(expiry) <= Date.now()))) {
      return res.status(400).json({ error: 'Choose a valid tier and future expiry.' });
    }
    const cleanReason = tier ? String(req.body?.reason || '').trim().slice(0, 2000) : '';
    const cleanExpiry = tier && expiry ? new Date(Date.parse(expiry)).toISOString() : null;
    let client;
    try {
      const userRes = await pool.query('SELECT id, name, email, role FROM users WHERE id = $1 LIMIT 1', [req.params.id]);
      const targetUser = userRes.rows[0] || { id: req.params.id };
      await ensureBillingRow(pool, targetUser);
      client = await pool.connect();
      await client.query('BEGIN');
      const before = await client.query('SELECT tier_override, tier_override_reason, tier_override_expires_at FROM user_billing WHERE user_id = $1 FOR UPDATE', [req.params.id]);
      const after = await client.query(
        'UPDATE user_billing SET tier_override=$1, tier_override_reason=$2, tier_override_expires_at=$3, updated_at=NOW() WHERE user_id=$4 RETURNING *',
        [tier, cleanReason, cleanExpiry, req.params.id]
      );
      const beforeSnap = normalizeOverrideSnapshot(before.rows[0]);
      const afterSnap = { tier, reason: cleanReason, expiresAt: cleanExpiry };
      const auditRes = await client.query(
        `INSERT INTO tier_override_audit (id,user_id,actor_id,before_value,after_value)
         VALUES ($1,$2,$3,$4::jsonb,$5::jsonb)
         RETURNING *`,
        [makeId('tier'), req.params.id, req.user.id, JSON.stringify(beforeSnap), JSON.stringify(afterSnap)]
      );
      await client.query('COMMIT');
      const auditEntry = formatTierOverrideAuditRow({
        ...auditRes.rows[0],
        actor_name: req.user?.name || '',
        actor_email: req.user?.email || '',
      });
      res.json({ billing: formatBilling(after.rows[0], targetUser), auditEntry });
    } catch { if (client) await client.query('ROLLBACK'); res.status(500).json({ error: 'Could not save override.' }); }
    finally { client?.release(); }
  });

  app.get('/api/billing/plans', (_req, res) => {
    return res.json({
      plans: publicPlans({ includeWhopUrls: false }),
      packs: publicPacks(),
      creditCosts: CREDIT_COSTS,
      defaultSubscriptionProvider: 'stripe',
      topUpProvider: 'stripe',
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    });
  });

  // Stripe Checkout:
  // - Credit top-ups (packId) ALWAYS use Stripe for everyone (including opted-in affiliates).
  // - Subscriptions (planId) use Stripe ONLY for non-affiliate accounts; opted-in affiliates MUST use Whop.
  app.post('/api/billing/stripe/checkout', requireDb, requireAuth, async (req, res) => {
    try {
      const planId = req.body?.planId ? String(req.body.planId).trim() : '';
      const packId = req.body?.packId ? String(req.body.packId).trim() : '';
      if (!planId && !packId) {
        return res.status(400).json({ error: 'planId or packId is required.' });
      }

      if (!packId && planId === 'free') {
        return res.status(400).json({ error: 'The Free tier does not require checkout.' });
      }
      // Server-side routing enforcement BEFORE calling Stripe
      if (!packId && planId) {
        const affState = await getAffiliateRoutingState(pool, req.user.id);
        const provider = resolveBillingProvider({ kind: 'subscription', affiliateOptedIn: affState.optedIn });
        if (provider === 'whop') {
          return res.status(409).json({
            error: 'Affiliate accounts must run subscriptions through Whop, not Stripe. Credit top-ups stay Stripe.',
            code: 'affiliate_requires_whop',
            subscriptionProvider: 'whop',
            topUpProvider: 'stripe',
          });
        }
      }

      const stripe = getStripe();
      if (!stripe) {
        return res.status(400).json({ error: 'Checkout is temporarily unavailable. Please contact your administrator.' });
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
          client_reference_id: req.user.id,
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
        client_reference_id: req.user.id,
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

  // Whop Checkout: ONLY for opted-in affiliate subscriptions. Rejects credit packs and non-affiliates.
  app.post('/api/billing/whop/checkout', requireDb, requireAuth, async (req, res) => {
    try {
      const planId = req.body?.planId ? String(req.body.planId).trim() : '';
      const packId = req.body?.packId ? String(req.body.packId).trim() : '';
      if (packId) {
        return res.status(400).json({
          error: 'Credit top-ups always use Stripe checkout for everyone.',
          code: 'topups_stripe_only',
          topUpProvider: 'stripe',
        });
      }
      if (planId === 'free') {
        return res.status(400).json({ error: 'The Free tier does not require checkout.' });
      }
      if (!planId) {
        return res.status(400).json({ error: 'planId is required.' });
      }
      const affState = await getAffiliateRoutingState(pool, req.user.id);
      const provider = resolveBillingProvider({ kind: 'subscription', affiliateOptedIn: affState.optedIn });
      if (provider !== 'whop') {
        return res.status(409).json({
          error: 'Standard subscriptions use Stripe checkout. Activate affiliate status first to subscribe through Whop.',
          code: 'stripe_default',
          subscriptionProvider: 'stripe',
        });
      }
      const plan = BILLING_PLANS.find((p) => p.id === planId);
      if (!plan) return res.status(404).json({ error: 'Plan not found.' });
      const baseWhopUrl = String(process.env[plan.whopUrlEnv] || '').trim();
      if (!baseWhopUrl) {
        return res.status(503).json({
          error: `Whop checkout is not configured yet for the ${plan.name} plan. Set ${plan.whopUrlEnv}.`,
          missing: [plan.whopUrlEnv],
          subscriptionProvider: 'whop',
        });
      }
      const refAff = await getReferringAffiliateForUser(pool, req.user.id);
      const attributedUrl =
        refAff?.whopUsername
          ? appendWhopAffiliateParam(baseWhopUrl, refAff.whopUsername) || baseWhopUrl
          : baseWhopUrl;
      return res.json({
        url: attributedUrl,
        provider: 'whop',
        planId: plan.id,
        attributedReferralCode: refAff?.referralCode || '',
        attributedWhopUsername: refAff?.whopUsername || '',
      });
    } catch (err) {
      console.error('[billing/whop/checkout]', err);
      return res.status(500).json({ error: err?.message || 'Could not start Whop checkout.' });
    }
  });

  app.get('/api/billing/history', requireDb, requireAuth, async (req, res) => {
    try {
      const row = await ensureBillingRow(pool, req.user);
      const stripe = getStripe();
      if (!stripe || !row.stripe_customer_id) return res.json({ payments: [] });
      const [invoices, charges] = await Promise.all([
        stripe.invoices.list({ customer: row.stripe_customer_id, limit: 100 }),
        stripe.charges.list({ customer: row.stripe_customer_id, limit: 100 }),
      ]);
      res.json({ payments: [
        ...invoices.data.map(i => ({ id: i.id, date: i.created, amount: i.amount_paid / 100, currency: i.currency, status: i.status, description: 'Subscription invoice', url: i.hosted_invoice_url || i.invoice_pdf })),
        ...charges.data.filter(c => !c.invoice).map(c => ({ id: c.id, date: c.created, amount: c.amount / 100, currency: c.currency, status: c.refunded ? 'refunded' : c.status, description: c.description || 'Payment / credit top-up', url: c.receipt_url })),
      ].sort((a,b) => b.date - a.date) });
    } catch { res.status(502).json({ error: 'Payment history is temporarily unavailable.' }); }
  });

  app.get('/api/billing/me', requireDb, requireAuth, async (req, res) => {
    try {
      const [row, affState, refAff, eventsQ] = await Promise.all([
        ensureBillingRow(pool, req.user),
        getAffiliateRoutingState(pool, req.user.id),
        getReferringAffiliateForUser(pool, req.user.id),
        pool.query(
          `SELECT id, action, credits, source, meta, created_at FROM billing_usage_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT 25`,
          [req.user.id]
        ),
      ]);
      return res.json({
        billing: formatBilling(row, req.user, affState),
        plans: publicPlans({
          includeWhopUrls: affState.optedIn,
          whopAffiliateUsername: refAff?.whopUsername || '',
        }),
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
               b.whop_membership_id, b.stripe_customer_id, b.stripe_subscription_id,
               b.tier_override, b.tier_override_expires_at, b.tier_override_reason
        FROM users u
        LEFT JOIN user_billing b ON b.user_id = u.id
        ORDER BY u.created_at DESC
        LIMIT 500
      `);
      return res.json({
        customers: q.rows.map((r) => formatAdminCustomerRow(r)),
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

  // Note: /api/billing/whop/webhook is mounted with express.raw() in server/index.mjs BEFORE express.json()
}

function parseProviderEventTimestamp(val) {
  if (!val) return null;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val > 1e12 ? val : val * 1000).toISOString();
  }
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function buildFallbackWhopEventId(rawBodyStr, action, data) {
  const explicit = String(data?.id || data?.payment_id || data?.membership_id || '').trim();
  const hash = crypto.createHash('sha256').update(rawBodyStr).digest('hex').slice(0, 24);
  return explicit ? `${action || 'evt'}:${explicit}:${hash.slice(0, 12)}` : `whop_sha_${hash}`;
}

/**
 * Safely cancels any lingering Stripe subscription when a user's Whop subscription activates,
 * preventing double-charging while preserving Whop access and addon_credits.
 * Never falsely marks migration completed if Stripe cannot be canceled.
 */
export async function finalizeStripeToWhopMigration(pool, userId, { whopMembershipId = '', cancelStripeSubscription = null } = {}) {
  if (!pool || !userId) return { ok: false, skipped: 'missing_params' };
  const bq = await pool.query(
    `SELECT stripe_subscription_id, stripe_cancel_at_period_end, addon_credits FROM user_billing WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  const b = bq.rows[0];
  const oldStripeSubId = String(b?.stripe_subscription_id || '').trim();
  if (!oldStripeSubId) {
    return { ok: true, skipped: 'no_stripe_sub' };
  }

  const cancelFn = cancelStripeSubscription || createStripeMigrationActions().cancelStripeSubscriptionNow;
  const cancelRes = await cancelFn(oldStripeSubId);
  if (cancelRes?.ok) {
    await pool.query(
      `UPDATE user_billing
       SET stripe_subscription_id = '',
           stripe_cancel_at_period_end = FALSE,
           updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );
    await markStripeToWhopMigrationResult(pool, userId, {
      status: 'completed',
      blocker: '',
      effectiveAt: new Date().toISOString(),
    });
    return { ok: true, canceledStripeSubId: oldStripeSubId, whopMembershipId };
  }

  const blocker = cancelRes?.message || 'Could not cancel old Stripe subscription automatically — cancel manually in Stripe to avoid double-charging.';
  await markStripeToWhopMigrationResult(pool, userId, {
    status: 'manual_cancel_required',
    blocker,
  });
  return { ok: false, manualCancelRequired: true, stripeSubId: oldStripeSubId, blocker };
}

/**
 * Pure core processor for Whop webhook events (exported for unit tests).
 */
export async function processWhopWebhookEvent(pool, payload = {}, { eventId, rawBodyStr = '', cancelStripeSubscription = null } = {}) {
  const action = String(payload?.action || payload?.type || '').toLowerCase();
  const data = payload?.data || payload || {};
  const finalEventId = String(
    eventId || payload?.id || buildFallbackWhopEventId(rawBodyStr || JSON.stringify(payload), action, data)
  ).trim();

  const claim = await claimWebhookEvent(pool, { provider: 'whop', eventId: finalEventId, eventType: action });
  if (!claim.claimed) {
    return { ok: true, duplicate: true, eventId: finalEventId };
  }

  try {
    const email = String(data.email || data.user?.email || data.customer?.email || '').trim().toLowerCase();
    const metaUserId = String(
      data.metadata?.iagent_user_id || data.metadata?.userId || data.metadata?.user_id || data.client_reference_id || ''
    ).trim();
    const planKey = String(data.plan_id || data.plan?.id || data.product_id || data.product?.id || data.plan || '').trim();
    const membershipId = String(data.membership_id || data.membership?.id || data.id || '').trim();
    const paymentId = String(data.payment_id || (action.includes('payment') || action.includes('refund') ? data.id : '') || '').trim();
    const grossCents = (() => {
      if (data.amount_cents !== undefined && data.amount_cents !== null && Number.isFinite(Number(data.amount_cents))) {
        return Math.max(0, Math.round(Number(data.amount_cents)));
      }
      const dollarVal = data.final_amount ?? data.subtotal ?? data.total;
      if (dollarVal !== undefined && dollarVal !== null && Number.isFinite(Number(dollarVal))) {
        return Math.max(0, Math.round(Number(dollarVal) * 100));
      }
      return 0;
    })();

    // Prefer stable internal user ID over email lookup
    let user = null;
    if (metaUserId) {
      const byId = await pool.query(`SELECT id, role, email FROM users WHERE id = $1 LIMIT 1`, [metaUserId]);
      if (byId.rowCount > 0) user = byId.rows[0];
    }
    if (!user && email) {
      const byEmail = await pool.query(`SELECT id, role, email FROM users WHERE LOWER(email) = $1 LIMIT 1`, [email]);
      if (byEmail.rowCount > 0) user = byEmail.rows[0];
    }

    // Refund & dispute reconciliation (even if we can't locate the user, match by paymentId!)
    if (action.includes('refund') || action.includes('dispute') || action.includes('resolution_center')) {
      const isDispute = action.includes('dispute') || action.includes('resolution_center');
      const rec = await reconcileAffiliateRefundOrDispute(pool, {
        provider: 'whop',
        paymentOrInvoiceId: paymentId || membershipId,
        referredUserId: user?.id || '',
        eventId: finalEventId,
        reason: String(data.reason || action),
        isDispute,
      });
      if (user && !isDispute) {
        await pool.query(
          `UPDATE user_billing SET status = 'inactive', whop_membership_id = '', updated_at = NOW() WHERE user_id = $1 AND whop_membership_id = $2`,
          [user.id, membershipId]
        );
      }
      await finishWebhookEvent(pool, {
        provider: 'whop',
        eventId: finalEventId,
        status: isDispute ? 'disputed' : 'refunded',
        userId: user?.id || null,
        summary: { action, paymentId, membershipId, ...rec },
      });
      return { ok: true, reconciled: true, isDispute, ...rec };
    }

    if (!user) {
      await finishWebhookEvent(pool, {
        provider: 'whop',
        eventId: finalEventId,
        status: 'unmatched_user',
        summary: { action, email, metaUserId, planKey, membershipId },
      });
      return { ok: true, skipped: metaUserId || email ? 'user_not_found' : 'no_user_identifier' };
    }

    await ensureBillingRow(pool, user);

    // Check add-on credit pack (excluded from affiliate commissions per policy)
    const matchedPack = CREDIT_PACKS.find(
      (p) => p.id === planKey || (process.env[p.whopPlanIdEnv] && process.env[p.whopPlanIdEnv] === planKey)
    );
    if (matchedPack) {
      await pool.query(
        `UPDATE user_billing SET addon_credits = addon_credits + $1, whop_user_email = $2, updated_at = NOW() WHERE user_id = $3`,
        [matchedPack.credits, email || user.email || '', user.id]
      );
      emitNotificationSafely(pool, {
        userId: user.id,
        category: 'billing',
        eventType: 'billing.credits_added',
        title: `+${matchedPack.credits.toLocaleString('en-US')} AI credits added`,
        body: 'Credit pack added to your balance via Whop.',
        deepLinkTab: 'payments',
        deepLinkEntityType: 'billing',
        deepLinkEntityId: user.id,
        severity: 'success',
        dedupeKey: `ev:bill_whop_pack:${finalEventId}`,
      });
      await finishWebhookEvent(pool, {
        provider: 'whop',
        eventId: finalEventId,
        status: 'processed',
        userId: user.id,
        summary: { action, packId: matchedPack.id, credited: matchedPack.credits },
      });
      return { ok: true, credited: matchedPack.credits };
    }

    if (
      action.includes('invalid') ||
      action.includes('deactivated') ||
      action.includes('cancel') ||
      action.includes('expired') ||
      action.includes('terminate')
    ) {
      await pool.query(
        `UPDATE user_billing SET status = 'inactive', whop_membership_id = '', whop_user_email = COALESCE(NULLIF($1, ''), whop_user_email), updated_at = NOW() WHERE user_id = $2`,
        [email, user.id]
      );
      await pool.query(
        `UPDATE affiliate_referrals SET status = 'churned', updated_at = NOW() WHERE referred_user_id = $1 AND status = 'active_paid'`,
        [user.id]
      );
      await finishWebhookEvent(pool, {
        provider: 'whop',
        eventId: finalEventId,
        status: 'processed',
        userId: user.id,
        summary: { action, status: 'inactive', membershipId },
      });
      emitNotificationSafely(pool, {
        userId: user.id,
        category: 'billing',
        eventType: 'billing.subscription_inactive',
        title: 'Whop subscription ended',
        body: 'Renew in Payments to restore Pro & AI Outreach access.',
        deepLinkTab: 'payments',
        deepLinkEntityType: 'billing',
        deepLinkEntityId: user.id,
        severity: 'warning',
        dedupeKey: `ev:bill_whop_inact:${finalEventId}`,
      });
      return { ok: true, status: 'inactive' };
    }

    // Do NOT silently fall back to Starter for unknown Whop plan IDs
    const matchedPlan = BILLING_PLANS.find(
      (p) => p.id === planKey || (process.env[p.whopPlanIdEnv] && process.env[p.whopPlanIdEnv] === planKey)
    );
    if (!matchedPlan) {
      await finishWebhookEvent(pool, {
        provider: 'whop',
        eventId: finalEventId,
        status: 'unmapped_plan',
        userId: user.id,
        summary: { action, planKey, membershipId },
      });
      return { ok: true, skipped: 'unmapped_plan', planKey };
    }

    const periodEndIso =
      parseProviderEventTimestamp(data.renewal_period_end || data.current_period_end || data.expires_at) ||
      new Date(Date.now() + CYCLE_DAYS * 86400_000).toISOString();

    await pool.query(
      `
      UPDATE user_billing
      SET plan_id = $1,
          monthly_credits = $2,
          status = 'active',
          credits_used = 0,
          cycle_started_at = NOW(),
          cycle_ends_at = $3::timestamptz,
          whop_membership_id = COALESCE(NULLIF($4, ''), whop_membership_id),
          whop_user_email = COALESCE(NULLIF($5, ''), whop_user_email),
          updated_at = NOW()
      WHERE user_id = $6
      `,
      [matchedPlan.id, matchedPlan.monthlyCredits, periodEndIso, membershipId, email, user.id]
    );

    // Safe Stripe -> Whop migration guard: cancel any lingering Stripe sub once Whop activates (no double charge!)
    let migrationResult = null;
    if (membershipId) {
      migrationResult = await finalizeStripeToWhopMigration(pool, user.id, {
        whopMembershipId: membershipId,
        cancelStripeSubscription,
      });
    }

    // Mirror Whop-native affiliate commission for visibility/reconciliation (payout_owner = 'whop' prevents double pay!)
    const grossForCommission = grossCents > 0 ? grossCents : Math.round(matchedPlan.priceMonthly * 100);
    const shouldAccrue =
      grossForCommission > 0 &&
      (action.includes('payment') || action.includes('valid') || action.includes('renew') || action.includes('succeeded') || action === '');
    let commissionResult = null;
    if (shouldAccrue) {
      commissionResult = await recordAffiliateCommissionFromPayment(pool, {
        referredUserId: user.id,
        provider: 'whop',
        sourceEventId: finalEventId,
        invoiceId: paymentId || membershipId,
        planId: matchedPlan.id,
        grossAmountCents: grossForCommission,
        isCreditPack: false,
        billingCustomerId: membershipId,
      });
    }

    await finishWebhookEvent(pool, {
      provider: 'whop',
      eventId: finalEventId,
      status: 'processed',
      userId: user.id,
      summary: {
        action,
        planId: matchedPlan.id,
        membershipId,
        migrationResult,
        commissionResult: commissionResult?.ok ? 'recorded' : commissionResult?.skipped || 'none',
      },
    });
    emitNotificationSafely(pool, {
      userId: user.id,
      category: 'billing',
      eventType: 'billing.subscription_active',
      title: `Whop plan active: ${matchedPlan.name}`,
      body: `${matchedPlan.monthlyCredits.toLocaleString('en-US')} monthly AI credits ready to use.`,
      deepLinkTab: 'payments',
      deepLinkEntityType: 'billing',
      deepLinkEntityId: user.id,
      severity: 'success',
      dedupeKey: `ev:bill_whop_act:${finalEventId}`,
    });
    return { ok: true, plan: matchedPlan.id, migration: migrationResult };
  } catch (err) {
    await finishWebhookEvent(pool, {
      provider: 'whop',
      eventId: finalEventId,
      status: 'failed',
      errorMessage: err?.message || 'Whop webhook failed',
    });
    throw err;
  }
}

// Raw-body Whop webhook handler (mounted BEFORE express.json() in server/index.mjs)
export async function handleWhopWebhook(req, res, pool) {
  if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
  const secret = String(process.env.WHOP_WEBHOOK_SECRET || '').trim();
  const allowUnsigned = process.env.ALLOW_UNSIGNED_WEBHOOKS === 'true';
  if (!secret && !allowUnsigned) {
    return res.status(503).json({
      error: 'Whop webhook secret is not configured. Set WHOP_WEBHOOK_SECRET to enable Whop webhooks.',
    });
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
  let eventId = String(req.headers['webhook-id'] || '').trim();

  if (secret) {
    const check = verifyWhopWebhookSignature(rawBody, req.headers, secret);
    if (!check.ok) {
      return res.status(401).json({ error: `Invalid Whop webhook signature (${check.reason}).` });
    }
    eventId = check.webhookId || eventId;
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8') || '{}');
  } catch {
    return res.status(400).json({ error: 'Invalid JSON payload.' });
  }

  try {
    const result = await processWhopWebhookEvent(pool, payload, {
      eventId,
      rawBodyStr: rawBody.toString('utf8'),
    });
    return res.json(result);
  } catch (err) {
    console.error('[billing/whop/webhook]', err);
    return res.status(500).json({ error: 'Whop webhook failed.' });
  }
}

/**
 * Pure core processor for Stripe webhook events (exported for unit tests).
 * Uses durable deduplication on (provider='stripe', event.id) and reconciles refunds/disputes.
 */
export async function processStripeWebhookEvent(pool, event = {}) {
  const eventId = String(event?.id || '').trim();
  const type = String(event?.type || '').trim();
  const obj = event?.data?.object || {};

  if (eventId) {
    const claim = await claimWebhookEvent(pool, { provider: 'stripe', eventId, eventType: type });
    if (!claim.claimed) {
      return { received: true, duplicate: true, eventId };
    }
  }

  try {
    if (type === 'checkout.session.completed') {
      const meta = obj.metadata || {};
      const userId = String(meta.userId || obj.client_reference_id || '').trim();
      const customerId = String(obj.customer || '').trim();
      const subId = String(obj.subscription || '').trim();
      if (!userId) {
        if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'unmatched_user', summary: { type } });
        return { received: true, skipped: 'no_userId' };
      }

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
        if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'processed', userId, summary: { type, credited: credits, kind: 'credit_pack' } });
        if (credits > 0) {
          emitNotificationSafely(pool, {
            userId,
            category: 'billing',
            eventType: 'billing.credits_added',
            title: `+${credits.toLocaleString('en-US')} AI credits added`,
            body: 'Stripe credit pack top-up applied to your balance.',
            deepLinkTab: 'payments',
            deepLinkEntityType: 'billing',
            deepLinkEntityId: userId,
            severity: 'success',
            dedupeKey: eventId ? `ev:bill_str_pack:${eventId}` : null,
          });
        }
        return { received: true, credited: credits };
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
               whop_membership_id = '',
               updated_at = NOW()
           WHERE user_id = $5`,
          [plan.id, plan.monthlyCredits, customerId, subId, userId]
        );
        if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'processed', userId, summary: { type, planId: plan.id } });
        emitNotificationSafely(pool, {
          userId,
          category: 'billing',
          eventType: 'billing.subscription_active',
          title: `Plan active: ${plan.name}`,
          body: `${plan.monthlyCredits.toLocaleString('en-US')} monthly AI credits ready to use.`,
          deepLinkTab: 'payments',
          deepLinkEntityType: 'billing',
          deepLinkEntityId: userId,
          severity: 'success',
          dedupeKey: eventId ? `ev:bill_str_act:${eventId}` : null,
        });
        const customerEmail = String(obj.customer_details?.email || obj.customer_email || '').trim();
        if (customerEmail) {
          void sendTransactionalEmailSafely('billing', customerEmail, {
            title: `Plan active: ${plan.name}`,
            message: `Your ${plan.name} subscription is now active with ${plan.monthlyCredits.toLocaleString('en-US')} monthly AI credits.`,
          })
            .then((r) => {
              if (!r?.sent && !r?.skipped) {
                console.warn('[billing/email] failed:', { userId, status: r?.status || 0, error: r?.error || '' });
              }
            })
            .catch((err) => console.warn('[billing/email] exception:', err?.message || err));
        }
        return { received: true, plan: plan.id };
      }
    }

    if (type === 'invoice.paid') {
      const subId = String(obj.subscription || '').trim();
      const customerId = String(obj.customer || '').trim();
      const invoiceId = String(obj.id || '').trim();
      const amountPaid = Math.max(0, Math.round(Number(obj.amount_paid) || 0));
      const periodEndIso =
        parseProviderEventTimestamp(obj.lines?.data?.[0]?.period?.end || obj.period_end) ||
        new Date(Date.now() + CYCLE_DAYS * 86400_000).toISOString();

      let matchedUser = null;
      if (subId || customerId) {
        const upd = await pool.query(
          `UPDATE user_billing
           SET status = 'active',
               credits_used = 0,
               cycle_started_at = NOW(),
               cycle_ends_at = $3::timestamptz,
               updated_at = NOW()
           WHERE ((stripe_subscription_id = $1 AND $1 <> '')
              OR (stripe_customer_id = $2 AND $2 <> '' AND COALESCE(whop_membership_id, '') = ''))
           RETURNING user_id, plan_id`,
          [subId, customerId, periodEndIso]
        );
        matchedUser = upd.rows[0] || null;
      }

      if (matchedUser && amountPaid > 0 && subId) {
        await recordAffiliateCommissionFromPayment(pool, {
          referredUserId: matchedUser.user_id,
          provider: 'stripe',
          sourceEventId: eventId || `inv_${invoiceId}`,
          invoiceId: invoiceId || obj.payment_intent || '',
          planId: matchedUser.plan_id || obj.subscription_details?.metadata?.planId || '',
          grossAmountCents: amountPaid,
          isCreditPack: false,
          billingCustomerId: customerId,
          currency: obj.currency || 'usd',
        });
      }

      if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'processed', userId: matchedUser?.user_id || null, summary: { type, invoiceId, amountPaid } });
      if (matchedUser?.user_id && amountPaid > 0) {
        emitNotificationSafely(pool, {
          userId: matchedUser.user_id,
          category: 'billing',
          eventType: 'billing.invoice_paid',
          title: `Subscription renewed ($${(amountPaid / 100).toFixed(2)})`,
          body: 'Monthly AI credits have been reset for your new cycle.',
          deepLinkTab: 'payments',
          deepLinkEntityType: 'billing',
          deepLinkEntityId: matchedUser.user_id,
          severity: 'success',
          dedupeKey: eventId ? `ev:bill_str_inv:${eventId}` : null,
        });
      }
      return { received: true };
    }

    if (type === 'invoice.payment_failed') {
      const subId = String(obj.subscription || '').trim();
      const customerId = String(obj.customer || '').trim();
      if (subId || customerId) {
        // Never deactivate a user who has already migrated to an active Whop membership!
        const failUpd = await pool.query(
          `UPDATE user_billing SET status = 'inactive', updated_at = NOW()
           WHERE ((stripe_subscription_id = $1 AND $1 <> '')
              OR (stripe_customer_id = $2 AND $2 <> ''))
             AND COALESCE(whop_membership_id, '') = ''
           RETURNING user_id`,
          [subId, customerId]
        );
        if (failUpd.rows[0]?.user_id) {
          emitNotificationSafely(pool, {
            userId: failUpd.rows[0].user_id,
            category: 'billing',
            eventType: 'billing.payment_failed',
            title: 'Subscription payment failed',
            body: 'Update your payment method in Payments to avoid interruption.',
            deepLinkTab: 'payments',
            deepLinkEntityType: 'billing',
            deepLinkEntityId: failUpd.rows[0].user_id,
            severity: 'danger',
            dedupeKey: eventId ? `ev:bill_str_fail:${eventId}` : null,
          });
        }
      }
      if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'processed', summary: { type, invoiceId: obj.id } });
      return { received: true, status: 'payment_failed' };
    }

    if (type === 'charge.refunded' || type === 'charge.dispute.created') {
      const isDispute = type === 'charge.dispute.created';
      const customerId = String(obj.customer || '').trim();
      const invoiceId = String(obj.invoice || obj.payment_intent || obj.charge || obj.id || '').trim();
      let userId = '';
      if (customerId) {
        const uq = await pool.query(`SELECT user_id FROM user_billing WHERE stripe_customer_id = $1 LIMIT 1`, [customerId]);
        userId = uq.rows[0]?.user_id || '';
      }
      const rec = await reconcileAffiliateRefundOrDispute(pool, {
        provider: 'stripe',
        paymentOrInvoiceId: invoiceId,
        referredUserId: userId,
        eventId: eventId || `${type}:${invoiceId}`,
        reason: isDispute ? String(obj.reason || 'Chargeback dispute opened') : 'Charge refunded in Stripe',
        isDispute,
      });

      // Full refund disables active subscription billing status (unless user migrated to Whop)
      const fullRefund = !isDispute && Number(obj.amount_refunded || 0) >= Number(obj.amount || 0) && Number(obj.amount || 0) > 0;
      if (fullRefund && customerId) {
        await pool.query(
          `UPDATE user_billing SET status = 'inactive', updated_at = NOW()
           WHERE stripe_customer_id = $1 AND COALESCE(whop_membership_id, '') = ''`,
          [customerId]
        );
      }

      if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: isDispute ? 'disputed' : 'refunded', userId: userId || null, summary: { type, invoiceId, fullRefund, ...rec } });
      return { received: true, reconciled: true, ...rec };
    }

    if (type === 'customer.subscription.deleted' || type === 'customer.subscription.updated') {
      const subId = String(obj.id || '').trim();
      const st = String(obj.status || '').toLowerCase();
      const active = type === 'customer.subscription.updated' && (st === 'active' || st === 'trialing');
      const cancelAtPeriodEnd = type === 'customer.subscription.updated' ? Boolean(obj.cancel_at_period_end) : false;
      if (subId) {
        // Migration safety: if user already migrated to Whop, clear the old Stripe sub without revoking Whop access!
        const checkQ = await pool.query(
          `SELECT user_id, status, whop_membership_id FROM user_billing WHERE stripe_subscription_id = $1 LIMIT 1`,
          [subId]
        );
        const existingRow = checkQ.rows[0];
        const hasActiveWhop = existingRow && existingRow.status === 'active' && String(existingRow.whop_membership_id || '').trim().length > 0;
        if (hasActiveWhop && !active) {
          await pool.query(
            `UPDATE user_billing
             SET stripe_subscription_id = '',
                 stripe_cancel_at_period_end = FALSE,
                 updated_at = NOW()
             WHERE stripe_subscription_id = $1`,
            [subId]
          );
          if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'processed', userId: existingRow.user_id, summary: { type, skipped: 'preserved_whop_subscription' } });
          return { received: true, preservedWhop: true, status: 'active' };
        }

        const upd = await pool.query(
          `UPDATE user_billing
           SET status = $1,
               stripe_cancel_at_period_end = $3,
               stripe_subscription_id = CASE WHEN $4 = 'customer.subscription.deleted' THEN '' ELSE stripe_subscription_id END,
               updated_at = NOW()
           WHERE stripe_subscription_id = $2
           RETURNING user_id`,
          [active ? 'active' : 'inactive', subId, cancelAtPeriodEnd, type]
        );
        if (!active && upd.rows[0]?.user_id) {
          await pool.query(
            `UPDATE affiliate_referrals SET status = 'churned', updated_at = NOW() WHERE referred_user_id = $1 AND status = 'active_paid'`,
            [upd.rows[0].user_id]
          );
        }
      }
      if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'processed', summary: { type, status: active ? 'active' : 'inactive', cancelAtPeriodEnd } });
      return { received: true, status: active ? 'active' : 'inactive', cancelAtPeriodEnd };
    }

    if (eventId) await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'ignored', summary: { type } });
    return { received: true, ignored: type };
  } catch (err) {
    if (eventId) {
      await finishWebhookEvent(pool, { provider: 'stripe', eventId, status: 'failed', errorMessage: err?.message || 'Stripe webhook error' });
    }
    throw err;
  }
}

// Raw-body Stripe webhook handler (mounted BEFORE express.json() in server/index.mjs)
export async function handleStripeWebhook(req, res, pool) {
  const stripe = getStripe();
  if (!stripe) return res.status(400).json({ error: 'Stripe not configured.' });
  const sig = req.headers['stripe-signature'];
  const webhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  const allowUnsigned = process.env.ALLOW_UNSIGNED_WEBHOOKS === 'true';

  if (!webhookSecret && !allowUnsigned) {
    return res.status(503).json({
      error: 'Stripe webhook secret is not configured. Set STRIPE_WEBHOOK_SECRET to enable Stripe webhooks.',
    });
  }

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
    const result = await processStripeWebhookEvent(pool, event);
    return res.json(result);
  } catch (err) {
    console.error('[stripe/webhook] handler error:', err);
    return res.status(500).json({ error: 'Stripe webhook handler failed.' });
  }
}
