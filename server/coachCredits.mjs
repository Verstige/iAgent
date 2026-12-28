import crypto from 'node:crypto';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

/**
 * Provisional, configurable credit rates for Enterprise Live Coach.
 * Pricing is intentionally NOT finalized — rates can be overridden via environment
 * variables or updated live in `coach_credit_config` by an owner/admin.
 */
export const DEFAULT_COACH_RATES = [
  {
    key: 'coach_snapshot',
    label: 'Account AI Snapshot',
    description: 'Full scoped account analysis & executive coaching brief.',
    defaultRate: Number(process.env.COACH_RATE_SNAPSHOT ?? 2),
    unit: 'per refresh',
  },
  {
    key: 'coach_chat_turn',
    label: 'Coach Chat Turn',
    description: 'Single live AI coach chat message with full workspace context.',
    defaultRate: Number(process.env.COACH_RATE_CHAT ?? 1),
    unit: 'per message',
  },
  {
    key: 'coach_live_call_suggest',
    label: 'Live Call Coaching Hint',
    description: 'Real-time objection, script, and compliance cue during a call.',
    defaultRate: Number(process.env.COACH_RATE_LIVE_CALL_SUGGEST ?? 1),
    unit: 'per cue',
  },
  {
    key: 'coach_voice_turn',
    label: 'Voice Coach Turn',
    description: 'Voice-mode coaching exchange (browser STT/TTS + AI response).',
    defaultRate: Number(process.env.COACH_RATE_VOICE_TURN ?? 1),
    unit: 'per turn',
  },
  {
    key: 'coach_local_lookup',
    label: 'Local Engine / Underwriting Lookup',
    description: 'Deterministic local insights, Rx/condition checks, and rule engine.',
    defaultRate: 0,
    unit: 'free',
  },
];

export const DEFAULT_DAILY_CREDIT_CAP = Number(process.env.COACH_DEFAULT_DAILY_CAP ?? 60);
export const DEFAULT_MONTHLY_CREDIT_CAP = Number(process.env.COACH_DEFAULT_MONTHLY_CAP ?? 600);

function isOwnerUser(user) {
  return (
    user?.role === 'owner' ||
    String(user?.email || '').toLowerCase() === 'julylan.johnson@gmail.com'
  );
}

export function isCoachAdmin(user) {
  return Boolean(isOwnerUser(user) || user?.isAdmin);
}

export async function initCoachCreditSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS coach_credit_config (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'per action',
      rate_credits NUMERIC(10, 2) NOT NULL DEFAULT 1,
      provisional BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS coach_credit_caps (
      owner_id TEXT PRIMARY KEY,
      daily_cap NUMERIC(10, 2) NOT NULL DEFAULT 60,
      monthly_cap NUMERIC(10, 2) NOT NULL DEFAULT 600,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS coach_credit_events (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      action_key TEXT NOT NULL,
      engine TEXT NOT NULL DEFAULT 'local',
      credits NUMERIC(10, 2) NOT NULL DEFAULT 0,
      billable BOOLEAN NOT NULL DEFAULT FALSE,
      meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_coach_credit_events_owner_time
      ON coach_credit_events(owner_id, created_at DESC);
  `);

  for (const r of DEFAULT_COACH_RATES) {
    const safeRate = Number.isFinite(r.defaultRate) && r.defaultRate >= 0 ? r.defaultRate : 1;
    await pool.query(
      `
      INSERT INTO coach_credit_config (key, label, description, unit, rate_credits, provisional)
      VALUES ($1, $2, $3, $4, $5, TRUE)
      ON CONFLICT (key) DO NOTHING
      `,
      [r.key, r.label, r.description, r.unit, safeRate]
    );
  }
}

export async function getCoachRates(pool) {
  if (!pool) {
    return DEFAULT_COACH_RATES.map((r) => ({
      key: r.key,
      label: r.label,
      description: r.description,
      unit: r.unit,
      rateCredits: Number.isFinite(r.defaultRate) && r.defaultRate >= 0 ? r.defaultRate : 1,
      provisional: true,
    }));
  }
  try {
    const q = await pool.query(`SELECT * FROM coach_credit_config ORDER BY key ASC`);
    if (q.rows.length === 0) {
      return DEFAULT_COACH_RATES.map((r) => ({
        key: r.key,
        label: r.label,
        description: r.description,
        unit: r.unit,
        rateCredits: r.defaultRate,
        provisional: true,
      }));
    }
    const order = new Map(DEFAULT_COACH_RATES.map((r, i) => [r.key, i]));
    return q.rows
      .map((row) => ({
        key: row.key,
        label: row.label,
        description: row.description || '',
        unit: row.unit || 'per action',
        rateCredits: Number(row.rate_credits) || 0,
        provisional: Boolean(row.provisional),
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      }))
      .sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99));
  } catch {
    return DEFAULT_COACH_RATES.map((r) => ({
      key: r.key,
      label: r.label,
      description: r.description,
      unit: r.unit,
      rateCredits: r.defaultRate,
      provisional: true,
    }));
  }
}

export async function getCoachCaps(pool, userId) {
  const fallback = {
    dailyCap: Number.isFinite(DEFAULT_DAILY_CREDIT_CAP) ? DEFAULT_DAILY_CREDIT_CAP : 60,
    monthlyCap: Number.isFinite(DEFAULT_MONTHLY_CREDIT_CAP) ? DEFAULT_MONTHLY_CREDIT_CAP : 600,
    enabled: true,
  };
  if (!pool || !userId) return fallback;
  try {
    const q = await pool.query(`SELECT * FROM coach_credit_caps WHERE owner_id = $1 LIMIT 1`, [userId]);
    if (q.rowCount === 0) return fallback;
    const row = q.rows[0];
    return {
      dailyCap: Math.max(0, Number(row.daily_cap) || 0),
      monthlyCap: Math.max(0, Number(row.monthly_cap) || 0),
      enabled: Boolean(row.enabled),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  } catch {
    return fallback;
  }
}

export async function getCoachUsageSummary(pool, user) {
  const [rates, caps] = await Promise.all([
    getCoachRates(pool),
    getCoachCaps(pool, user?.id),
  ]);
  const ownerBypass = isOwnerUser(user);

  let usedToday = 0;
  let usedThisMonth = 0;
  let eventsCountToday = 0;
  let recentEvents = [];

  if (pool && user?.id) {
    try {
      const agg = await pool.query(
        `
        SELECT
          COALESCE(SUM(CASE WHEN created_at >= date_trunc('day', NOW()) THEN credits ELSE 0 END), 0) AS used_today,
          COALESCE(SUM(CASE WHEN created_at >= date_trunc('month', NOW()) THEN credits ELSE 0 END), 0) AS used_month,
          COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW()))::int AS events_today
        FROM coach_credit_events
        WHERE owner_id = $1
        `,
        [user.id]
      );
      usedToday = Number(agg.rows[0]?.used_today) || 0;
      usedThisMonth = Number(agg.rows[0]?.used_month) || 0;
      eventsCountToday = Number(agg.rows[0]?.events_today) || 0;

      const evQ = await pool.query(
        `
        SELECT id, action_key, engine, credits, billable, meta, created_at
        FROM coach_credit_events
        WHERE owner_id = $1
        ORDER BY created_at DESC
        LIMIT 20
        `,
        [user.id]
      );
      recentEvents = evQ.rows.map((r) => ({
        id: r.id,
        actionKey: r.action_key,
        engine: r.engine,
        credits: Number(r.credits) || 0,
        billable: Boolean(r.billable),
        meta: r.meta || {},
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
      }));
    } catch {
      // gracefully return zeros if schema isn't ready
    }
  }

  const dailyRemaining = ownerBypass ? null : Math.max(0, caps.dailyCap - usedToday);
  const monthlyRemaining = ownerBypass ? null : Math.max(0, caps.monthlyCap - usedThisMonth);

  return {
    pricingStatus: 'provisional_configurable',
    pricingNotice: 'Rates are configurable placeholders and are not finalized billing prices.',
    unlimited: ownerBypass,
    caps,
    usage: {
      usedToday: Number(usedToday.toFixed(2)),
      usedThisMonth: Number(usedThisMonth.toFixed(2)),
      eventsCountToday,
      dailyRemaining: dailyRemaining === null ? null : Number(dailyRemaining.toFixed(2)),
      monthlyRemaining: monthlyRemaining === null ? null : Number(monthlyRemaining.toFixed(2)),
      dailyLimitReached: !ownerBypass && caps.enabled && caps.dailyCap > 0 && usedToday >= caps.dailyCap,
      monthlyLimitReached: !ownerBypass && caps.enabled && caps.monthlyCap > 0 && usedThisMonth >= caps.monthlyCap,
    },
    rates,
    recentEvents,
  };
}

/**
 * Checks coach caps BEFORE running a metered AI action and returns a structured decision.
 * Local deterministic actions always cost 0 credits.
 * Does NOT deduct from Stripe/Whop subscription pools directly until pricing is finalized —
 * records usage cleanly in `coach_credit_events` so metering hooks are ready for billing rollout.
 */
export async function checkAndReserveCoachCredits(pool, user, { actionKey, useLiveAi = false, meta = {} }) {
  const rates = await getCoachRates(pool);
  const rateEntry = rates.find((r) => r.key === actionKey);
  const rate = useLiveAi ? (rateEntry ? Number(rateEntry.rateCredits) : 1) : 0;
  const ownerBypass = isOwnerUser(user);

  if (!useLiveAi || rate <= 0) {
    return { allowed: true, credits: 0, rate, ownerBypass, provisional: true };
  }

  const caps = await getCoachCaps(pool, user?.id);
  if (!ownerBypass && caps.enabled && pool && user?.id) {
    const agg = await pool.query(
      `
      SELECT
        COALESCE(SUM(CASE WHEN created_at >= date_trunc('day', NOW()) THEN credits ELSE 0 END), 0) AS used_today,
        COALESCE(SUM(CASE WHEN created_at >= date_trunc('month', NOW()) THEN credits ELSE 0 END), 0) AS used_month
      FROM coach_credit_events
      WHERE owner_id = $1
      `,
      [user.id]
    );
    const usedToday = Number(agg.rows[0]?.used_today) || 0;
    const usedMonth = Number(agg.rows[0]?.used_month) || 0;
    if (caps.dailyCap > 0 && usedToday + rate > caps.dailyCap) {
      return {
        allowed: false,
        reason: 'daily_cap_reached',
        error: `Daily coach credit cap reached (${usedToday}/${caps.dailyCap} used). Falling back to local engine or raise cap in Credits.`,
        credits: 0,
        rate,
        usedToday,
        dailyCap: caps.dailyCap,
      };
    }
    if (caps.monthlyCap > 0 && usedMonth + rate > caps.monthlyCap) {
      return {
        allowed: false,
        reason: 'monthly_cap_reached',
        error: `Monthly coach credit cap reached (${usedMonth}/${caps.monthlyCap} used). Falling back to local engine or raise cap in Credits.`,
        credits: 0,
        rate,
        usedMonth,
        monthlyCap: caps.monthlyCap,
      };
    }
  }

  return {
    allowed: true,
    credits: rate,
    rate,
    ownerBypass,
    provisional: true,
    meta,
  };
}

export async function recordCoachCreditEvent(
  pool,
  user,
  { actionKey, engine = 'local', credits = 0, meta = {} }
) {
  if (!pool || !user?.id) return null;
  const safeCredits = Math.max(0, Number(credits) || 0);
  const id = makeId('ccred');
  try {
    await pool.query(
      `
      INSERT INTO coach_credit_events (id, owner_id, action_key, engine, credits, billable, meta)
      VALUES ($1, $2, $3, $4, $5, FALSE, $6::jsonb)
      `,
      [id, user.id, String(actionKey), String(engine), safeCredits, JSON.stringify(meta || {})]
    );
    return { id, credits: safeCredits, engine, actionKey, billable: false };
  } catch {
    return null;
  }
}

export async function updateCoachRate(pool, adminUser, { key, rateCredits, label, description }) {
  if (!isCoachAdmin(adminUser)) {
    throw new Error('Admin access required to update coach credit rates.');
  }
  const cleanKey = String(key || '').trim();
  const numericRate = Number(rateCredits);
  if (!cleanKey || !Number.isFinite(numericRate) || numericRate < 0 || numericRate > 1000) {
    throw new Error('Invalid credit rate.');
  }
  const q = await pool.query(
    `
    UPDATE coach_credit_config
    SET rate_credits = $1,
        label = COALESCE(NULLIF($2, ''), label),
        description = COALESCE($3, description),
        updated_by = $4,
        updated_at = NOW()
    WHERE key = $5
    RETURNING *
    `,
    [numericRate, String(label || '').trim(), description === undefined ? null : String(description), adminUser.id, cleanKey]
  );
  if (q.rowCount === 0) {
    throw new Error('Credit rate key not found.');
  }
  const row = q.rows[0];
  return {
    key: row.key,
    label: row.label,
    description: row.description,
    unit: row.unit,
    rateCredits: Number(row.rate_credits) || 0,
    provisional: Boolean(row.provisional),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function updateCoachCaps(pool, targetUserId, { dailyCap, monthlyCap, enabled }) {
  const safeDaily = Math.max(0, Math.min(100000, Number(dailyCap)));
  const safeMonthly = Math.max(0, Math.min(1000000, Number(monthlyCap)));
  if (!Number.isFinite(safeDaily) || !Number.isFinite(safeMonthly)) {
    throw new Error('Invalid cap numbers.');
  }
  const isEnabled = enabled === undefined ? true : Boolean(enabled);
  const q = await pool.query(
    `
    INSERT INTO coach_credit_caps (owner_id, daily_cap, monthly_cap, enabled, updated_at)
    VALUES ($1, $2, $3, $4, NOW())
    ON CONFLICT (owner_id) DO UPDATE
      SET daily_cap = EXCLUDED.daily_cap,
          monthly_cap = EXCLUDED.monthly_cap,
          enabled = EXCLUDED.enabled,
          updated_at = NOW()
    RETURNING *
    `,
    [targetUserId, safeDaily, safeMonthly, isEnabled]
  );
  const row = q.rows[0];
  return {
    dailyCap: Number(row.daily_cap) || 0,
    monthlyCap: Number(row.monthly_cap) || 0,
    enabled: Boolean(row.enabled),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}
