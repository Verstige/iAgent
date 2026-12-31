import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {
  computeBackoffDate,
  decryptMetaToken,
  encryptMetaToken,
  getMetaConfig,
  hashOAuthState,
  mountSocialMeta,
  parseMetaRateLimit,
  validateNetworkDraft,
} from '../socialMeta.mjs';

const TEST_KEY = 'a'.repeat(64);
const BASE_ENV = {
  META_APP_ID: '1234567890',
  META_APP_SECRET: 'super-secret-value',
  META_REDIRECT_URI: 'https://iagentsystem.com/api/social-meta/oauth/callback',
  SOCIAL_TOKEN_ENCRYPTION_KEY: TEST_KEY,
  META_APPROVED_SCOPES: 'pages_show_list,pages_manage_posts,instagram_content_publish',
  SOCIAL_META_PUBLISHING_ENABLED: 'false',
};

function makeMockPool() {
  const oauthStates = new Map();
  const accounts = new Map();
  const jobs = new Map();
  const items = new Map();
  const audits = [];

  const pool = {
    oauthStates,
    accounts,
    jobs,
    items,
    audits,
    async query(sql, p = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('DELETE FROM social_oauth_states WHERE expires_at < NOW()')) {
        const now = Date.now();
        for (const [k, v] of oauthStates) {
          if (new Date(v.expires_at).getTime() < now) oauthStates.delete(k);
        }
        return { rows: [], rowCount: 0 };
      }
      if (q.startsWith('INSERT INTO social_oauth_states')) {
        const [state_hash, user_id, session_hash, expires_at] = p;
        oauthStates.set(state_hash, { state_hash, user_id, session_hash, provider: 'meta', expires_at });
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith('DELETE FROM social_oauth_states WHERE state_hash=$1')) {
        const [state_hash, user_id, session_hash] = p;
        const row = oauthStates.get(state_hash);
        if (!row || row.user_id !== user_id || row.session_hash !== session_hash) {
          return { rows: [], rowCount: 0 };
        }
        if (new Date(row.expires_at).getTime() <= Date.now()) {
          oauthStates.delete(state_hash);
          return { rows: [], rowCount: 0 };
        }
        oauthStates.delete(state_hash);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO social_connected_accounts')) {
        const isIg = q.includes("'instagram_business'");
        const id = p[0];
        const row = isIg
          ? {
              id,
              owner_id: p[1],
              provider: 'instagram_business',
              external_account_id: p[2],
              parent_page_id: p[3],
              display_name: p[4],
              username: p[5],
              profile_picture_url: p[6],
              status: 'active',
              granted_scopes: JSON.parse(p[7]),
              token_ciphertext: p[8],
              token_expires_at: p[9],
              last_sync_at: new Date().toISOString(),
              last_error: null,
              has_token: Boolean(p[8]),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }
          : {
              id,
              owner_id: p[1],
              provider: 'facebook_page',
              external_account_id: p[2],
              parent_page_id: null,
              display_name: p[3],
              username: null,
              profile_picture_url: p[4],
              status: 'active',
              granted_scopes: JSON.parse(p[5]),
              token_ciphertext: p[6],
              token_expires_at: p[7],
              last_sync_at: new Date().toISOString(),
              last_error: null,
              has_token: Boolean(p[6]),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
        accounts.set(id, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('SELECT id,provider,external_account_id') && q.includes('FROM social_connected_accounts WHERE owner_id=$1')) {
        const list = [...accounts.values()]
          .filter((a) => a.owner_id === p[0])
          .map((a) => ({ ...a, has_token: Boolean(a.token_ciphertext) }));
        return { rows: list, rowCount: list.length };
      }

      if (q.startsWith('SELECT * FROM social_connected_accounts WHERE id=$1 AND owner_id=$2')) {
        const row = accounts.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.startsWith("UPDATE social_connected_accounts SET status='expired'")) {
        const row = accounts.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, { status: 'expired', last_error: 'Token expired. Reconnect account.', last_sync_at: new Date().toISOString() });
        return { rows: [{ ...row, has_token: Boolean(row.token_ciphertext) }], rowCount: 1 };
      }

      if (q.startsWith('UPDATE social_connected_accounts SET status=$3')) {
        const row = accounts.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, { status: p[2], last_error: p[3], last_sync_at: new Date().toISOString() });
        return { rows: [{ ...row, has_token: Boolean(row.token_ciphertext) }], rowCount: 1 };
      }

      if (q.startsWith("UPDATE social_connected_accounts SET status='revoked'")) {
        const row = accounts.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, { status: 'revoked', token_ciphertext: '', last_error: null, last_sync_at: new Date().toISOString() });
        return { rows: [{ ...row, has_token: false }], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM social_connected_accounts WHERE id=$1 AND owner_id=$2')) {
        const row = accounts.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        accounts.delete(p[0]);
        return { rows: [{ id: row.id, provider: row.provider }], rowCount: 1 };
      }

      if (q.startsWith('SELECT COUNT(*)::int AS total')) {
        const mine = [...jobs.values()].filter((j) => j.owner_id === p[0]);
        return {
          rows: [
            {
              total: mine.length,
              published: mine.filter((j) => j.status === 'published').length,
              rate_limited: mine.filter((j) => j.status === 'rate_limited').length,
              failed: mine.filter((j) => j.status === 'failed').length,
            },
          ],
          rowCount: 1,
        };
      }

      if (q.startsWith('SELECT id,title,data,compliance FROM social_studio_items WHERE id=$1 AND owner_id=$2')) {
        const row = items.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        return { rows: [row], rowCount: 1 };
      }
      if (q.startsWith('SELECT id,compliance FROM social_studio_items WHERE id=$1 AND owner_id=$2')) {
        const row = items.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        return { rows: [{ id: row.id, compliance: row.compliance }], rowCount: 1 };
      }

      if (q.startsWith('SELECT * FROM social_publish_jobs WHERE idempotency_key=$1 AND owner_id=$2')) {
        const row = [...jobs.values()].find((j) => j.idempotency_key === p[0] && j.owner_id === p[1]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      if (q.startsWith('INSERT INTO social_publish_jobs')) {
        const row = {
          id: p[0],
          owner_id: p[1],
          item_id: p[2],
          account_id: p[3],
          provider: p[4],
          network_label: p[5],
          status: 'publishing',
          idempotency_key: p[6],
          caption: p[7],
          media_url: p[8],
          attempts: 1,
          max_attempts: p[9],
          compliance_snapshot: JSON.parse(p[10]),
          owner_confirmed_at: p[11],
          confirmed_by: p[12],
          provider_post_id: null,
          provider_permalink: null,
          next_retry_at: null,
          rate_limit_reset_at: null,
          error_code: null,
          error_message: null,
          published_at: null,
          last_reconciled_at: null,
          metrics: null,
          metrics_synced_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        jobs.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith("UPDATE social_publish_jobs SET status='published'")) {
        const row = jobs.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, {
          status: 'published',
          provider_post_id: p[2],
          provider_permalink: p[3],
          published_at: new Date().toISOString(),
          error_code: null,
          error_message: null,
        });
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.startsWith("UPDATE social_publish_jobs SET status='rate_limited'")) {
        const row = jobs.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, {
          status: 'rate_limited',
          next_retry_at: p[2],
          rate_limit_reset_at: p[2],
          error_code: p[3],
          error_message: p[4],
        });
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.startsWith("UPDATE social_publish_jobs SET status='failed'")) {
        const row = jobs.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, { status: 'failed', error_code: p[2], error_message: p[3] });
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.startsWith('UPDATE social_publish_jobs SET provider_permalink=$3')) {
        const row = jobs.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        Object.assign(row, {
          provider_permalink: p[2],
          last_reconciled_at: new Date().toISOString(),
          metrics: JSON.parse(p[3]),
          metrics_synced_at: new Date().toISOString(),
          error_code: null,
          error_message: null,
        });
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.startsWith('SELECT * FROM social_publish_jobs WHERE id=$1 AND owner_id=$2')) {
        const row = jobs.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.startsWith('SELECT id,provider,status,provider_post_id')) {
        const row = jobs.get(p[0]);
        if (!row || row.owner_id !== p[1]) return { rows: [], rowCount: 0 };
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (q.startsWith('SELECT * FROM social_publish_jobs WHERE owner_id=$1')) {
        const list = [...jobs.values()].filter(
          (j) =>
            j.owner_id === p[0] &&
            (!p[1] || j.status === p[1]) &&
            (!p[2] || j.provider === p[2]) &&
            (!p[3] || j.account_id === p[3])
        );
        return { rows: list, rowCount: list.length };
      }

      if (q.startsWith('INSERT INTO social_studio_audit')) {
        audits.push({
          id: p[0],
          owner_id: p[1],
          entity_type: p[2],
          entity_id: p[3],
          action: p[4],
          details: JSON.parse(p[5]),
          created_at: new Date().toISOString(),
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('SELECT id,entity_type,entity_id,action,details,created_at FROM social_studio_audit')) {
        const list = audits.filter((a) => a.owner_id === p[0]).slice(-50).reverse();
        return { rows: list, rowCount: list.length };
      }

      throw new Error(`Unhandled SQL: ${q}`);
    },
  };
  return pool;
}

function makeResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    async json() {
      return body;
    },
  };
}

function setupServer(envOverrides = {}, fetchImpl) {
  const pool = makeMockPool();
  const env = { ...BASE_ENV, ...envOverrides };
  const app = express();
  app.use(express.json());
  const db = (_q, _s, n) => n();
  const auth = (req, _s, n) => {
    req.user = { id: req.header('x-user') || 'alice' };
    req.sessionTokenHash = req.header('x-session') || `sess-${req.user.id}`;
    n();
  };
  mountSocialMeta(app, pool, db, auth, { getEnv: () => env, fetchImpl });
  const server = app.listen(0);
  return { pool, env, server, url: `http://127.0.0.1:${server.address().port}` };
}

async function reqJson(url, method, path, user, body, extraHeaders = {}) {
  const r = await fetch(url + path, {
    method,
    headers: {
      'x-user': user,
      accept: 'application/json',
      'content-type': 'application/json',
      ...extraHeaders,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, data: await r.json() };
}

test('AES-256-GCM token encryption roundtrip and fail-closed checks', () => {
  const sealed = encryptMetaToken({ accessToken: 'EAAB_secret_token' }, { SOCIAL_TOKEN_ENCRYPTION_KEY: TEST_KEY });
  assert.ok(sealed.startsWith('v1:'));
  assert.ok(!sealed.includes('EAAB_secret_token'));
  const opened = decryptMetaToken(sealed, { SOCIAL_TOKEN_ENCRYPTION_KEY: TEST_KEY });
  assert.equal(opened.accessToken, 'EAAB_secret_token');

  assert.throws(() => encryptMetaToken({ a: 1 }, {}), /not configured/i);
  const tampered = sealed.slice(0, -1) + (sealed.endsWith('0') ? '1' : '0');
  assert.throws(() => decryptMetaToken(tampered, { SOCIAL_TOKEN_ENCRYPTION_KEY: TEST_KEY }));
});

test('config publishing gate stays OFF unless flag + config + approved scope are all set', () => {
  assert.equal(getMetaConfig({}).publishingEnabled, false);
  assert.equal(getMetaConfig(BASE_ENV).publishingEnabled, false);
  assert.equal(
    getMetaConfig({ ...BASE_ENV, SOCIAL_META_PUBLISHING_ENABLED: 'true', META_APPROVED_SCOPES: 'pages_show_list' }).publishingEnabled,
    false
  );
  const enabled = getMetaConfig({ ...BASE_ENV, SOCIAL_META_PUBLISHING_ENABLED: 'true' });
  assert.equal(enabled.publishingEnabled, true);
  assert.equal(enabled.capabilities.facebook_page.publish, true);
  assert.equal(enabled.capabilities.instagram_business.publish, true);
  assert.equal(enabled.capabilities.instagram_business.insights, false);
});

test('network draft validation enforces Instagram media, char limits, and regulated phrasing warnings', () => {
  const igNoMedia = validateNetworkDraft({
    provider: 'instagram_business',
    caption: 'Guaranteed return with free life insurance!',
    mediaUrl: '',
    compliance: { approved: false },
  });
  assert.equal(igNoMedia.ok, false);
  assert.ok(igNoMedia.errors.some((e) => /require a publicly accessible HTTPS media URL/i.test(e)));
  assert.ok(igNoMedia.warnings.some((w) => /regulated insurance phrasing/i.test(w)));
  assert.ok(igNoMedia.warnings.some((w) => /Compliance review is not marked approved/i.test(w)));

  const fbOk = validateNetworkDraft({
    provider: 'facebook_page',
    caption: 'Helping families plan protection for tomorrow. #LifeInsurance',
    mediaUrl: '',
    compliance: { approved: true },
  });
  assert.equal(fbOk.ok, true);
  assert.equal(fbOk.warnings.length, 0);
});

test('rate-limit parsing and backoff helper', () => {
  const rl = parseMetaRateLimit(new Headers({ 'retry-after': '120', 'x-app-usage': '{"call_count":95}' }), {
    error: { code: 17, message: 'User request limit reached' },
  });
  assert.equal(rl.isRateLimited, true);
  assert.equal(rl.errorCode, 17);
  assert.equal(rl.appUsage.call_count, 95);
  assert.ok(rl.retryAt);
  const backoff = computeBackoffDate(2, 1000);
  assert.ok(new Date(backoff).getTime() > Date.now());
});

test('OAuth begin/callback, owner isolation, token redaction, refresh, and revoke', async () => {
  const fetchMock = async (rawUrl, opts = {}) => {
    const u = String(rawUrl);
    if (u.includes('/oauth/access_token') && !u.includes('fb_exchange_token')) {
      return makeResponse(200, { access_token: 'short-user-tok', expires_in: 3600 });
    }
    if (u.includes('fb_exchange_token')) {
      return makeResponse(200, { access_token: 'long-user-tok', expires_in: 5184000 });
    }
    if (u.includes('/me/accounts')) {
      return makeResponse(200, {
        data: [
          {
            id: 'page-101',
            name: 'Sterling Agency Page',
            access_token: 'page-secret-tok',
            instagram_business_account: {
              id: 'ig-202',
              username: 'sterlingagency',
              name: 'Sterling Agency IG',
            },
          },
        ],
      });
    }
    if (u.includes('/me/permissions') && opts.method === 'DELETE') {
      return makeResponse(200, { success: true });
    }
    if (u.includes('/page-101')) {
      return makeResponse(200, { id: 'page-101', name: 'Sterling Agency Page' });
    }
    return makeResponse(404, { error: { message: 'unexpected url' } });
  };

  const { pool, server, url } = setupServer({}, fetchMock);
  try {
    const status = await reqJson(url, 'GET', '/api/social-meta/status', 'alice');
    assert.equal(status.status, 200);
    assert.equal(status.data.publishingEnabled, false);
    assert.equal(status.data.oauthConfigured, true);

    const begun = await reqJson(url, 'POST', '/api/social-meta/oauth/begin', 'alice');
    assert.equal(begun.status, 200);
    const authUrl = new URL(begun.data.url);
    assert.equal(authUrl.searchParams.get('scope'), BASE_ENV.META_APPROVED_SCOPES);
    const rawState = authUrl.searchParams.get('state');
    assert.ok(rawState);
    assert.ok(pool.oauthStates.has(hashOAuthState(rawState)));
    assert.ok(!pool.oauthStates.has(rawState));

    // Wrong user cannot consume alice's OAuth state
    const badState = await reqJson(url, 'GET', `/api/social-meta/oauth/callback?code=abc&state=${encodeURIComponent(rawState)}`, 'bob');
    assert.equal(badState.status, 400);

    // Alice completes OAuth and both FB Page + IG professional are stored encrypted
    const cb = await reqJson(url, 'GET', `/api/social-meta/oauth/callback?code=abc&state=${encodeURIComponent(rawState)}`, 'alice');
    assert.equal(cb.status, 200);
    assert.equal(cb.data.connected.length, 2);
    assert.equal(cb.data.publishingEnabled, false);
    const serialized = JSON.stringify(cb.data);
    assert.ok(!serialized.includes('page-secret-tok'));
    assert.ok(!serialized.includes('long-user-tok'));

    // Replaying consumed state fails
    const replay = await reqJson(url, 'GET', `/api/social-meta/oauth/callback?code=abc&state=${encodeURIComponent(rawState)}`, 'alice');
    assert.equal(replay.status, 400);

    // Bob cannot see Alice's accounts
    assert.equal((await reqJson(url, 'GET', '/api/social-meta/accounts', 'bob')).data.accounts.length, 0);

    const fbAcc = cb.data.connected.find((a) => a.provider === 'facebook_page');
    const refreshed = await reqJson(url, 'POST', `/api/social-meta/accounts/${fbAcc.id}/refresh-status`, 'alice');
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.data.account.status, 'active');

    // Bob cannot revoke Alice's account
    assert.equal((await reqJson(url, 'POST', `/api/social-meta/accounts/${fbAcc.id}/revoke`, 'bob')).status, 404);

    // Alice revokes -> ciphertext wiped
    const revoked = await reqJson(url, 'POST', `/api/social-meta/accounts/${fbAcc.id}/revoke`, 'alice');
    assert.equal(revoked.status, 200);
    assert.equal(revoked.data.account.status, 'revoked');
    assert.equal(revoked.data.account.hasToken, false);
    assert.equal(revoked.data.remoteRevoked, true);
    assert.equal(pool.accounts.get(fbAcc.id).token_ciphertext, '');

    // Audit trail captures events
    const audit = await reqJson(url, 'GET', '/api/social-meta/audit', 'alice');
    assert.ok(audit.data.events.some((e) => e.action === 'oauth_connected'));
    assert.ok(audit.data.events.some((e) => e.action === 'account_revoked'));
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('publish is strictly blocked when SOCIAL_META_PUBLISHING_ENABLED is off', async () => {
  const { server, url } = setupServer({ SOCIAL_META_PUBLISHING_ENABLED: 'false' });
  try {
    const blocked = await reqJson(url, 'POST', '/api/social-meta/publish', 'alice', {
      provider: 'facebook_page',
      accountId: 'acc-1',
      caption: 'Hello world',
      confirmedByOwner: true,
      complianceAcknowledged: true,
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'publishing_disabled');
    assert.equal(blocked.data.publishingEnabled, false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('mocked controlled publishing: FB publish, idempotency, IG 2-step, rate-limit, and honest metrics reconciliation', async () => {
  let callCount = 0;
  let rateLimitNext = false;
  const fetchMock = async (rawUrl) => {
    const u = String(rawUrl);
    callCount += 1;
    if (rateLimitNext) {
      return makeResponse(429, { error: { code: 17, message: 'Rate limit reached' } }, { 'retry-after': '90' });
    }
    if (u.endsWith('/page-1/feed')) {
      return makeResponse(200, { id: 'page-1_999' });
    }
    if (u.endsWith('/ig-1/media')) {
      return makeResponse(200, { id: 'container-555' });
    }
    if (u.endsWith('/ig-1/media_publish')) {
      return makeResponse(200, { id: 'ig-post-777' });
    }
    if (u.includes('/ig-post-777')) {
      return makeResponse(200, {
        id: 'ig-post-777',
        permalink: 'https://instagram.com/p/mock777',
        like_count: 14,
        comments_count: 3,
      });
    }
    return makeResponse(404, { error: { message: 'unexpected' } });
  };

  const { pool, server, url } = setupServer(
    { SOCIAL_META_PUBLISHING_ENABLED: 'true' },
    fetchMock
  );
  try {
    const fbCipher = encryptMetaToken({ accessToken: 'tok-fb' }, { SOCIAL_TOKEN_ENCRYPTION_KEY: TEST_KEY });
    const igCipher = encryptMetaToken({ accessToken: 'tok-ig' }, { SOCIAL_TOKEN_ENCRYPTION_KEY: TEST_KEY });
    pool.accounts.set('acc-fb', {
      id: 'acc-fb',
      owner_id: 'alice',
      provider: 'facebook_page',
      external_account_id: 'page-1',
      display_name: 'FB Page',
      status: 'active',
      granted_scopes: ['pages_show_list', 'pages_manage_posts'],
      token_ciphertext: fbCipher,
      token_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    pool.accounts.set('acc-ig', {
      id: 'acc-ig',
      owner_id: 'alice',
      provider: 'instagram_business',
      external_account_id: 'ig-1',
      display_name: 'IG Biz',
      status: 'active',
      granted_scopes: ['pages_show_list', 'instagram_content_publish'],
      token_ciphertext: igCipher,
      token_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    pool.items.set('item-unapproved', {
      id: 'item-unapproved',
      owner_id: 'alice',
      title: 'Draft',
      data: { body: 'Unapproved copy' },
      compliance: { reviewed: true, approved: false, notes: '' },
    });

    // Rejects unapproved linked studio item
    const unapproved = await reqJson(url, 'POST', '/api/social-meta/publish', 'alice', {
      provider: 'facebook_page',
      accountId: 'acc-fb',
      itemId: 'item-unapproved',
      caption: 'Unapproved copy',
      confirmedByOwner: true,
      complianceAcknowledged: true,
    });
    assert.equal(unapproved.status, 400);
    assert.equal(unapproved.data.code, 'item_compliance_unapproved');

    // Requires explicit owner confirmation
    const noConfirm = await reqJson(url, 'POST', '/api/social-meta/publish', 'alice', {
      provider: 'facebook_page',
      accountId: 'acc-fb',
      caption: 'Hello',
      confirmedByOwner: false,
      complianceAcknowledged: true,
    });
    assert.equal(noConfirm.status, 400);

    // Facebook Page publish + idempotency
    const fbPub = await reqJson(url, 'POST', '/api/social-meta/publish', 'alice', {
      provider: 'facebook_page',
      accountId: 'acc-fb',
      caption: 'Protecting families every day.',
      confirmedByOwner: true,
      complianceAcknowledged: true,
      idempotencyKey: 'idem-fb-1',
    });
    assert.equal(fbPub.status, 201);
    assert.equal(fbPub.data.job.status, 'published');
    assert.equal(fbPub.data.job.providerPostId, 'page-1_999');

    const beforeDup = callCount;
    const dup = await reqJson(url, 'POST', '/api/social-meta/publish', 'alice', {
      provider: 'facebook_page',
      accountId: 'acc-fb',
      caption: 'Protecting families every day.',
      confirmedByOwner: true,
      complianceAcknowledged: true,
      idempotencyKey: 'idem-fb-1',
    });
    assert.equal(dup.status, 200);
    assert.equal(dup.data.deduplicated, true);
    assert.equal(callCount, beforeDup);

    // Instagram two-step publish + reconcile (honest missing insights scope)
    const igPub = await reqJson(url, 'POST', '/api/social-meta/publish', 'alice', {
      provider: 'instagram_business',
      accountId: 'acc-ig',
      caption: 'Daily update #LifeInsurance',
      mediaUrl: 'https://cdn.example.com/flyer.png',
      confirmedByOwner: true,
      complianceAcknowledged: true,
      idempotencyKey: 'idem-ig-1',
    });
    assert.equal(igPub.status, 201);
    assert.equal(igPub.data.job.providerPostId, 'ig-post-777');

    const rec = await reqJson(url, 'POST', `/api/social-meta/posts/${igPub.data.job.id}/reconcile`, 'alice');
    assert.equal(rec.status, 200);
    assert.equal(rec.data.reconciled, true);
    assert.equal(rec.data.job.providerPermalink, 'https://instagram.com/p/mock777');
    assert.equal(rec.data.job.metrics.likes, 14);
    assert.equal(rec.data.job.metrics.comments, 3);
    assert.equal(rec.data.job.metrics.reach, null);
    assert.equal(rec.data.job.metrics.insightsScopeMissing, 'instagram_manage_insights');

    // Bob cannot view Alice's post metrics
    assert.equal((await reqJson(url, 'GET', `/api/social-meta/posts/${igPub.data.job.id}/metrics`, 'bob')).status, 404);

    // Rate-limit handling schedules retry
    rateLimitNext = true;
    const rl = await reqJson(url, 'POST', '/api/social-meta/publish', 'alice', {
      provider: 'facebook_page',
      accountId: 'acc-fb',
      caption: 'Another post',
      confirmedByOwner: true,
      complianceAcknowledged: true,
      idempotencyKey: 'idem-rl-1',
    });
    assert.equal(rl.status, 429);
    assert.equal(rl.data.job.status, 'rate_limited');
    assert.ok(rl.data.job.nextRetryAt);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
