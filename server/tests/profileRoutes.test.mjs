import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { mountProfileRoutes } from '../profileRoutes.mjs';

// Minimal pool double: records the SQL and returns a single user row.
// The point of this suite is that the self-service routes never reference
// admin-only identifiers (`row`, `role`, `active`, `isAdmin`, `isLeader`,
// `targetId`) and therefore never throw a ReferenceError -> HTTP 500.
function makePool(user) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      if (/FROM user_billing WHERE user_id = \$1/i.test(sql)) {
        return {
          rows: [{ user_id: params[0], plan_id: 'starter', status: 'active', stripe_subscription_id: 'sub_test' }],
          rowCount: 1,
        };
      }
      if (/SELECT id FROM users WHERE UPPER\(invite_code\)/i.test(sql)) {
        return { rows: [], rowCount: 0 };
      }
      if (/UPDATE users/i.test(sql)) {
        return { rows: [user], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

function makeTestApp(pool, user) {
  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, _res, next) => {
    req.user = user;
    next();
  };
  mountProfileRoutes(app, pool, requireDb, requireAuth);
  return app;
}

const baseUser = {
  id: 'usr_test',
  email: 'agent@example.com',
  name: 'Test Agent',
  agency_name: 'Test Agency',
  phone: '',
  npn: '',
  role: 'agent',
  comp_level: 80,
  upline_id: null,
  invite_code: 'IAG-TEST',
  active: true,
  appearance: 'standard',
  default_mode: 'agent',
  is_admin: false,
  is_leader: false,
  affiliate_only: false,
  onboarding_completed: false,
  onboarding_progress: { checkedIds: [] },
  license_state: '',
  licensed_status: 'unlicensed',
  lifecycle_stage: 'onboarding',
  writing_numbers: {},
  carrier_config: {},
  agency_logo: '',
  avatar_data: '',
  carrier_contacts: [],
  study_progress: { attempts: [], mastery: {}, questionStats: {}, passTargetPct: 70 },
  created_at: new Date().toISOString(),
};

async function withServer(app, fn) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const port = server.address().port;
  try {
    return await fn(port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function call(port, method, path, body) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

test('PATCH /api/me saves profile fields and returns the updated user', async () => {
  const pool = makePool(baseUser);
  const app = makeTestApp(pool, baseUser);
  await withServer(app, async (port) => {
    const { status, data } = await call(port, 'PATCH', '/api/me', {
      name: 'Updated Name',
      agencyName: 'New Agency',
      phone: '5551234567',
      npn: '99887766',
      appearance: 'black',
    });
    assert.equal(status, 200);
    assert.equal(data.user.id, 'usr_test');
    assert.ok(pool.calls.some((c) => /UPDATE users/i.test(c.sql)));
  });
});

test('PATCH /api/me rejects an invalid invite code without throwing', async () => {
  const pool = makePool(baseUser);
  const app = makeTestApp(pool, baseUser);
  await withServer(app, async (port) => {
    const { status } = await call(port, 'PATCH', '/api/me', { inviteCode: 'ab' });
    assert.equal(status, 400);
  });
});

test('PUT /api/passport saves passport fields and returns the updated user', async () => {
  const pool = makePool(baseUser);
  const app = makeTestApp(pool, baseUser);
  await withServer(app, async (port) => {
    const { status, data } = await call(port, 'PUT', '/api/passport', {
      npn: '12345678',
      licenseState: 'TX',
      carrierContacts: [{ name: 'Carrier' }],
    });
    assert.equal(status, 200);
    assert.equal(data.user.id, 'usr_test');
  });
});

test('PUT /api/study saves study progress and returns the updated user', async () => {
  const pool = makePool(baseUser);
  const app = makeTestApp(pool, baseUser);
  await withServer(app, async (port) => {
    const { status, data } = await call(port, 'PUT', '/api/study', {
      attempts: [{ id: 1 }],
      mastery: { q1: 2 },
    });
    assert.equal(status, 200);
    assert.equal(data.user.id, 'usr_test');
  });
});

test('PUT /api/study rejects a non-object payload with 400, not 500', async () => {
  const pool = makePool(baseUser);
  const app = makeTestApp(pool, baseUser);
  await withServer(app, async (port) => {
    const { status } = await call(port, 'PUT', '/api/study', 'not-an-object');
    assert.equal(status, 400);
  });
});

test('PUT /api/onboarding saves progress, derives lifecycle stage and returns the user', async () => {
  const pool = makePool(baseUser);
  const app = makeTestApp(pool, baseUser);
  await withServer(app, async (port) => {
    const { status, data } = await call(port, 'PUT', '/api/onboarding', {
      checkedIds: ['nlc_1'],
      alreadyLicensed: true,
    });
    assert.equal(status, 200);
    assert.equal(data.user.id, 'usr_test');
    const update = pool.calls.find((c) => /UPDATE users/i.test(c.sql));
    assert.ok(update, 'expected an UPDATE against users');
    // lifecycleStage is the 7th bound param of the onboarding update.
    assert.equal(update.params[6], 'contracting');
  });
});

test('PUT /api/onboarding marks lifecycle active when the member completes onboarding', async () => {
  const pool = makePool(baseUser);
  const app = makeTestApp(pool, baseUser);
  await withServer(app, async (port) => {
    const { status } = await call(port, 'PUT', '/api/onboarding', { complete: true });
    assert.equal(status, 200);
    const update = pool.calls.find((c) => /UPDATE users/i.test(c.sql));
    assert.equal(update.params[6], 'active');
  });
});

test('a database failure surfaces as a 500 with a stable message, never a crash', async () => {
  const pool = {
    async query() {
      throw new Error('boom');
    },
  };
  const app = makeTestApp(pool, baseUser);
  await withServer(app, async (port) => {
    for (const [method, path, body] of [
      ['PATCH', '/api/me', { name: 'x' }],
      ['PUT', '/api/passport', { npn: '1' }],
      ['PUT', '/api/study', { attempts: [] }],
      ['PUT', '/api/onboarding', { checkedIds: [] }],
    ]) {
      const { status, data } = await call(port, method, path, body);
      assert.equal(status, 500, `${method} ${path} should return 500`);
      assert.ok(typeof data.error === 'string' && data.error.length > 0);
    }
  });
});
