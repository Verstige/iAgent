import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { getAppUrl } from './appUrl.mjs';

const DEFAULT_GRAPH_VERSION = 'v22.0';
const OAUTH_STATE_TTL_MINUTES = 10;
const MAX_RETRY_ATTEMPTS = 3;

export const META_PUBLISH_SCOPES = Object.freeze({
  facebook_page: 'pages_manage_posts',
  instagram_business: 'instagram_content_publish',
});

export const META_INSIGHTS_SCOPES = Object.freeze({
  facebook_page: 'pages_read_engagement',
  instagram_business: 'instagram_manage_insights',
});

export const META_BASE_ACCOUNT_SCOPES = Object.freeze(['pages_show_list']);

export const META_RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);

export const NETWORK_RULES = Object.freeze({
  facebook_page: {
    label: 'Facebook Page',
    maxCaptionChars: 63206,
    maxHashtags: 30,
    requiresMedia: false,
    supportedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
    recommendedAspect: '4:5 or 1:1',
  },
  instagram_business: {
    label: 'Instagram professional',
    maxCaptionChars: 2200,
    maxHashtags: 30,
    requiresMedia: true,
    supportedMediaTypes: ['image/jpeg', 'image/png'],
    recommendedAspect: '4:5 (1080×1350), 1:1, or 9:16',
  },
});

export class SocialEncryptionNotConfiguredError extends Error {
  constructor() {
    super(
      'Social token encryption is not configured on the server. Set SOCIAL_TOKEN_ENCRYPTION_KEY (64 hex chars recommended).'
    );
    this.name = 'SocialEncryptionNotConfiguredError';
    this.code = 'encryption_not_configured';
  }
}

function rawEncryptionKey(env = process.env) {
  return String(
    env.SOCIAL_TOKEN_ENCRYPTION_KEY || env.SOCIAL_OAUTH_KEY || ''
  ).trim();
}

export function isSocialEncryptionConfigured(env = process.env) {
  return rawEncryptionKey(env).length > 0;
}

function getSocialEncryptionKey(env = process.env) {
  const raw = rawEncryptionKey(env);
  if (!raw) throw new SocialEncryptionNotConfiguredError();
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  return createHash('sha256').update(raw).digest();
}

export function encryptMetaToken(payload, env = process.env) {
  const key = getSocialEncryptionKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('hex'), ciphertext.toString('hex'), tag.toString('hex')].join(':');
}

export function decryptMetaToken(sealed, env = process.env) {
  if (!sealed || typeof sealed !== 'string') return null;
  const parts = sealed.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted social token format.');
  }
  const key = getSocialEncryptionKey(env);
  const iv = Buffer.from(parts[1], 'hex');
  const ciphertext = Buffer.from(parts[2], 'hex');
  const tag = Buffer.from(parts[3], 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
}

export function hashOAuthState(state) {
  return createHash('sha256').update(String(state || '')).digest('hex');
}

function parseScopes(value) {
  return Array.from(
    new Set(
      String(value || '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[a-z0-9_]+$/i.test(s))
    )
  );
}

export function getMetaConfig(env = process.env) {
  const appId = String(env.META_APP_ID || '').trim();
  const appSecret = String(env.META_APP_SECRET || '').trim();
  const redirectUri = String(env.META_REDIRECT_URI || '').trim();
  const rawVersion = String(env.META_GRAPH_API_VERSION || DEFAULT_GRAPH_VERSION).trim();
  const graphVersion = /^v\d+\.\d+$/.test(rawVersion) ? rawVersion : DEFAULT_GRAPH_VERSION;
  const approvedScopes = parseScopes(env.META_APPROVED_SCOPES);
  const encryptionConfigured = isSocialEncryptionConfigured(env);
  const publishingFlagEnabled = String(env.SOCIAL_META_PUBLISHING_ENABLED || '').toLowerCase() === 'true';

  const missingConfig = [];
  if (!appId) missingConfig.push('META_APP_ID');
  if (!appSecret) missingConfig.push('META_APP_SECRET');
  if (!redirectUri) missingConfig.push('META_REDIRECT_URI');
  if (!encryptionConfigured) missingConfig.push('SOCIAL_TOKEN_ENCRYPTION_KEY');

  const oauthConfigured = missingConfig.length === 0;
  const hasScopes = approvedScopes.length > 0;
  const facebookPublishScopeApproved = approvedScopes.includes(META_PUBLISH_SCOPES.facebook_page);
  const instagramPublishScopeApproved = approvedScopes.includes(META_PUBLISH_SCOPES.instagram_business);
  const facebookInsightsScopeApproved = approvedScopes.includes(META_INSIGHTS_SCOPES.facebook_page);
  const instagramInsightsScopeApproved = approvedScopes.includes(META_INSIGHTS_SCOPES.instagram_business);

  const publishingEnabled =
    publishingFlagEnabled &&
    oauthConfigured &&
    (facebookPublishScopeApproved || instagramPublishScopeApproved);

  return {
    appId,
    appSecret,
    redirectUri,
    graphVersion,
    graphBaseUrl: `https://graph.facebook.com/${graphVersion}`,
    dialogBaseUrl: `https://www.facebook.com/${graphVersion}/dialog/oauth`,
    approvedScopes,
    encryptionConfigured,
    oauthConfigured,
    hasScopes,
    publishingFlagEnabled,
    publishingEnabled,
    capabilities: {
      facebook_page: {
        publish: publishingFlagEnabled && oauthConfigured && facebookPublishScopeApproved,
        insights: oauthConfigured && facebookInsightsScopeApproved,
        publishScope: META_PUBLISH_SCOPES.facebook_page,
        insightsScope: META_INSIGHTS_SCOPES.facebook_page,
      },
      instagram_business: {
        publish: publishingFlagEnabled && oauthConfigured && instagramPublishScopeApproved,
        insights: oauthConfigured && instagramInsightsScopeApproved,
        publishScope: META_PUBLISH_SCOPES.instagram_business,
        insightsScope: META_INSIGHTS_SCOPES.instagram_business,
      },
    },
    missingConfig,
  };
}

export function publicMetaConfig(config) {
  return {
    provider: 'meta',
    graphVersion: config.graphVersion,
    oauthConfigured: config.oauthConfigured,
    encryptionConfigured: config.encryptionConfigured,
    hasApprovedScopes: config.hasScopes,
    approvedScopes: config.approvedScopes,
    publishingFlagEnabled: config.publishingFlagEnabled,
    publishingEnabled: config.publishingEnabled,
    capabilities: config.capabilities,
    missingConfig: config.missingConfig,
    requiredEnvVars: [
      'META_APP_ID',
      'META_APP_SECRET',
      'META_REDIRECT_URI',
      'SOCIAL_TOKEN_ENCRYPTION_KEY',
      'META_APPROVED_SCOPES',
    ],
    networkRules: NETWORK_RULES,
  };
}

export function parseMetaRateLimit(headers, errorPayload) {
  const retryAfterHeader = headers?.get?.('retry-after');
  const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
  const appUsageRaw = headers?.get?.('x-app-usage');
  const pageUsageRaw = headers?.get?.('x-page-usage');
  const parseJsonHeader = (raw) => {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };
  const appUsage = parseJsonHeader(appUsageRaw);
  const pageUsage = parseJsonHeader(pageUsageRaw);
  const errorCode = Number(errorPayload?.error?.code ?? errorPayload?.code ?? NaN);
  const isRateLimited =
    Number.isFinite(errorCode) && META_RATE_LIMIT_CODES.has(errorCode);
  let retryMs = 60_000;
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    retryMs = Math.min(Math.max(retryAfterSeconds * 1000, 15_000), 3_600_000);
  } else if (isRateLimited) {
    retryMs = 5 * 60_000;
  }
  return {
    isRateLimited,
    errorCode: Number.isFinite(errorCode) ? errorCode : null,
    retryAt: isRateLimited ? new Date(Date.now() + retryMs).toISOString() : null,
    appUsage,
    pageUsage,
  };
}

export function computeBackoffDate(attempts, baseMs = 60_000, retryAfterIso = null) {
  if (retryAfterIso) {
    const parsed = new Date(retryAfterIso);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
      return parsed.toISOString();
    }
  }
  const safeAttempts = Math.max(1, Number(attempts) || 1);
  const delay = Math.min(baseMs * Math.pow(2, safeAttempts - 1), 60 * 60_000);
  return new Date(Date.now() + delay).toISOString();
}

export function validateNetworkDraft({ provider, caption, mediaUrl, mediaType, compliance }) {
  const rule = NETWORK_RULES[provider];
  if (!rule) {
    return {
      ok: false,
      errors: [`Unsupported network: ${String(provider || '')}`],
      warnings: [],
      stats: { captionLength: 0, hashtagCount: 0, hasMedia: false },
    };
  }
  const text = String(caption || '');
  const trimmed = text.trim();
  const hashtags = text.match(/#[a-zA-Z0-9_]+/g) || [];
  const cleanMediaUrl = String(mediaUrl || '').trim();
  const hasMedia = Boolean(cleanMediaUrl);
  const errors = [];
  const warnings = [];

  if (!trimmed) {
    errors.push('Caption or post copy is required.');
  }
  if (text.length > rule.maxCaptionChars) {
    errors.push(`Caption exceeds ${rule.label} limit (${text.length}/${rule.maxCaptionChars} characters).`);
  }
  if (hashtags.length > rule.maxHashtags) {
    errors.push(`Too many hashtags for ${rule.label} (${hashtags.length}/${rule.maxHashtags}).`);
  }
  if (rule.requiresMedia && !hasMedia) {
    errors.push(`${rule.label} feed posts require a publicly accessible HTTPS media URL.`);
  }
  if (hasMedia) {
    let validUrl = false;
    try {
      const parsed = new URL(cleanMediaUrl);
      validUrl = parsed.protocol === 'https:';
    } catch {
      validUrl = false;
    }
    if (!validUrl) {
      errors.push('Media URL must be a valid https:// URL for Meta publishing.');
    }
  }
  if (mediaType && !rule.supportedMediaTypes.includes(String(mediaType))) {
    warnings.push(`Media type "${mediaType}" may not be supported on ${rule.label}. Recommended: ${rule.supportedMediaTypes.join(', ')}.`);
  }
  if (!compliance?.approved) {
    warnings.push('Compliance review is not marked approved. Confirm carrier/IMO and state rules before publishing.');
  }
  if (/\b(guarantee[ds]?|government[- ]sponsored|medicare approved|free life insurance)\b/i.test(text)) {
    warnings.push('Copy contains regulated insurance phrasing (e.g., guarantee/government/Medicare/free). Verify carrier and state advertising approval.');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      captionLength: text.length,
      maxCaptionChars: rule.maxCaptionChars,
      hashtagCount: hashtags.length,
      maxHashtags: rule.maxHashtags,
      hasMedia,
      recommendedAspect: rule.recommendedAspect,
    },
  };
}

export function sanitizeAccountRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    provider: row.provider,
    externalAccountId: row.external_account_id,
    parentPageId: row.parent_page_id || null,
    displayName: row.display_name || '',
    username: row.username || null,
    profilePictureUrl: row.profile_picture_url || null,
    status: row.status,
    grantedScopes: Array.isArray(row.granted_scopes) ? row.granted_scopes : [],
    tokenExpiresAt: row.token_expires_at || null,
    hasToken: Boolean(row.token_ciphertext || row.has_token),
    lastSyncAt: row.last_sync_at || null,
    lastError: row.last_error || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

export function sanitizeJobRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    itemId: row.item_id || null,
    accountId: row.account_id || null,
    provider: row.provider,
    networkLabel: row.network_label || NETWORK_RULES[row.provider]?.label || row.provider,
    status: row.status,
    idempotencyKey: row.idempotency_key || null,
    caption: row.caption || '',
    mediaUrl: row.media_url || null,
    providerPostId: row.provider_post_id || null,
    providerPermalink: row.provider_permalink || null,
    attempts: Number(row.attempts) || 0,
    maxAttempts: Number(row.max_attempts) || MAX_RETRY_ATTEMPTS,
    nextRetryAt: row.next_retry_at || null,
    rateLimitResetAt: row.rate_limit_reset_at || null,
    errorCode: row.error_code || null,
    errorMessage: row.error_message || null,
    complianceSnapshot: row.compliance_snapshot || null,
    ownerConfirmedAt: row.owner_confirmed_at || null,
    publishedAt: row.published_at || null,
    lastReconciledAt: row.last_reconciled_at || null,
    metrics: row.metrics || null,
    metricsSyncedAt: row.metrics_synced_at || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function safeErrorMessage(raw) {
  const s = String(raw || '').replace(/access_token=[^&\s]+/gi, 'access_token=[redacted]');
  return s.slice(0, 300);
}

export async function recordSocialAudit(pool, { ownerId, entityType, entityId, action, details = {} }) {
  if (!pool || !ownerId) return;
  try {
    await pool.query(
      `INSERT INTO social_studio_audit(id,owner_id,entity_type,entity_id,action,details)
       VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
      [randomUUID(), ownerId, String(entityType || 'item').slice(0, 40), String(entityId || '').slice(0, 120), String(action || '').slice(0, 60), JSON.stringify(details || {})]
    );
  } catch (e) {
    console.error('[social-audit]', safeErrorMessage(e?.message));
  }
}

export async function initSocialMetaSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS social_oauth_states (
      state_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_hash TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'meta',
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS social_oauth_states_expires_idx ON social_oauth_states(expires_at);

    CREATE TABLE IF NOT EXISTS social_connected_accounts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('facebook_page','instagram_business')),
      external_account_id TEXT NOT NULL,
      parent_page_id TEXT,
      display_name TEXT NOT NULL DEFAULT '',
      username TEXT,
      profile_picture_url TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','revoked','error')),
      granted_scopes JSONB NOT NULL DEFAULT '[]',
      token_ciphertext TEXT NOT NULL DEFAULT '',
      token_expires_at TIMESTAMPTZ,
      last_sync_at TIMESTAMPTZ,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_id, provider, external_account_id)
    );
    CREATE INDEX IF NOT EXISTS social_connected_accounts_owner_idx
      ON social_connected_accounts(owner_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS social_publish_jobs (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_id TEXT REFERENCES social_studio_items(id) ON DELETE SET NULL,
      account_id TEXT REFERENCES social_connected_accounts(id) ON DELETE SET NULL,
      provider TEXT NOT NULL CHECK (provider IN ('facebook_page','instagram_business')),
      network_label TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('draft_confirmed','pending','publishing','published','failed','rate_limited','cancelled')),
      idempotency_key TEXT UNIQUE,
      caption TEXT NOT NULL DEFAULT '',
      media_url TEXT,
      provider_post_id TEXT,
      provider_permalink TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT ${MAX_RETRY_ATTEMPTS},
      next_retry_at TIMESTAMPTZ,
      rate_limit_reset_at TIMESTAMPTZ,
      error_code TEXT,
      error_message TEXT,
      compliance_snapshot JSONB,
      owner_confirmed_at TIMESTAMPTZ,
      confirmed_by TEXT,
      published_at TIMESTAMPTZ,
      last_reconciled_at TIMESTAMPTZ,
      metrics JSONB,
      metrics_synced_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS social_publish_jobs_owner_idx
      ON social_publish_jobs(owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS social_studio_audit (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      details JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS social_studio_audit_owner_idx
      ON social_studio_audit(owner_id, created_at DESC);
  `);
}

async function metaFetchJson(fetchImpl, url, options = {}) {
  const response = await fetchImpl(url, options);
  let body = {};
  try {
    body = await response.json();
  } catch {
    body = {};
  }
  const rateLimit = parseMetaRateLimit(response.headers, body);
  return { ok: response.ok, status: response.status, body, headers: response.headers, rateLimit };
}

function redirectToSocial(res, params = {}) {
  const target = new URL('/', getAppUrl());
  target.searchParams.set('tab', 'social');
  for (const [k, v] of Object.entries(params)) {
    if (v != null && String(v).trim()) target.searchParams.set(k, String(v).slice(0, 120));
  }
  return res.redirect(302, target.toString());
}

export function mountSocialMeta(app, pool, requireDb, requireAuth, deps = {}) {
  const guard = [requireDb, requireAuth];
  const getEnv = deps.getEnv || (() => process.env);
  const fetchImpl = deps.fetchImpl || globalThis.fetch;

  app.get('/api/social-meta/status', ...guard, async (req, res) => {
    const config = getMetaConfig(getEnv());
    try {
      const q = await pool.query(
        `SELECT id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_expires_at,(token_ciphertext <> '') AS has_token,last_sync_at,last_error,created_at,updated_at
         FROM social_connected_accounts WHERE owner_id=$1 ORDER BY updated_at DESC`,
        [req.user.id]
      );
      const jobsQ = await pool.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status='published')::int AS published,
                COUNT(*) FILTER (WHERE status='rate_limited')::int AS rate_limited,
                COUNT(*) FILTER (WHERE status='failed')::int AS failed
         FROM social_publish_jobs WHERE owner_id=$1`,
        [req.user.id]
      );
      return res.json({
        ...publicMetaConfig(config),
        accounts: q.rows.map(sanitizeAccountRow),
        jobCounts: jobsQ.rows[0] || { total: 0, published: 0, rate_limited: 0, failed: 0 },
      });
    } catch (e) {
      console.error('[social-meta status]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not load Meta integration status.' });
    }
  });

  app.post('/api/social-meta/oauth/begin', ...guard, async (req, res) => {
    const env = getEnv();
    const config = getMetaConfig(env);
    if (!config.encryptionConfigured) {
      return res.status(503).json({
        error: 'Social token encryption is not configured on the server.',
        code: 'encryption_not_configured',
        missingConfig: config.missingConfig,
      });
    }
    if (!config.oauthConfigured) {
      return res.status(503).json({
        error: 'Meta OAuth app credentials are not configured yet.',
        code: 'meta_not_configured',
        missingConfig: config.missingConfig,
      });
    }
    if (!config.hasScopes) {
      return res.status(403).json({
        error: 'No approved Meta scopes are configured. Set META_APPROVED_SCOPES to only the scopes approved in Meta App Review.',
        code: 'no_approved_scopes',
      });
    }
    const sessionHash = String(req.sessionTokenHash || '');
    if (!sessionHash) {
      return res.status(401).json({ error: 'Session binding required for OAuth.' });
    }
    try {
      await pool.query('DELETE FROM social_oauth_states WHERE expires_at < NOW()');
      const rawState = randomBytes(32).toString('base64url');
      const stateHash = hashOAuthState(rawState);
      const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MINUTES * 60_000).toISOString();
      await pool.query(
        `INSERT INTO social_oauth_states(state_hash,user_id,session_hash,provider,expires_at)
         VALUES($1,$2,$3,'meta',$4)`,
        [stateHash, req.user.id, sessionHash, expiresAt]
      );
      const url = new URL(config.dialogBaseUrl);
      url.searchParams.set('client_id', config.appId);
      url.searchParams.set('redirect_uri', config.redirectUri);
      url.searchParams.set('state', rawState);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', config.approvedScopes.join(','));
      await recordSocialAudit(pool, {
        ownerId: req.user.id,
        entityType: 'oauth',
        entityId: 'meta',
        action: 'oauth_begin',
        details: { scopes: config.approvedScopes },
      });
      return res.json({ url: url.toString(), scopes: config.approvedScopes, expiresAt });
    } catch (e) {
      console.error('[social-meta oauth/begin]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not start Meta authorization.' });
    }
  });

  app.get('/api/social-meta/oauth/callback', ...guard, async (req, res) => {
    const env = getEnv();
    const config = getMetaConfig(env);
    const wantsJson = String(req.headers.accept || '').includes('application/json') && !String(req.headers.accept || '').includes('text/html');
    const fail = (status, reason, code) => {
      if (wantsJson) return res.status(status).json({ error: reason, code });
      return redirectToSocial(res, { meta: 'error', reason: code || 'oauth_failed' });
    };

    if (req.query.error) {
      return fail(400, 'Meta authorization was cancelled or denied.', 'access_denied');
    }
    const rawState = String(req.query.state || '').trim();
    const code = String(req.query.code || '').trim();
    if (!rawState || !code) {
      return fail(400, 'Missing OAuth state or authorization code.', 'missing_params');
    }
    if (!config.oauthConfigured || !config.hasScopes) {
      return fail(503, 'Meta OAuth is not configured.', 'meta_not_configured');
    }

    const sessionHash = String(req.sessionTokenHash || '');
    const stateHash = hashOAuthState(rawState);

    try {
      const stateQ = await pool.query(
        `DELETE FROM social_oauth_states
         WHERE state_hash=$1 AND user_id=$2 AND session_hash=$3 AND expires_at > NOW()
         RETURNING user_id,provider`,
        [stateHash, req.user.id, sessionHash]
      );
      if (!stateQ.rowCount) {
        return fail(400, 'Invalid or expired OAuth state.', 'invalid_state');
      }

      const tokenUrl = new URL(`${config.graphBaseUrl}/oauth/access_token`);
      tokenUrl.searchParams.set('client_id', config.appId);
      tokenUrl.searchParams.set('redirect_uri', config.redirectUri);
      tokenUrl.searchParams.set('client_secret', config.appSecret);
      tokenUrl.searchParams.set('code', code);

      const tokenRes = await metaFetchJson(fetchImpl, tokenUrl.toString());
      if (!tokenRes.ok || !tokenRes.body?.access_token) {
        return fail(502, 'Could not exchange Meta authorization code.', 'token_exchange_failed');
      }

      let userAccessToken = tokenRes.body.access_token;
      let tokenExpiresAt = tokenRes.body.expires_in
        ? new Date(Date.now() + Number(tokenRes.body.expires_in) * 1000).toISOString()
        : null;

      // Attempt exchange for long-lived user token when supported
      const longUrl = new URL(`${config.graphBaseUrl}/oauth/access_token`);
      longUrl.searchParams.set('grant_type', 'fb_exchange_token');
      longUrl.searchParams.set('client_id', config.appId);
      longUrl.searchParams.set('client_secret', config.appSecret);
      longUrl.searchParams.set('fb_exchange_token', userAccessToken);
      const longRes = await metaFetchJson(fetchImpl, longUrl.toString());
      if (longRes.ok && longRes.body?.access_token) {
        userAccessToken = longRes.body.access_token;
        if (longRes.body.expires_in) {
          tokenExpiresAt = new Date(Date.now() + Number(longRes.body.expires_in) * 1000).toISOString();
        }
      }

      // Fetch eligible Facebook Pages and linked Instagram professional accounts
      const pagesUrl = new URL(`${config.graphBaseUrl}/me/accounts`);
      pagesUrl.searchParams.set(
        'fields',
        'id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}'
      );
      pagesUrl.searchParams.set('access_token', userAccessToken);
      const pagesRes = await metaFetchJson(fetchImpl, pagesUrl.toString());
      if (!pagesRes.ok) {
        if (pagesRes.rateLimit?.isRateLimited) {
          return fail(429, 'Meta rate limit reached while listing Pages. Try again shortly.', 'rate_limited');
        }
        return fail(502, 'Could not load eligible Facebook Pages.', 'pages_fetch_failed');
      }

      const pages = Array.isArray(pagesRes.body?.data) ? pagesRes.body.data : [];
      const connected = [];

      for (const page of pages) {
        if (!page?.id || !page?.access_token) continue;
        const pageCipher = encryptMetaToken(
          { accessToken: page.access_token, tokenType: 'page', obtainedAt: new Date().toISOString() },
          env
        );
        const pageId = `meta-fb-${createHash('sha256').update(`${req.user.id}:fb:${page.id}`).digest('hex').slice(0, 16)}`;
        const pageUpsert = await pool.query(
          `INSERT INTO social_connected_accounts(
            id,owner_id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_ciphertext,token_expires_at,last_sync_at,last_error
          ) VALUES($1,$2,'facebook_page',$3,NULL,$4,NULL,$5,'active',$6::jsonb,$7,$8,NOW(),NULL)
          ON CONFLICT (owner_id,provider,external_account_id) DO UPDATE SET
            display_name=EXCLUDED.display_name,
            profile_picture_url=EXCLUDED.profile_picture_url,
            status='active',
            granted_scopes=EXCLUDED.granted_scopes,
            token_ciphertext=EXCLUDED.token_ciphertext,
            token_expires_at=EXCLUDED.token_expires_at,
            last_sync_at=NOW(),
            last_error=NULL,
            updated_at=NOW()
          RETURNING id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_expires_at,(token_ciphertext <> '') AS has_token,last_sync_at,last_error,created_at,updated_at`,
          [
            pageId,
            req.user.id,
            String(page.id),
            String(page.name || '').slice(0, 120),
            page.picture?.data?.url || null,
            JSON.stringify(config.approvedScopes),
            pageCipher,
            tokenExpiresAt,
          ]
        );
        connected.push(sanitizeAccountRow(pageUpsert.rows[0]));

        const ig = page.instagram_business_account;
        if (ig?.id) {
          const igCipher = encryptMetaToken(
            {
              accessToken: page.access_token,
              tokenType: 'instagram_via_page',
              parentPageId: String(page.id),
              obtainedAt: new Date().toISOString(),
            },
            env
          );
          const igId = `meta-ig-${createHash('sha256').update(`${req.user.id}:ig:${ig.id}`).digest('hex').slice(0, 16)}`;
          const igUpsert = await pool.query(
            `INSERT INTO social_connected_accounts(
              id,owner_id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_ciphertext,token_expires_at,last_sync_at,last_error
            ) VALUES($1,$2,'instagram_business',$3,$4,$5,$6,$7,'active',$8::jsonb,$9,$10,NOW(),NULL)
            ON CONFLICT (owner_id,provider,external_account_id) DO UPDATE SET
              parent_page_id=EXCLUDED.parent_page_id,
              display_name=EXCLUDED.display_name,
              username=EXCLUDED.username,
              profile_picture_url=EXCLUDED.profile_picture_url,
              status='active',
              granted_scopes=EXCLUDED.granted_scopes,
              token_ciphertext=EXCLUDED.token_ciphertext,
              token_expires_at=EXCLUDED.token_expires_at,
              last_sync_at=NOW(),
              last_error=NULL,
              updated_at=NOW()
            RETURNING id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_expires_at,(token_ciphertext <> '') AS has_token,last_sync_at,last_error,created_at,updated_at`,
            [
              igId,
              req.user.id,
              String(ig.id),
              String(page.id),
              String(ig.name || ig.username || page.name || '').slice(0, 120),
              ig.username ? String(ig.username).slice(0, 80) : null,
              ig.profile_picture_url || null,
              JSON.stringify(config.approvedScopes),
              igCipher,
              tokenExpiresAt,
            ]
          );
          connected.push(sanitizeAccountRow(igUpsert.rows[0]));
        }
      }

      await recordSocialAudit(pool, {
        ownerId: req.user.id,
        entityType: 'oauth',
        entityId: 'meta',
        action: 'oauth_connected',
        details: { connectedCount: connected.length, providers: connected.map((c) => c.provider) },
      });

      if (wantsJson) {
        return res.json({ ok: true, connected, publishingEnabled: config.publishingEnabled });
      }
      return redirectToSocial(res, { meta: 'connected', count: connected.length });
    } catch (e) {
      console.error('[social-meta oauth/callback]', safeErrorMessage(e?.message));
      return fail(500, 'Could not complete Meta authorization.', 'oauth_error');
    }
  });

  app.get('/api/social-meta/accounts', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_expires_at,(token_ciphertext <> '') AS has_token,last_sync_at,last_error,created_at,updated_at
         FROM social_connected_accounts WHERE owner_id=$1 ORDER BY updated_at DESC`,
        [req.user.id]
      );
      return res.json({ accounts: q.rows.map(sanitizeAccountRow) });
    } catch (e) {
      console.error('[social-meta accounts]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not load connected accounts.' });
    }
  });

  app.post('/api/social-meta/accounts/:id/refresh-status', ...guard, async (req, res) => {
    const env = getEnv();
    const config = getMetaConfig(env);
    try {
      const q = await pool.query(
        `SELECT * FROM social_connected_accounts WHERE id=$1 AND owner_id=$2`,
        [req.params.id, req.user.id]
      );
      if (!q.rowCount) return res.status(404).json({ error: 'Connected account not found.' });
      const row = q.rows[0];
      if (row.status === 'revoked' || !row.token_ciphertext) {
        return res.json({ account: sanitizeAccountRow(row), checkedRemote: false, reason: 'revoked_or_no_token' });
      }
      if (row.token_expires_at && new Date(row.token_expires_at).getTime() <= Date.now()) {
        const expQ = await pool.query(
          `UPDATE social_connected_accounts SET status='expired',last_error='Token expired. Reconnect account.',last_sync_at=NOW(),updated_at=NOW()
           WHERE id=$1 AND owner_id=$2
           RETURNING id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_expires_at,(token_ciphertext <> '') AS has_token,last_sync_at,last_error,created_at,updated_at`,
          [row.id, req.user.id]
        );
        return res.json({ account: sanitizeAccountRow(expQ.rows[0]), checkedRemote: false, reason: 'token_expired' });
      }
      if (!config.encryptionConfigured) {
        return res.status(503).json({ error: 'Social token encryption is not configured.', code: 'encryption_not_configured' });
      }
      const creds = decryptMetaToken(row.token_ciphertext, env);
      const checkUrl = new URL(`${config.graphBaseUrl}/${encodeURIComponent(row.external_account_id)}`);
      checkUrl.searchParams.set('fields', row.provider === 'instagram_business' ? 'id,username,name' : 'id,name');
      checkUrl.searchParams.set('access_token', creds.accessToken);
      const checkRes = await metaFetchJson(fetchImpl, checkUrl.toString());

      let nextStatus = row.status;
      let nextError = null;
      if (checkRes.ok) {
        nextStatus = 'active';
      } else if (checkRes.rateLimit?.isRateLimited) {
        nextError = 'Rate limited by Meta. Retry after backoff.';
      } else if (checkRes.status === 401 || checkRes.body?.error?.code === 190) {
        nextStatus = 'expired';
        nextError = 'Meta token is no longer valid. Reconnect this account.';
      } else {
        nextStatus = 'error';
        nextError = safeErrorMessage(checkRes.body?.error?.message || `Meta status check failed (${checkRes.status}).`);
      }

      const updQ = await pool.query(
        `UPDATE social_connected_accounts SET status=$3,last_error=$4,last_sync_at=NOW(),updated_at=NOW()
         WHERE id=$1 AND owner_id=$2
         RETURNING id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_expires_at,(token_ciphertext <> '') AS has_token,last_sync_at,last_error,created_at,updated_at`,
        [row.id, req.user.id, nextStatus, nextError]
      );
      return res.json({
        account: sanitizeAccountRow(updQ.rows[0]),
        checkedRemote: true,
        rateLimit: checkRes.rateLimit,
      });
    } catch (e) {
      console.error('[social-meta refresh-status]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not refresh account status.' });
    }
  });

  app.post('/api/social-meta/accounts/:id/revoke', ...guard, async (req, res) => {
    const env = getEnv();
    const config = getMetaConfig(env);
    try {
      const q = await pool.query(
        `SELECT * FROM social_connected_accounts WHERE id=$1 AND owner_id=$2`,
        [req.params.id, req.user.id]
      );
      if (!q.rowCount) return res.status(404).json({ error: 'Connected account not found.' });
      const row = q.rows[0];
      let remoteRevoked = false;

      if (row.token_ciphertext && config.encryptionConfigured) {
        try {
          const creds = decryptMetaToken(row.token_ciphertext, env);
          if (creds?.accessToken && row.provider === 'facebook_page') {
            const revokeUrl = new URL(`${config.graphBaseUrl}/me/permissions`);
            revokeUrl.searchParams.set('access_token', creds.accessToken);
            const r = await metaFetchJson(fetchImpl, revokeUrl.toString(), { method: 'DELETE' });
            remoteRevoked = Boolean(r.ok);
          }
        } catch {
          remoteRevoked = false;
        }
      }

      const updQ = await pool.query(
        `UPDATE social_connected_accounts
         SET status='revoked',token_ciphertext='',last_error=NULL,last_sync_at=NOW(),updated_at=NOW()
         WHERE id=$1 AND owner_id=$2
         RETURNING id,provider,external_account_id,parent_page_id,display_name,username,profile_picture_url,status,granted_scopes,token_expires_at,(token_ciphertext <> '') AS has_token,last_sync_at,last_error,created_at,updated_at`,
        [row.id, req.user.id]
      );
      await recordSocialAudit(pool, {
        ownerId: req.user.id,
        entityType: 'account',
        entityId: row.id,
        action: 'account_revoked',
        details: { provider: row.provider, remoteRevoked },
      });
      return res.json({ account: sanitizeAccountRow(updQ.rows[0]), remoteRevoked });
    } catch (e) {
      console.error('[social-meta revoke]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not revoke connected account.' });
    }
  });

  app.delete('/api/social-meta/accounts/:id', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        `DELETE FROM social_connected_accounts WHERE id=$1 AND owner_id=$2 RETURNING id,provider`,
        [req.params.id, req.user.id]
      );
      if (!q.rowCount) return res.status(404).json({ error: 'Connected account not found.' });
      await recordSocialAudit(pool, {
        ownerId: req.user.id,
        entityType: 'account',
        entityId: req.params.id,
        action: 'account_deleted',
        details: { provider: q.rows[0].provider },
      });
      return res.json({ ok: true });
    } catch (e) {
      console.error('[social-meta delete account]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not remove connected account.' });
    }
  });

  app.post('/api/social-meta/preview', ...guard, async (req, res) => {
    const config = getMetaConfig(getEnv());
    const provider = String(req.body?.provider || 'facebook_page');
    let caption = String(req.body?.caption || '');
    let mediaUrl = req.body?.mediaUrl ? String(req.body.mediaUrl).trim() : '';
    let mediaType = req.body?.mediaType ? String(req.body.mediaType).trim() : '';
    let compliance = req.body?.compliance || null;
    const itemId = req.body?.itemId ? String(req.body.itemId).trim() : '';

    if (itemId) {
      const itemQ = await pool.query(
        `SELECT id,title,data,compliance FROM social_studio_items WHERE id=$1 AND owner_id=$2`,
        [itemId, req.user.id]
      );
      if (!itemQ.rowCount) return res.status(404).json({ error: 'Studio item not found.' });
      const item = itemQ.rows[0];
      if (!caption) caption = String(item.data?.body || item.title || '');
      if (!mediaUrl && item.data?.mediaUrl) mediaUrl = String(item.data.mediaUrl).trim();
      if (!compliance) compliance = item.compliance || null;
    }

    const validation = validateNetworkDraft({ provider, caption, mediaUrl, mediaType, compliance });
    return res.json({
      provider,
      networkLabel: NETWORK_RULES[provider]?.label || provider,
      preview: {
        caption,
        mediaUrl: mediaUrl || null,
        complianceApproved: Boolean(compliance?.approved),
      },
      validation,
      publishingEnabled: Boolean(config.capabilities?.[provider]?.publish),
    });
  });

  app.post('/api/social-meta/publish', ...guard, async (req, res) => {
    const env = getEnv();
    const config = getMetaConfig(env);
    const provider = String(req.body?.provider || '');
    const accountId = String(req.body?.accountId || '').trim();
    const itemId = req.body?.itemId ? String(req.body.itemId).trim() : null;
    const caption = String(req.body?.caption || '');
    const mediaUrl = req.body?.mediaUrl ? String(req.body.mediaUrl).trim() : null;
    const mediaType = req.body?.mediaType ? String(req.body.mediaType).trim() : '';
    const confirmedByOwner = req.body?.confirmedByOwner === true;
    const complianceAcknowledged = req.body?.complianceAcknowledged === true;
    const idempotencyKey = String(req.body?.idempotencyKey || randomUUID()).trim().slice(0, 120);

    if (!NETWORK_RULES[provider]) {
      return res.status(400).json({ error: 'Unsupported network.', code: 'unsupported_network' });
    }
    if (!confirmedByOwner) {
      return res.status(400).json({
        error: 'Explicit owner publish confirmation is required.',
        code: 'confirmation_required',
      });
    }
    if (!complianceAcknowledged) {
      return res.status(400).json({
        error: 'Confirm compliance review before publishing.',
        code: 'compliance_required',
      });
    }

    // Hard gate: publishing stays OFF unless explicitly enabled AND scope approved
    if (!config.publishingEnabled || !config.capabilities?.[provider]?.publish) {
      await recordSocialAudit(pool, {
        ownerId: req.user.id,
        entityType: 'publish',
        entityId: itemId || accountId || provider,
        action: 'publish_blocked_disabled',
        details: { provider, publishingFlagEnabled: config.publishingFlagEnabled },
      });
      return res.status(403).json({
        error: 'External social publishing is disabled. Configure Meta app credentials, approved scopes, and SOCIAL_META_PUBLISHING_ENABLED=true to enable.',
        code: 'publishing_disabled',
        publishingEnabled: false,
      });
    }

    if (!accountId) {
      return res.status(400).json({ error: 'Select a connected account to publish to.', code: 'account_required' });
    }

    try {
      // Idempotency check
      const existingJobQ = await pool.query(
        `SELECT * FROM social_publish_jobs WHERE idempotency_key=$1 AND owner_id=$2`,
        [idempotencyKey, req.user.id]
      );
      if (existingJobQ.rowCount) {
        return res.json({ job: sanitizeJobRow(existingJobQ.rows[0]), deduplicated: true });
      }

      const accQ = await pool.query(
        `SELECT * FROM social_connected_accounts WHERE id=$1 AND owner_id=$2`,
        [accountId, req.user.id]
      );
      if (!accQ.rowCount) return res.status(404).json({ error: 'Connected account not found.' });
      const account = accQ.rows[0];
      if (account.provider !== provider) {
        return res.status(400).json({ error: 'Account network does not match selected preview network.', code: 'provider_mismatch' });
      }
      if (account.status !== 'active' || !account.token_ciphertext) {
        return res.status(409).json({ error: 'Account is not active. Reconnect before publishing.', code: 'account_inactive' });
      }
      if (account.token_expires_at && new Date(account.token_expires_at).getTime() <= Date.now()) {
        return res.status(409).json({ error: 'Account token expired. Reconnect before publishing.', code: 'token_expired' });
      }
      const requiredScope = META_PUBLISH_SCOPES[provider];
      const grantedScopes = Array.isArray(account.granted_scopes) ? account.granted_scopes : [];
      if (!grantedScopes.includes(requiredScope)) {
        return res.status(403).json({
          error: `Connected account is missing required scope: ${requiredScope}.`,
          code: 'scope_missing',
        });
      }

      let complianceSnapshot = { reviewed: true, approved: false, notes: '' };
      if (itemId) {
        const itemQ = await pool.query(
          `SELECT id,compliance FROM social_studio_items WHERE id=$1 AND owner_id=$2`,
          [itemId, req.user.id]
        );
        if (!itemQ.rowCount) return res.status(404).json({ error: 'Linked studio item not found.' });
        complianceSnapshot = itemQ.rows[0].compliance || complianceSnapshot;
        if (!complianceSnapshot.approved) {
          return res.status(400).json({
            error: 'Save compliance approval on the studio item before publishing.',
            code: 'item_compliance_unapproved',
          });
        }
      } else {
        complianceSnapshot = {
          reviewed: true,
          approved: true,
          notes: String(req.body?.complianceNotes || '').slice(0, 500),
        };
      }

      const validation = validateNetworkDraft({
        provider,
        caption,
        mediaUrl,
        mediaType,
        compliance: complianceSnapshot,
      });
      if (!validation.ok) {
        return res.status(400).json({
          error: validation.errors[0],
          validation,
          code: 'validation_failed',
        });
      }

      const jobId = randomUUID();
      const confirmedAt = new Date().toISOString();
      await pool.query(
        `INSERT INTO social_publish_jobs(
          id,owner_id,item_id,account_id,provider,network_label,status,idempotency_key,caption,media_url,attempts,max_attempts,compliance_snapshot,owner_confirmed_at,confirmed_by
        ) VALUES($1,$2,$3,$4,$5,$6,'publishing',$7,$8,$9,1,$10,$11::jsonb,$12,$13)`,
        [
          jobId,
          req.user.id,
          itemId,
          account.id,
          provider,
          NETWORK_RULES[provider].label,
          idempotencyKey,
          caption,
          mediaUrl,
          MAX_RETRY_ATTEMPTS,
          JSON.stringify(complianceSnapshot),
          confirmedAt,
          req.user.id,
        ]
      );

      const creds = decryptMetaToken(account.token_ciphertext, env);
      let publishResult;

      if (provider === 'facebook_page') {
        const endpoint = mediaUrl ? 'photos' : 'feed';
        const form = new URLSearchParams();
        if (mediaUrl) {
          form.set('url', mediaUrl);
          form.set('caption', caption);
        } else {
          form.set('message', caption);
        }
        form.set('access_token', creds.accessToken);
        publishResult = await metaFetchJson(
          fetchImpl,
          `${config.graphBaseUrl}/${encodeURIComponent(account.external_account_id)}/${endpoint}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form.toString(),
          }
        );
      } else {
        // Instagram professional two-step container publish
        const containerForm = new URLSearchParams();
        containerForm.set('image_url', mediaUrl);
        containerForm.set('caption', caption);
        containerForm.set('access_token', creds.accessToken);
        const containerRes = await metaFetchJson(
          fetchImpl,
          `${config.graphBaseUrl}/${encodeURIComponent(account.external_account_id)}/media`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: containerForm.toString(),
          }
        );
        if (!containerRes.ok || !containerRes.body?.id) {
          publishResult = containerRes;
        } else {
          const pubForm = new URLSearchParams();
          pubForm.set('creation_id', String(containerRes.body.id));
          pubForm.set('access_token', creds.accessToken);
          publishResult = await metaFetchJson(
            fetchImpl,
            `${config.graphBaseUrl}/${encodeURIComponent(account.external_account_id)}/media_publish`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: pubForm.toString(),
            }
          );
        }
      }

      if (publishResult.ok && (publishResult.body?.id || publishResult.body?.post_id)) {
        const providerPostId = String(publishResult.body.post_id || publishResult.body.id);
        const permalink = publishResult.body?.permalink || null;
        const pubQ = await pool.query(
          `UPDATE social_publish_jobs
           SET status='published',provider_post_id=$3,provider_permalink=$4,published_at=NOW(),error_code=NULL,error_message=NULL,updated_at=NOW()
           WHERE id=$1 AND owner_id=$2 RETURNING *`,
          [jobId, req.user.id, providerPostId, permalink]
        );
        await recordSocialAudit(pool, {
          ownerId: req.user.id,
          entityType: 'publish',
          entityId: jobId,
          action: 'publish_succeeded',
          details: { provider, providerPostId },
        });
        return res.status(201).json({ job: sanitizeJobRow(pubQ.rows[0]) });
      }

      if (publishResult.rateLimit?.isRateLimited || publishResult.status === 429) {
        const retryAt = computeBackoffDate(1, 60_000, publishResult.rateLimit?.retryAt);
        const errCode = String(publishResult.rateLimit?.errorCode || publishResult.status || 'rate_limited');
        const errMsg = safeErrorMessage(publishResult.body?.error?.message || 'Meta rate limit reached.');
        const rlQ = await pool.query(
          `UPDATE social_publish_jobs
           SET status='rate_limited',next_retry_at=$3,rate_limit_reset_at=$3,error_code=$4,error_message=$5,updated_at=NOW()
           WHERE id=$1 AND owner_id=$2 RETURNING *`,
          [jobId, req.user.id, retryAt, errCode, errMsg]
        );
        await recordSocialAudit(pool, {
          ownerId: req.user.id,
          entityType: 'publish',
          entityId: jobId,
          action: 'publish_rate_limited',
          details: { provider, errCode, retryAt },
        });
        return res.status(429).json({
          error: 'Meta rate limit reached. Retry scheduled.',
          job: sanitizeJobRow(rlQ.rows[0]),
          rateLimit: publishResult.rateLimit,
        });
      }

      const errCode = String(publishResult.body?.error?.code || publishResult.status || 'publish_failed');
      const errMsg = safeErrorMessage(publishResult.body?.error?.message || 'Meta rejected the publish request.');
      const failQ = await pool.query(
        `UPDATE social_publish_jobs
         SET status='failed',error_code=$3,error_message=$4,updated_at=NOW()
         WHERE id=$1 AND owner_id=$2 RETURNING *`,
        [jobId, req.user.id, errCode, errMsg]
      );
      await recordSocialAudit(pool, {
        ownerId: req.user.id,
        entityType: 'publish',
        entityId: jobId,
        action: 'publish_failed',
        details: { provider, errCode },
      });
      return res.status(502).json({
        error: errMsg,
        job: sanitizeJobRow(failQ.rows[0]),
      });
    } catch (e) {
      console.error('[social-meta publish]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not process publish request.' });
    }
  });

  app.get('/api/social-meta/posts', ...guard, async (req, res) => {
    const status = String(req.query.status || '').trim();
    const provider = String(req.query.provider || '').trim();
    const accountId = String(req.query.accountId || '').trim();
    try {
      const q = await pool.query(
        `SELECT * FROM social_publish_jobs
         WHERE owner_id=$1
           AND ($2='' OR status=$2)
           AND ($3='' OR provider=$3)
           AND ($4='' OR account_id=$4)
         ORDER BY created_at DESC LIMIT 100`,
        [req.user.id, status, provider, accountId]
      );
      return res.json({ posts: q.rows.map(sanitizeJobRow) });
    } catch (e) {
      console.error('[social-meta posts]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not load published post history.' });
    }
  });

  app.post('/api/social-meta/posts/:id/reconcile', ...guard, async (req, res) => {
    const env = getEnv();
    const config = getMetaConfig(env);
    try {
      const jobQ = await pool.query(
        `SELECT * FROM social_publish_jobs WHERE id=$1 AND owner_id=$2`,
        [req.params.id, req.user.id]
      );
      if (!jobQ.rowCount) return res.status(404).json({ error: 'Publish job not found.' });
      const job = jobQ.rows[0];
      if (!job.provider_post_id) {
        return res.json({
          job: sanitizeJobRow(job),
          reconciled: false,
          reason: 'no_provider_post_id',
        });
      }
      if (!job.account_id || !config.encryptionConfigured) {
        return res.json({
          job: sanitizeJobRow(job),
          reconciled: false,
          reason: 'account_or_encryption_unavailable',
        });
      }
      const accQ = await pool.query(
        `SELECT * FROM social_connected_accounts WHERE id=$1 AND owner_id=$2`,
        [job.account_id, req.user.id]
      );
      if (!accQ.rowCount || !accQ.rows[0].token_ciphertext) {
        return res.json({ job: sanitizeJobRow(job), reconciled: false, reason: 'account_disconnected' });
      }
      const account = accQ.rows[0];
      const creds = decryptMetaToken(account.token_ciphertext, env);
      const postFields =
        job.provider === 'instagram_business'
          ? 'id,permalink,timestamp,like_count,comments_count'
          : 'id,permalink_url,created_time,shares';
      const postUrl = new URL(`${config.graphBaseUrl}/${encodeURIComponent(job.provider_post_id)}`);
      postUrl.searchParams.set('fields', postFields);
      postUrl.searchParams.set('access_token', creds.accessToken);
      const postRes = await metaFetchJson(fetchImpl, postUrl.toString());

      if (postRes.rateLimit?.isRateLimited || postRes.status === 429) {
        return res.status(429).json({
          error: 'Meta rate limit reached during reconciliation.',
          rateLimit: postRes.rateLimit,
        });
      }
      if (!postRes.ok) {
        const updQ = await pool.query(
          `UPDATE social_publish_jobs SET last_reconciled_at=NOW(),error_message=$3,updated_at=NOW()
           WHERE id=$1 AND owner_id=$2 RETURNING *`,
          [job.id, req.user.id, safeErrorMessage(postRes.body?.error?.message || 'Reconciliation failed.')]
        );
        return res.json({ job: sanitizeJobRow(updQ.rows[0]), reconciled: false, reason: 'provider_error' });
      }

      const permalink = postRes.body?.permalink || postRes.body?.permalink_url || job.provider_permalink || null;
      const metrics = {
        source: 'meta_graph_api',
        status: 'synced',
        likes: typeof postRes.body?.like_count === 'number' ? postRes.body.like_count : null,
        comments: typeof postRes.body?.comments_count === 'number' ? postRes.body.comments_count : null,
        shares: typeof postRes.body?.shares?.count === 'number' ? postRes.body.shares.count : null,
        reach: null,
        impressions: null,
        saves: null,
        unavailable: ['reach', 'impressions', 'saves'],
      };

      const insightsScope = META_INSIGHTS_SCOPES[job.provider];
      const grantedScopes = Array.isArray(account.granted_scopes) ? account.granted_scopes : [];
      if (grantedScopes.includes(insightsScope)) {
        const insightMetric = job.provider === 'instagram_business' ? 'reach,saved' : 'post_impressions_unique';
        const insightsUrl = new URL(`${config.graphBaseUrl}/${encodeURIComponent(job.provider_post_id)}/insights`);
        insightsUrl.searchParams.set('metric', insightMetric);
        insightsUrl.searchParams.set('access_token', creds.accessToken);
        const insRes = await metaFetchJson(fetchImpl, insightsUrl.toString());
        if (insRes.ok && Array.isArray(insRes.body?.data)) {
          for (const entry of insRes.body.data) {
            const val = entry?.values?.[0]?.value;
            if (typeof val !== 'number') continue;
            if (entry.name === 'reach' || entry.name === 'post_impressions_unique') {
              metrics.reach = val;
              metrics.unavailable = metrics.unavailable.filter((k) => k !== 'reach');
            }
            if (entry.name === 'saved') {
              metrics.saves = val;
              metrics.unavailable = metrics.unavailable.filter((k) => k !== 'saves');
            }
          }
        }
      } else {
        metrics.insightsScopeMissing = insightsScope;
      }

      const updQ = await pool.query(
        `UPDATE social_publish_jobs
         SET provider_permalink=$3,last_reconciled_at=NOW(),metrics=$4::jsonb,metrics_synced_at=NOW(),error_code=NULL,error_message=NULL,updated_at=NOW()
         WHERE id=$1 AND owner_id=$2 RETURNING *`,
        [job.id, req.user.id, permalink, JSON.stringify(metrics)]
      );
      await recordSocialAudit(pool, {
        ownerId: req.user.id,
        entityType: 'publish',
        entityId: job.id,
        action: 'post_reconciled',
        details: { provider: job.provider, hasPermalink: Boolean(permalink) },
      });
      return res.json({ job: sanitizeJobRow(updQ.rows[0]), reconciled: true });
    } catch (e) {
      console.error('[social-meta reconcile]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not reconcile post.' });
    }
  });

  app.get('/api/social-meta/posts/:id/metrics', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT id,provider,status,provider_post_id,provider_permalink,metrics,metrics_synced_at,last_reconciled_at
         FROM social_publish_jobs WHERE id=$1 AND owner_id=$2`,
        [req.params.id, req.user.id]
      );
      if (!q.rowCount) return res.status(404).json({ error: 'Publish job not found.' });
      const row = q.rows[0];
      return res.json({
        postId: row.id,
        provider: row.provider,
        providerPostId: row.provider_post_id || null,
        permalink: row.provider_permalink || null,
        source: 'meta_graph_api',
        freshness: row.metrics_synced_at || null,
        metrics: row.metrics || {
          source: 'meta_graph_api',
          status: 'unavailable',
          reach: null,
          impressions: null,
          likes: null,
          comments: null,
          shares: null,
          saves: null,
          unavailable: ['reach', 'impressions', 'likes', 'comments', 'shares', 'saves'],
        },
      });
    } catch (e) {
      console.error('[social-meta metrics]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not load post metrics.' });
    }
  });

  app.get('/api/social-meta/audit', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT id,entity_type,entity_id,action,details,created_at
         FROM social_studio_audit WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 50`,
        [req.user.id]
      );
      return res.json({ events: q.rows });
    } catch (e) {
      console.error('[social-meta audit]', safeErrorMessage(e?.message));
      return res.status(500).json({ error: 'Could not load social audit history.' });
    }
  });
}
