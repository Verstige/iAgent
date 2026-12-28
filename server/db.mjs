import pg from 'pg';

const { Pool } = pg;

export function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.warn('[db] DATABASE_URL is not set — running without Postgres connection.');
    return null;
  }

  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1') ||
    connectionString.includes('.railway.internal');

  return new Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
  });
}

export async function initSchema(pool) {
  if (!pool) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      agency_name TEXT NOT NULL DEFAULT 'Independent Agency',
      phone TEXT NOT NULL DEFAULT '',
      npn TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'leader', 'agent')),
      comp_level INTEGER NOT NULL DEFAULT 80,
      upline_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      invite_code TEXT UNIQUE NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      appearance TEXT NOT NULL DEFAULT 'dark',
      default_mode TEXT NOT NULL DEFAULT 'agent',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Safe additive migrations for onboarding, lifecycle, writing numbers & admin
    ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS is_leader BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarding_progress JSONB NOT NULL DEFAULT '{"checkedIds":[]}'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS license_state TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS licensed_status TEXT NOT NULL DEFAULT 'unlicensed';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS lifecycle_stage TEXT NOT NULL DEFAULT 'onboarding';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS writing_numbers JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS study_progress JSONB NOT NULL DEFAULT '{"attempts":[],"mastery":{},"questionStats":{},"passTargetPct":70}'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS carrier_contacts JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS carrier_config JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS branding_locked BOOLEAN NOT NULL DEFAULT FALSE;

    CREATE TABLE IF NOT EXISTS calendar_connections (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      tokens TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS calendar_oauth_states (
      state TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS intake_links (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS client_review_links (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL, snapshot JSONB NOT NULL, expires_at TIMESTAMPTZ NOT NULL, responded_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      state TEXT NOT NULL,
      licensed_status TEXT NOT NULL DEFAULT 'unlicensed',
      npn TEXT NOT NULL DEFAULT '',
      availability TEXT NOT NULL DEFAULT 'full_time',
      experience TEXT NOT NULL DEFAULT '',
      referred_by TEXT NOT NULL DEFAULT '',
      monthly_income_goal TEXT NOT NULL DEFAULT '',
      why_insurance TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      admin_notes TEXT NOT NULL DEFAULT '',
      linked_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
    CREATE INDEX IF NOT EXISTS idx_applications_email ON applications(LOWER(email));
    ALTER TABLE applications ADD COLUMN IF NOT EXISTS referred_by_leader_id TEXT REFERENCES users(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS idx_applications_ref_leader ON applications(referred_by_leader_id);

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_users_upline_id ON users(upline_id);

    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_clients_owner_id ON clients(owner_id);

    CREATE TABLE IF NOT EXISTS app_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_owner_id ON tasks(owner_id);

    CREATE TABLE IF NOT EXISTS agency_settings (
      agency_key TEXT PRIMARY KEY,
      agency_name TEXT NOT NULL DEFAULT '',
      config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Promote configured ADMIN_EMAIL or earliest owner account if no admin exists yet
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (adminEmail) {
    await pool.query(
      `UPDATE users SET is_admin = TRUE, is_leader = TRUE, onboarding_completed = TRUE, lifecycle_stage = 'active' WHERE LOWER(email) = $1`,
      [adminEmail]
    );
  }
  const hasAdmin = await pool.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE is_admin = TRUE`);
  if (hasAdmin.rows[0].cnt === 0) {
    await pool.query(`
      UPDATE users
      SET is_admin = TRUE, is_leader = TRUE, onboarding_completed = TRUE, lifecycle_stage = 'active'
      WHERE id = (SELECT id FROM users WHERE role = 'owner' ORDER BY created_at ASC LIMIT 1)
    `);
  }
  // Ensure explicitly designated leaders/admins always have is_leader = TRUE
  // (do NOT auto-promote every solo signup with role='owner' — that breaks agency chat eligibility).
  await pool.query(`UPDATE users SET is_leader = TRUE WHERE (role = 'leader' OR is_admin = TRUE) AND is_leader = FALSE`);

  // One-time migration: align default starting comp_level from legacy 100/85 → 80% for accounts
  // that have no downline agents and no issued/tracked clients yet. Future Admin promotions are preserved.
  const migId = 'align_starting_comp_80_v1';
  const migCheck = await pool.query('SELECT id FROM app_migrations WHERE id = $1', [migId]);
  if (migCheck.rowCount === 0) {
    await pool.query(`
      UPDATE users u
      SET comp_level = 80
      WHERE u.comp_level IN (85, 100)
        AND NOT EXISTS (SELECT 1 FROM users d WHERE d.upline_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.owner_id = u.id)
    `);
    await pool.query('INSERT INTO app_migrations (id) VALUES ($1)', [migId]);
  }
}

export function rowToUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    agencyName: row.agency_name,
    phone: row.phone || '',
    npn: row.npn || '',
    role: row.role,
    compLevel: row.comp_level,
    uplineId: row.upline_id || undefined,
    inviteCode: row.invite_code,
    active: row.active,
    appearance:
      row.appearance === 'dark'
        ? 'standard'
        : row.appearance === 'light'
        ? 'white'
        : row.appearance === 'standard' ||
          row.appearance === 'black' ||
          row.appearance === 'white' ||
          row.appearance === 'system'
        ? row.appearance
        : 'standard',
    defaultMode: row.default_mode || 'agent',
    isAdmin: Boolean(row.is_admin),
    isLeader: Boolean(row.is_leader || row.role === 'owner' || row.role === 'leader'),
    affiliateOnly: Boolean(row.affiliate_only),
    onboardingCompleted: Boolean(row.onboarding_completed),
    onboardingCompletedAt: row.onboarding_completed_at
      ? new Date(row.onboarding_completed_at).toISOString()
      : undefined,
    onboardingProgress: row.onboarding_progress || { checkedIds: [] },
    licenseState: row.license_state || '',
    licensedStatus: row.licensed_status || 'unlicensed',
    lifecycleStage: row.lifecycle_stage || (row.onboarding_completed ? 'active' : 'onboarding'),
    writingNumbers: row.writing_numbers || {},
    carrierConfig: row.carrier_config || {},
    agencyLogo: row.agency_logo || '',
    brandingLocked: Boolean(row.branding_locked),
    studyProgress: row.study_progress || { attempts: [], mastery: {}, questionStats: {}, passTargetPct: 70 },
    avatarData: row.avatar_data || '',
    carrierContacts: Array.isArray(row.carrier_contacts) ? row.carrier_contacts : [],
    joinedAt: row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : '',
  };
}

export function rowToApplication(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    state: row.state,
    licensedStatus: row.licensed_status,
    npn: row.npn || '',
    availability: row.availability,
    experience: row.experience || '',
    referredBy: row.referred_by || '',
    referredByLeaderId: row.referred_by_leader_id || undefined,
    monthlyIncomeGoal: row.monthly_income_goal || '',
    whyInsurance: row.why_insurance || '',
    status: row.status,
    adminNotes: row.admin_notes || '',
    linkedUserId: row.linked_user_id || undefined,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : '',
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : '',
  };
}

export async function getDownlineIds(pool, rootUserId) {
  const res = await pool.query(
    `
    WITH RECURSIVE downline AS (
      SELECT id, ARRAY[id] AS path FROM users WHERE id = $1
      UNION ALL
      SELECT u.id, d.path || u.id FROM users u
      INNER JOIN downline d ON u.upline_id = d.id
      WHERE NOT (u.id = ANY(d.path))
    )
    SELECT id FROM downline;
    `,
    [rootUserId]
  );
  return res.rows.map((r) => r.id);
}

/**
 * Resolves effective agency branding by walking up the upline chain (cycle-safe, max 32 hops).
 * If any ancestor has `branding_locked = TRUE`, the HIGHEST locking ancestor controls
 * agencyName & agencyLogo for every user beneath them.
 */
export async function resolveEffectiveBranding(pool, userRow) {
  if (!userRow) return null;
  const fallback = {
    agencyName: userRow.agency_name || userRow.agencyName || 'Independent Agency',
    agencyLogo: userRow.agency_logo ?? userRow.agencyLogo ?? '',
    brandingLocked: Boolean(userRow.branding_locked ?? userRow.brandingLocked),
    brandingLockedByUpline: false,
    brandingLockedByUserId: null,
    brandingLockedByName: null,
  };
  const startUplineId = userRow.upline_id ?? userRow.uplineId ?? null;
  if (!pool || !startUplineId) return fallback;

  try {
    const chainRes = await pool.query(
      `
      WITH RECURSIVE chain AS (
        SELECT id, name, agency_name, agency_logo, upline_id, branding_locked, 1 AS depth, ARRAY[id] AS path
        FROM users
        WHERE id = $1
        UNION ALL
        SELECT u.id, u.name, u.agency_name, u.agency_logo, u.upline_id, u.branding_locked, c.depth + 1, c.path || u.id
        FROM users u
        INNER JOIN chain c ON u.id = c.upline_id
        WHERE NOT (u.id = ANY(c.path)) AND c.depth < 32
      )
      SELECT id, name, agency_name, agency_logo, branding_locked, depth
      FROM chain
      WHERE branding_locked = TRUE
      ORDER BY depth DESC
      LIMIT 1
      `,
      [startUplineId]
    );
    const locker = chainRes.rows[0];
    if (!locker) return fallback;
    return {
      agencyName: locker.agency_name || 'Independent Agency',
      agencyLogo: locker.agency_logo || '',
      brandingLocked: fallback.brandingLocked,
      brandingLockedByUpline: true,
      brandingLockedByUserId: locker.id,
      brandingLockedByName: locker.name || locker.agency_name || 'Upline Agency',
    };
  } catch {
    return fallback;
  }
}
