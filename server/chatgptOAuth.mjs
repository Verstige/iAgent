/**
 * ChatGPT Subscription Connect (OAuth device-code) & BYO API Key store.
 *
 * Reuses the exact DaystackOS / DEV-BOT `openai-codex` device-code pattern
 * (packages/adapters/src/pi-oauth.ts & @earendil-works/pi-ai, MIT License):
 *   1. POST https://auth.openai.com/api/accounts/deviceauth/usercode
 *   2. User opens https://auth.openai.com/codex/device and enters user_code
 *   3. Server polls POST https://auth.openai.com/api/accounts/deviceauth/token
 *   4. Exchange authorization_code + code_verifier at /oauth/token
 *   5. Refresh <5m before expiry with account-change guard & terminal-failure retirement
 *
 * Credentials are encrypted at rest per user with AES-256-GCM and are never
 * returned to clients or logged.
 */
import crypto from 'node:crypto';

export const CHATGPT_OAUTH_PROVIDER = 'openai-codex';
export const OPENAI_API_KEY_PROVIDER = 'openai-api-key';

export const OPENAI_CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
export const OPENAI_AUTH_BASE_URL = 'https://auth.openai.com';
export const DEVICE_USER_CODE_URL = `${OPENAI_AUTH_BASE_URL}/api/accounts/deviceauth/usercode`;
export const DEVICE_TOKEN_URL = `${OPENAI_AUTH_BASE_URL}/api/accounts/deviceauth/token`;
export const DEVICE_VERIFICATION_URI = `${OPENAI_AUTH_BASE_URL}/codex/device`;
export const DEVICE_REDIRECT_URI = `${OPENAI_AUTH_BASE_URL}/deviceauth/callback`;
export const OAUTH_TOKEN_URL = `${OPENAI_AUTH_BASE_URL}/oauth/token`;

export const CODEX_BASE_URL = 'https://chatgpt.com/backend-api';
export const CODEX_RESPONSES_URL = `${CODEX_BASE_URL}/codex/responses`;
export const CODEX_MODELS_ENDPOINT = `${CODEX_BASE_URL}/codex/models`;
export const CODEX_CLIENT_VERSION = '0.159.3';
export const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';

export const MIN_OAUTH_VALIDITY_MS = 5 * 60 * 1000;
export const DEVICE_CODE_TIMEOUT_SECONDS = 15 * 60;
const OPENAI_AUTH_CLAIMS_NAMESPACE = 'https://api.openai.com/auth';
const OPENAI_PROFILE_CLAIMS_NAMESPACE = 'https://api.openai.com/profile';

export const DEFAULT_CODEX_MODELS = [
  { id: 'gpt-5.6-luna', name: 'GPT-5.6 Luna' },
  { id: 'gpt-5.6-terra', name: 'GPT-5.6 Terra' },
  { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna' },
  { id: 'gpt-6-sol', name: 'GPT-6 Sol' },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' },
];

export const DEFAULT_OPENAI_API_MODELS = [
  { id: 'gpt-4o-mini', name: 'GPT-4o mini' },
  { id: 'gpt-4o', name: 'GPT-4o' },
  { id: 'gpt-4.1-mini', name: 'GPT-4.1 mini' },
  { id: 'gpt-4.1', name: 'GPT-4.1' },
];

export const DEFAULT_CODEX_MODEL = 'gpt-5.6-luna';
export const DEFAULT_OPENAI_API_MODEL = 'gpt-4o-mini';

const TERMINAL_REFRESH_ERROR_MARKERS = [
  'invalid_grant',
  'refresh_token_expired',
  'refresh_token_reused',
  'refresh_token_invalidated',
];

const TERMINAL_REFRESH_ERROR_PATTERNS = TERMINAL_REFRESH_ERROR_MARKERS.map((marker) => {
  const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [marker, new RegExp(`(^|[^A-Za-z0-9_])${escaped}([^A-Za-z0-9_]|$)`)];
});

const REFRESH_ERROR_STATUS_PATTERNS = [
  /\bHTTP (\d{3})\b/gi,
  /\bstatus[= ](\d{3})\b/gi,
  /\((\d{3})\)/g,
  /^(\d{3})(?=[\s:])/g,
];

const TERMINAL_REFRESH_HTTP_STATUSES = new Set([400, 401, 403]);

export const OAUTH_ACCOUNT_CHANGED_ERROR =
  'The ChatGPT account changed during token refresh. Please reconnect your ChatGPT account.';
export const OAUTH_RECONNECT_REQUIRED_ERROR =
  'Your ChatGPT sign-in expired or was revoked. Please reconnect your account.';

export class RetiredOAuthCredentialError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RetiredOAuthCredentialError';
    this.code = 'oauth_reconnect_required';
  }
}

export class ChatGptEncryptionNotConfiguredError extends Error {
  constructor() {
    super(
      'AI chat credential encryption is not configured on the server. Set CHATGPT_OAUTH_KEY or CAMPAIGN_CREDENTIAL_KEY.'
    );
    this.name = 'ChatGptEncryptionNotConfiguredError';
    this.code = 'encryption_not_configured';
  }
}

function getEncryptionKey(env = process.env) {
  const raw = String(
    env.CHATGPT_OAUTH_ENCRYPTION_KEY ||
      env.CHATGPT_OAUTH_KEY ||
      env.AI_TOKEN_ENCRYPTION_KEY ||
      env.CAMPAIGN_CREDENTIAL_KEY ||
      env.CALENDAR_TOKEN_KEY ||
      ''
  ).trim();
  if (!raw) throw new ChatGptEncryptionNotConfiguredError();
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  return crypto.createHash('sha256').update(raw).digest();
}

export function isEncryptionConfigured(env = process.env) {
  return Boolean(
    String(
      env.CHATGPT_OAUTH_ENCRYPTION_KEY ||
        env.CHATGPT_OAUTH_KEY ||
        env.AI_TOKEN_ENCRYPTION_KEY ||
        env.CAMPAIGN_CREDENTIAL_KEY ||
        env.CALENDAR_TOKEN_KEY ||
        ''
    ).trim()
  );
}

export function encryptCredentialPayload(payload, env = process.env) {
  const key = getEncryptionKey(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('hex'), ciphertext.toString('hex'), tag.toString('hex')].join(':');
}

export function decryptCredentialPayload(sealed, env = process.env) {
  if (!sealed || typeof sealed !== 'string') return null;
  const parts = sealed.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted credential format.');
  }
  const key = getEncryptionKey(env);
  const iv = Buffer.from(parts[1], 'hex');
  const ciphertext = Buffer.from(parts[2], 'hex');
  const tag = Buffer.from(parts[3], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
}

export function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return undefined;
  const parts = token.split('.');
  if (parts.length !== 3) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(parts[1] || '', 'base64url').toString('utf8'));
    return payload && typeof payload === 'object' ? payload : undefined;
  } catch {
    return undefined;
  }
}

function nonBlankString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function oauthCredentialAccountId(credential) {
  const direct = nonBlankString(credential?.accountId);
  if (direct) return direct;
  const payload = decodeJwtPayload(credential?.access);
  if (!payload) return undefined;
  const auth = payload[OPENAI_AUTH_CLAIMS_NAMESPACE];
  return (
    nonBlankString(auth && typeof auth === 'object' ? auth.chatgpt_account_id : undefined) ||
    nonBlankString(payload.chatgpt_account_id)
  );
}

export function oauthCredentialEmail(credential) {
  const payload = decodeJwtPayload(credential?.access);
  if (!payload) return undefined;
  const profile = payload[OPENAI_PROFILE_CLAIMS_NAMESPACE];
  const email =
    nonBlankString(profile && typeof profile === 'object' ? profile.email : undefined) ||
    nonBlankString(payload.email);
  return email && email.includes('@') ? email : undefined;
}

export function oauthCredentialPlanType(credential) {
  const payload = decodeJwtPayload(credential?.access);
  if (!payload) return undefined;
  const auth = payload[OPENAI_AUTH_CLAIMS_NAMESPACE];
  return nonBlankString(auth && typeof auth === 'object' ? auth.chatgpt_plan_type : undefined);
}

export function oauthAccountChange(stored, refreshed) {
  const storedId = stored ? oauthCredentialAccountId(stored) : undefined;
  const refreshedId = oauthCredentialAccountId(refreshed);
  return storedId && refreshedId && storedId !== refreshedId
    ? `stored account ${storedId}, refreshed account ${refreshedId}`
    : undefined;
}

function statusHeader(message) {
  let end = message.length;
  const cutAt = (index, keep = 0) => {
    if (index >= 0) end = Math.min(end, index + keep);
  };
  cutAt(message.indexOf('): '), 1);
  cutAt(message.indexOf(': {'), 1);
  cutAt(message.indexOf('body='), 0);
  cutAt(message.indexOf('stack='), 0);
  const flat = /(\d{3}): /.exec(message);
  if (flat && message.charAt(flat.index - 1) !== '(') {
    end = Math.min(end, flat.index + 3);
  }
  if (/^\d{3}[\s:]/.test(message)) cutAt(message.indexOf(': '), 1);
  return message.slice(0, end);
}

/**
 * Matches Daystack's `terminalOAuthRefreshErrorMarker`: retires only on a
 * terminal marker alongside a 400/401/403 status header, vetoed by any 5xx.
 */
export function terminalOAuthRefreshErrorMarker(error) {
  let marker;
  let terminalStatus = false;
  let serverErrorStatus = false;
  let current = error;
  for (let depth = 0; current !== undefined && current !== null && depth < 10; depth += 1) {
    const message =
      current instanceof Error ? current.message : typeof current === 'string' ? current : '';
    if (!marker) {
      const hit = TERMINAL_REFRESH_ERROR_PATTERNS.find(([, pattern]) => pattern.test(message));
      if (hit) marker = hit[0];
    }
    const header = statusHeader(message);
    for (const pattern of REFRESH_ERROR_STATUS_PATTERNS) {
      pattern.lastIndex = 0;
      for (const match of header.matchAll(pattern)) {
        const status = Number(match[1]);
        if (TERMINAL_REFRESH_HTTP_STATUSES.has(status)) terminalStatus = true;
        else if (status >= 500 && status <= 599) serverErrorStatus = true;
      }
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  return marker !== undefined && terminalStatus && !serverErrorStatus ? marker : undefined;
}

export function sanitizeSecretError(raw) {
  const text = raw instanceof Error ? raw.message : String(raw || 'Authentication error');
  return text
    .replace(/\b(bearer)\s+[^\s,;]+/gi, '$1 [redacted]')
    .replace(/(access_token|refresh_token|authorization|api[_-]?key|token|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, '[redacted-jwt]')
    .slice(0, 260);
}

export function maskAccountId(accountId) {
  const value = String(accountId || '').trim();
  if (!value) return null;
  if (value.length <= 8) return `${value.slice(0, 2)}••••`;
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

export function maskEmail(email) {
  const value = String(email || '').trim();
  const at = value.indexOf('@');
  if (at <= 0) return value ? '••••' : null;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length <= 2) return `${local[0] || '*'}•@${domain}`;
  return `${local.slice(0, 2)}${'•'.repeat(Math.min(4, local.length - 2))}@${domain}`;
}

async function readOAuthTokenResponse(response, operation) {
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `OpenAI Codex token ${operation} failed (${response.status}): ${sanitizeSecretError(text || response.statusText)}`
    );
  }
  const json = await response.json();
  if (!json?.access_token || !json?.refresh_token || typeof json.expires_in !== 'number') {
    throw new Error(`OpenAI Codex token ${operation} response missing required fields.`);
  }
  const token = {
    access: json.access_token,
    refresh: json.refresh_token,
    expires: Date.now() + json.expires_in * 1000,
  };
  const accountId = oauthCredentialAccountId(token);
  if (!accountId) {
    throw new Error('Failed to extract ChatGPT accountId from OAuth token.');
  }
  return {
    type: 'oauth',
    access: token.access,
    refresh: token.refresh,
    expires: token.expires,
    accountId,
  };
}

export async function startCodexDeviceAuth({ fetchImpl = globalThis.fetch, signal } = {}) {
  const response = await fetchImpl(DEVICE_USER_CODE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: OPENAI_CODEX_CLIENT_ID }),
    signal,
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    if (response.status === 404) {
      throw new Error('ChatGPT device-code sign-in is currently unavailable on OpenAI auth.');
    }
    throw new Error(
      `ChatGPT device-code request failed (${response.status}): ${sanitizeSecretError(body || response.statusText)}`
    );
  }
  const json = await response.json();
  const intervalSeconds =
    typeof json?.interval === 'string' ? Number(json.interval.trim()) : json?.interval;
  if (
    !json?.device_auth_id ||
    !json?.user_code ||
    typeof intervalSeconds !== 'number' ||
    !Number.isFinite(intervalSeconds) ||
    intervalSeconds < 0
  ) {
    throw new Error('Invalid device-code response from OpenAI auth.');
  }
  return {
    deviceAuthId: String(json.device_auth_id),
    userCode: String(json.user_code),
    intervalSeconds: Math.max(1, intervalSeconds),
    verificationUri: DEVICE_VERIFICATION_URI,
    expiresInSeconds: DEVICE_CODE_TIMEOUT_SECONDS,
  };
}

export async function pollCodexDeviceAuthOnce(device, { fetchImpl = globalThis.fetch, signal } = {}) {
  const response = await fetchImpl(DEVICE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      device_auth_id: device.deviceAuthId,
      user_code: device.userCode,
    }),
    signal,
  });
  if (response.ok) {
    const json = await response.json();
    if (!json?.authorization_code || !json?.code_verifier) {
      return { status: 'failed', message: 'Invalid device authorization response from OpenAI.' };
    }
    return {
      status: 'complete',
      authorizationCode: String(json.authorization_code),
      codeVerifier: String(json.code_verifier),
    };
  }
  if (response.status === 403 || response.status === 404) {
    return { status: 'pending' };
  }
  const body = await response.text().catch(() => '');
  let errorCode;
  try {
    const parsed = JSON.parse(body);
    const err = parsed?.error;
    errorCode = typeof err === 'object' ? err?.code : err;
  } catch {
    // non-JSON body
  }
  if (errorCode === 'deviceauth_authorization_pending') return { status: 'pending' };
  if (errorCode === 'slow_down') return { status: 'slow_down' };
  return {
    status: 'failed',
    message: `ChatGPT sign-in failed (${response.status}): ${sanitizeSecretError(body || response.statusText)}`,
  };
}

export async function exchangeCodexAuthorizationCode(
  code,
  verifier,
  { fetchImpl = globalThis.fetch, signal, redirectUri = DEVICE_REDIRECT_URI } = {}
) {
  const response = await fetchImpl(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: OPENAI_CODEX_CLIENT_ID,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    }),
    signal,
  });
  return readOAuthTokenResponse(response, 'exchange');
}

export async function refreshCodexAccessToken(
  refreshToken,
  { fetchImpl = globalThis.fetch, signal } = {}
) {
  const response = await fetchImpl(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: OPENAI_CODEX_CLIENT_ID,
    }),
    signal,
  });
  return readOAuthTokenResponse(response, 'refresh');
}

export async function fetchCodexLiveModels(
  credential,
  { fetchImpl = globalThis.fetch, signal } = {}
) {
  const accountId = oauthCredentialAccountId(credential);
  if (!credential?.access || !accountId) return DEFAULT_CODEX_MODELS;
  try {
    const url = new URL(CODEX_MODELS_ENDPOINT);
    url.searchParams.set('client_version', CODEX_CLIENT_VERSION);
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${credential.access}`,
        'chatgpt-account-id': accountId,
        originator: 'iagent',
        Accept: 'application/json',
      },
      signal: signal || AbortSignal.timeout(8000),
    });
    if (!response.ok) return DEFAULT_CODEX_MODELS;
    const json = await response.json();
    const list = Array.isArray(json?.models) ? json.models : Array.isArray(json) ? json : [];
    const models = list
      .filter((m) => m && typeof m.slug === 'string' && m.slug.trim())
      .slice(0, 32)
      .map((m) => ({
        id: String(m.slug).trim(),
        name: String(m.display_name || m.name || m.slug).trim(),
      }));
    return models.length > 0 ? models : DEFAULT_CODEX_MODELS;
  } catch {
    return DEFAULT_CODEX_MODELS;
  }
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new Error('Sign-in cancelled.'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    timer.unref?.();
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason || new Error('Sign-in cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * In-memory per-user device-code session coordinator (matching Daystack's PiOAuthLogins).
 */
export class ChatGptOAuthLogins {
  constructor({
    fetchImpl = globalThis.fetch,
    pollDelayFactor = 1,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.pollDelayFactor = pollDelayFactor;
    this.sessions = new Map();
    this.activeByUser = new Map();
  }

  async begin(userId, { signal } = {}) {
    if (!userId) throw new Error('User ID required to start ChatGPT sign-in.');
    this.cancelForUser(userId);

    const abort = new AbortController();
    if (signal) {
      if (signal.aborted) abort.abort(signal.reason);
      else signal.addEventListener('abort', () => abort.abort(signal.reason), { once: true });
    }

    const device = await startCodexDeviceAuth({ fetchImpl: this.fetchImpl, signal: abort.signal });
    const loginId = `cgpt_${crypto.randomBytes(12).toString('hex')}`;
    const expiresAt = Date.now() + device.expiresInSeconds * 1000;
    const session = {
      loginId,
      userId,
      device,
      abort,
      expiresAt,
      state: 'pending',
      credential: null,
      error: null,
      timer: null,
    };
    session.timer = setTimeout(() => {
      if (session.state === 'pending') {
        session.state = 'error';
        session.error = 'Sign-in code expired. Please try again.';
        session.abort.abort(new Error(session.error));
      }
      this.cleanup(session);
    }, device.expiresInSeconds * 1000);
    session.timer.unref?.();

    this.sessions.set(loginId, session);
    this.activeByUser.set(userId, loginId);

    // Poll in background until authorized, cancelled, or expired.
    void this.#pollLoop(session);

    return {
      loginId,
      provider: CHATGPT_OAUTH_PROVIDER,
      mode: 'device-code',
      userCode: device.userCode,
      verificationUri: device.verificationUri,
      expiresInSeconds: device.expiresInSeconds,
    };
  }

  async #pollLoop(session) {
    let intervalMs = Math.max(1000, session.device.intervalSeconds * 1000) * this.pollDelayFactor;
    while (!session.abort.signal.aborted && Date.now() < session.expiresAt) {
      try {
        await sleepAbortable(intervalMs, session.abort.signal);
        const step = await pollCodexDeviceAuthOnce(session.device, {
          fetchImpl: this.fetchImpl,
          signal: session.abort.signal,
        });
        if (step.status === 'pending') continue;
        if (step.status === 'slow_down') {
          intervalMs = Math.min(30_000, intervalMs + 2000) * this.pollDelayFactor;
          continue;
        }
        if (step.status === 'failed') {
          session.state = 'error';
          session.error = step.message || 'ChatGPT sign-in failed.';
          return;
        }
        if (step.status === 'complete') {
          const credential = await exchangeCodexAuthorizationCode(
            step.authorizationCode,
            step.codeVerifier,
            { fetchImpl: this.fetchImpl, signal: session.abort.signal }
          );
          if (session.abort.signal.aborted) return;
          session.credential = credential;
          session.state = 'ready';
          return;
        }
      } catch (err) {
        if (session.abort.signal.aborted) return;
        session.state = 'error';
        session.error = sanitizeSecretError(err);
        return;
      }
    }
  }

  getStatus(loginId, userId) {
    const session = this.sessions.get(loginId);
    if (!session || session.userId !== userId) {
      return { status: 'error', error: 'Sign-in session not found. Please start again.' };
    }
    if (session.state === 'error') {
      const error = session.error || 'ChatGPT sign-in failed.';
      this.cleanup(session);
      return { status: 'error', error };
    }
    if (session.state === 'ready' && session.credential) {
      return { status: 'ready', credential: session.credential };
    }
    return {
      status: 'pending',
      expiresInSeconds: Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000)),
    };
  }

  consume(loginId, userId) {
    const session = this.sessions.get(loginId);
    if (!session || session.userId !== userId || session.state !== 'ready' || !session.credential) {
      return null;
    }
    const cred = session.credential;
    this.cleanup(session);
    return cred;
  }

  cancel(loginId, userId) {
    const session = this.sessions.get(loginId);
    if (!session || session.userId !== userId) return false;
    session.abort.abort(new Error('Sign-in cancelled.'));
    this.cleanup(session);
    return true;
  }

  cancelForUser(userId) {
    const existingId = this.activeByUser.get(userId);
    if (existingId) this.cancel(existingId, userId);
  }

  cleanup(session) {
    if (session.timer) {
      clearTimeout(session.timer);
      session.timer = null;
    }
    if (this.sessions.get(session.loginId) === session) {
      this.sessions.delete(session.loginId);
    }
    if (this.activeByUser.get(session.userId) === session.loginId) {
      this.activeByUser.delete(session.userId);
    }
  }
}

export async function initChatGptOAuthSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_chat_connections (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK (mode IN ('chatgpt_oauth', 'openai_api_key')),
      provider TEXT NOT NULL,
      account_id_masked TEXT,
      email_masked TEXT,
      plan_hint TEXT,
      default_model TEXT NOT NULL,
      secret_ciphertext TEXT NOT NULL,
      reconnect_required BOOLEAN NOT NULL DEFAULT FALSE,
      retire_reason TEXT,
      expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export function publicConnectionSummary(row, availableModels = null) {
  if (!row) {
    return {
      connected: false,
      mode: null,
      provider: null,
      accountIdMasked: null,
      emailMasked: null,
      planHint: null,
      defaultModel: DEFAULT_CODEX_MODEL,
      reconnectRequired: false,
      retireReason: null,
      expiresAt: null,
      updatedAt: null,
      availableModels: DEFAULT_CODEX_MODELS,
      encryptionConfigured: isEncryptionConfigured(),
    };
  }
  const fallbackModels =
    row.mode === 'openai_api_key' ? DEFAULT_OPENAI_API_MODELS : DEFAULT_CODEX_MODELS;
  return {
    connected: !row.reconnect_required,
    mode: row.mode,
    provider: row.provider,
    accountIdMasked: row.account_id_masked || null,
    emailMasked: row.email_masked || null,
    planHint: row.plan_hint || null,
    defaultModel: row.default_model || fallbackModels[0].id,
    reconnectRequired: Boolean(row.reconnect_required),
    retireReason: row.retire_reason || null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    availableModels: availableModels && availableModels.length > 0 ? availableModels : fallbackModels,
    encryptionConfigured: isEncryptionConfigured(),
  };
}

export async function getStoredChatConnection(pool, userId) {
  const res = await pool.query('SELECT * FROM ai_chat_connections WHERE user_id = $1 LIMIT 1', [
    userId,
  ]);
  return res.rows[0] || null;
}

export async function saveChatGptOAuthConnection(pool, userId, credential, { defaultModel, env = process.env } = {}) {
  const accountId = oauthCredentialAccountId(credential);
  const email = oauthCredentialEmail(credential);
  const planHint = oauthCredentialPlanType(credential) || 'ChatGPT Plus/Pro';
  const model = nonBlankString(defaultModel) || DEFAULT_CODEX_MODEL;
  const sealed = encryptCredentialPayload({ kind: 'oauth', credential }, env);
  const expiresAt = credential.expires ? new Date(credential.expires) : null;

  const res = await pool.query(
    `
    INSERT INTO ai_chat_connections (
      user_id, mode, provider, account_id_masked, email_masked, plan_hint,
      default_model, secret_ciphertext, reconnect_required, retire_reason, expires_at, updated_at
    ) VALUES ($1, 'chatgpt_oauth', $2, $3, $4, $5, $6, $7, FALSE, NULL, $8, NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      mode = 'chatgpt_oauth',
      provider = EXCLUDED.provider,
      account_id_masked = EXCLUDED.account_id_masked,
      email_masked = EXCLUDED.email_masked,
      plan_hint = EXCLUDED.plan_hint,
      default_model = EXCLUDED.default_model,
      secret_ciphertext = EXCLUDED.secret_ciphertext,
      reconnect_required = FALSE,
      retire_reason = NULL,
      expires_at = EXCLUDED.expires_at,
      updated_at = NOW()
    RETURNING *
    `,
    [
      userId,
      CHATGPT_OAUTH_PROVIDER,
      maskAccountId(accountId),
      maskEmail(email),
      planHint,
      model,
      sealed,
      expiresAt,
    ]
  );
  return res.rows[0];
}

export async function saveOpenAiApiKeyConnection(pool, userId, apiKey, { defaultModel, env = process.env } = {}) {
  const trimmed = String(apiKey || '').trim();
  if (!trimmed || trimmed.length < 12 || !trimmed.startsWith('sk-')) {
    throw new Error('Enter a valid OpenAI API key starting with sk-.');
  }
  const model = nonBlankString(defaultModel) || DEFAULT_OPENAI_API_MODEL;
  const sealed = encryptCredentialPayload({ kind: 'api_key', key: trimmed }, env);
  const maskedKey = `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;

  const res = await pool.query(
    `
    INSERT INTO ai_chat_connections (
      user_id, mode, provider, account_id_masked, email_masked, plan_hint,
      default_model, secret_ciphertext, reconnect_required, retire_reason, expires_at, updated_at
    ) VALUES ($1, 'openai_api_key', $2, $3, NULL, 'OpenAI API Key (BYO)', $4, $5, FALSE, NULL, NULL, NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      mode = 'openai_api_key',
      provider = EXCLUDED.provider,
      account_id_masked = EXCLUDED.account_id_masked,
      email_masked = NULL,
      plan_hint = EXCLUDED.plan_hint,
      default_model = EXCLUDED.default_model,
      secret_ciphertext = EXCLUDED.secret_ciphertext,
      reconnect_required = FALSE,
      retire_reason = NULL,
      expires_at = NULL,
      updated_at = NOW()
    RETURNING *
    `,
    [userId, OPENAI_API_KEY_PROVIDER, maskedKey, model, sealed]
  );
  return res.rows[0];
}

export async function updateChatConnectionModel(pool, userId, model) {
  const clean = nonBlankString(model);
  if (!clean || clean.length > 80) throw new Error('Invalid model identifier.');
  const res = await pool.query(
    `UPDATE ai_chat_connections SET default_model = $2, updated_at = NOW() WHERE user_id = $1 RETURNING *`,
    [userId, clean]
  );
  return res.rows[0] || null;
}

export async function retireChatConnection(pool, userId, reason) {
  await pool.query(
    `UPDATE ai_chat_connections
     SET reconnect_required = TRUE, retire_reason = $2, updated_at = NOW()
     WHERE user_id = $1`,
    [userId, String(reason || 'revoked').slice(0, 120)]
  );
}

export async function deleteChatConnection(pool, userId) {
  await pool.query('DELETE FROM ai_chat_connections WHERE user_id = $1', [userId]);
}

/**
 * Resolves a live access token / API key for the user's connection, refreshing
 * ChatGPT OAuth tokens when within MIN_OAUTH_VALIDITY_MS of expiry and
 * guarding against account switches and terminal refresh revocations.
 */
export async function resolveActiveChatAuth(
  pool,
  userId,
  { fetchImpl = globalThis.fetch, now = Date.now(), env = process.env, signal } = {}
) {
  const row = await getStoredChatConnection(pool, userId);
  if (!row) return null;
  if (row.reconnect_required) {
    throw new RetiredOAuthCredentialError(OAUTH_RECONNECT_REQUIRED_ERROR);
  }
  const secret = decryptCredentialPayload(row.secret_ciphertext, env);
  if (!secret) return null;

  if (secret.kind === 'api_key') {
    return {
      mode: 'openai_api_key',
      provider: OPENAI_API_KEY_PROVIDER,
      apiKey: secret.key,
      accountId: null,
      model: row.default_model || DEFAULT_OPENAI_API_MODEL,
      url: OPENAI_RESPONSES_URL,
    };
  }

  let credential = secret.credential;
  if (!credential?.access || !credential?.refresh) {
    await retireChatConnection(pool, userId, 'malformed_credential');
    throw new RetiredOAuthCredentialError(OAUTH_RECONNECT_REQUIRED_ERROR);
  }

  if ((credential.expires || 0) - now < MIN_OAUTH_VALIDITY_MS) {
    let refreshed;
    try {
      refreshed = await refreshCodexAccessToken(credential.refresh, { fetchImpl, signal });
    } catch (error) {
      const marker = terminalOAuthRefreshErrorMarker(error);
      if (marker) {
        await retireChatConnection(pool, userId, `terminal_refresh:${marker}`);
        throw new RetiredOAuthCredentialError(OAUTH_RECONNECT_REQUIRED_ERROR);
      }
      throw error;
    }
    const accountChanged = oauthAccountChange(credential, refreshed);
    if (accountChanged) {
      await retireChatConnection(pool, userId, 'account_changed');
      throw new RetiredOAuthCredentialError(OAUTH_ACCOUNT_CHANGED_ERROR);
    }
    credential = refreshed;
    await saveChatGptOAuthConnection(pool, userId, credential, {
      defaultModel: row.default_model,
      env,
    });
  }

  const accountId = oauthCredentialAccountId(credential);
  if (!accountId) {
    await retireChatConnection(pool, userId, 'missing_account_id');
    throw new RetiredOAuthCredentialError(OAUTH_RECONNECT_REQUIRED_ERROR);
  }

  return {
    mode: 'chatgpt_oauth',
    provider: CHATGPT_OAUTH_PROVIDER,
    apiKey: credential.access,
    accountId,
    model: row.default_model || DEFAULT_CODEX_MODEL,
    url: CODEX_RESPONSES_URL,
  };
}
