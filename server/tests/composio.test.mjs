import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_COMPOSIO_GMAIL_AUTH_CONFIG_ID,
  DEFAULT_COMPOSIO_GMAIL_TOOLKIT_VERSION,
  DEFAULT_COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID,
  DEFAULT_COMPOSIO_GOOGLECALENDAR_TOOLKIT_VERSION,
  DEFAULT_COMPOSIO_PROJECT_ID,
  completeComposioOAuthCallback,
  createComposioClient,
  disconnectComposioToolkit,
  getComposioConfig,
  getComposioToolkitVersions,
  initiateComposioOAuth,
  sanitizeComposioError,
} from '../composio.mjs';

test('sanitizeComposioError redacts API keys, tokens, and passwords', () => {
  const dirty =
    'Request failed x-api-key=ak_live_1234567890abcdef Bearer secret_tok_xyz ck_consumer_123456789 sk-or-v1-abcdefghijklm password=supersecret';
  const clean = sanitizeComposioError(dirty);
  assert.equal(clean.includes('ak_live_1234567890abcdef'), false);
  assert.equal(clean.includes('ck_consumer_123456789'), false);
  assert.equal(clean.includes('sk-or-v1-abcdefghijklm'), false);
  assert.equal(clean.includes('supersecret'), false);
  assert.equal(clean.includes('secret_tok_xyz'), false);
});

test('getComposioConfig uses project and auth config defaults and reports missing COMPOSIO_API_KEY without leaking values', () => {
  const saved = {
    key: process.env.COMPOSIO_API_KEY,
    proj: process.env.COMPOSIO_PROJECT_ID,
    gmail: process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID,
    gcal: process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID,
    legacyGcal: process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID,
    gmailVer: process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL,
    gcalVer: process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR,
  };
  delete process.env.COMPOSIO_API_KEY;
  delete process.env.COMPOSIO_PROJECT_ID;
  delete process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL;
  delete process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR;
  try {
    const gmailCfg = getComposioConfig('gmail');
    assert.equal(gmailCfg.configured, false);
    assert.equal(gmailCfg.oauthReady, false);
    assert.equal(gmailCfg.projectId, DEFAULT_COMPOSIO_PROJECT_ID);
    assert.equal(gmailCfg.authConfigId, DEFAULT_COMPOSIO_GMAIL_AUTH_CONFIG_ID);
    assert.equal(gmailCfg.toolkitVersion, DEFAULT_COMPOSIO_GMAIL_TOOLKIT_VERSION);
    assert.equal(gmailCfg.hasExplicitAuthConfig, false);
    assert.equal(gmailCfg.usingDefaultAuthConfig, true);
    assert.deepEqual(gmailCfg.missingEnv, ['COMPOSIO_API_KEY']);

    const calCfg = getComposioConfig('googlecalendar');
    assert.equal(calCfg.authConfigId, DEFAULT_COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID);
    assert.equal(calCfg.toolkitVersion, DEFAULT_COMPOSIO_GOOGLECALENDAR_TOOLKIT_VERSION);
    assert.equal(calCfg.usingDefaultAuthConfig, true);
    assert.deepEqual(calCfg.missingEnv, ['COMPOSIO_API_KEY']);

    process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID = 'ac_legacy';
    assert.equal(getComposioConfig('googlecalendar').authConfigId, 'ac_legacy');
    assert.equal(getComposioConfig('googlecalendar').hasExplicitAuthConfig, true);

    process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID = 'ac_override';
    assert.equal(getComposioConfig('googlecalendar').authConfigId, 'ac_override');
    assert.equal(getComposioConfig('googlecalendar').usingDefaultAuthConfig, false);
  } finally {
    if (saved.key === undefined) delete process.env.COMPOSIO_API_KEY; else process.env.COMPOSIO_API_KEY = saved.key;
    if (saved.proj === undefined) delete process.env.COMPOSIO_PROJECT_ID; else process.env.COMPOSIO_PROJECT_ID = saved.proj;
    if (saved.gmail === undefined) delete process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID; else process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID = saved.gmail;
    if (saved.gcal === undefined) delete process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID; else process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID = saved.gcal;
    if (saved.legacyGcal === undefined) delete process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID; else process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID = saved.legacyGcal;
    if (saved.gmailVer === undefined) delete process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL; else process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL = saved.gmailVer;
    if (saved.gcalVer === undefined) delete process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR; else process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR = saved.gcalVer;
  }
});

test('SDK execution uses the user entity, connected account, and pinned toolkit version', async () => {
  const prevGmailVer = process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL;
  const prevCalVer = process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR;
  delete process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL;
  delete process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR;
  try {
    const calls = [];
    const client = createComposioClient({
      sdk: {
        tools: {
          execute: async (...args) => {
            calls.push(args);
            return { successful: true };
          },
        },
      },
    });
    await client.executeTool({
      userId: 'agent-42',
      connectedAccountId: 'ca_999',
      toolkitSlug: 'gmail',
      toolSlug: 'GMAIL_FETCH_EMAILS',
      args: { max_results: 10 },
    });
    await client.executeTool({
      userId: 'agent-42',
      connectedAccountId: 'ca_cal',
      toolkitSlug: 'googlecalendar',
      toolSlug: 'GOOGLECALENDAR_EVENTS_LIST',
      args: { calendarId: 'primary' },
    });
    assert.deepEqual(calls[0], [
      'GMAIL_FETCH_EMAILS',
      {
        userId: 'iagent:agent-42',
        connectedAccountId: 'ca_999',
        version: DEFAULT_COMPOSIO_GMAIL_TOOLKIT_VERSION,
        arguments: { max_results: 10 },
      },
    ]);
    assert.deepEqual(calls[1], [
      'GOOGLECALENDAR_EVENTS_LIST',
      {
        userId: 'iagent:agent-42',
        connectedAccountId: 'ca_cal',
        version: DEFAULT_COMPOSIO_GOOGLECALENDAR_TOOLKIT_VERSION,
        arguments: { calendarId: 'primary' },
      },
    ]);

    process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL = '20261208_00';
    process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR = '20261207_00';
    assert.deepEqual(getComposioToolkitVersions(), {
      googlecalendar: '20261207_00',
      gmail: '20261208_00',
    });
    await client.executeTool({
      userId: 'agent-42',
      connectedAccountId: 'ca_999',
      toolkitSlug: 'gmail',
      toolSlug: 'GMAIL_FETCH_EMAILS',
    });
    assert.equal(calls[2][1].version, '20261208_00');
    await client.executeTool({
      userId: 'agent-42',
      connectedAccountId: 'ca_999',
      toolkitSlug: 'gmail',
      toolSlug: 'GMAIL_FETCH_EMAILS',
      version: '20261125_00',
    });
    assert.equal(calls[3][1].version, '20261125_00');
  } finally {
    if (prevGmailVer === undefined) delete process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL;
    else process.env.COMPOSIO_TOOLKIT_VERSION_GMAIL = prevGmailVer;
    if (prevCalVer === undefined) delete process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR;
    else process.env.COMPOSIO_TOOLKIT_VERSION_GOOGLECALENDAR = prevCalVer;
  }
});

test('SDK OAuth link uses default auth configs when env overrides are unset', async () => {
  const prevGmail = process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;
  const prevCal = process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID;
  const prevLegacy = process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID;
  const calls = [];
  try {
    const client = createComposioClient({
      sdk: {
        connectedAccounts: {
          link: async (user, config, opts) => {
            calls.push({ user, config, opts });
            return { id: `ca_${config}`, redirectUrl: 'https://connect.composio.dev/link/default' };
          },
        },
      },
    });
    await client.createAuthLink({
      userId: 'u1',
      toolkitSlug: 'gmail',
      callbackUrl: 'https://iagentsystem.com/api/mail/gmail/callback?state=abc',
    });
    await client.createAuthLink({
      userId: 'u1',
      toolkitSlug: 'googlecalendar',
      callbackUrl: 'https://iagentsystem.com/api/calendar/composio/callback?state=def',
    });
    assert.deepEqual(calls, [
      {
        user: 'iagent:u1',
        config: 'ac_XC7JozgvuLjC',
        opts: { callbackUrl: 'https://iagentsystem.com/api/mail/gmail/callback?state=abc', allowMultiple: true },
      },
      {
        user: 'iagent:u1',
        config: 'ac_sHIE6rNOQb_N',
        opts: { callbackUrl: 'https://iagentsystem.com/api/calendar/composio/callback?state=def', allowMultiple: true },
      },
    ]);
  } finally {
    if (prevGmail === undefined) delete process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID; else process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID = prevGmail;
    if (prevCal === undefined) delete process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID; else process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID = prevCal;
    if (prevLegacy === undefined) delete process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID; else process.env.COMPOSIO_GCAL_AUTH_CONFIG_ID = prevLegacy;
  }
});

test('SDK OAuth link uses the user entity, callback, and allowMultiple', async () => {
  const previous = process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;
  process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID = 'ac_test';
  try {
    const client = createComposioClient({ sdk: { connectedAccounts: { link: async (user, config, opts) => {
      assert.equal(user, 'iagent:42');
      assert.equal(config, 'ac_test');
      assert.equal(opts.callbackUrl, 'https://app.test/callback');
      assert.equal(opts.allowMultiple, true);
      return { id: 'ca_test', redirectUrl: 'https://connect.composio.dev/test' };
    } } } });
    assert.equal((await client.createAuthLink({ userId: '42', toolkitSlug: 'gmail', callbackUrl: 'https://app.test/callback' })).connectedAccountId, 'ca_test');
  } finally { if (previous === undefined) delete process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID; else process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID = previous; }
});

test('sanitizeComposioError includes redacted cause details for wrapped SDK errors', () => {
  const cause = new Error('Invalid auth config; api_key=ak_live_9876543210abcdef');
  const wrapped = new Error('Failed to create connected account link', { cause });
  const clean = sanitizeComposioError(wrapped);
  assert.match(clean, /Failed to create connected account link/);
  assert.match(clean, /Invalid auth config/);
  assert.equal(clean.includes('ak_live_9876543210abcdef'), false);
});

test('listConnectedAccounts reads camelCase timestamps and nested email fields', async () => {
  const client = createComposioClient({
    sdk: {
      connectedAccounts: {
        list: async () => ({
          items: [
            {
              id: 'ca_mail1',
              toolkit: { slug: 'gmail' },
              status: 'ACTIVE',
              state: { val: { userEmail: 'agent@iagentsystem.com' } },
              updatedAt: '2026-12-27T12:00:00.000Z',
            },
          ],
        }),
      },
    },
  });
  const rows = await client.listConnectedAccounts({ userId: '42', toolkitSlug: 'gmail' });
  assert.equal(rows[0].accountEmail, 'agent@iagentsystem.com');
  assert.equal(rows[0].updatedAt, '2026-12-27T12:00:00.000Z');
});

test('initiateComposioOAuth fails closed without COMPOSIO_API_KEY and returns OAuth URL when configured', async () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  const prevAppUrl = process.env.APP_URL;
  delete process.env.COMPOSIO_API_KEY;
  process.env.APP_URL = 'https://iagentsystem.com';
  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  });
  try {
    const r1 = makeRes();
    await initiateComposioOAuth({ query: async () => ({ rowCount: 0, rows: [] }) }, { user: { id: 'u1' }, sessionTokenHash: 'sh1' }, r1, {
      toolkitSlug: 'gmail',
      callbackPath: '/api/mail/gmail/callback',
    });
    assert.equal(r1.statusCode, 503);
    assert.ok(r1.body.missingEnv.includes('COMPOSIO_API_KEY'));

    process.env.COMPOSIO_API_KEY = 'test-key';
    let capturedCallback = '';
    const r2 = makeRes();
    await initiateComposioOAuth(
      { query: async () => ({ rowCount: 1, rows: [] }) },
      { user: { id: 'u1' }, sessionTokenHash: 'sh1' },
      r2,
      {
        toolkitSlug: 'gmail',
        callbackPath: '/api/mail/gmail/callback',
        client: {
          createAuthLink: async ({ callbackUrl }) => {
            capturedCallback = callbackUrl;
            return { redirectUrl: 'https://connect.composio.dev/link/abc', connectedAccountId: 'ca_new', expiresAt: null };
          },
        },
      }
    );
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.body.url, 'https://connect.composio.dev/link/abc');
    assert.match(capturedCallback, /^https:\/\/iagentsystem\.com\/api\/mail\/gmail\/callback\?state=[a-f0-9]{64}$/);
  } finally {
    if (prevKey === undefined) delete process.env.COMPOSIO_API_KEY; else process.env.COMPOSIO_API_KEY = prevKey;
    if (prevAppUrl === undefined) delete process.env.APP_URL; else process.env.APP_URL = prevAppUrl;
  }
});

test('completeComposioOAuthCallback validates state and redirects to connected or denied', async () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-key';
  const makeRes = () => ({
    location: '',
    statusCode: 200,
    redirect(url) { this.location = url; return this; },
    status(c) { this.statusCode = c; return this; },
    send(b) { this.body = b; return this; },
  });
  try {
    const okRes = makeRes();
    const queries = [];
    const pool = {
      query: async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes('DELETE FROM composio_oauth_states')) {
          return { rowCount: 1, rows: [{ created_connected_account_id: 'ca_new' }] };
        }
        return { rowCount: 1, rows: [{ user_id: 'u1', toolkit_slug: 'gmail', connected_account_id: 'ca_new', status: 'ACTIVE' }] };
      },
    };
    await completeComposioOAuthCallback(
      pool,
      { query: { state: 'st1', status: 'success' }, user: { id: 'u1' }, sessionTokenHash: 'sh1' },
      okRes,
      {
        toolkitSlug: 'gmail',
        redirectBase: '/?tab=inbox&gmail',
        client: {
          listConnectedAccounts: async () => [
            { id: 'ca_new', toolkitSlug: 'gmail', status: 'ACTIVE', accountEmail: 'me@gmail.com' },
          ],
        },
      }
    );
    assert.equal(okRes.location, '/?tab=inbox&gmail=connected');

    const deniedRes = makeRes();
    await completeComposioOAuthCallback(
      pool,
      { query: { state: 'st2', status: 'failed' }, user: { id: 'u1' }, sessionTokenHash: 'sh1' },
      deniedRes,
      { toolkitSlug: 'gmail', redirectBase: '/?tab=inbox&gmail', client: { listConnectedAccounts: async () => [] } }
    );
    assert.equal(deniedRes.location, '/?tab=inbox&gmail=denied');
  } finally {
    if (prevKey === undefined) delete process.env.COMPOSIO_API_KEY; else process.env.COMPOSIO_API_KEY = prevKey;
  }
});

test('disconnectComposioToolkit revokes remotely even when removing locally', async () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-composio-key';
  const deleted = [];
  const pool = {
    query: async () => ({ rowCount: 1, rows: [{ connected_account_id: 'ca_abc123' }] }),
  };
  const client = {
    deleteConnectedAccount: async (id) => {
      deleted.push(id);
      return { ok: true };
    },
  };
  try {
    const res = await disconnectComposioToolkit(pool, 'agent-1', 'gmail', { client });
    assert.equal(res.ok, true);
    assert.equal(res.disconnected, true);
    assert.equal(res.revokedRemotely, true);
    assert.deepEqual(deleted, ['ca_abc123']);
  } finally {
    if (prevKey === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prevKey;
  }
});
