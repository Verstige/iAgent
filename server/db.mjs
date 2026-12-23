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
      agency_name TEXT NOT NULL DEFAULT 'Family First Life',
      phone TEXT NOT NULL DEFAULT '',
      npn TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'leader', 'agent')),
      comp_level INTEGER NOT NULL DEFAULT 100,
      upline_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      invite_code TEXT UNIQUE NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      appearance TEXT NOT NULL DEFAULT 'dark',
      default_mode TEXT NOT NULL DEFAULT 'agent',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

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

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_owner_id ON tasks(owner_id);
  `);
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
    appearance: row.appearance || 'dark',
    defaultMode: row.default_mode || 'agent',
    joinedAt: row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : '',
  };
}

export async function getDownlineIds(pool, rootUserId) {
  const res = await pool.query(
    `
    WITH RECURSIVE downline AS (
      SELECT id FROM users WHERE id = $1
      UNION ALL
      SELECT u.id FROM users u
      INNER JOIN downline d ON u.upline_id = d.id
    )
    SELECT id FROM downline;
    `,
    [rootUserId]
  );
  return res.rows.map((r) => r.id);
}
