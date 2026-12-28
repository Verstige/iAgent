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

test('createComposioClient scopes tool execution to iagent:<userId> and sends x-api-key header', async () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-composio-key';
  let capturedUrl = '';
  let capturedHeaders = {};
  let capturedBody = null;
  const client = createComposioClient({
    fetchImpl: async (url, opts) => {
      capturedUrl = url;
      capturedHeaders = opts.headers;
      capturedBody = JSON.parse(opts.body);
      return {
        ok: true,
        text: async () => JSON.stringify({ successful: true, data: { id: 'evt_123' } }),
      };
    },
  });
  try {
    await client.executeTool({
      userId: 'agent-42',
      connectedAccountId: 'ca_999',
      toolkitSlug: 'googlecalendar',
      toolSlug: 'GOOGLECALENDAR_CREATE_EVENT',
      args: { summary: 'Test Appt' },
    });
    assert.match(capturedUrl, /\/api\/v3\/tools\/execute\/GOOGLECALENDAR_CREATE_EVENT$/);
    assert.equal(capturedHeaders['x-api-key'], 'test-composio-key');
    assert.equal(capturedBody.user_id, 'iagent:agent-42');
    assert.equal(capturedBody.connected_account_id, 'ca_999');
  } finally {
    if (prevKey === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prevKey;
  }
});

test('createComposioClient createMcpSession never returns api keys or raw mcp headers', async () => {
  const prevKey = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-composio-key';
  const client = createComposioClient({
    fetchImpl: async () => ({
      ok: true,
      text: async () =>
        JSON.stringify({
          session_id: 'sess_123',
          mcp: { url: 'https://backend.composio.dev/mcp/sess_123', headers: { 'x-api-key': 'SECRET' } },
        }),
    }),
  });
  try {
    const out = await client.createMcpSession({ userId: 'agent-1', toolkits: ['gmail'] });
    assert.equal(out.mcpAvailable, true);
    assert.equal('headers' in out, false);
    assert.equal(JSON.stringify(out).includes('SECRET'), false);
  } finally {
    if (prevKey === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prevKey;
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
