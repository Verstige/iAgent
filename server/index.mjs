import express from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearSessionCookie,
  createSession,
  hashPassword,
  makeId,
  makeInviteCode,
  resolveUser,
  setSessionCookie,
  verifyPassword,
} from './auth.mjs';
import { createPool, getDownlineIds, initSchema, rowToUser } from './db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../dist');

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const pool = createPool();

// Trust Railway's reverse proxy for Secure cookies & IP logging
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(express.json({ limit: '2mb' }));

// Simple in-memory rate limit for auth endpoints
const authHits = new Map();
function authRateLimit(req, res, next) {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const windowMs = 60_000;
  const maxAttempts = 25;
  const bucket = (authHits.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (bucket.length >= maxAttempts) {
    return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
  }
  bucket.push(now);
  authHits.set(ip, bucket);
  next();
}

function requireDb(req, res, next) {
  if (!pool) {
    return res.status(503).json({
      error: 'Cloud database is not configured on this server. Set DATABASE_URL to enable accounts.',
    });
  }
  next();
}

async function requireAuth(req, res, next) {
  try {
    const resolved = await resolveUser(pool, req);
    if (!resolved) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    req.user = resolved.user;
    req.sessionTokenHash = resolved.tokenHash;
    next();
  } catch (err) {
    console.error('[auth]', err);
    return res.status(500).json({ error: 'Authentication check failed' });
  }
}

// Health check
app.get('/api/health', async (_req, res) => {
  if (!pool) return res.json({ ok: true, db: false, mode: 'no-db' });
  try {
    await pool.query('SELECT 1');
    return res.json({ ok: true, db: true });
  } catch (err) {
    console.error('[health]', err.message);
    return res.status(500).json({ ok: false, db: false });
  }
});

// Public invite code lookup (shows only inviter name & agency)
app.get('/api/invites/:code', requireDb, async (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Invite code required' });
  try {
    const q = await pool.query(
      'SELECT name, agency_name, role FROM users WHERE UPPER(invite_code) = $1 AND active = TRUE LIMIT 1',
      [code]
    );
    if (q.rowCount === 0) return res.status(404).json({ error: 'Invite code not found' });
    return res.json({
      valid: true,
      uplineName: q.rows[0].name,
      agencyName: q.rows[0].agency_name,
    });
  } catch (err) {
    console.error('[invite lookup]', err);
    return res.status(500).json({ error: 'Could not verify invite code' });
  }
});

// Sign Up
app.post('/api/auth/signup', authRateLimit, requireDb, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const name = String(req.body?.name || '').trim();
  const agencyName = String(req.body?.agencyName || '').trim() || 'Family First Life';
  const npn = String(req.body?.npn || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const inviteCodeInput = String(req.body?.inviteCode || '').trim().toUpperCase();

  if (!name || name.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name.' });
  }
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  try {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    let uplineId = null;
    let role = 'owner';
    let compLevel = 100;
    let finalAgency = agencyName;

    if (inviteCodeInput) {
      const inv = await pool.query(
        'SELECT id, agency_name FROM users WHERE UPPER(invite_code) = $1 AND active = TRUE LIMIT 1',
        [inviteCodeInput]
      );
      if (inv.rowCount === 0) {
        return res.status(400).json({ error: 'That team invite code was not found.' });
      }
      uplineId = inv.rows[0].id;
      finalAgency = inv.rows[0].agency_name || agencyName;
      role = 'agent';
      compLevel = 85;
    }

    const userId = makeId('usr');
    const passwordHash = hashPassword(password);
    const inviteCode = makeInviteCode(name);

    const created = await pool.query(
      `
      INSERT INTO users (id, email, password_hash, name, agency_name, phone, npn, role, comp_level, upline_id, invite_code, appearance)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'dark')
      RETURNING *
      `,
      [userId, email, passwordHash, name, finalAgency, phone, npn, role, compLevel, uplineId, inviteCode]
    );

    const token = await createSession(pool, userId);
    setSessionCookie(res, token);

    return res.status(201).json({
      user: rowToUser(created.rows[0]),
    });
  } catch (err) {
    console.error('[signup]', err);
    return res.status(500).json({ error: 'Could not create account.' });
  }
});

// Log In
app.post('/api/auth/login', authRateLimit, requireDb, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    const q = await pool.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [email]);
    if (q.rowCount === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const row = q.rows[0];
    if (!row.active) {
      return res.status(403).json({ error: 'This account has been deactivated by your agency.' });
    }
    if (!verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = await createSession(pool, row.id);
    setSessionCookie(res, token);

    return res.json({ user: rowToUser(row) });
  } catch (err) {
    console.error('[login]', err);
    return res.status(500).json({ error: 'Could not sign in.' });
  }
});

// Log Out
app.post('/api/auth/logout', async (req, res) => {
  try {
    if (pool) {
      const resolved = await resolveUser(pool, req);
      if (resolved) {
        await pool.query('DELETE FROM sessions WHERE token_hash = $1', [resolved.tokenHash]);
      }
    }
  } catch (err) {
    console.error('[logout]', err);
  }
  clearSessionCookie(res);
  return res.json({ ok: true });
});

// Update own profile & settings
app.patch('/api/me', requireDb, requireAuth, async (req, res) => {
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : req.user.name;
  const agencyName =
    req.body?.agencyName !== undefined ? String(req.body.agencyName).trim() : req.user.agencyName;
  const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : req.user.phone;
  const npn = req.body?.npn !== undefined ? String(req.body.npn).trim() : req.user.npn;
  const appearance =
    req.body?.appearance === 'light' || req.body?.appearance === 'dark'
      ? req.body.appearance
      : req.user.appearance;
  const defaultMode =
    req.body?.defaultMode === 'agent' || req.body?.defaultMode === 'diy'
      ? req.body.defaultMode
      : req.user.defaultMode;

  try {
    const updated = await pool.query(
      `
      UPDATE users
      SET name = $1, agency_name = $2, phone = $3, npn = $4, appearance = $5, default_mode = $6
      WHERE id = $7
      RETURNING *
      `,
      [name || req.user.name, agencyName || 'Family First Life', phone, npn, appearance, defaultMode, req.user.id]
    );
    return res.json({ user: rowToUser(updated.rows[0]) });
  } catch (err) {
    console.error('[patch me]', err);
    return res.status(500).json({ error: 'Could not update profile.' });
  }
});

// Fetch full scoped workspace (user + downline team + scoped clients + private tasks)
app.get('/api/workspace', requireDb, requireAuth, async (req, res) => {
  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);

    const [teamRes, clientsRes, tasksRes] = await Promise.all([
      pool.query(
        'SELECT * FROM users WHERE id = ANY($1::text[]) ORDER BY created_at ASC',
        [downlineIds]
      ),
      pool.query(
        'SELECT data, owner_id FROM clients WHERE owner_id = ANY($1::text[]) ORDER BY updated_at DESC',
        [downlineIds]
      ),
      pool.query(
        'SELECT data FROM tasks WHERE owner_id = $1 ORDER BY updated_at DESC',
        [req.user.id]
      ),
    ]);

    return res.json({
      user: req.user,
      team: teamRes.rows.map(rowToUser),
      clients: clientsRes.rows.map((r) => ({ ...r.data, ownerId: r.owner_id })),
      tasks: tasksRes.rows.map((r) => r.data),
    });
  } catch (err) {
    console.error('[workspace]', err);
    return res.status(500).json({ error: 'Could not load workspace.' });
  }
});

// Upsert Client (authorized if owner OR inside downline)
app.put('/api/clients/:id', requireDb, requireAuth, async (req, res) => {
  const clientId = String(req.params.id || '').trim();
  const payload = req.body;
  if (!clientId || !payload || typeof payload !== 'object') {
    return res.status(400).json({ error: 'Invalid client payload' });
  }

  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);
    const existing = await pool.query('SELECT owner_id FROM clients WHERE id = $1', [clientId]);

    let ownerId = req.user.id;
    if (existing.rowCount > 0) {
      ownerId = existing.rows[0].owner_id;
      if (!downlineIds.includes(ownerId)) {
        return res.status(403).json({ error: 'Not authorized to update this client.' });
      }
    } else if (payload.ownerId && downlineIds.includes(payload.ownerId)) {
      ownerId = payload.ownerId;
    }

    const cleanData = { ...payload, id: clientId, ownerId };
    await pool.query(
      `
      INSERT INTO clients (id, owner_id, data, updated_at)
      VALUES ($1, $2, $3::jsonb, NOW())
      ON CONFLICT (id) DO UPDATE
      SET data = EXCLUDED.data, updated_at = NOW()
      `,
      [clientId, ownerId, JSON.stringify(cleanData)]
    );

    return res.json({ client: cleanData });
  } catch (err) {
    console.error('[put client]', err);
    return res.status(500).json({ error: 'Could not save client.' });
  }
});

// Delete Client
app.delete('/api/clients/:id', requireDb, requireAuth, async (req, res) => {
  const clientId = String(req.params.id || '').trim();
  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);
    const existing = await pool.query('SELECT owner_id FROM clients WHERE id = $1', [clientId]);
    if (existing.rowCount === 0) return res.json({ ok: true });
    if (!downlineIds.includes(existing.rows[0].owner_id)) {
      return res.status(403).json({ error: 'Not authorized to delete this client.' });
    }
    await pool.query('DELETE FROM clients WHERE id = $1', [clientId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[delete client]', err);
    return res.status(500).json({ error: 'Could not delete client.' });
  }
});

// Upsert Task (private per authenticated user)
app.put('/api/tasks/:id', requireDb, requireAuth, async (req, res) => {
  const taskId = String(req.params.id || '').trim();
  const payload = req.body;
  if (!taskId || !payload || typeof payload !== 'object') {
    return res.status(400).json({ error: 'Invalid task payload' });
  }

  try {
    const existing = await pool.query('SELECT owner_id FROM tasks WHERE id = $1', [taskId]);
    if (existing.rowCount > 0 && existing.rows[0].owner_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized to edit this task.' });
    }
    const cleanData = { ...payload, id: taskId };
    await pool.query(
      `
      INSERT INTO tasks (id, owner_id, data, updated_at)
      VALUES ($1, $2, $3::jsonb, NOW())
      ON CONFLICT (id) DO UPDATE
      SET data = EXCLUDED.data, updated_at = NOW()
      `,
      [taskId, req.user.id, JSON.stringify(cleanData)]
    );
    return res.json({ task: cleanData });
  } catch (err) {
    console.error('[put task]', err);
    return res.status(500).json({ error: 'Could not save task.' });
  }
});

// Delete Task
app.delete('/api/tasks/:id', requireDb, requireAuth, async (req, res) => {
  const taskId = String(req.params.id || '').trim();
  try {
    await pool.query('DELETE FROM tasks WHERE id = $1 AND owner_id = $2', [taskId, req.user.id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[delete task]', err);
    return res.status(500).json({ error: 'Could not delete task.' });
  }
});

// Update downline member comp level / role (upline only)
app.patch('/api/team/:id', requireDb, requireAuth, async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);
    if (!downlineIds.includes(targetId)) {
      return res.status(403).json({ error: 'Not authorized to manage this team member.' });
    }
    const compLevel = Math.max(50, Math.min(145, Number(req.body?.compLevel) || 85));
    const updated = await pool.query(
      'UPDATE users SET comp_level = $1 WHERE id = $2 RETURNING *',
      [compLevel, targetId]
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'Member not found' });
    return res.json({ member: rowToUser(updated.rows[0]) });
  } catch (err) {
    console.error('[patch team]', err);
    return res.status(500).json({ error: 'Could not update team member.' });
  }
});

// Serve built Vite frontend
const indexHtmlPath = path.join(distDir, 'index.html');
app.use(express.static(distDir, { dotfiles: 'allow' }));
app.get('/{*splat}', (_req, res) => {
  if (fs.existsSync(indexHtmlPath)) {
    return res.type('html').send(fs.readFileSync(indexHtmlPath, 'utf8'));
  }
  return res.status(404).send('Frontend build not found. Run npm run build.');
});

async function start() {
  try {
    await initSchema(pool);
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`[iAgent] Server listening on http://0.0.0.0:${PORT} (db: ${pool ? 'connected' : 'disabled'})`);
    });
  } catch (err) {
    console.error('[iAgent] Startup failed:', err);
    process.exit(1);
  }
}

start();
