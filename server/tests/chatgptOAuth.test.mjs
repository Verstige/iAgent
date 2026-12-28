import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ChatGptOAuthLogins,
  decryptCredentialPayload,
  encryptCredentialPayload,
  maskAccountId,
  maskEmail,
  oauthAccountChange,
  oauthCredentialAccountId,
  oauthCredentialEmail,
  publicConnectionSummary,
  resolveActiveChatAuth,
  RetiredOAuthCredentialError,
  sanitizeSecretError,
  terminalOAuthRefreshErrorMarker,
} from '../chatgptOAuth.mjs';

function makeFakeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

const TEST_ENV = {
  CHATGPT_OAUTH_KEY: 'a'.repeat(64),
};

test('encrypt/decrypt round-trips credential payload and hides plaintext', () => {
  const secret = { kind: 'oauth', credential: { access: 'tok-abc', refresh: 'ref-xyz', expires: 123456 } };
  const sealed = encryptCredentialPayload(secret, TEST_ENV);
  assert.ok(sealed.startsWith('v1:'));
  assert.ok(!sealed.includes('tok-abc'));
  assert.ok(!sealed.includes('ref-xyz'));
  assert.deepEqual(decryptCredentialPayload(sealed, TEST_ENV), secret);
});

test('JWT claims extract chatgpt_account_id and email safely', () => {
  const token = makeFakeJwt({
    'https://api.openai.com/auth': { chatgpt_account_id: 'acct_1234567890', chatgpt_plan_type: 'pro' },
    'https://api.openai.com/profile': { email: 'agent@example.com' },
  });
  assert.equal(oauthCredentialAccountId({ access: token }), 'acct_1234567890');
  assert.equal(oauthCredentialEmail({ access: token }), 'agent@example.com');
  assert.equal(oauthCredentialAccountId({ access: 'not-a-jwt' }), undefined);
});

test('oauthAccountChange detects mismatched ChatGPT accounts', () => {
  const a = { access: makeFakeJwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct_A' } }) };
  const b = { access: makeFakeJwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct_B' } }) };
  assert.equal(oauthAccountChange(a, a), undefined);
  assert.match(oauthAccountChange(a, b) || '', /acct_A.*acct_B/);
});

test('terminalOAuthRefreshErrorMarker retires only on 4xx + marker, vetoed by 5xx', () => {
  assert.equal(
    terminalOAuthRefreshErrorMarker(new Error('OpenAI Codex token refresh failed (400): {"error":"invalid_grant"}')),
    'invalid_grant'
  );
  assert.equal(
    terminalOAuthRefreshErrorMarker(new Error('OpenAI Codex token refresh failed (502): {"error":"invalid_grant"}')),
    undefined
  );
  assert.equal(
    terminalOAuthRefreshErrorMarker(new Error('OpenAI Codex token refresh failed (401): temporary')),
    undefined
  );
  assert.equal(
    terminalOAuthRefreshErrorMarker(new Error('status 403 not_invalid_grant')),
    undefined
  );
});

test('device-code login flow starts, polls, exchanges tokens, and consumes safely', async () => {
  const access = makeFakeJwt({
    'https://api.openai.com/auth': { chatgpt_account_id: 'acct_live_9999' },
    'https://api.openai.com/profile': { email: 'julylan@example.com' },
  });
  let pollCount = 0;
  const fetchImpl = async (url) => {
    const s = String(url);
    if (s.endsWith('/deviceauth/usercode')) {
      return new Response(JSON.stringify({ device_auth_id: 'dev_1', user_code: 'ABCD-1234', interval: 1 }), { status: 200 });
    }
    if (s.endsWith('/deviceauth/token')) {
      pollCount += 1;
      if (pollCount === 1) return new Response(JSON.stringify({ error: 'deviceauth_authorization_pending' }), { status: 400 });
      return new Response(JSON.stringify({ authorization_code: 'code_1', code_verifier: 'ver_1' }), { status: 200 });
    }
    if (s.endsWith('/oauth/token')) {
      return new Response(JSON.stringify({ access_token: access, refresh_token: 'ref_1', expires_in: 3600 }), { status: 200 });
    }
    return new Response('unexpected', { status: 500 });
  };

  const logins = new ChatGptOAuthLogins({ fetchImpl, pollDelayFactor: 0.01 });
  const started = await logins.begin('user_1');
  assert.equal(started.mode, 'device-code');
  assert.equal(started.userCode, 'ABCD-1234');
  assert.equal(started.verificationUri, 'https://auth.openai.com/codex/device');

  // Other user cannot see or consume session
  assert.equal(logins.getStatus(started.loginId, 'user_other').status, 'error');

  let status;
  for (let i = 0; i < 20; i += 1) {
    status = logins.getStatus(started.loginId, 'user_1');
    if (status.status !== 'pending') break;
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(status.status, 'ready');
  const consumed = logins.consume(started.loginId, 'user_1');
  assert.equal(consumed.accountId, 'acct_live_9999');
  assert.equal(logins.consume(started.loginId, 'user_1'), null);
});

test('resolveActiveChatAuth refreshes expiring token and retires on invalid_grant', async () => {
  const tokenA = makeFakeJwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct_same' } });
  const tokenB = makeFakeJwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct_same' } });
  let storedRow = {
    user_id: 'u1',
    mode: 'chatgpt_oauth',
    provider: 'openai-codex',
    default_model: 'gpt-5.6-luna',
    reconnect_required: false,
    secret_ciphertext: encryptCredentialPayload(
      { kind: 'oauth', credential: { type: 'oauth', access: tokenA, refresh: 'ref_old', expires: 1000, accountId: 'acct_same' } },
      TEST_ENV
    ),
  };
  const pool = {
    async query(sql, params) {
      if (sql.includes('SELECT * FROM ai_chat_connections')) return { rows: [storedRow] };
      if (sql.includes('INSERT INTO ai_chat_connections')) {
        storedRow = { ...storedRow, secret_ciphertext: params[6], reconnect_required: false };
        return { rows: [storedRow] };
      }
      if (sql.includes('SET reconnect_required = TRUE')) {
        storedRow = { ...storedRow, reconnect_required: true, retire_reason: params[1] };
        return { rows: [storedRow] };
      }
      return { rows: [] };
    },
  };

  // Refresh succeeds
  const auth = await resolveActiveChatAuth(pool, 'u1', {
    env: TEST_ENV,
    now: 500,
    fetchImpl: async () =>
      new Response(JSON.stringify({ access_token: tokenB, refresh_token: 'ref_new', expires_in: 3600 }), { status: 200 }),
  });
  assert.equal(auth.apiKey, tokenB);
  assert.equal(auth.accountId, 'acct_same');

  // Force expiry + invalid_grant -> retires connection
  storedRow.secret_ciphertext = encryptCredentialPayload(
    { kind: 'oauth', credential: { type: 'oauth', access: tokenB, refresh: 'ref_dead', expires: 1000, accountId: 'acct_same' } },
    TEST_ENV
  );
  await assert.rejects(
    resolveActiveChatAuth(pool, 'u1', {
      env: TEST_ENV,
      now: 500,
      fetchImpl: async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }),
    }),
    RetiredOAuthCredentialError
  );
  assert.equal(storedRow.reconnect_required, true);
});

test('publicConnectionSummary never exposes tokens or raw identifiers', () => {
  const summary = publicConnectionSummary({
    mode: 'chatgpt_oauth',
    provider: 'openai-codex',
    account_id_masked: maskAccountId('acct_1234567890'),
    email_masked: maskEmail('julylan@example.com'),
    plan_hint: 'plus',
    default_model: 'gpt-5.6-luna',
    reconnect_required: false,
    secret_ciphertext: 'v1:should-never-appear',
  });
  assert.equal(summary.connected, true);
  assert.ok(!JSON.stringify(summary).includes('should-never-appear'));
  assert.ok(!JSON.stringify(summary).includes('julylan@example.com'));
  assert.ok(sanitizeSecretError('Bearer sk-1234567890abcdef token=secret').includes('[redacted]'));
});
