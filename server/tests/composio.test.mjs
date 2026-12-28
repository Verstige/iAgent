import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  completeComposioOAuthCallback,
  createComposioClient,
  disconnectComposioToolkit,
  getComposioConfig,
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

test('getComposioConfig reports missing env var names only without leaking values', () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  const prevCfg = process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_API_KEY;
  delete process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;
  try {
    const cfg = getComposioConfig('gmail');
    assert.equal(cfg.configured, false);
    assert.deepEqual(cfg.missingEnv, ['COMPOSIO_API_KEY', 'COMPOSIO_GMAIL_AUTH_CONFIG_ID']);
  } finally {
    if (prevKey !== undefined) process.env.COMPOSIO_API_KEY = prevKey;
    if (prevCfg !== undefined) process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID = prevCfg;
  }
});

test('SDK execution uses the user entity and connected account', async () => {
  let captured;
  const client = createComposioClient({ sdk: { tools: { execute: async (...args) => { captured = args; return { successful: true }; } } } });
  await client.executeTool({ userId: 'agent-42', connectedAccountId: 'ca_999', toolkitSlug: 'gmail', toolSlug: 'GMAIL_FETCH_EMAILS' });
  assert.equal(captured[1].userId, 'iagent:agent-42');
  assert.equal(captured[1].connectedAccountId, 'ca_999');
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
