import { randomBytes } from 'node:crypto';

export const DEFAULT_COMPOSIO_BASE_URL = 'https://backend.composio.dev';

export const COMPOSIO_TOOLKITS = {
  googlecalendar: {
    slug: 'googlecalendar',
    label: 'Google Calendar',
    authConfigEnv: 'COMPOSIO_GCAL_AUTH_CONFIG_ID',
    requestedScopes: [
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/calendar.events',
    ],
    scopeSummary: 'Read calendars/availability and create, update, or cancel booked events.',
  },
  gmail: {
    slug: 'gmail',
    label: 'Gmail',
    authConfigEnv: 'COMPOSIO_GMAIL_AUTH_CONFIG_ID',
    requestedScopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.compose',
      'https://www.googleapis.com/auth/gmail.modify',
    ],
    scopeSummary: 'Read threads, apply triage labels, draft replies, and send emails you approve.',
  },
};

const SAFE_ID_RE = /^[A-Za-z0-9_:-]{1,128}$/;

export function getComposioConfig(toolkitSlug) {
  const baseUrl = (process.env.COMPOSIO_BASE_URL || DEFAULT_COMPOSIO_BASE_URL).replace(/\/+$/, '');
  const apiKey = (process.env.COMPOSIO_API_KEY || '').trim();
  const meta = toolkitSlug ? COMPOSIO_TOOLKITS[toolkitSlug] : undefined;
  const authConfigId = meta ? (process.env[meta.authConfigEnv] || '').trim() : '';
  const missingEnv = [];
  if (!apiKey) missingEnv.push('COMPOSIO_API_KEY');
  if (meta && !authConfigId) missingEnv.push(meta.authConfigEnv);
  return {
    baseUrl,
    apiKey,
    authConfigId,
    configured: Boolean(apiKey),
    oauthReady: Boolean(apiKey),
    hasExplicitAuthConfig: Boolean(authConfigId),
    missingEnv,
  };
}

export function sanitizeComposioError(raw) {
  const msg = raw instanceof Error ? raw.message : String(raw || 'Integration request failed');
  return msg
    .replace(/\b(bearer)\s+[^\s,;]+/gi, '$1 [redacted]')
    .replace(/(x-api-key|api[_-]?key|authorization|token|secret|password)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .replace(/\b(sk|ak|ck|pk)_[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/\bsk-or-v1-[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .slice(0, 240);
}

export function resolveSafeAppOrigin(req) {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const u = new URL(configured);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
    } catch {
      // fall through
    }
  }
  const proto = (req.headers?.['x-forwarded-proto'] || req.protocol || 'http')
    .toString()
    .split(',')[0]
    .trim();
  const host = (req.headers?.['x-forwarded-host'] || req.get?.('host') || 'localhost:5173')
    .toString()
    .split(',')[0]
    .trim();
  const safeProto = proto === 'https' ? 'https' : 'http';
  const safeHost = host.replace(/[^A-Za-z0-9.:-]/g, '') || 'localhost:5173';
  return `${safeProto}://${safeHost}`;
}

export async function initComposioSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS composio_connections (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      toolkit_slug TEXT NOT NULL,
      connected_account_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      account_email TEXT NOT NULL DEFAULT '',
      mcp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
      last_synced_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, toolkit_slug)
    );

    CREATE TABLE IF NOT EXISTS composio_oauth_states (
      state TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_hash TEXT NOT NULL,
      toolkit_slug TEXT NOT NULL,
      created_connected_account_id TEXT NOT NULL DEFAULT '',
      expires_at TIMESTAMPTZ NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_composio_oauth_states_user ON composio_oauth_states(user_id);
  `);
}

function getScopedUserId(userId) {
  const cleaned = String(userId || '').trim();
  if (!cleaned) throw new Error('Authenticated user required');
  return `iagent:${cleaned}`;
}

export function createComposioClient({ fetchImpl = fetch } = {}) {
  async function requestJson(path, { method = 'GET', body, toolkitSlug } = {}) {
    const cfg = getComposioConfig(toolkitSlug);
    if (!cfg.apiKey) {
      const err = new Error('Composio is awaiting administrator setup (COMPOSIO_API_KEY).');
      err.statusCode = 503;
      err.code = 'COMPOSIO_NOT_CONFIGURED';
      throw err;
    }
    const headers = {
      'x-api-key': cfg.apiKey,
      Accept: 'application/json',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetchImpl(`${cfg.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const detail = json?.error?.message || json?.message || json?.error || `HTTP ${res.status}`;
      const err = new Error(sanitizeComposioError(detail));
      err.statusCode = res.status >= 400 && res.status < 600 ? res.status : 502;
      throw err;
    }
    return json;
  }

  async function resolveAuthConfigId(toolkitSlug) {
    const cfg = getComposioConfig(toolkitSlug);
    if (cfg.authConfigId) return cfg.authConfigId;
    const params = new URLSearchParams({ toolkit_slug: toolkitSlug, limit: '20' });
    const data = await requestJson(`/api/v3/auth_configs?${params.toString()}`, { toolkitSlug });
    const items = Array.isArray(data?.items) ? data.items : [];
    const active = items.find(
      (item) =>
        String(item?.status || '').toUpperCase() === 'ENABLED' &&
        String(item?.toolkit?.slug || '').toLowerCase() === toolkitSlug
    );
    const chosen = active?.id || items[0]?.id;
    if (!chosen) {
      const envName = COMPOSIO_TOOLKITS[toolkitSlug]?.authConfigEnv || 'COMPOSIO_AUTH_CONFIG_ID';
      const err = new Error(
        `No enabled Composio auth config found for ${toolkitSlug}. Configure ${envName} in Railway.`
      );
      err.statusCode = 503;
      err.code = 'AUTH_CONFIG_MISSING';
      throw err;
    }
    return String(chosen);
  }

  async function createAuthLink({ userId, toolkitSlug, callbackUrl }) {
    const authConfigId = await resolveAuthConfigId(toolkitSlug);
    const scopedUserId = getScopedUserId(userId);
    const data = await requestJson('/api/v3/connected_accounts/link', {
      method: 'POST',
      toolkitSlug,
      body: {
        auth_config_id: authConfigId,
        user_id: scopedUserId,
        callback_url: callbackUrl,
      },
    });
    const redirectUrl = String(data?.redirect_url || '').trim();
    const connectedAccountId = String(data?.connected_account_id || '').trim();
    if (!redirectUrl || !redirectUrl.startsWith('https://')) {
      throw new Error('Composio did not return a valid OAuth URL.');
    }
    return {
      redirectUrl,
      connectedAccountId: SAFE_ID_RE.test(connectedAccountId) ? connectedAccountId : '',
      expiresAt: data?.expires_at || null,
    };
  }

  async function listConnectedAccounts({ userId, toolkitSlug }) {
    const scopedUserId = getScopedUserId(userId);
    const params = new URLSearchParams({
      user_ids: scopedUserId,
      limit: '25',
    });
    if (toolkitSlug) params.append('toolkit_slugs', toolkitSlug);
    const data = await requestJson(`/api/v3/connected_accounts?${params.toString()}`, {
      toolkitSlug,
    });
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.map((item) => ({
      id: String(item?.id || ''),
      toolkitSlug: String(item?.toolkit?.slug || toolkitSlug || '').toLowerCase(),
      status: String(item?.status || 'UNKNOWN').toUpperCase(),
      accountEmail: String(
        item?.params?.email ||
          item?.state?.val?.email ||
          item?.member?.email ||
          item?.alias ||
          ''
      )
        .trim()
        .slice(0, 160),
      updatedAt: item?.updated_at || item?.created_at || null,
    }));
  }

  async function deleteConnectedAccount(connectedAccountId) {
    if (!SAFE_ID_RE.test(String(connectedAccountId || ''))) return { ok: false };
    await requestJson(
      `/api/v3/connected_accounts/${encodeURIComponent(connectedAccountId)}?revoke_on_delete=true`,
      { method: 'DELETE' }
    );
    return { ok: true };
  }

  async function executeTool({ userId, connectedAccountId, toolkitSlug, toolSlug, args = {} }) {
    if (!/^[A-Z0-9_]{3,96}$/.test(String(toolSlug || ''))) {
      throw new Error('Invalid tool identifier.');
    }
    const scopedUserId = getScopedUserId(userId);
    const body = {
      user_id: scopedUserId,
      arguments: args,
    };
    if (connectedAccountId && SAFE_ID_RE.test(connectedAccountId)) {
      body.connected_account_id = connectedAccountId;
    }
    return requestJson(`/api/v3/tools/execute/${encodeURIComponent(toolSlug)}`, {
      method: 'POST',
      toolkitSlug,
      body,
    });
  }

  async function createMcpSession({ userId, toolkits = ['gmail'] }) {
    const scopedUserId = getScopedUserId(userId);
    const data = await requestJson('/api/v3/sessions', {
      method: 'POST',
      body: {
        user_id: scopedUserId,
        toolkits,
        mcp: true,
      },
    });
    // NEVER return mcp.headers or API keys to callers that forward to browsers.
    return {
      sessionId: String(data?.session_id || data?.id || ''),
      mcpAvailable: Boolean(data?.mcp?.url || data?.session_id || data?.id),
      toolkits,
    };
  }

  return {
    createAuthLink,
    listConnectedAccounts,
    deleteConnectedAccount,
    executeTool,
    createMcpSession,
    resolveAuthConfigId,
  };
}

export async function getStoredComposioConnection(pool, userId, toolkitSlug) {
  if (!pool) return null;
  const q = await pool.query(
    `SELECT user_id, toolkit_slug, connected_account_id, status, account_email, mcp_enabled, scopes, last_synced_at, created_at, updated_at
     FROM composio_connections
     WHERE user_id = $1 AND toolkit_slug = $2
     LIMIT 1`,
    [userId, toolkitSlug]
  );
  return q.rowCount ? q.rows[0] : null;
}

export async function upsertComposioConnection(
  pool,
  { userId, toolkitSlug, connectedAccountId, status = 'ACTIVE', accountEmail = '', mcpEnabled = false, scopes = [] }
) {
  const q = await pool.query(
    `INSERT INTO composio_connections
       (user_id, toolkit_slug, connected_account_id, status, account_email, mcp_enabled, scopes, last_synced_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,NOW(),NOW())
     ON CONFLICT (user_id, toolkit_slug) DO UPDATE SET
       connected_account_id = EXCLUDED.connected_account_id,
       status = EXCLUDED.status,
       account_email = CASE WHEN EXCLUDED.account_email <> '' THEN EXCLUDED.account_email ELSE composio_connections.account_email END,
       mcp_enabled = EXCLUDED.mcp_enabled OR composio_connections.mcp_enabled,
       scopes = EXCLUDED.scopes,
       last_synced_at = NOW(),
       updated_at = NOW()
     RETURNING user_id, toolkit_slug, connected_account_id, status, account_email, mcp_enabled, scopes, last_synced_at, created_at, updated_at`,
    [userId, toolkitSlug, connectedAccountId, status, accountEmail, Boolean(mcpEnabled), JSON.stringify(scopes)]
  );
  return q.rows[0];
}

export async function initiateComposioOAuth(pool, req, res, { toolkitSlug, callbackPath, client = createComposioClient() }) {
  const cfg = getComposioConfig(toolkitSlug);
  if (!cfg.configured) {
    return res.status(503).json({
      error: `${COMPOSIO_TOOLKITS[toolkitSlug]?.label || toolkitSlug} via Composio is awaiting administrator setup.`,
      missingEnv: cfg.missingEnv,
    });
  }
  const state = randomBytes(32).toString('hex');
  const origin = resolveSafeAppOrigin(req);
  const callbackUrl = `${origin}${callbackPath}?state=${encodeURIComponent(state)}`;
  try {
    const link = await client.createAuthLink({
      userId: req.user.id,
      toolkitSlug,
      callbackUrl,
    });
    await pool.query('DELETE FROM composio_oauth_states WHERE expires_at < NOW()');
    await pool.query(
      `INSERT INTO composio_oauth_states (state, user_id, session_hash, toolkit_slug, created_connected_account_id, expires_at)
       VALUES ($1,$2,$3,$4,$5,NOW() + INTERVAL '15 minutes')`,
      [state, req.user.id, req.sessionTokenHash, toolkitSlug, link.connectedAccountId || '']
    );
    return res.json({ url: link.redirectUrl, expiresAt: link.expiresAt });
  } catch (err) {
    const statusCode = err?.statusCode || 502;
    console.error(`[composio:${toolkitSlug}:connect]`, sanitizeComposioError(err));
    return res.status(statusCode).json({
      error: sanitizeComposioError(err),
      missingEnv: cfg.hasExplicitAuthConfig ? [] : [COMPOSIO_TOOLKITS[toolkitSlug]?.authConfigEnv].filter(Boolean),
    });
  }
}

export async function completeComposioOAuthCallback(
  pool,
  req,
  res,
  { toolkitSlug, redirectBase, client = createComposioClient() }
) {
  const cfg = getComposioConfig(toolkitSlug);
  if (!cfg.configured) return res.redirect(`${redirectBase}=unavailable`);
  const state = String(req.query?.state || '');
  const q = await pool.query(
    `DELETE FROM composio_oauth_states
     WHERE state = $1 AND user_id = $2 AND session_hash = $3 AND toolkit_slug = $4 AND expires_at > NOW()
     RETURNING *`,
    [state, req.user.id, req.sessionTokenHash, toolkitSlug]
  );
  if (!q.rowCount) {
    return res.status(400).send('Authorization expired or belongs to another session. Please connect again.');
  }
  if (req.query?.error || String(req.query?.status || '').toLowerCase() === 'failed') {
    return res.redirect(`${redirectBase}=denied`);
  }
  try {
    const row = q.rows[0];
    const accounts = await client.listConnectedAccounts({ userId: req.user.id, toolkitSlug });
    const active =
      accounts.find((a) => a.status === 'ACTIVE') ||
      accounts.find((a) => a.id && a.id === row.created_connected_account_id) ||
      accounts[0];
    const connectedAccountId =
      active?.id || String(req.query?.connectedAccountId || row.created_connected_account_id || '');
    if (!connectedAccountId || !SAFE_ID_RE.test(connectedAccountId)) {
      return res.redirect(`${redirectBase}=error`);
    }
    const meta = COMPOSIO_TOOLKITS[toolkitSlug];
    await upsertComposioConnection(pool, {
      userId: req.user.id,
      toolkitSlug,
      connectedAccountId,
      status: active?.status || 'ACTIVE',
      accountEmail: active?.accountEmail || '',
      mcpEnabled: toolkitSlug === 'gmail',
      scopes: meta?.requestedScopes || [],
    });
    return res.redirect(`${redirectBase}=connected`);
  } catch (err) {
    console.error(`[composio:${toolkitSlug}:callback]`, sanitizeComposioError(err));
    return res.redirect(`${redirectBase}=error`);
  }
}

export async function disconnectComposioToolkit(pool, userId, toolkitSlug, { client = createComposioClient() } = {}) {
  const existing = await pool.query(
    `DELETE FROM composio_connections WHERE user_id = $1 AND toolkit_slug = $2 RETURNING connected_account_id`,
    [userId, toolkitSlug]
  );
  let revokedRemotely = false;
  if (existing.rowCount && getComposioConfig(toolkitSlug).configured) {
    const accountId = existing.rows[0].connected_account_id;
    try {
      await client.deleteConnectedAccount(accountId);
      revokedRemotely = true;
    } catch (err) {
      console.warn(`[composio:${toolkitSlug}:revoke]`, sanitizeComposioError(err));
    }
  }
  return { ok: true, disconnected: existing.rowCount > 0, revokedRemotely };
}

export function publicConnectionSummary(row, toolkitSlug) {
  const cfg = getComposioConfig(toolkitSlug);
  const meta = COMPOSIO_TOOLKITS[toolkitSlug];
  return {
    configured: cfg.configured,
    hasExplicitAuthConfig: cfg.hasExplicitAuthConfig,
    missingEnv: cfg.missingEnv,
    connected: Boolean(row && String(row.status || '').toUpperCase() === 'ACTIVE'),
    status: row?.status ? String(row.status).toUpperCase() : 'DISCONNECTED',
    accountEmail: row?.account_email || '',
    mcpEnabled: Boolean(row?.mcp_enabled),
    scopes: Array.isArray(row?.scopes) && row.scopes.length ? row.scopes : meta?.requestedScopes || [],
    scopeSummary: meta?.scopeSummary || '',
    lastSyncedAt: row?.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
  };
}
