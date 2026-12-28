import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createComposioClient,
  disconnectComposioToolkit,
  getComposioConfig,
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

test('SDK OAuth link uses the user entity and callback', async () => {
  const previous = process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;
  process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID = 'ac_test';
  try {
    const client = createComposioClient({ sdk: { connectedAccounts: { link: async (user, config, opts) => {
      assert.equal(user, 'iagent:42'); assert.equal(config, 'ac_test'); assert.equal(opts.callbackUrl, 'https://app.test/callback');
      return { id: 'ca_test', redirectUrl: 'https://connect.composio.dev/test' };
    } } } });
    assert.equal((await client.createAuthLink({ userId: '42', toolkitSlug: 'gmail', callbackUrl: 'https://app.test/callback' })).connectedAccountId, 'ca_test');
  } finally { if (previous === undefined) delete process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID; else process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID = previous; }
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
