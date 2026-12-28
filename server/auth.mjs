import crypto from 'node:crypto';
import { resolveEffectiveBranding, rowToUser } from './db.mjs';

const COOKIE_NAME = 'iagent_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function makeToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function makeInviteCode(name) {
  const initials = String(name || 'AG')
    .trim()
    .split(/\s+/)
    .map((s) => s[0]?.toUpperCase().replace(/[^A-Z0-9]/g, '') || '')
    .join('')
    .slice(0, 2) || 'AG';
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
  return `IAG-${initials}-${rand}`;
}

export function makeId(prefix = 'id') {
  return `${prefix}-${crypto.randomBytes(8).toString('hex')}`;
}

export function parseCookies(req) {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const map = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    map[k] = decodeURIComponent(v);
  }
  return map;
}

export function getTokenFromRequest(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(req);
  return cookies[COOKIE_NAME] || null;
}

export function setSessionCookie(res, token) {
  const isProd = process.env.NODE_ENV === 'production';
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isProd) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

export async function createSession(pool, userId) {
  const token = makeToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await pool.query(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
    [tokenHash, userId, expiresAt]
  );
  return token;
}

export async function resolveUser(pool, req) {
  const token = getTokenFromRequest(req);
  if (!token || !pool) return null;
  const tokenHash = hashToken(token);
  const res = await pool.query(
    `
    SELECT u.* FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.active = TRUE
    LIMIT 1
    `,
    [tokenHash]
  );
  if (res.rowCount === 0) return null;
  const user = rowToUser(res.rows[0]);
  const branding = await resolveEffectiveBranding(pool, res.rows[0]);
  return {
    user: {
      ...user,
      agencyName: branding.agencyName,
      agencyLogo: branding.agencyLogo,
      brandingLocked: branding.brandingLocked,
      brandingLockedByUpline: branding.brandingLockedByUpline,
      brandingLockedByName: branding.brandingLockedByName || undefined,
    },
    tokenHash,
  };
}
