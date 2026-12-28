import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getCampaignEmailReadiness,
  mountMail,
  sendCampaignEmail,
} from '../mail.mjs';

function makeMockPool({ connection = null, testSend = null, sentLogs = [] } = {}) {
  const state = { connection, testSend, sentLogs: [...sentLogs] };
  return {
    state,
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.includes('FROM composio_connections')) {
        if (state.connection && state.connection.user_id === params[0] && state.connection.toolkit_slug === params[1]) {
          return { rowCount: 1, rows: [state.connection] };
        }
        return { rowCount: 0, rows: [] };
      }
      if (s.includes('FROM mail_campaign_test_sends')) {
        if (state.testSend && state.testSend.owner_id === params[0] && state.testSend.connected_account_id === params[1]) {
          return { rowCount: 1, rows: [state.testSend] };
        }
        return { rowCount: 0, rows: [] };
      }
      if (s.startsWith('INSERT INTO mail_campaign_test_sends')) {
        state.testSend = {
          owner_id: params[0],
          connected_account_id: params[1],
          recipient_email: params[2],
          provider_message_id: params[3],
          verified_at: new Date().toISOString(),
        };
        return { rowCount: 1, rows: [state.testSend] };
      }
      if (s.includes('FROM mail_sent_log WHERE owner_id = $1 AND idempotency_key = $2')) {
        const hit = state.sentLogs.find((r) => r.owner_id === params[0] && r.idempotency_key === params[1]);
        return hit ? { rowCount: 1, rows: [hit] } : { rowCount: 0, rows: [] };
      }
      if (s.startsWith('INSERT INTO mail_sent_log')) {
        state.sentLogs.push({
          id: params[0],
          owner_id: params[1],
          provider_message_id: params[6],
          status: params[7],
          idempotency_key: params[8],
        });
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };
}

test('getCampaignEmailReadiness fails closed without COMPOSIO_API_KEY (no platform fallback)', async () => {
  const prev = process.env.COMPOSIO_API_KEY;
  delete process.env.COMPOSIO_API_KEY;
  try {
    const pool = makeMockPool();
    const out = await getCampaignEmailReadiness(pool, 'agent-1');
    assert.equal(out.ready, false);
    assert.equal(out.code, 'COMPOSIO_NOT_CONFIGURED');
    assert.equal(out.status, 'setup_required');
    assert.equal(out.accountEmail, '');
    assert.equal(out.connectionId, '');
  } finally {
    if (prev !== undefined) process.env.COMPOSIO_API_KEY = prev;
  }
});

test('getCampaignEmailReadiness requires self-test matching exact connectionId and accountEmail', async () => {
  const prev = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-key';
  try {
    const conn = {
      user_id: 'agent-1',
      toolkit_slug: 'gmail',
      connected_account_id: 'ca_gmail_1',
      status: 'ACTIVE',
      account_email: 'agent@agency.com',
    };
    // No self-test yet
    const r1 = await getCampaignEmailReadiness(makeMockPool({ connection: conn }), 'agent-1');
    assert.equal(r1.ready, false);
    assert.equal(r1.code, 'TEST_SEND_REQUIRED');
    assert.equal(r1.accountEmail, 'agent@agency.com');
    assert.equal(r1.connectionId, 'ca_gmail_1');

    // Old self-test from a different connection ID
    const r2 = await getCampaignEmailReadiness(
      makeMockPool({
        connection: conn,
        testSend: {
          owner_id: 'agent-1',
          connected_account_id: 'ca_gmail_OLD',
          recipient_email: 'agent@agency.com',
          provider_message_id: 'msg_old',
          verified_at: new Date().toISOString(),
        },
      }),
      'agent-1'
    );
    assert.equal(r2.ready, false);
    assert.equal(r2.code, 'TEST_SEND_REQUIRED');

    // Matching self-test
    const r3 = await getCampaignEmailReadiness(
      makeMockPool({
        connection: conn,
        testSend: {
          owner_id: 'agent-1',
          connected_account_id: 'ca_gmail_1',
          recipient_email: 'agent@agency.com',
          provider_message_id: 'msg_ok',
          verified_at: new Date().toISOString(),
        },
      }),
      'agent-1'
    );
    assert.equal(r3.ready, true);
    assert.equal(r3.code, 'READY');
  } finally {
    if (prev === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prev;
  }
});

test('sendCampaignEmail blocks customer testOnly sends and allows own-inbox self-test -> live send with idempotency', async () => {
  const prev = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-key';
  const calls = [];
  const composioClient = {
    executeTool: async (payload) => {
      calls.push(payload);
      return { successful: true, data: { id: `gm_${calls.length}` } };
    },
  };
  const pool = makeMockPool({
    connection: {
      user_id: 'agent-1',
      toolkit_slug: 'gmail',
      connected_account_id: 'ca_gmail_1',
      status: 'ACTIVE',
      account_email: 'agent@agency.com',
    },
  });

  try {
    // 1. Live send blocked before self-test
    await assert.rejects(
      () =>
        sendCampaignEmail(
          pool,
          { ownerId: 'agent-1', to: 'customer@example.com', subject: 'Hi', body: 'Hello' },
          { composioClient }
        ),
      (err) => err.code === 'TEST_SEND_REQUIRED' && err.outcome === 'setup_required'
    );

    // 2. Self-test to customer blocked
    await assert.rejects(
      () =>
        sendCampaignEmail(
          pool,
          {
            ownerId: 'agent-1',
            to: 'customer@example.com',
            subject: 'Self test',
            body: 'Body',
            testOnly: true,
          },
          { composioClient }
        ),
      (err) => err.code === 'TEST_SEND_OWN_INBOX_ONLY' && err.statusCode === 400
    );
    assert.equal(calls.length, 0);

    // 3. Self-test to exact connected accountEmail succeeds and stores verification
    const selfRes = await sendCampaignEmail(
      pool,
      {
        ownerId: 'agent-1',
        to: 'agent@agency.com',
        subject: 'Self test',
        body: 'Verified',
        testOnly: true,
      },
      { composioClient }
    );
    assert.equal(selfRes.status, 'sent');
    assert.equal(selfRes.id, 'gm_1');
    assert.equal(selfRes.testOnly, true);

    // 4. Live send now succeeds and deduplicates on idempotencyKey
    const live1 = await sendCampaignEmail(
      pool,
      {
        ownerId: 'agent-1',
        to: 'customer@example.com',
        subject: 'Policy info',
        body: 'Details here',
        idempotencyKey: 'drip:step1:client9',
      },
      { composioClient }
    );
    assert.equal(live1.status, 'sent');
    assert.equal(live1.id, 'gm_2');

    const live2 = await sendCampaignEmail(
      pool,
      {
        ownerId: 'agent-1',
        to: 'customer@example.com',
        subject: 'Policy info',
        body: 'Details here',
        idempotencyKey: 'drip:step1:client9',
      },
      { composioClient }
    );
    assert.equal(live2.deduplicated, true);
    assert.equal(live2.id, 'gm_2');
    assert.equal(calls.length, 2);
  } finally {
    if (prev === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prev;
  }
});

test('sendCampaignEmail marks missing provider message ID as uncertain outcome', async () => {
  const prev = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-key';
  const pool = makeMockPool({
    connection: {
      user_id: 'agent-1',
      toolkit_slug: 'gmail',
      connected_account_id: 'ca_1',
      status: 'ACTIVE',
      account_email: 'agent@agency.com',
    },
    testSend: {
      owner_id: 'agent-1',
      connected_account_id: 'ca_1',
      recipient_email: 'agent@agency.com',
      provider_message_id: 'msg_1',
      verified_at: new Date().toISOString(),
    },
  });
  const composioClient = {
    executeTool: async () => ({ successful: true, data: {} }),
  };
  try {
    await assert.rejects(
      () =>
        sendCampaignEmail(
          pool,
          { ownerId: 'agent-1', to: 'c@example.com', subject: 'Hi', body: 'Hello' },
          { composioClient }
        ),
      (err) => err.outcome === 'uncertain' && err.code === 'PROVIDER_MESSAGE_ID_MISSING'
    );
  } finally {
    if (prev === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prev;
  }
});

test('GET /api/mail/status never exposes tokens or API keys', async () => {
  const routes = new Map();
  const app = {
    get: (p, ...h) => routes.set('GET ' + p, h.at(-1)),
    post: (p, ...h) => routes.set('POST ' + p, h.at(-1)),
    patch: (p, ...h) => routes.set('PATCH ' + p, h.at(-1)),
    delete: (p, ...h) => routes.set('DELETE ' + p, h.at(-1)),
  };
  const prev = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'super_secret_composio_key';
  mountMail(app, makeMockPool(), () => {}, () => {});
  const res = {
    code: 200,
    status(n) { this.code = n; return this; },
    set() { return this; },
    json(v) { this.data = v; return this; },
    send(v) { this.data = v; return this; },
  };
  try {
    await routes.get('GET /api/mail/status')(
      { user: { id: 'agent-1' }, protocol: 'https', get: () => 'iagent.test' },
      res
    );
    const jsonStr = JSON.stringify(res.data);
    assert.equal(jsonStr.includes('super_secret_composio_key'), false);
    assert.equal('tokens' in res.data, false);
    assert.ok(res.data.setupGuide?.steps?.length >= 3);
  } finally {
    if (prev === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prev;
  }
});
