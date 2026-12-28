import { getAppUrl } from './appUrl.mjs';
import crypto from 'node:crypto';
import { emitNotificationSafely } from './notifications.mjs';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

export const DEFAULT_COMMISSION_RATE = 20;
export const PREFERRED_COMMISSION_RATE = 25;
export const HOLD_DAYS = 30;
export const MIN_PAYOUT_CENTS = 5000; // $50.00 minimum

export const AFFILIATE_PROGRAM_TERMS = {
  standardRatePct: DEFAULT_COMMISSION_RATE,
  preferredRatePct: PREFERRED_COMMISSION_RATE,
  preferredQualification: '10 active paying referrals and 90 days of acceptable retention (individually approved)',
  duration: 'Recurring while the referred iAgent subscription remains paid and eligible',
  creditPacksEligible: false,
  holdDays: HOLD_DAYS,
  minPayoutUsd: MIN_PAYOUT_CENTS / 100,
  payoutCadence: 'Monthly via Whop (after Whop withdrawal hold period)',
  payoutOwners: 'Affiliates must opt in and run their iAgent subscription through Whop (not Stripe) so attribution and payouts stay in one place. Credit top-ups remain Stripe for everyone. Whop handles all payout details and transfers directly via its processor (bank account, ACH, or crypto where supported) — iAgent collects no payout details.',
  attributionNote: 'Proposed 30-day referral window, locked at first paid subscription. Final Whop cookie window and cross-device rules should be verified in your Whop dashboard before advertising publicly.',
  selfReferralRule: 'Self-referrals are strictly prohibited, including duplicate accounts, matching emails/aliases, phone numbers, or related billing entities. Shared agency IPs trigger manual review rather than automatic rejection.',
  agencyOverridesNote: 'No multilevel downline overrides at launch. Rewards apply strictly to paid iAgent software subscriptions—never to insurance premiums, policy sales, or recruiting.',
  taxAndDisclosure: 'Affiliates must disclose compensation clearly near links (FTC endorsement guidelines). Whop collects identity verification (KYC) and tax forms (W-9 / W-8) directly through its processor before payouts.',
};

/**
 * Pure payment routing helper — single source of truth across server & tests.
 * - Credit top-ups ALWAYS route through Stripe for everyone.
 * - Subscriptions route through Whop ONLY for opted-in affiliates; everyone else uses Stripe.
 */
export function resolveBillingProvider({ kind = 'subscription', affiliateOptedIn = false } = {}) {
  if (kind === 'credit_pack' || kind === 'top_up') {
    return 'stripe';
  }
  return affiliateOptedIn ? 'whop' : 'stripe';
}

export function getWhopPayoutsUrl(env = process.env) {
  const configured = String(env.WHOP_DASHBOARD_PAYOUTS_URL || '').trim();
  if (configured.startsWith('https://')) return configured;
  return 'https://whop.com/dashboard/balances';
}

export async function getAffiliateRoutingState(pool, userId) {
  if (!pool || !userId) {
    return {
      optedIn: false,
      status: 'not_opted_in',
      optedInAt: null,
      migration: {
        status: 'none',
        targetPlanId: '',
        requestedAt: null,
        effectiveAt: null,
        stripeSubId: '',
        blocker: '',
      },
    };
  }
  const q = await pool.query(
    `SELECT opted_in, opted_in_at, status, migration_status, migration_target_plan_id,
            migration_requested_at, migration_effective_at, migration_stripe_sub_id, migration_blocker
     FROM affiliate_profiles
     WHERE user_id = $1
     LIMIT 1`,
    [userId]
  );
  if (q.rowCount === 0) {
    return {
      optedIn: false,
      status: 'not_opted_in',
      optedInAt: null,
      migration: {
        status: 'none',
        targetPlanId: '',
        requestedAt: null,
        effectiveAt: null,
        stripeSubId: '',
        blocker: '',
      },
    };
  }
  const r = q.rows[0];
  return {
    optedIn: Boolean(r.opted_in),
    status: r.opted_in ? (r.status || 'active') : 'not_opted_in',
    optedInAt: r.opted_in_at || null,
    migration: {
      status: r.migration_status || 'none',
      targetPlanId: r.migration_target_plan_id || '',
      requestedAt: r.migration_requested_at || null,
      effectiveAt: r.migration_effective_at || null,
      stripeSubId: r.migration_stripe_sub_id || '',
      blocker: r.migration_blocker || '',
    },
  };
}

export async function getReferringAffiliateForUser(pool, referredUserId) {
  if (!pool || !referredUserId) return null;
  const q = await pool.query(
    `SELECT r.affiliate_user_id, r.referral_code_used, r.status AS referral_status,
            p.whop_username, p.opted_in, p.status AS affiliate_status, p.commission_rate
     FROM affiliate_referrals r
     JOIN affiliate_profiles p ON p.user_id = r.affiliate_user_id
     WHERE r.referred_user_id = $1
       AND r.status <> 'blocked_self_referral'
       AND p.opted_in = TRUE
       AND p.status <> 'suspended'
     LIMIT 1`,
    [referredUserId]
  );
  if (q.rowCount === 0) return null;
  const r = q.rows[0];
  return {
    affiliateUserId: r.affiliate_user_id,
    referralCode: String(r.referral_code_used || '').trim().toUpperCase(),
    whopUsername: String(r.whop_username || '').trim().replace(/^@/, ''),
    commissionRate: Number(r.commission_rate) || DEFAULT_COMMISSION_RATE,
  };
}

export async function markStripeToWhopMigrationResult(pool, userId, { status, blocker = '', effectiveAt = null }) {
  if (!pool || !userId) return;
  await pool.query(
    `UPDATE affiliate_profiles
     SET migration_status = $1,
         migration_blocker = $2,
         migration_effective_at = COALESCE($3::timestamptz, migration_effective_at),
         updated_at = NOW()
     WHERE user_id = $4`,
    [String(status || 'none'), String(blocker || '').slice(0, 600), effectiveAt || null, userId]
  );
}

export function normalizeEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at === -1) return clean;
  let local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  // Treat googlemail/gmail dot & +alias variations as the same inbox for fraud prevention
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const plus = local.indexOf('+');
    if (plus !== -1) local = local.slice(0, plus);
    local = local.replace(/\./g, '');
    return `${local}@gmail.com`;
  }
  const plus = local.indexOf('+');
  if (plus !== -1) local = local.slice(0, plus);
  return `${local}@${domain}`;
}

export function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return '';
  return digits.slice(-10);
}

/**
 * Pure fraud guard for self-referrals.
 * Shared IP triggers review flag only (never auto-blocks) per Codex recommendation
 * because agency teams often share an office IP.
 */
export function evaluateSelfReferral({
  affiliate = {},
  referred = {},
  affiliateIp = '',
  referredIp = '',
  affiliateBillingCustomerId = '',
  referredBillingCustomerId = '',
}) {
  if (!affiliate?.id || !referred?.id) {
    return { blocked: false, flag: '', reason: '' };
  }
  if (affiliate.id === referred.id) {
    return {
      blocked: true,
      flag: 'self_referral',
      reason: 'An account cannot refer itself.',
    };
  }
  const affEmail = normalizeEmail(affiliate.email);
  const refEmail = normalizeEmail(referred.email);
  if (affEmail && refEmail && affEmail === refEmail) {
    return {
      blocked: true,
      flag: 'duplicate_email',
      reason: 'Referred email matches affiliate email (including alias normalization).',
    };
  }
  const affPhone = normalizePhone(affiliate.phone);
  const refPhone = normalizePhone(referred.phone);
  if (affPhone && refPhone && affPhone === refPhone) {
    return {
      blocked: true,
      flag: 'duplicate_phone',
      reason: 'Referred phone number matches affiliate phone number.',
    };
  }
  const affCust = String(affiliateBillingCustomerId || '').trim();
  const refCust = String(referredBillingCustomerId || '').trim();
  if (affCust && refCust && affCust === refCust) {
    return {
      blocked: true,
      flag: 'same_billing_customer',
      reason: 'Referred billing customer matches the affiliate account.',
    };
  }
  if (affiliateIp && referredIp && affiliateIp === referredIp) {
    return {
      blocked: false,
      flag: 'shared_ip',
      reason: 'Signup IP matches affiliate IP — flagged for manual review (shared agency IPs are allowed pending review).',
    };
  }
  return { blocked: false, flag: '', reason: '' };
}

/**
 * Safe CSV cell escaping against spreadsheet formula injection (CWE-1236).
 */
export function escapeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function rowsToCsv(headers, rows) {
  const lines = [headers.map((h) => escapeCsvCell(h.label)).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h.key])).join(','));
  }
  return lines.join('\n');
}

export function getWhopIntegrationStatus(env = process.env) {
  const missing = [];
  const hasApiKey = Boolean(String(env.WHOP_API_KEY || '').trim());
  const hasCompanyId = Boolean(String(env.WHOP_COMPANY_ID || '').trim());
  const hasWebhookSecret = Boolean(String(env.WHOP_WEBHOOK_SECRET || '').trim());
  const hasProgramUrl = Boolean(String(env.WHOP_AFFILIATE_PROGRAM_URL || '').trim());
  const planUrls = {
    starter: Boolean(String(env.WHOP_PLAN_STARTER_URL || '').trim()),
    growth: Boolean(String(env.WHOP_PLAN_GROWTH_URL || '').trim()),
    pro: Boolean(String(env.WHOP_PLAN_PRO_URL || '').trim()),
    agency: Boolean(String(env.WHOP_PLAN_AGENCY_URL || '').trim()),
  };
  const planIds = {
    starter: Boolean(String(env.WHOP_PLAN_STARTER_ID || '').trim()),
    growth: Boolean(String(env.WHOP_PLAN_GROWTH_ID || '').trim()),
    pro: Boolean(String(env.WHOP_PLAN_PRO_ID || '').trim()),
    agency: Boolean(String(env.WHOP_PLAN_AGENCY_ID || '').trim()),
  };

  if (!hasApiKey) missing.push('WHOP_API_KEY');
  if (!hasCompanyId) missing.push('WHOP_COMPANY_ID');
  if (!hasWebhookSecret) missing.push('WHOP_WEBHOOK_SECRET');
  if (!hasProgramUrl) missing.push('WHOP_AFFILIATE_PROGRAM_URL');

  return {
    apiConfigured: hasApiKey && hasCompanyId,
    webhookSecretConfigured: hasWebhookSecret,
    programUrlConfigured: hasProgramUrl,
    checkoutUrlsConfigured: Object.values(planUrls).filter(Boolean).length,
    planIdsConfigured: Object.values(planIds).filter(Boolean).length,
    planUrls,
    planIds,
    missing,
  };
}

export function appendWhopAffiliateParam(rawUrl, whopUsername) {
  const base = String(rawUrl || '').trim();
  const user = String(whopUsername || '').trim().replace(/^@/, '');
  if (!base || !user) return '';
  try {
    const u = new URL(base);
    u.searchParams.set('a', user);
    return u.toString();
  } catch {
    return '';
  }
}

export function buildReferralLinks({ referralCode, whopUsername = '', whopReferralUrl = '', baseUrl = 'https://iagentsystem.com', env = process.env }) {
  const cleanBase = String(baseUrl || 'https://iagentsystem.com').replace(/\/+$/, '');
  const code = String(referralCode || '').trim().toUpperCase();
  const platformLink = code ? `${cleanBase}/?ref=${encodeURIComponent(code)}` : cleanBase;

  const customWhopUrl = String(whopReferralUrl || '').trim();
  const programUrl = String(env.WHOP_AFFILIATE_PROGRAM_URL || '').trim();
  const whopStarter = appendWhopAffiliateParam(env.WHOP_PLAN_STARTER_URL, whopUsername);
  const whopGrowth = appendWhopAffiliateParam(env.WHOP_PLAN_GROWTH_URL, whopUsername);
  const whopPro = appendWhopAffiliateParam(env.WHOP_PLAN_PRO_URL, whopUsername);
  const whopAgency = appendWhopAffiliateParam(env.WHOP_PLAN_AGENCY_URL, whopUsername);

  const primaryWhopLink =
    customWhopUrl ||
    (whopUsername ? appendWhopAffiliateParam(programUrl || env.WHOP_PLAN_GROWTH_URL || env.WHOP_PLAN_STARTER_URL, whopUsername) : '') ||
    '';

  return {
    platformLink,
    whopLink: primaryWhopLink,
    whopProgramSignupUrl: programUrl || '',
    whopPlanLinks: {
      starter: whopStarter,
      growth: whopGrowth,
      pro: whopPro,
      agency: whopAgency,
    },
  };
}

export function computeAffiliateBalances(commissions = [], payouts = []) {
  let pendingCents = 0;
  let availableCents = 0;
  let heldCents = 0;
  let paidCents = 0;
  let reversedCents = 0;
  let recoveryCents = 0;
  let whopNativePendingCents = 0;
  let whopNativePaidCents = 0;
  let iagentAvailableCents = 0;

  for (const c of commissions) {
    const amt = Number(c.amount_cents ?? c.amountCents ?? 0);
    const status = String(c.status || 'pending');
    const owner = String(c.payout_owner ?? c.payoutOwner ?? 'iagent');
    if (status === 'pending') {
      pendingCents += amt;
      if (owner === 'whop') whopNativePendingCents += amt;
    } else if (status === 'available') {
      availableCents += amt;
      if (owner === 'iagent') iagentAvailableCents += amt;
      else whopNativePendingCents += amt;
    } else if (status === 'held') {
      heldCents += amt;
    } else if (status === 'paid') {
      paidCents += amt;
      if (owner === 'whop') whopNativePaidCents += amt;
    } else if (status === 'reversed') {
      reversedCents += Math.abs(amt);
    } else if (status === 'clawed_back') {
      if (amt < 0) recoveryCents += Math.abs(amt);
      else reversedCents += amt;
    }
  }

  let recordedPayoutsCents = 0;
  for (const p of payouts) {
    const st = String(p.status || '');
    if (st === 'paid' || st === 'recorded') {
      recordedPayoutsCents += Number(p.amount_cents ?? p.amountCents ?? 0);
    }
  }

  const netIagentAvailableCents = iagentAvailableCents - recoveryCents;
  const lifetimeNetCents = Math.max(0, pendingCents + availableCents + heldCents + paidCents - recoveryCents);

  return {
    pendingCents,
    availableCents,
    heldCents,
    paidCents,
    reversedCents,
    recoveryCents,
    recordedPayoutsCents,
    whopNativePendingCents,
    whopNativePaidCents,
    iagentAvailableCents: netIagentAvailableCents,
    lifetimeNetCents,
    eligibleForPayout: netIagentAvailableCents >= MIN_PAYOUT_CENTS,
    minPayoutCents: MIN_PAYOUT_CENTS,
  };
}

export async function initAffiliateSchema(pool) {
  if (!pool) return;
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliate_only BOOLEAN NOT NULL DEFAULT FALSE;

    CREATE TABLE IF NOT EXISTS affiliate_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      referral_code TEXT UNIQUE NOT NULL,
      commission_rate NUMERIC(5,2) NOT NULL DEFAULT 20.00,
      tier TEXT NOT NULL DEFAULT 'standard',
      status TEXT NOT NULL DEFAULT 'active',
      suspend_reason TEXT NOT NULL DEFAULT '',
      whop_username TEXT NOT NULL DEFAULT '',
      whop_affiliate_id TEXT NOT NULL DEFAULT '',
      whop_referral_url TEXT NOT NULL DEFAULT '',
      payout_method TEXT NOT NULL DEFAULT 'whop',
      payout_destination TEXT NOT NULL DEFAULT '',
      payout_destination_updated_at TIMESTAMPTZ,
      tax_form_status TEXT NOT NULL DEFAULT 'not_submitted',
      admin_notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS affiliate_referrals (
      id TEXT PRIMARY KEY,
      affiliate_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referred_user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referral_code_used TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'link',
      provider TEXT NOT NULL DEFAULT 'pending',
      status TEXT NOT NULL DEFAULT 'signed_up',
      plan_id TEXT NOT NULL DEFAULT '',
      signup_ip TEXT NOT NULL DEFAULT '',
      fraud_flag TEXT NOT NULL DEFAULT '',
      fraud_note TEXT NOT NULL DEFAULT '',
      attributed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      first_paid_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_aff_ref_affiliate ON affiliate_referrals(affiliate_user_id);
    CREATE INDEX IF NOT EXISTS idx_aff_ref_status ON affiliate_referrals(status);

    CREATE TABLE IF NOT EXISTS affiliate_payouts (
      id TEXT PRIMARY KEY,
      affiliate_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'usd',
      payout_owner TEXT NOT NULL DEFAULT 'iagent',
      method TEXT NOT NULL DEFAULT 'manual',
      network TEXT NOT NULL DEFAULT '',
      asset_symbol TEXT NOT NULL DEFAULT 'USDC',
      asset_amount TEXT NOT NULL DEFAULT '',
      fee_cents INTEGER NOT NULL DEFAULT 0,
      tx_hash_or_ref TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'recorded',
      notes TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT '',
      paid_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_aff_pay_affiliate ON affiliate_payouts(affiliate_user_id);

    CREATE TABLE IF NOT EXISTS affiliate_commissions (
      id TEXT PRIMARY KEY,
      affiliate_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referred_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      referral_id TEXT REFERENCES affiliate_referrals(id) ON DELETE SET NULL,
      provider TEXT NOT NULL,
      payout_owner TEXT NOT NULL DEFAULT 'iagent',
      source_event_id TEXT NOT NULL,
      invoice_or_payment_id TEXT NOT NULL DEFAULT '',
      plan_id TEXT NOT NULL DEFAULT '',
      gross_amount_cents INTEGER NOT NULL DEFAULT 0,
      commission_rate NUMERIC(5,2) NOT NULL DEFAULT 20.00,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'usd',
      status TEXT NOT NULL DEFAULT 'pending',
      available_at TIMESTAMPTZ,
      payout_id TEXT REFERENCES affiliate_payouts(id) ON DELETE SET NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (provider, source_event_id)
    );

    CREATE INDEX IF NOT EXISTS idx_aff_comm_affiliate ON affiliate_commissions(affiliate_user_id);
    CREATE INDEX IF NOT EXISTS idx_aff_comm_payment ON affiliate_commissions(invoice_or_payment_id);
    CREATE INDEX IF NOT EXISTS idx_aff_comm_status ON affiliate_commissions(status);

    CREATE TABLE IF NOT EXISTS affiliate_audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT NOT NULL,
      actor_email TEXT NOT NULL DEFAULT '',
      target_user_id TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT '',
      entity_id TEXT NOT NULL DEFAULT '',
      before_json JSONB,
      after_json JSONB,
      reason TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_aff_audit_created ON affiliate_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_aff_audit_target ON affiliate_audit_logs(target_user_id);

    CREATE TABLE IF NOT EXISTS affiliate_clicks (
      referral_code TEXT PRIMARY KEY,
      click_count INTEGER NOT NULL DEFAULT 0,
      last_clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE affiliate_profiles ADD COLUMN IF NOT EXISTS opted_in BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE affiliate_profiles ADD COLUMN IF NOT EXISTS opted_in_at TIMESTAMPTZ;
    ALTER TABLE affiliate_profiles ADD COLUMN IF NOT EXISTS migration_status TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE affiliate_profiles ADD COLUMN IF NOT EXISTS migration_target_plan_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE affiliate_profiles ADD COLUMN IF NOT EXISTS migration_requested_at TIMESTAMPTZ;
    ALTER TABLE affiliate_profiles ADD COLUMN IF NOT EXISTS migration_effective_at TIMESTAMPTZ;
    ALTER TABLE affiliate_profiles ADD COLUMN IF NOT EXISTS migration_stripe_sub_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE affiliate_profiles ADD COLUMN IF NOT EXISTS migration_blocker TEXT NOT NULL DEFAULT '';
  `);
}

function getAppBaseUrl() { return getAppUrl(); }

export function makeReferralCode(name, fallbackId = '') {
  const initials = String(name || 'AF')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .split(/\s+/)
    .map((s) => s[0] || '')
    .join('')
    .slice(0, 3) || 'AF';
  const suffix = fallbackId
    ? crypto.createHash('sha256').update(String(fallbackId)).digest('hex').slice(0, 5).toUpperCase()
    : crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
  return `REF-${initials}-${suffix}`;
}

export async function ensureAffiliateProfile(pool, user) {
  if (!pool || !user?.id) return null;
  const existing = await pool.query('SELECT * FROM affiliate_profiles WHERE user_id = $1 LIMIT 1', [user.id]);
  if (existing.rowCount > 0) return existing.rows[0];

  const baseCode = String(user.inviteCode || makeReferralCode(user.name, user.id))
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');

  // Ensure uniqueness if another profile happens to share the same code
  let code = baseCode || makeReferralCode(user.name);
  const dup = await pool.query('SELECT 1 FROM affiliate_profiles WHERE UPPER(referral_code) = $1 LIMIT 1', [code]);
  if (dup.rowCount > 0) {
    code = makeReferralCode(user.name);
  }

  const defaultOptedIn = Boolean(user.affiliateOnly || user.affiliate_only);
  const inserted = await pool.query(
    `
    INSERT INTO affiliate_profiles (user_id, referral_code, commission_rate, tier, status, opted_in, opted_in_at)
    VALUES ($1, $2, $3, 'standard', 'active', $4, CASE WHEN $4 THEN NOW() ELSE NULL END)
    ON CONFLICT (user_id) DO UPDATE SET updated_at = affiliate_profiles.updated_at
    RETURNING *
    `,
    [user.id, code, DEFAULT_COMMISSION_RATE, defaultOptedIn]
  );
  return inserted.rows[0];
}

export async function logAffiliateAudit(pool, { actor, targetUserId = null, action, entityType = '', entityId = '', before = null, after = null, reason = '' }) {
  if (!pool) return null;
  const id = makeId('audit');
  await pool.query(
    `
    INSERT INTO affiliate_audit_logs (
      id, actor_user_id, actor_email, target_user_id, action, entity_type, entity_id, before_json, after_json, reason
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)
    `,
    [
      id,
      actor?.id || 'system',
      actor?.email || 'system',
      targetUserId,
      action,
      entityType,
      entityId,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      String(reason || '').slice(0, 1000),
    ]
  );
  return id;
}

export async function findAffiliateByCode(pool, rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;
  // First check explicit affiliate_profiles.referral_code, then fall back to users.invite_code
  let q = await pool.query(
    `
    SELECT u.id, u.name, u.email, u.phone, u.agency_name, u.invite_code, u.active,
           p.referral_code, p.status AS affiliate_status, p.opted_in, p.commission_rate, p.whop_username, p.whop_referral_url
    FROM affiliate_profiles p
    JOIN users u ON u.id = p.user_id
    WHERE UPPER(p.referral_code) = $1
    LIMIT 1
    `,
    [code]
  );
  if (q.rowCount > 0) return q.rows[0];

  q = await pool.query(
    `
    SELECT u.id, u.name, u.email, u.phone, u.agency_name, u.invite_code, u.active
    FROM users u
    WHERE UPPER(u.invite_code) = $1 AND u.active = TRUE
    LIMIT 1
    `,
    [code]
  );
  if (q.rowCount === 0) return null;
  const userRow = q.rows[0];
  const profile = await ensureAffiliateProfile(pool, {
    id: userRow.id,
    name: userRow.name,
    inviteCode: userRow.invite_code,
  });
  return {
    ...userRow,
    referral_code: profile.referral_code,
    affiliate_status: profile.status,
    opted_in: Boolean(profile.opted_in),
    commission_rate: profile.commission_rate,
    whop_username: profile.whop_username,
    whop_referral_url: profile.whop_referral_url,
  };
}

/**
 * Attribute a newly signed-up user to an affiliate code.
 * Enforces opt-in requirement, self-referral fraud guards, and suspended-affiliate check server-side.
 */
export async function attributeSignupReferral(pool, { referredUser, referralCode, signupIp = '', source = 'link' }) {
  if (!pool || !referredUser?.id || !referralCode) return { ok: false, skipped: 'missing_params' };
  const aff = await findAffiliateByCode(pool, referralCode);
  if (!aff) return { ok: false, skipped: 'code_not_found' };
  if (!aff.opted_in) {
    return { ok: false, skipped: 'affiliate_not_opted_in' };
  }
  if (aff.affiliate_status === 'suspended' || aff.active === false) {
    return { ok: false, skipped: 'affiliate_suspended' };
  }

  const check = evaluateSelfReferral({
    affiliate: { id: aff.id, email: aff.email, phone: aff.phone },
    referred: { id: referredUser.id, email: referredUser.email, phone: referredUser.phone },
    referredIp: signupIp,
  });

  const status = check.blocked ? 'blocked_self_referral' : 'signed_up';
  const id = makeId('ref');
  const inserted = await pool.query(
    `
    INSERT INTO affiliate_referrals (
      id, affiliate_user_id, referred_user_id, referral_code_used, source, provider, status, signup_ip, fraud_flag, fraud_note
    )
    VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8,$9)
    ON CONFLICT (referred_user_id) DO NOTHING
    RETURNING *
    `,
    [
      id,
      aff.id,
      referredUser.id,
      String(referralCode).trim().toUpperCase(),
      source,
      status,
      String(signupIp || '').slice(0, 80),
      check.flag,
      check.reason,
    ]
  );
  if (inserted.rowCount === 0) return { ok: false, skipped: 'already_attributed' };
  if (!check.blocked) {
    emitNotificationSafely(pool, {
      userId: aff.id,
      category: 'affiliates',
      eventType: 'affiliate.new_referral',
      title: `New affiliate referral!`,
      body: `${referredUser.name || referredUser.email || 'A new user'} signed up with your referral link.`,
      deepLinkTab: 'affiliates',
      deepLinkEntityType: 'referral',
      deepLinkEntityId: inserted.rows[0].id,
      severity: 'success',
      dedupeKey: `ev:aff_ref:${inserted.rows[0].id}`,
    });
  }
  return { ok: !check.blocked, blocked: check.blocked, fraudFlag: check.flag, referral: inserted.rows[0] };
}

/**
 * Accrues a commission ledger entry from a verified payment event.
 * - Excludes credit packs
 * - Blocks self-referrals & suspended affiliates
 * - Idempotent on (provider, sourceEventId)
 * - Records payout_owner so Whop-native commissions are never double-paid by iAgent
 */
export async function recordAffiliateCommissionFromPayment(pool, {
  referredUserId,
  provider,
  sourceEventId,
  invoiceId = '',
  planId = '',
  grossAmountCents = 0,
  isCreditPack = false,
  billingCustomerId = '',
  currency = 'usd',
}) {
  if (!pool || !referredUserId || !provider || !sourceEventId) {
    return { ok: false, skipped: 'missing_params' };
  }
  if (isCreditPack) {
    return { ok: false, skipped: 'credit_pack_excluded' };
  }
  const gross = Math.max(0, Math.round(Number(grossAmountCents) || 0));
  if (gross <= 0) {
    return { ok: false, skipped: 'zero_amount' };
  }

  const refQ = await pool.query(
    `
    SELECT r.*,
           au.email AS aff_email, au.phone AS aff_phone, au.active AS aff_active,
           ru.email AS ref_email, ru.phone AS ref_phone,
           ab.stripe_customer_id AS aff_stripe_cid, ab.whop_membership_id AS aff_whop_mid,
           p.commission_rate, p.status AS aff_status, p.opted_in AS aff_opted_in
    FROM affiliate_referrals r
    JOIN users au ON au.id = r.affiliate_user_id
    JOIN users ru ON ru.id = r.referred_user_id
    LEFT JOIN user_billing ab ON ab.user_id = r.affiliate_user_id
    LEFT JOIN affiliate_profiles p ON p.user_id = r.affiliate_user_id
    WHERE r.referred_user_id = $1
    LIMIT 1
    `,
    [referredUserId]
  );

  if (refQ.rowCount === 0) return { ok: false, skipped: 'no_referral' };
  const ref = refQ.rows[0];

  if (ref.status === 'blocked_self_referral') {
    return { ok: false, skipped: 'blocked_self_referral' };
  }
  if (!ref.aff_opted_in) {
    return { ok: false, skipped: 'affiliate_not_opted_in' };
  }
  if (ref.aff_status === 'suspended' || ref.aff_active === false) {
    return { ok: false, skipped: 'affiliate_suspended' };
  }

  // Re-verify self-referral using billing customer ID too
  const fraudCheck = evaluateSelfReferral({
    affiliate: { id: ref.affiliate_user_id, email: ref.aff_email, phone: ref.aff_phone },
    referred: { id: ref.referred_user_id, email: ref.ref_email, phone: ref.ref_phone },
    affiliateBillingCustomerId: provider === 'stripe' ? ref.aff_stripe_cid : ref.aff_whop_mid,
    referredBillingCustomerId: billingCustomerId,
  });
  if (fraudCheck.blocked) {
    await pool.query(
      `UPDATE affiliate_referrals SET status = 'blocked_self_referral', fraud_flag = $1, fraud_note = $2, updated_at = NOW() WHERE id = $3`,
      [fraudCheck.flag, fraudCheck.reason, ref.id]
    );
    return { ok: false, skipped: 'blocked_self_referral', reason: fraudCheck.reason };
  }

  const rate = Math.max(0, Math.min(50, Number(ref.commission_rate ?? DEFAULT_COMMISSION_RATE)));
  const commissionCents = Math.round((gross * rate) / 100);
  if (commissionCents <= 0) return { ok: false, skipped: 'zero_commission' };

  const payoutOwner = provider === 'whop' ? 'whop' : 'iagent';
  const commId = makeId('comm');
  const inserted = await pool.query(
    `
    INSERT INTO affiliate_commissions (
      id, affiliate_user_id, referred_user_id, referral_id, provider, payout_owner,
      source_event_id, invoice_or_payment_id, plan_id, gross_amount_cents,
      commission_rate, amount_cents, currency, status, available_at, notes
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending',NOW() + INTERVAL '${HOLD_DAYS} days',$14)
    ON CONFLICT (provider, source_event_id) DO NOTHING
    RETURNING *
    `,
    [
      commId,
      ref.affiliate_user_id,
      ref.referred_user_id,
      ref.id,
      provider,
      payoutOwner,
      String(sourceEventId),
      String(invoiceId || ''),
      String(planId || ''),
      gross,
      rate,
      commissionCents,
      String(currency || 'usd').toLowerCase(),
      provider === 'whop'
        ? 'Mirrored from Whop — paid directly by Whop (do not double-pay via iAgent).'
        : 'Accrued from verified paid subscription invoice.',
    ]
  );

  if (inserted.rowCount === 0) {
    return { ok: true, duplicate: true };
  }

  await pool.query(
    `
    UPDATE affiliate_referrals
    SET status = 'active_paid',
        provider = CASE WHEN provider = 'pending' THEN $1 ELSE provider END,
        plan_id = COALESCE(NULLIF($2, ''), plan_id),
        first_paid_at = COALESCE(first_paid_at, NOW()),
        updated_at = NOW()
    WHERE id = $3
    `,
    [provider, String(planId || ''), ref.id]
  );

  emitNotificationSafely(pool, {
    userId: ref.affiliate_user_id,
    category: 'affiliates',
    eventType: 'affiliate.commission_recorded',
    title: `Commission earned: $${(commissionCents / 100).toFixed(2)}`,
    body: `${String(provider).toUpperCase()}${planId ? ` · ${planId} plan` : ''} (pending ${HOLD_DAYS}-day hold)`,
    deepLinkTab: 'affiliates',
    deepLinkEntityType: 'commission',
    deepLinkEntityId: inserted.rows[0].id,
    severity: 'success',
    dedupeKey: `ev:aff_comm:${inserted.rows[0].id}`,
  });

  return { ok: true, commission: inserted.rows[0] };
}

/**
 * Reconciles refunds and disputes against affiliate commissions.
 * - Unpaid commissions (pending/available/held) are marked reversed.
 * - Already-paid commissions generate a negative recovery/clawback ledger row so balances reflect it.
 */
export async function reconcileAffiliateRefundOrDispute(pool, {
  provider,
  paymentOrInvoiceId = '',
  referredUserId = '',
  eventId,
  reason = 'Refund received',
  isDispute = false,
}) {
  if (!pool || !provider || !eventId) return { ok: false, skipped: 'missing_params' };

  const matchQ = paymentOrInvoiceId
    ? await pool.query(
        `SELECT * FROM affiliate_commissions
         WHERE provider = $1 AND invoice_or_payment_id = $2 AND amount_cents > 0 AND status NOT IN ('reversed', 'clawed_back')`,
        [provider, String(paymentOrInvoiceId)]
      )
    : referredUserId
    ? await pool.query(
        `SELECT * FROM affiliate_commissions
         WHERE provider = $1 AND referred_user_id = $2 AND amount_cents > 0 AND status NOT IN ('reversed', 'clawed_back')
         ORDER BY created_at DESC LIMIT 1`,
        [provider, referredUserId]
      )
    : { rows: [] };

  let reversed = 0;
  let recoveryCreated = 0;

  for (const comm of matchQ.rows) {
    if (comm.status === 'paid') {
      const recId = makeId('rec');
      const recRes = await pool.query(
        `
        INSERT INTO affiliate_commissions (
          id, affiliate_user_id, referred_user_id, referral_id, provider, payout_owner,
          source_event_id, invoice_or_payment_id, plan_id, gross_amount_cents,
          commission_rate, amount_cents, currency, status, notes
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'clawed_back',$14)
        ON CONFLICT (provider, source_event_id) DO NOTHING
        RETURNING id
        `,
        [
          recId,
          comm.affiliate_user_id,
          comm.referred_user_id,
          comm.referral_id,
          comm.provider,
          comm.payout_owner,
          `${eventId}:recovery:${comm.id}`,
          comm.invoice_or_payment_id,
          comm.plan_id,
          -Math.abs(comm.gross_amount_cents),
          comm.commission_rate,
          -Math.abs(comm.amount_cents),
          comm.currency,
          `${isDispute ? 'Dispute' : 'Refund'} clawback after payout (${comm.id}): ${reason}`,
        ]
      );
      if (recRes.rowCount > 0) recoveryCreated += 1;
    } else {
      await pool.query(
        `UPDATE affiliate_commissions
         SET status = $1,
             notes = CASE WHEN notes = '' THEN $2 ELSE notes || E'\n' || $2 END,
             updated_at = NOW()
         WHERE id = $3`,
        [
          isDispute ? 'held' : 'reversed',
          `${isDispute ? 'Dispute hold' : 'Auto-reversed on refund'} (${eventId}): ${reason}`,
          comm.id,
        ]
      );
      reversed += 1;
    }

    if (comm.referral_id && !isDispute) {
      await pool.query(
        `UPDATE affiliate_referrals SET status = 'refunded', updated_at = NOW() WHERE id = $1`,
        [comm.referral_id]
      );
    }

    emitNotificationSafely(pool, {
      userId: comm.affiliate_user_id,
      category: 'affiliates',
      eventType: isDispute ? 'affiliate.commission_disputed' : 'affiliate.commission_reversed',
      title: isDispute ? 'Commission under dispute' : 'Commission reversed',
      body: `$${(Math.abs(comm.amount_cents) / 100).toFixed(2)} · ${reason}`,
      deepLinkTab: 'affiliates',
      deepLinkEntityType: 'commission',
      deepLinkEntityId: comm.id,
      severity: 'warning',
      dedupeKey: `ev:aff_rev:${eventId}:${comm.id}`,
    });
  }

  return { ok: true, reversed, recoveryCreated };
}

/**
 * Clean Whop API adapter (uses WHOP_API_KEY + WHOP_COMPANY_ID when configured).
 * Stubs cleanly with missing env list when not configured.
 */
export async function syncWhopAffiliates({ env = process.env, fetchImpl = fetch } = {}) {
  const status = getWhopIntegrationStatus(env);
  if (!status.apiConfigured) {
    return {
      ok: false,
      configured: false,
      missing: status.missing,
      message: `Whop API not configured yet. Add ${status.missing.filter((k) => k === 'WHOP_API_KEY' || k === 'WHOP_COMPANY_ID').join(' and ')} to enable automated sync.`,
    };
  }
  const apiKey = String(env.WHOP_API_KEY).trim();
  const companyId = String(env.WHOP_COMPANY_ID).trim();
  const url = `https://api.whop.com/api/v2/product_affiliates?company_id=${encodeURIComponent(companyId)}&per=50`;
  const resp = await fetchImpl(url, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    return {
      ok: false,
      configured: true,
      httpStatus: resp.status,
      message: `Whop API returned ${resp.status}: ${text.slice(0, 200)}`,
    };
  }
  const data = await resp.json().catch(() => ({}));
  return {
    ok: true,
    configured: true,
    affiliates: Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [],
  };
}

function formatProfileRow(r) {
  return {
    userId: r.user_id,
    referralCode: r.referral_code,
    commissionRate: Number(r.commission_rate ?? DEFAULT_COMMISSION_RATE),
    tier: r.tier || 'standard',
    status: r.status || 'active',
    optedIn: Boolean(r.opted_in),
    optedInAt: r.opted_in_at || null,
    migrationStatus: r.migration_status || 'none',
    migrationTargetPlanId: r.migration_target_plan_id || '',
    migrationRequestedAt: r.migration_requested_at || null,
    migrationEffectiveAt: r.migration_effective_at || null,
    migrationStripeSubId: r.migration_stripe_sub_id || '',
    migrationBlocker: r.migration_blocker || '',
    suspendReason: r.suspend_reason || '',
    whopUsername: r.whop_username || '',
    whopAffiliateId: r.whop_affiliate_id || '',
    whopReferralUrl: r.whop_referral_url || '',
    payoutMethod: 'whop',
    payoutDestination: '',
    payoutDestinationUpdatedAt: r.payout_destination_updated_at,
    taxFormStatus: r.tax_form_status || 'not_submitted',
    adminNotes: r.admin_notes || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function maskEmail(email) {
  const s = String(email || '');
  const at = s.indexOf('@');
  if (at <= 1) return s;
  return `${s.slice(0, 2)}***${s.slice(at)}`;
}

export function mountAffiliates(app, pool, requireDb, requireAuth, requireAdmin, authRateLimit, billingActions = {}) {
  const limit = authRateLimit || ((_req, _res, next) => next());

  const getUserBillingSummary = async (userId) => {
    try {
      const bq = await pool.query(
        `SELECT plan_id, status, monthly_credits, credits_used, addon_credits, cycle_ends_at,
                stripe_customer_id, stripe_subscription_id, stripe_cancel_at_period_end,
                whop_membership_id
         FROM user_billing
         WHERE user_id = $1
         LIMIT 1`,
        [userId]
      );
      const b = bq.rows[0];
      if (!b) {
        return {
          planId: 'starter',
          status: 'inactive',
          cycleEndsAt: null,
          addonCredits: 0,
          hasActiveStripeSubscription: false,
          hasActiveWhopMembership: false,
          stripeCancelAtPeriodEnd: false,
        };
      }
      const hasStripeSub = b.status === 'active' && String(b.stripe_subscription_id || '').trim().length > 0;
      const hasWhopMem = b.status === 'active' && String(b.whop_membership_id || '').trim().length > 0;
      return {
        planId: b.plan_id || 'starter',
        status: b.status || 'inactive',
        cycleEndsAt: b.cycle_ends_at || null,
        addonCredits: Number(b.addon_credits || 0),
        stripeSubscriptionId: hasStripeSub ? String(b.stripe_subscription_id) : '',
        whopMembershipId: hasWhopMem ? String(b.whop_membership_id) : '',
        hasActiveStripeSubscription: hasStripeSub,
        hasActiveWhopMembership: hasWhopMem,
        stripeCancelAtPeriodEnd: Boolean(b.stripe_cancel_at_period_end),
      };
    } catch {
      return {
        planId: 'starter',
        status: 'inactive',
        cycleEndsAt: null,
        addonCredits: 0,
        hasActiveStripeSubscription: false,
        hasActiveWhopMembership: false,
        stripeCancelAtPeriodEnd: false,
      };
    }
  };

  // Public non-PII referral click tracking & preview (requires opted-in active affiliate)
  app.get('/api/affiliates/ref/:code', limit, requireDb, async (req, res) => {
    try {
      const code = String(req.params.code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      if (!code || code.length < 3) return res.status(400).json({ error: 'Invalid referral code.' });
      const aff = await findAffiliateByCode(pool, code);
      if (!aff || !aff.opted_in || aff.affiliate_status === 'suspended' || aff.active === false) {
        return res.status(404).json({ error: 'Referral code not found.' });
      }
      await pool.query(
        `
        INSERT INTO affiliate_clicks (referral_code, click_count, last_clicked_at)
        VALUES ($1, 1, NOW())
        ON CONFLICT (referral_code)
        DO UPDATE SET click_count = affiliate_clicks.click_count + 1, last_clicked_at = NOW()
        `,
        [aff.referral_code]
      );
      return res.json({
        valid: true,
        code: aff.referral_code,
        referrerName: String(aff.name || 'Partner').split(' ')[0],
      });
    } catch (err) {
      console.error('[affiliates/ref]', err);
      return res.status(500).json({ error: 'Could not verify referral code.' });
    }
  });

  // Authenticated user's own affiliate dashboard (accessible to EVERY user incl. affiliate-only)
  app.get('/api/affiliates/me', requireDb, requireAuth, async (req, res) => {
    try {
      const profileRow = await ensureAffiliateProfile(pool, req.user);
      const billingSummary = await getUserBillingSummary(req.user.id);
      const [clicksQ, referralsQ, commissionsQ, payoutsQ] = await Promise.all([
        pool.query('SELECT click_count FROM affiliate_clicks WHERE referral_code = $1', [profileRow.referral_code]),
        pool.query(
          `
          SELECT r.*, u.name AS referred_name, u.email AS referred_email, b.plan_id AS live_plan_id, b.status AS billing_status
          FROM affiliate_referrals r
          JOIN users u ON u.id = r.referred_user_id
          LEFT JOIN user_billing b ON b.user_id = r.referred_user_id
          WHERE r.affiliate_user_id = $1
          ORDER BY r.attributed_at DESC
          `,
          [req.user.id]
        ),
        pool.query(
          `SELECT * FROM affiliate_commissions WHERE affiliate_user_id = $1 ORDER BY created_at DESC`,
          [req.user.id]
        ),
        pool.query(
          `SELECT * FROM affiliate_payouts WHERE affiliate_user_id = $1 ORDER BY created_at DESC`,
          [req.user.id]
        ),
      ]);

      // Group commission totals per referral for the "All referrals" table
      const commByRef = new Map();
      for (const c of commissionsQ.rows) {
        const key = c.referral_id || c.referred_user_id;
        if (!key) continue;
        const cur = commByRef.get(key) || { earnedCents: 0, pendingCents: 0, paidCents: 0, reversedCents: 0 };
        const amt = Number(c.amount_cents) || 0;
        if (c.status === 'pending' || c.status === 'held') cur.pendingCents += amt;
        else if (c.status === 'available') cur.earnedCents += amt;
        else if (c.status === 'paid') cur.paidCents += amt;
        else if (c.status === 'reversed' || c.status === 'clawed_back') cur.reversedCents += Math.abs(amt);
        commByRef.set(key, cur);
      }

      const referrals = referralsQ.rows.map((r) => {
        const totals = commByRef.get(r.id) || commByRef.get(r.referred_user_id) || { earnedCents: 0, pendingCents: 0, paidCents: 0, reversedCents: 0 };
        return {
          id: r.id,
          name: r.referred_name,
          emailMasked: maskEmail(r.referred_email),
          attributedAt: r.attributed_at,
          firstPaidAt: r.first_paid_at,
          status: r.status,
          source: r.source,
          provider: r.provider,
          planId: r.plan_id || r.live_plan_id || 'free',
          billingStatus: r.billing_status || 'inactive',
          payoutOwner: r.provider === 'whop' ? 'whop' : 'iagent',
          fraudFlag: r.fraud_flag || '',
          commissionPendingCents: totals.pendingCents,
          commissionEarnedCents: totals.earnedCents + totals.paidCents,
          commissionAvailableCents: totals.earnedCents,
          commissionPaidCents: totals.paidCents,
          commissionReversedCents: totals.reversedCents,
        };
      });

      const commissions = commissionsQ.rows.map((c) => ({
        id: c.id,
        referredUserId: c.referred_user_id,
        referralId: c.referral_id,
        provider: c.provider,
        payoutOwner: c.payout_owner,
        planId: c.plan_id,
        grossAmountCents: Number(c.gross_amount_cents),
        commissionRate: Number(c.commission_rate),
        amountCents: Number(c.amount_cents),
        currency: c.currency,
        status: c.status,
        availableAt: c.available_at,
        notes: c.notes,
        createdAt: c.created_at,
      }));

      const payouts = payoutsQ.rows.map((p) => ({
        id: p.id,
        amountCents: Number(p.amount_cents),
        currency: p.currency,
        payoutOwner: p.payout_owner,
        method: p.method,
        network: p.network,
        assetSymbol: p.asset_symbol,
        assetAmount: p.asset_amount,
        feeCents: Number(p.fee_cents),
        txHashOrRef: p.tx_hash_or_ref,
        status: p.status,
        notes: p.notes,
        paidAt: p.paid_at,
        createdAt: p.created_at,
      }));

      const clicks = Number(clicksQ.rows[0]?.click_count || 0);
      const totalReferrals = referrals.length;
      const activePaidReferrals = referrals.filter((r) => r.status === 'active_paid').length;
      const balances = computeAffiliateBalances(commissionsQ.rows, payoutsQ.rows);
      const links = buildReferralLinks({
        referralCode: profileRow.referral_code,
        whopUsername: profileRow.whop_username,
        whopReferralUrl: profileRow.whop_referral_url,
        baseUrl: getAppBaseUrl(req),
      });

      const optedIn = Boolean(profileRow.opted_in);
      const subscriptionProvider = resolveBillingProvider({ kind: 'subscription', affiliateOptedIn: optedIn });
      const whopPayoutsUrl = getWhopPayoutsUrl();
      const whopPlanEnvUrls = {
        starter: String(process.env.WHOP_PLAN_STARTER_URL || '').trim(),
        growth: String(process.env.WHOP_PLAN_GROWTH_URL || '').trim(),
        pro: String(process.env.WHOP_PLAN_PRO_URL || '').trim(),
        agency: String(process.env.WHOP_PLAN_AGENCY_URL || '').trim(),
      };

      return res.json({
        profile: formatProfileRow(profileRow),
        links,
        stats: {
          clicks,
          totalReferrals,
          activePaidReferrals,
          conversionRatePct: totalReferrals > 0 ? Math.round((activePaidReferrals / totalReferrals) * 100) : 0,
        },
        balances,
        referrals,
        commissions,
        payouts,
        terms: AFFILIATE_PROGRAM_TERMS,
        whopStatus: getWhopIntegrationStatus(),
        whopPayoutsUrl,
        payoutCollectionOwner: 'whop',
        billingRouting: {
          subscriptionProvider,
          topUpProvider: resolveBillingProvider({ kind: 'credit_pack', affiliateOptedIn: optedIn }),
          hasActiveStripeSubscription: billingSummary.hasActiveStripeSubscription,
          hasActiveWhopMembership: billingSummary.hasActiveWhopMembership,
          stripeCancelAtPeriodEnd: billingSummary.stripeCancelAtPeriodEnd,
          currentPlanId: billingSummary.planId,
          billingStatus: billingSummary.status,
          cycleEndsAt: billingSummary.cycleEndsAt,
          addonCredits: billingSummary.addonCredits,
          whopPlanUrls: optedIn ? whopPlanEnvUrls : { starter: '', growth: '', pro: '', agency: '' },
        },
      });
    } catch (err) {
      console.error('[affiliates/me]', err);
      return res.status(500).json({ error: 'Could not load affiliate dashboard.' });
    }
  });

  // Explicit Affiliate Opt-In (routes future subscriptions to Whop; handles active Stripe migration safely)
  app.post('/api/affiliates/opt-in', requireDb, requireAuth, async (req, res) => {
    try {
      const acceptTerms = Boolean(req.body?.acceptTerms);
      if (!acceptTerms) {
        return res.status(400).json({ error: 'Please confirm you accept the affiliate program terms and Whop subscription requirement.' });
      }
      const profile = await ensureAffiliateProfile(pool, req.user);
      const billingSummary = await getUserBillingSummary(req.user.id);
      const whopPayoutsUrl = getWhopPayoutsUrl();

      // Already opted in? Return current state idempotently
      if (profile.opted_in) {
        return res.json({
          ok: true,
          alreadyOptedIn: true,
          profile: formatProfileRow(profile),
          whopPayoutsUrl,
        });
      }

      // If no active Stripe subscription (free, inactive, or already on Whop), activate directly
      if (!billingSummary.hasActiveStripeSubscription || billingSummary.hasActiveWhopMembership) {
        const upd = await pool.query(
          `UPDATE affiliate_profiles
           SET opted_in = TRUE,
               opted_in_at = NOW(),
               status = CASE WHEN status = 'suspended' THEN status ELSE 'active' END,
               migration_status = 'none',
               migration_blocker = '',
               updated_at = NOW()
           WHERE user_id = $1
           RETURNING *`,
          [req.user.id]
        );
        await logAffiliateAudit(pool, {
          actor: req.user,
          targetUserId: req.user.id,
          action: 'affiliate_opted_in',
          entityType: 'affiliate_profile',
          entityId: req.user.id,
          before: { optedIn: false },
          after: { optedIn: true, subscriptionProvider: 'whop' },
          reason: 'User activated affiliate status (no active Stripe subscription to migrate)',
        });
        return res.json({
          ok: true,
          profile: formatProfileRow(upd.rows[0]),
          migration: null,
          whopPayoutsUrl,
        });
      }

      // Active Stripe subscription detected — require explicit safe migration mode!
      const mode = String(req.body?.migrationMode || '').trim();
      if (mode !== 'at_renewal' && mode !== 'immediate') {
        return res.status(409).json({
          error: 'Active Stripe subscription detected. Choose whether to switch to Whop at renewal (recommended) or immediately once Whop confirms checkout.',
          code: 'migration_required',
          currentPlanId: billingSummary.planId,
          cycleEndsAt: billingSummary.cycleEndsAt,
          addonCredits: billingSummary.addonCredits,
        });
      }

      const validPlanIds = ['starter', 'growth', 'pro', 'agency'];
      const targetPlanId = validPlanIds.includes(req.body?.targetPlanId)
        ? req.body.targetPlanId
        : (validPlanIds.includes(billingSummary.planId) ? billingSummary.planId : 'starter');
      const whopPlanUrlEnv = `WHOP_PLAN_${targetPlanId.toUpperCase()}_URL`;
      const whopCheckoutUrl = String(process.env[whopPlanUrlEnv] || '').trim();
      const hasWebhookSecret = Boolean(String(process.env.WHOP_WEBHOOK_SECRET || '').trim());

      const blockers = [];
      const warnings = [];
      if (!whopCheckoutUrl) {
        blockers.push(`Missing ${whopPlanUrlEnv} — Whop checkout link for the ${targetPlanId} plan is not configured yet.`);
      }
      if (!hasWebhookSecret) {
        warnings.push('WHOP_WEBHOOK_SECRET is not configured yet — automated cancellation of Stripe on Whop activation will need manual verification until set.');
      }

      if (mode === 'at_renewal') {
        const scheduler = billingActions?.scheduleStripeCancelAtPeriodEnd;
        const stripeResult = scheduler
          ? await scheduler(billingSummary.stripeSubscriptionId)
          : { ok: false, reason: 'stripe_not_configured', message: 'Stripe secret key (STRIPE_SECRET_KEY) is not configured on this server; cannot automatically schedule cancellation at renewal.' };

        if (!stripeResult.ok) {
          const fullBlockers = [stripeResult.message || `Could not schedule Stripe cancellation (${stripeResult.reason}).`, ...blockers];
          await pool.query(
            `UPDATE affiliate_profiles
             SET migration_status = 'manual_cancel_required',
                 migration_target_plan_id = $1,
                 migration_stripe_sub_id = $2,
                 migration_requested_at = NOW(),
                 migration_blocker = $3,
                 updated_at = NOW()
             WHERE user_id = $4`,
            [targetPlanId, billingSummary.stripeSubscriptionId, fullBlockers.join(' ').slice(0, 600), req.user.id]
          );
          await logAffiliateAudit(pool, {
            actor: req.user,
            targetUserId: req.user.id,
            action: 'affiliate_migration_blocked',
            entityType: 'affiliate_profile',
            entityId: req.user.id,
            after: { mode, targetPlanId, blockers: fullBlockers },
            reason: 'Stripe-to-Whop migration blocked before safe automated cancellation',
          });
          return res.status(409).json({
            ok: false,
            blocked: true,
            code: 'migration_blocker',
            error: 'Safe automated Stripe cancellation could not be completed yet. Your existing Stripe subscription and credits remain untouched.',
            blockers: fullBlockers,
            warnings,
          });
        }

        const effectiveAt = stripeResult.currentPeriodEndIso || billingSummary.cycleEndsAt || null;
        await pool.query(
          `UPDATE user_billing
           SET stripe_cancel_at_period_end = TRUE,
               cycle_ends_at = COALESCE($1::timestamptz, cycle_ends_at),
               updated_at = NOW()
           WHERE user_id = $2`,
          [effectiveAt, req.user.id]
        );
        const upd = await pool.query(
          `UPDATE affiliate_profiles
           SET opted_in = TRUE,
               opted_in_at = NOW(),
               status = CASE WHEN status = 'suspended' THEN status ELSE 'active' END,
               migration_status = 'scheduled_at_renewal',
               migration_target_plan_id = $1,
               migration_stripe_sub_id = $2,
               migration_requested_at = NOW(),
               migration_effective_at = $3::timestamptz,
               migration_blocker = $4,
               updated_at = NOW()
           WHERE user_id = $5
           RETURNING *`,
          [targetPlanId, billingSummary.stripeSubscriptionId, effectiveAt, blockers.concat(warnings).join(' ').slice(0, 600), req.user.id]
        );
        await logAffiliateAudit(pool, {
          actor: req.user,
          targetUserId: req.user.id,
          action: 'affiliate_migration_scheduled',
          entityType: 'affiliate_profile',
          entityId: req.user.id,
          before: { optedIn: false, stripeSubId: billingSummary.stripeSubscriptionId },
          after: { optedIn: true, mode: 'at_renewal', targetPlanId, effectiveAt },
          reason: 'Scheduled Stripe cancel_at_period_end and opted into affiliate Whop billing',
        });
        return res.json({
          ok: true,
          profile: formatProfileRow(upd.rows[0]),
          migration: {
            mode: 'at_renewal',
            status: 'scheduled_at_renewal',
            targetPlanId,
            effectiveAt,
            whopCheckoutUrl: whopCheckoutUrl || null,
            blockers,
            warnings,
          },
          whopPayoutsUrl,
        });
      }

      // Immediate mode: do NOT cancel Stripe before Whop confirms checkout (prevents accidental loss of access!)
      if (blockers.length > 0) {
        await pool.query(
          `UPDATE affiliate_profiles
           SET migration_status = 'manual_cancel_required',
               migration_target_plan_id = $1,
               migration_stripe_sub_id = $2,
               migration_requested_at = NOW(),
               migration_blocker = $3,
               updated_at = NOW()
           WHERE user_id = $4`,
          [targetPlanId, billingSummary.stripeSubscriptionId, blockers.join(' ').slice(0, 600), req.user.id]
        );
        return res.status(409).json({
          ok: false,
          blocked: true,
          code: 'migration_blocker',
          error: 'Cannot start immediate Whop switch until the Whop plan checkout URL is configured. Your existing Stripe subscription and credits remain untouched.',
          blockers,
          warnings,
        });
      }

      const upd = await pool.query(
        `UPDATE affiliate_profiles
         SET opted_in = TRUE,
             opted_in_at = NOW(),
             status = CASE WHEN status = 'suspended' THEN status ELSE 'active' END,
             migration_status = 'pending_whop_checkout',
             migration_target_plan_id = $1,
             migration_stripe_sub_id = $2,
             migration_requested_at = NOW(),
             migration_blocker = $3,
             updated_at = NOW()
         WHERE user_id = $4
         RETURNING *`,
        [targetPlanId, billingSummary.stripeSubscriptionId, warnings.join(' ').slice(0, 600), req.user.id]
      );
      await logAffiliateAudit(pool, {
        actor: req.user,
        targetUserId: req.user.id,
        action: 'affiliate_migration_staged_immediate',
        entityType: 'affiliate_profile',
        entityId: req.user.id,
        before: { optedIn: false, stripeSubId: billingSummary.stripeSubscriptionId },
        after: { optedIn: true, mode: 'immediate', targetPlanId },
        reason: 'Staged immediate Stripe-to-Whop migration; Stripe stays active until Whop confirms payment',
      });
      return res.json({
        ok: true,
        profile: formatProfileRow(upd.rows[0]),
        migration: {
          mode: 'immediate',
          status: 'pending_whop_checkout',
          targetPlanId,
          effectiveAt: null,
          whopCheckoutUrl,
          blockers: [],
          warnings,
        },
        whopPayoutsUrl,
      });
    } catch (err) {
      console.error('[affiliates/opt-in]', err);
      return res.status(500).json({ error: 'Could not activate affiliate status.' });
    }
  });

  // Cancel a pending/scheduled Stripe-to-Whop migration (only before Whop membership activates)
  app.post('/api/affiliates/migration/cancel', requireDb, requireAuth, async (req, res) => {
    try {
      const profile = await ensureAffiliateProfile(pool, req.user);
      const billingSummary = await getUserBillingSummary(req.user.id);
      if (billingSummary.hasActiveWhopMembership) {
        return res.status(409).json({
          error: 'Your Whop membership is already active. Manage or cancel it in Whop.',
          code: 'whop_already_active',
        });
      }

      let stripeReverted = false;
      if (billingSummary.hasActiveStripeSubscription && billingSummary.stripeCancelAtPeriodEnd) {
        const reverter = billingActions?.revertStripeCancelAtPeriodEnd;
        if (!reverter) {
          return res.status(503).json({
            error: 'Stripe is not configured on this server; cannot automatically resume your Stripe subscription. Open Stripe Billing Portal to resume.',
            code: 'stripe_not_configured',
          });
        }
        const result = await reverter(billingSummary.stripeSubscriptionId);
        if (!result.ok) {
          return res.status(502).json({
            error: result.message || 'Could not revert Stripe cancellation.',
            code: 'stripe_revert_failed',
          });
        }
        stripeReverted = true;
        await pool.query(
          `UPDATE user_billing SET stripe_cancel_at_period_end = FALSE, updated_at = NOW() WHERE user_id = $1`,
          [req.user.id]
        );
      }

      const upd = await pool.query(
        `UPDATE affiliate_profiles
         SET opted_in = FALSE,
             migration_status = 'canceled',
             migration_blocker = '',
             migration_effective_at = NULL,
             updated_at = NOW()
         WHERE user_id = $1
         RETURNING *`,
        [req.user.id]
      );
      await logAffiliateAudit(pool, {
        actor: req.user,
        targetUserId: req.user.id,
        action: 'affiliate_migration_canceled',
        entityType: 'affiliate_profile',
        entityId: req.user.id,
        before: { optedIn: profile.opted_in, migrationStatus: profile.migration_status },
        after: { optedIn: false, migrationStatus: 'canceled', stripeReverted },
        reason: 'User canceled migration and returned to default Stripe billing',
      });
      return res.json({
        ok: true,
        stripeReverted,
        profile: formatProfileRow(upd.rows[0]),
      });
    } catch (err) {
      console.error('[affiliates/migration/cancel]', err);
      return res.status(500).json({ error: 'Could not cancel migration.' });
    }
  });

  // Self-serve Whop username update ONLY (iAgent collects NO payout/bank/tax details — Whop owns payouts & KYC/tax)
  app.patch('/api/affiliates/me/payout-settings', requireDb, requireAuth, async (req, res) => {
    try {
      const profile = await ensureAffiliateProfile(pool, req.user);
      const whopUsername =
        req.body?.whopUsername !== undefined
          ? String(req.body.whopUsername).trim().replace(/^@/, '').slice(0, 80)
          : profile.whop_username;

      const updated = await pool.query(
        `
        UPDATE affiliate_profiles
        SET whop_username = $1,
            updated_at = NOW()
        WHERE user_id = $2
        RETURNING *
        `,
        [whopUsername, req.user.id]
      );
      return res.json({
        profile: formatProfileRow(updated.rows[0]),
        payoutCollectionOwner: 'whop',
        whopPayoutsUrl: getWhopPayoutsUrl(),
        note: 'Whop collects tax forms and bank/payout details directly. iAgent only stores your Whop username for referral links.',
        links: buildReferralLinks({
          referralCode: updated.rows[0].referral_code,
          whopUsername: updated.rows[0].whop_username,
          whopReferralUrl: updated.rows[0].whop_referral_url,
          baseUrl: getAppBaseUrl(req),
        }),
      });
    } catch (err) {
      console.error('[affiliates/me/payout-settings]', err);
      return res.status(500).json({ error: 'Could not update Whop username.' });
    }
  });

  // ===================== ADMIN-ONLY ROUTES (server-side enforced) =====================

  app.get('/api/affiliates/admin/overview', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const search = String(req.query.search || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || 'all').trim();

      const [usersQ, refsQ, commsQ, paysQ, clicksQ, whLogQ] = await Promise.all([
        pool.query(`
          SELECT u.id, u.name, u.email, u.agency_name, u.role, u.active, u.affiliate_only, u.invite_code, u.created_at,
                 p.referral_code, p.commission_rate, p.tier, p.status AS aff_status, p.opted_in, p.opted_in_at,
                 p.migration_status, p.migration_blocker, p.suspend_reason,
                 p.whop_username, p.whop_affiliate_id, p.whop_referral_url,
                 p.payout_method, p.payout_destination, p.tax_form_status, p.admin_notes
          FROM users u
          LEFT JOIN affiliate_profiles p ON p.user_id = u.id
          ORDER BY u.created_at DESC
        `),
        pool.query('SELECT * FROM affiliate_referrals'),
        pool.query('SELECT * FROM affiliate_commissions'),
        pool.query('SELECT * FROM affiliate_payouts'),
        pool.query('SELECT * FROM affiliate_clicks'),
        pool.query(
          `SELECT provider, status, event_type, COUNT(*)::int AS cnt
           FROM billing_webhook_events
           GROUP BY provider, status, event_type
           ORDER BY cnt DESC LIMIT 40`
        ).catch(() => ({ rows: [] })),
      ]);

      const clickMap = new Map(clicksQ.rows.map((r) => [r.referral_code, Number(r.click_count || 0)]));
      const refsByAff = new Map();
      for (const r of refsQ.rows) {
        const list = refsByAff.get(r.affiliate_user_id) || [];
        list.push(r);
        refsByAff.set(r.affiliate_user_id, list);
      }
      const commsByAff = new Map();
      for (const c of commsQ.rows) {
        const list = commsByAff.get(c.affiliate_user_id) || [];
        list.push(c);
        commsByAff.set(c.affiliate_user_id, list);
      }
      const paysByAff = new Map();
      for (const p of paysQ.rows) {
        const list = paysByAff.get(p.affiliate_user_id) || [];
        list.push(p);
        paysByAff.set(p.affiliate_user_id, list);
      }

      let members = usersQ.rows.map((u) => {
        const code = u.referral_code || u.invite_code || '';
        const refs = refsByAff.get(u.id) || [];
        const comms = commsByAff.get(u.id) || [];
        const pays = paysByAff.get(u.id) || [];
        const balances = computeAffiliateBalances(comms, pays);
        return {
          userId: u.id,
          name: u.name,
          email: u.email,
          agencyName: u.agency_name,
          role: u.role,
          userActive: Boolean(u.active),
          affiliateOnly: Boolean(u.affiliate_only),
          referralCode: code,
          commissionRate: Number(u.commission_rate ?? DEFAULT_COMMISSION_RATE),
          tier: u.tier || 'standard',
          status: u.aff_status || 'active',
          optedIn: Boolean(u.opted_in),
          optedInAt: u.opted_in_at || null,
          migrationStatus: u.migration_status || 'none',
          migrationBlocker: u.migration_blocker || '',
          suspendReason: u.suspend_reason || '',
          whopUsername: u.whop_username || '',
          whopAffiliateId: u.whop_affiliate_id || '',
          whopReferralUrl: u.whop_referral_url || '',
          payoutMethod: u.payout_method || 'whop',
          payoutDestination: u.payout_destination || '',
          taxFormStatus: u.tax_form_status || 'not_submitted',
          adminNotes: u.admin_notes || '',
          clicks: clickMap.get(code) || 0,
          totalReferrals: refs.length,
          activePaidReferrals: refs.filter((r) => r.status === 'active_paid').length,
          flaggedReferrals: refs.filter((r) => Boolean(r.fraud_flag)).length,
          balances,
          createdAt: u.created_at,
        };
      });

      if (statusFilter !== 'all') {
        members = members.filter((m) =>
          statusFilter === 'preferred'
            ? m.tier === 'preferred'
            : statusFilter === 'flagged'
            ? m.flaggedReferrals > 0
            : m.status === statusFilter
        );
      }
      if (search) {
        members = members.filter(
          (m) =>
            m.name.toLowerCase().includes(search) ||
            m.email.toLowerCase().includes(search) ||
            m.referralCode.toLowerCase().includes(search) ||
            m.whopUsername.toLowerCase().includes(search) ||
            (m.agencyName || '').toLowerCase().includes(search)
        );
      }

      const totals = {
        membersCount: usersQ.rowCount,
        suspendedCount: usersQ.rows.filter((u) => u.aff_status === 'suspended').length,
        totalReferrals: refsQ.rowCount,
        activePaidReferrals: refsQ.rows.filter((r) => r.status === 'active_paid').length,
        flaggedReferrals: refsQ.rows.filter((r) => Boolean(r.fraud_flag)).length,
        pendingCents: commsQ.rows.filter((c) => c.status === 'pending').reduce((s, c) => s + Number(c.amount_cents), 0),
        availableCents: commsQ.rows.filter((c) => c.status === 'available').reduce((s, c) => s + Number(c.amount_cents), 0),
        paidCents: paysQ.rows.filter((p) => p.status === 'paid' || p.status === 'recorded').reduce((s, p) => s + Number(p.amount_cents), 0),
      };

      return res.json({
        members,
        totals,
        whopStatus: getWhopIntegrationStatus(),
        webhookSummary: whLogQ.rows,
      });
    } catch (err) {
      console.error('[affiliates/admin/overview]', err);
      return res.status(500).json({ error: 'Could not load affiliate admin overview.' });
    }
  });

  app.get('/api/affiliates/admin/members/:userId', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const targetId = String(req.params.userId || '').trim();
      const userQ = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [targetId]);
      if (userQ.rowCount === 0) return res.status(404).json({ error: 'User not found.' });
      const u = userQ.rows[0];
      const profile = await ensureAffiliateProfile(pool, {
        id: u.id,
        name: u.name,
        inviteCode: u.invite_code,
      });

      const [refsQ, commsQ, paysQ, auditQ, allUsersQ] = await Promise.all([
        pool.query(
          `SELECT r.*, ru.name AS referred_name, ru.email AS referred_email, b.plan_id AS live_plan_id
           FROM affiliate_referrals r
           JOIN users ru ON ru.id = r.referred_user_id
           LEFT JOIN user_billing b ON b.user_id = r.referred_user_id
           WHERE r.affiliate_user_id = $1
           ORDER BY r.attributed_at DESC`,
          [targetId]
        ),
        pool.query(
          `SELECT c.*, ru.name AS referred_name, ru.email AS referred_email
           FROM affiliate_commissions c
           LEFT JOIN users ru ON ru.id = c.referred_user_id
           WHERE c.affiliate_user_id = $1
           ORDER BY c.created_at DESC`,
          [targetId]
        ),
        pool.query(
          `SELECT * FROM affiliate_payouts WHERE affiliate_user_id = $1 ORDER BY created_at DESC`,
          [targetId]
        ),
        pool.query(
          `SELECT * FROM affiliate_audit_logs WHERE target_user_id = $1 ORDER BY created_at DESC LIMIT 50`,
          [targetId]
        ),
        pool.query(`SELECT id, name, email FROM users WHERE id <> $1 ORDER BY name ASC LIMIT 200`, [targetId]),
      ]);

      return res.json({
        user: {
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone || '',
          agencyName: u.agency_name,
          role: u.role,
          active: Boolean(u.active),
          affiliateOnly: Boolean(u.affiliate_only),
        },
        profile: formatProfileRow(profile),
        balances: computeAffiliateBalances(commsQ.rows, paysQ.rows),
        referrals: refsQ.rows.map((r) => ({
          id: r.id,
          referredUserId: r.referred_user_id,
          referredName: r.referred_name,
          referredEmail: r.referred_email,
          referralCodeUsed: r.referral_code_used,
          source: r.source,
          provider: r.provider,
          status: r.status,
          planId: r.plan_id || r.live_plan_id || 'free',
          signupIp: r.signup_ip || '',
          fraudFlag: r.fraud_flag || '',
          fraudNote: r.fraud_note || '',
          attributedAt: r.attributed_at,
          firstPaidAt: r.first_paid_at,
        })),
        commissions: commsQ.rows.map((c) => ({
          id: c.id,
          referredUserId: c.referred_user_id,
          referredName: c.referred_name || '',
          referredEmail: c.referred_email || '',
          provider: c.provider,
          payoutOwner: c.payout_owner,
          invoiceOrPaymentId: c.invoice_or_payment_id,
          planId: c.plan_id,
          grossAmountCents: Number(c.gross_amount_cents),
          commissionRate: Number(c.commission_rate),
          amountCents: Number(c.amount_cents),
          status: c.status,
          availableAt: c.available_at,
          payoutId: c.payout_id,
          notes: c.notes,
          createdAt: c.created_at,
        })),
        payouts: paysQ.rows.map((p) => ({
          id: p.id,
          amountCents: Number(p.amount_cents),
          currency: p.currency,
          payoutOwner: p.payout_owner,
          method: p.method,
          network: p.network,
          assetSymbol: p.asset_symbol,
          assetAmount: p.asset_amount,
          feeCents: Number(p.fee_cents),
          txHashOrRef: p.tx_hash_or_ref,
          status: p.status,
          notes: p.notes,
          recordedBy: p.recorded_by,
          paidAt: p.paid_at,
          createdAt: p.created_at,
        })),
        auditLogs: auditQ.rows,
        availableUsersToAttribute: allUsersQ.rows,
      });
    } catch (err) {
      console.error('[affiliates/admin/member]', err);
      return res.status(500).json({ error: 'Could not load affiliate member.' });
    }
  });

  app.patch('/api/affiliates/admin/members/:userId', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const targetId = String(req.params.userId || '').trim();
      const userQ = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [targetId]);
      if (userQ.rowCount === 0) return res.status(404).json({ error: 'User not found.' });
      const u = userQ.rows[0];
      const before = await ensureAffiliateProfile(pool, {
        id: u.id,
        name: u.name,
        inviteCode: u.invite_code,
      });

      const commissionRate =
        req.body?.commissionRate !== undefined
          ? Math.max(0, Math.min(50, Number(req.body.commissionRate)))
          : Number(before.commission_rate);
      if (!Number.isFinite(commissionRate)) {
        return res.status(400).json({ error: 'Commission rate must be a number between 0 and 50.' });
      }
      const tier = ['standard', 'preferred', 'custom'].includes(req.body?.tier) ? req.body.tier : before.tier;
      const status = ['active', 'suspended'].includes(req.body?.status) ? req.body.status : before.status;
      const suspendReason =
        req.body?.suspendReason !== undefined
          ? String(req.body.suspendReason).trim().slice(0, 500)
          : status === 'active'
          ? ''
          : before.suspend_reason;
      const whopUsername =
        req.body?.whopUsername !== undefined
          ? String(req.body.whopUsername).trim().replace(/^@/, '').slice(0, 80)
          : before.whop_username;
      const whopReferralUrl =
        req.body?.whopReferralUrl !== undefined
          ? String(req.body.whopReferralUrl).trim().slice(0, 400)
          : before.whop_referral_url;
      const taxFormStatus = ['not_submitted', 'pending', 'verified'].includes(req.body?.taxFormStatus)
        ? req.body.taxFormStatus
        : before.tax_form_status;
      const adminNotes =
        req.body?.adminNotes !== undefined
          ? String(req.body.adminNotes).trim().slice(0, 2000)
          : before.admin_notes;
      const reason = String(req.body?.reason || '').trim();

      const updated = await pool.query(
        `
        UPDATE affiliate_profiles
        SET commission_rate = $1,
            tier = $2,
            status = $3,
            suspend_reason = $4,
            whop_username = $5,
            whop_referral_url = $6,
            tax_form_status = $7,
            admin_notes = $8,
            updated_at = NOW()
        WHERE user_id = $9
        RETURNING *
        `,
        [commissionRate, tier, status, suspendReason, whopUsername, whopReferralUrl, taxFormStatus, adminNotes, targetId]
      );

      if (typeof req.body?.affiliateOnly === 'boolean') {
        await pool.query('UPDATE users SET affiliate_only = $1 WHERE id = $2', [req.body.affiliateOnly, targetId]);
      }

      const action =
        status !== before.status
          ? status === 'suspended'
            ? 'affiliate_suspended'
            : 'affiliate_reactivated'
          : commissionRate !== Number(before.commission_rate)
          ? 'commission_rate_updated'
          : 'affiliate_profile_updated';

      await logAffiliateAudit(pool, {
        actor: req.user,
        targetUserId: targetId,
        action,
        entityType: 'affiliate_profile',
        entityId: targetId,
        before: formatProfileRow(before),
        after: { ...formatProfileRow(updated.rows[0]), affiliateOnly: typeof req.body?.affiliateOnly === 'boolean' ? req.body.affiliateOnly : Boolean(u.affiliate_only) },
        reason: reason || suspendReason || 'Admin updated affiliate member',
      });

      if (status !== before.status || commissionRate !== Number(before.commission_rate)) {
        emitNotificationSafely(pool, {
          userId: targetId,
          category: 'affiliates',
          eventType: 'affiliate.status_changed',
          title: status !== before.status
            ? `Affiliate status: ${status}`
            : `Commission rate updated to ${commissionRate}%`,
          body: suspendReason || reason || 'Updated by program administrator.',
          deepLinkTab: 'affiliates',
          deepLinkEntityType: 'affiliate_profile',
          deepLinkEntityId: targetId,
          severity: status === 'suspended' ? 'warning' : 'success',
        });
      }

      return res.json({ profile: formatProfileRow(updated.rows[0]) });
    } catch (err) {
      console.error('[affiliates/admin/patch-member]', err);
      return res.status(500).json({ error: 'Could not update affiliate member.' });
    }
  });

  // Manually attribute or reassign a referral
  app.post('/api/affiliates/admin/attribute', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const referredUserId = String(req.body?.referredUserId || '').trim();
      const affiliateUserId = req.body?.affiliateUserId ? String(req.body.affiliateUserId).trim() : '';
      const reason = String(req.body?.reason || '').trim() || 'Manual attribution by admin';
      if (!referredUserId) return res.status(400).json({ error: 'referredUserId is required.' });

      const existingQ = await pool.query('SELECT * FROM affiliate_referrals WHERE referred_user_id = $1 LIMIT 1', [referredUserId]);
      const before = existingQ.rows[0] || null;

      if (!affiliateUserId) {
        if (!before) return res.json({ ok: true, removed: false });
        await pool.query('DELETE FROM affiliate_referrals WHERE referred_user_id = $1', [referredUserId]);
        await logAffiliateAudit(pool, {
          actor: req.user,
          targetUserId: before.affiliate_user_id,
          action: 'referral_unassigned',
          entityType: 'affiliate_referral',
          entityId: before.id,
          before,
          after: null,
          reason,
        });
        return res.json({ ok: true, removed: true });
      }

      const [affQ, refUserQ] = await Promise.all([
        pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [affiliateUserId]),
        pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [referredUserId]),
      ]);
      if (affQ.rowCount === 0 || refUserQ.rowCount === 0) {
        return res.status(404).json({ error: 'Affiliate or referred user not found.' });
      }

      const fraud = evaluateSelfReferral({
        affiliate: affQ.rows[0],
        referred: refUserQ.rows[0],
      });
      if (fraud.blocked) {
        return res.status(400).json({ error: `Self-referral guard blocked attribution: ${fraud.reason}` });
      }

      const profile = await ensureAffiliateProfile(pool, {
        id: affQ.rows[0].id,
        name: affQ.rows[0].name,
        inviteCode: affQ.rows[0].invite_code,
      });

      const id = before?.id || makeId('ref');
      const saved = await pool.query(
        `
        INSERT INTO affiliate_referrals (
          id, affiliate_user_id, referred_user_id, referral_code_used, source, provider, status, fraud_flag, fraud_note
        )
        VALUES ($1,$2,$3,$4,'manual_admin','manual','signed_up',$5,$6)
        ON CONFLICT (referred_user_id) DO UPDATE
        SET affiliate_user_id = EXCLUDED.affiliate_user_id,
            referral_code_used = EXCLUDED.referral_code_used,
            source = 'manual_admin',
            fraud_flag = '',
            fraud_note = '',
            status = CASE WHEN affiliate_referrals.status = 'blocked_self_referral' THEN 'signed_up' ELSE affiliate_referrals.status END,
            updated_at = NOW()
        RETURNING *
        `,
        [id, affiliateUserId, referredUserId, profile.referral_code, fraud.flag, fraud.reason]
      );

      await logAffiliateAudit(pool, {
        actor: req.user,
        targetUserId: affiliateUserId,
        action: before ? 'referral_reassigned' : 'referral_attributed',
        entityType: 'affiliate_referral',
        entityId: saved.rows[0].id,
        before,
        after: saved.rows[0],
        reason,
      });

      return res.json({ ok: true, referral: saved.rows[0] });
    } catch (err) {
      console.error('[affiliates/admin/attribute]', err);
      return res.status(500).json({ error: 'Could not attribute referral.' });
    }
  });

  // Create a manual commission entry (admin support override)
  app.post('/api/affiliates/admin/commissions', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const affiliateUserId = String(req.body?.affiliateUserId || '').trim();
      const amountCents = Math.round(Number(req.body?.amountCents) || 0);
      const reason = String(req.body?.reason || '').trim() || 'Manual commission adjustment';
      const status = ['pending', 'available', 'held'].includes(req.body?.status) ? req.body.status : 'available';
      if (!affiliateUserId || amountCents === 0) {
        return res.status(400).json({ error: 'affiliateUserId and non-zero amountCents are required.' });
      }
      const id = makeId('comm');
      const created = await pool.query(
        `
        INSERT INTO affiliate_commissions (
          id, affiliate_user_id, provider, payout_owner, source_event_id,
          plan_id, gross_amount_cents, commission_rate, amount_cents, status, notes
        )
        VALUES ($1,$2,'manual','iagent',$3,$4,0,0,$5,$6,$7)
        RETURNING *
        `,
        [id, affiliateUserId, `manual_${id}`, String(req.body?.planId || 'manual'), amountCents, status, reason]
      );
      await logAffiliateAudit(pool, {
        actor: req.user,
        targetUserId: affiliateUserId,
        action: amountCents < 0 ? 'commission_clawback_manual' : 'commission_created_manual',
        entityType: 'affiliate_commission',
        entityId: id,
        before: null,
        after: created.rows[0],
        reason,
      });
      return res.status(201).json({ commission: created.rows[0] });
    } catch (err) {
      console.error('[affiliates/admin/create-comm]', err);
      return res.status(500).json({ error: 'Could not create manual commission.' });
    }
  });

  // Approve / hold / release / void / clawback a commission
  app.patch('/api/affiliates/admin/commissions/:id', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const action = String(req.body?.action || '').trim();
      const reason = String(req.body?.reason || '').trim();
      if (!['approve', 'hold', 'release', 'void', 'clawback'].includes(action)) {
        return res.status(400).json({ error: 'action must be approve, hold, release, void, or clawback.' });
      }

      const existingQ = await pool.query('SELECT * FROM affiliate_commissions WHERE id = $1 LIMIT 1', [id]);
      if (existingQ.rowCount === 0) return res.status(404).json({ error: 'Commission not found.' });
      const before = existingQ.rows[0];

      if (action === 'clawback' && before.status === 'paid') {
        // Post-payout clawback creates a negative recovery entry instead of erasing history
        const recId = makeId('rec');
        const clawCents = req.body?.amountCents
          ? -Math.min(Math.abs(before.amount_cents), Math.abs(Math.round(Number(req.body.amountCents))))
          : -Math.abs(before.amount_cents);
        const rec = await pool.query(
          `
          INSERT INTO affiliate_commissions (
            id, affiliate_user_id, referred_user_id, referral_id, provider, payout_owner,
            source_event_id, invoice_or_payment_id, plan_id, gross_amount_cents,
            commission_rate, amount_cents, currency, status, notes
          )
          VALUES ($1,$2,$3,$4,$5,'iagent',$6,$7,$8,0,$9,$10,$11,'clawed_back',$12)
          RETURNING *
          `,
          [
            recId, before.affiliate_user_id, before.referred_user_id, before.referral_id,
            before.provider, `admin_clawback_${recId}`, before.invoice_or_payment_id,
            before.plan_id, before.commission_rate, clawCents, before.currency,
            reason || `Admin clawback on paid commission ${before.id}`,
          ]
        );
        await logAffiliateAudit(pool, {
          actor: req.user,
          targetUserId: before.affiliate_user_id,
          action: 'commission_clawback_after_payout',
          entityType: 'affiliate_commission',
          entityId: recId,
          before,
          after: rec.rows[0],
          reason: reason || 'Clawback created after payout',
        });
        return res.json({ commission: rec.rows[0], recoveryCreated: true });
      }

      const nextStatus =
        action === 'approve' || action === 'release'
          ? 'available'
          : action === 'hold'
          ? 'held'
          : action === 'clawback'
          ? 'clawed_back'
          : 'reversed';

      const updated = await pool.query(
        `
        UPDATE affiliate_commissions
        SET status = $1,
            notes = CASE WHEN $2 = '' THEN notes ELSE COALESCE(NULLIF(notes, '') || E'\n', '') || $2 END,
            updated_at = NOW()
        WHERE id = $3
        RETURNING *
        `,
        [nextStatus, reason ? `[${action}] ${reason}` : '', id]
      );

      await logAffiliateAudit(pool, {
        actor: req.user,
        targetUserId: before.affiliate_user_id,
        action: `commission_${action}`,
        entityType: 'affiliate_commission',
        entityId: id,
        before,
        after: updated.rows[0],
        reason: reason || `Admin performed ${action}`,
      });

      return res.json({ commission: updated.rows[0] });
    } catch (err) {
      console.error('[affiliates/admin/patch-comm]', err);
      return res.status(500).json({ error: 'Could not update commission.' });
    }
  });

  // Record a manual payout (crypto / bank / manual / whop) — guards against double-paying Whop-native commissions
  app.post('/api/affiliates/admin/payouts', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const affiliateUserId = String(req.body?.affiliateUserId || '').trim();
      const amountCents = Math.round(Number(req.body?.amountCents) || 0);
      const method = ['whop', 'crypto_usdc_base', 'crypto_usdc_solana', 'crypto_other', 'bank_ach', 'manual'].includes(req.body?.method)
        ? req.body.method
        : 'manual';
      const status = ['pending', 'approved', 'held', 'paid', 'recorded'].includes(req.body?.status)
        ? req.body.status
        : 'recorded';
      const payoutOwner = method === 'whop' ? 'whop' : 'iagent';
      const commissionIds = Array.isArray(req.body?.commissionIds) ? req.body.commissionIds.map(String) : [];
      const allowWhopOverride = Boolean(req.body?.allowWhopOverride);
      const reason = String(req.body?.reason || req.body?.notes || '').trim();

      if (!affiliateUserId || amountCents <= 0) {
        return res.status(400).json({ error: 'affiliateUserId and positive amountCents are required.' });
      }

      if (commissionIds.length > 0 && payoutOwner === 'iagent' && !allowWhopOverride) {
        const checkQ = await pool.query(
          `SELECT id, payout_owner FROM affiliate_commissions WHERE id = ANY($1::text[]) AND affiliate_user_id = $2`,
          [commissionIds, affiliateUserId]
        );
        const whopOwned = checkQ.rows.filter((c) => c.payout_owner === 'whop');
        if (whopOwned.length > 0) {
          return res.status(409).json({
            error: `Blocked double-payout: ${whopOwned.length} selected commission(s) are owned/paid by Whop natively.`,
          });
        }
      }

      const id = makeId('pay');
      const created = await pool.query(
        `
        INSERT INTO affiliate_payouts (
          id, affiliate_user_id, amount_cents, currency, payout_owner, method, network,
          asset_symbol, asset_amount, fee_cents, tx_hash_or_ref, status, notes, recorded_by, paid_at
        )
        VALUES ($1,$2,$3,'usd',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        RETURNING *
        `,
        [
          id,
          affiliateUserId,
          amountCents,
          payoutOwner,
          method,
          String(req.body?.network || '').trim().slice(0, 60),
          String(req.body?.assetSymbol || (method.startsWith('crypto') ? 'USDC' : 'USD')).trim().slice(0, 20),
          String(req.body?.assetAmount || '').trim().slice(0, 40),
          Math.max(0, Math.round(Number(req.body?.feeCents) || 0)),
          String(req.body?.txHashOrRef || '').trim().slice(0, 200),
          status,
          String(req.body?.notes || '').trim().slice(0, 1000),
          req.user.email || req.user.id,
          status === 'paid' || status === 'recorded' ? new Date().toISOString() : null,
        ]
      );

      if (commissionIds.length > 0 && (status === 'paid' || status === 'recorded')) {
        await pool.query(
          `UPDATE affiliate_commissions
           SET status = 'paid', payout_id = $1, updated_at = NOW()
           WHERE id = ANY($2::text[]) AND affiliate_user_id = $3 AND status IN ('available', 'pending', 'held')`,
          [id, commissionIds, affiliateUserId]
        );
      }

      await logAffiliateAudit(pool, {
        actor: req.user,
        targetUserId: affiliateUserId,
        action: 'payout_recorded',
        entityType: 'affiliate_payout',
        entityId: id,
        before: null,
        after: { ...created.rows[0], commissionIds },
        reason: reason || `Recorded ${method} payout ($${(amountCents / 100).toFixed(2)})`,
      });

      emitNotificationSafely(pool, {
        userId: affiliateUserId,
        category: 'affiliates',
        eventType: 'affiliate.payout_recorded',
        title: `Affiliate payout ${status}: $${(amountCents / 100).toFixed(2)}`,
        body: `Method: ${String(method).replace(/_/g, ' ')}`,
        deepLinkTab: 'affiliates',
        deepLinkEntityType: 'payout',
        deepLinkEntityId: id,
        severity: status === 'paid' || status === 'recorded' ? 'success' : 'info',
        dedupeKey: `ev:aff_pay:${id}:${status}`,
      });

      return res.status(201).json({ payout: created.rows[0] });
    } catch (err) {
      console.error('[affiliates/admin/payouts]', err);
      return res.status(500).json({ error: 'Could not record payout.' });
    }
  });

  app.patch('/api/affiliates/admin/payouts/:id', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const status = String(req.body?.status || '').trim();
      if (!['pending', 'approved', 'held', 'paid', 'recorded', 'voided'].includes(status)) {
        return res.status(400).json({ error: 'Invalid payout status.' });
      }
      const existingQ = await pool.query('SELECT * FROM affiliate_payouts WHERE id = $1 LIMIT 1', [id]);
      if (existingQ.rowCount === 0) return res.status(404).json({ error: 'Payout not found.' });
      const before = existingQ.rows[0];
      const txHashOrRef = req.body?.txHashOrRef !== undefined ? String(req.body.txHashOrRef).trim() : before.tx_hash_or_ref;
      const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() : before.notes;
      const reason = String(req.body?.reason || '').trim();

      const updated = await pool.query(
        `
        UPDATE affiliate_payouts
        SET status = $1,
            tx_hash_or_ref = $2,
            notes = $3,
            paid_at = CASE WHEN $1 IN ('paid', 'recorded') AND paid_at IS NULL THEN NOW() ELSE paid_at END,
            updated_at = NOW()
        WHERE id = $4
        RETURNING *
        `,
        [status, txHashOrRef, notes, id]
      );

      await logAffiliateAudit(pool, {
        actor: req.user,
        targetUserId: before.affiliate_user_id,
        action: `payout_${status}`,
        entityType: 'affiliate_payout',
        entityId: id,
        before,
        after: updated.rows[0],
        reason: reason || `Payout moved to ${status}`,
      });

      if (status !== before.status) {
        emitNotificationSafely(pool, {
          userId: before.affiliate_user_id,
          category: 'affiliates',
          eventType: 'affiliate.payout_updated',
          title: `Payout ${status}: $${((Number(before.amount_cents) || 0) / 100).toFixed(2)}`,
          body: txHashOrRef ? `Ref: ${txHashOrRef}` : reason || 'Affiliate payout status updated.',
          deepLinkTab: 'affiliates',
          deepLinkEntityType: 'payout',
          deepLinkEntityId: id,
          severity: status === 'paid' || status === 'recorded' ? 'success' : status === 'voided' ? 'warning' : 'info',
        });
      }

      return res.json({ payout: updated.rows[0] });
    } catch (err) {
      console.error('[affiliates/admin/patch-payout]', err);
      return res.status(500).json({ error: 'Could not update payout.' });
    }
  });

  app.get('/api/affiliates/admin/audit-logs', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const actionFilter = String(req.query.action || '').trim();
      const targetId = String(req.query.targetUserId || '').trim();
      const clauses = [];
      const params = [];
      if (actionFilter) {
        params.push(actionFilter);
        clauses.push(`action = $${params.length}`);
      }
      if (targetId) {
        params.push(targetId);
        clauses.push(`target_user_id = $${params.length}`);
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const q = await pool.query(
        `SELECT * FROM affiliate_audit_logs ${where} ORDER BY created_at DESC LIMIT 200`,
        params
      );
      return res.json({ logs: q.rows });
    } catch (err) {
      console.error('[affiliates/admin/audit-logs]', err);
      return res.status(500).json({ error: 'Could not load audit logs.' });
    }
  });

  // Safe CSV exports (formula-injection escaped)
  app.get('/api/affiliates/admin/export/:kind', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const kind = String(req.params.kind || '').trim();
      let csv = '';
      let filename = `iagent-affiliates-${kind}.csv`;

      if (kind === 'members') {
        const q = await pool.query(`
          SELECT u.id, u.name, u.email, u.agency_name, p.referral_code, p.commission_rate, p.tier, p.status,
                 p.whop_username, p.payout_method, p.payout_destination, p.tax_form_status,
                 (SELECT COUNT(*)::int FROM affiliate_referrals r WHERE r.affiliate_user_id = u.id) AS referrals_count
          FROM users u
          LEFT JOIN affiliate_profiles p ON p.user_id = u.id
          ORDER BY u.created_at DESC
        `);
        csv = rowsToCsv(
          [
            { key: 'id', label: 'User ID' },
            { key: 'name', label: 'Name' },
            { key: 'email', label: 'Email' },
            { key: 'agency_name', label: 'Agency' },
            { key: 'referral_code', label: 'Referral Code' },
            { key: 'commission_rate', label: 'Commission Rate %' },
            { key: 'tier', label: 'Tier' },
            { key: 'status', label: 'Status' },
            { key: 'whop_username', label: 'Whop Username' },
            { key: 'payout_method', label: 'Payout Method' },
            { key: 'payout_destination', label: 'Payout Destination' },
            { key: 'tax_form_status', label: 'Tax Form Status' },
            { key: 'referrals_count', label: 'Total Referrals' },
          ],
          q.rows
        );
      } else if (kind === 'commissions') {
        const excludeWhop = req.query.iagentOnly === 'true';
        const q = await pool.query(
          `SELECT c.id, c.created_at, au.name AS affiliate_name, au.email AS affiliate_email,
                  ru.name AS referred_name, c.provider, c.payout_owner, c.plan_id,
                  c.gross_amount_cents, c.commission_rate, c.amount_cents, c.status, c.invoice_or_payment_id, c.notes
           FROM affiliate_commissions c
           JOIN users au ON au.id = c.affiliate_user_id
           LEFT JOIN users ru ON ru.id = c.referred_user_id
           ${excludeWhop ? "WHERE c.payout_owner = 'iagent'" : ''}
           ORDER BY c.created_at DESC`
        );
        csv = rowsToCsv(
          [
            { key: 'id', label: 'Commission ID' },
            { key: 'created_at', label: 'Created At' },
            { key: 'affiliate_name', label: 'Affiliate' },
            { key: 'affiliate_email', label: 'Affiliate Email' },
            { key: 'referred_name', label: 'Referred User' },
            { key: 'provider', label: 'Provider' },
            { key: 'payout_owner', label: 'Payout Owner' },
            { key: 'plan_id', label: 'Plan' },
            { key: 'gross_usd', label: 'Gross USD' },
            { key: 'commission_rate', label: 'Rate %' },
            { key: 'commission_usd', label: 'Commission USD' },
            { key: 'status', label: 'Status' },
            { key: 'invoice_or_payment_id', label: 'Payment/Invoice ID' },
            { key: 'notes', label: 'Notes' },
          ],
          q.rows.map((r) => ({
            ...r,
            gross_usd: (Number(r.gross_amount_cents) / 100).toFixed(2),
            commission_usd: (Number(r.amount_cents) / 100).toFixed(2),
          }))
        );
      } else if (kind === 'payouts') {
        const q = await pool.query(`
          SELECT p.*, u.name AS affiliate_name, u.email AS affiliate_email
          FROM affiliate_payouts p
          JOIN users u ON u.id = p.affiliate_user_id
          ORDER BY p.created_at DESC
        `);
        csv = rowsToCsv(
          [
            { key: 'id', label: 'Payout ID' },
            { key: 'created_at', label: 'Created At' },
            { key: 'paid_at', label: 'Paid At' },
            { key: 'affiliate_name', label: 'Affiliate' },
            { key: 'affiliate_email', label: 'Affiliate Email' },
            { key: 'amount_usd', label: 'Amount USD' },
            { key: 'payout_owner', label: 'Payout Owner' },
            { key: 'method', label: 'Method' },
            { key: 'network', label: 'Network' },
            { key: 'asset_symbol', label: 'Asset' },
            { key: 'asset_amount', label: 'Asset Amount' },
            { key: 'fee_usd', label: 'Fee USD' },
            { key: 'tx_hash_or_ref', label: 'Tx Hash / Ref' },
            { key: 'status', label: 'Status' },
            { key: 'recorded_by', label: 'Recorded By' },
            { key: 'notes', label: 'Notes' },
          ],
          q.rows.map((r) => ({
            ...r,
            amount_usd: (Number(r.amount_cents) / 100).toFixed(2),
            fee_usd: (Number(r.fee_cents) / 100).toFixed(2),
          }))
        );
      } else if (kind === 'audit') {
        const q = await pool.query('SELECT * FROM affiliate_audit_logs ORDER BY created_at DESC LIMIT 500');
        csv = rowsToCsv(
          [
            { key: 'id', label: 'Log ID' },
            { key: 'created_at', label: 'Timestamp' },
            { key: 'actor_email', label: 'Admin Email' },
            { key: 'target_user_id', label: 'Target User ID' },
            { key: 'action', label: 'Action' },
            { key: 'entity_type', label: 'Entity Type' },
            { key: 'entity_id', label: 'Entity ID' },
            { key: 'reason', label: 'Reason' },
          ],
          q.rows
        );
      } else {
        return res.status(400).json({ error: 'Unknown export kind. Use members, commissions, payouts, or audit.' });
      }

      await logAffiliateAudit(pool, {
        actor: req.user,
        action: 'csv_exported',
        entityType: 'export',
        entityId: kind,
        reason: `Exported ${kind} CSV`,
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(csv);
    } catch (err) {
      console.error('[affiliates/admin/export]', err);
      return res.status(500).json({ error: 'Could not export CSV.' });
    }
  });

  app.post('/api/affiliates/admin/whop/sync', requireDb, requireAuth, requireAdmin, async (req, res) => {
    try {
      const result = await syncWhopAffiliates();
      await logAffiliateAudit(pool, {
        actor: req.user,
        action: 'whop_sync_attempted',
        entityType: 'whop_integration',
        entityId: 'product_affiliates',
        after: { ok: result.ok, configured: result.configured, count: result.affiliates?.length || 0 },
        reason: result.message || 'Whop affiliate sync triggered by admin',
      });
      return res.status(result.ok ? 200 : result.configured ? 502 : 200).json(result);
    } catch (err) {
      console.error('[affiliates/admin/whop/sync]', err);
      return res.status(500).json({ error: 'Could not sync with Whop API.' });
    }
  });
}
