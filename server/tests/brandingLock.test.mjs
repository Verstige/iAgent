import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { resolveEffectiveBranding } from '../db.mjs';
import { mountProfileRoutes } from '../profileRoutes.mjs';

function makeBrandingPool(usersMap) {
  const byId = new Map(usersMap.map((u) => [u.id, { ...u }]));
  return {
    users: byId,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('SELECT * FROM user_billing WHERE user_id = $1')) {
        return {
          rows: [{ user_id: params[0], plan_id: 'starter', status: 'active', stripe_subscription_id: 'sub_test' }],
          rowCount: 1,
        };
      }
      if (q.includes('WITH RECURSIVE chain AS')) {
        const startId = params[0];
        const visited = new Set();
        const lockers = [];
        let curId = startId;
        let depth = 1;
        while (curId && !visited.has(curId) && depth <= 32) {
          visited.add(curId);
          const u = byId.get(curId);
          if (!u) break;
          if (u.branding_locked) {
            lockers.push({ ...u, depth });
          }
          curId = u.upline_id || null;
          depth += 1;
        }
        lockers.sort((a, b) => b.depth - a.depth);
        return { rows: lockers.slice(0, 1), rowCount: lockers.length ? 1 : 0 };
      }
      if (q.startsWith('UPDATE users SET agency_name = $1, agency_logo = $2, branding_locked = $3 WHERE id = $4')) {
        const u = byId.get(params[3]);
        if (!u) return { rows: [], rowCount: 0 };
        u.agency_name = params[0];
        u.agency_logo = params[1];
        u.branding_locked = params[2];
        return { rows: [{ ...u }], rowCount: 1 };
      }
      if (q.startsWith('UPDATE users SET name = $1, agency_name = $2')) {
        const u = byId.get(params[7]);
        if (!u) return { rows: [], rowCount: 0 };
        u.name = params[0];
        u.agency_name = params[1];
        return { rows: [{ ...u }], rowCount: 1 };
      }
      if (q.startsWith('UPDATE users SET npn = $1')) {
        const u = byId.get(params[7]);
        if (!u) return { rows: [], rowCount: 0 };
        u.agency_logo = params[6];
        return { rows: [{ ...u }], rowCount: 1 };
      }
      throw new Error(`Unexpected SQL: ${q}`);
    },
  };
}

async function callRoute(app, method, path, body) {
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  } finally {
    server.close();
  }
}

test('resolveEffectiveBranding inherits from highest locking ancestor and guards cycles', async () => {
  const pool = makeBrandingPool([
    {
      id: 'top',
      name: 'Top Owner',
      agency_name: 'Top Agency',
      agency_logo: 'data:image/png;base64,TOP',
      upline_id: null,
      branding_locked: true,
    },
    {
      id: 'mid',
      name: 'Mid Owner',
      agency_name: 'Mid Agency',
      agency_logo: 'data:image/png;base64,MID',
      upline_id: 'top',
      branding_locked: true,
    },
    {
      id: 'agent',
      name: 'Sub Agent',
      agency_name: 'Own Name',
      agency_logo: '',
      upline_id: 'mid',
      branding_locked: false,
    },
    // Cycle pair
    { id: 'c1', name: 'C1', agency_name: 'C1 Agency', agency_logo: '', upline_id: 'c2', branding_locked: false },
    { id: 'c2', name: 'C2', agency_name: 'C2 Agency', agency_logo: '', upline_id: 'c1', branding_locked: false },
  ]);

  const eff = await resolveEffectiveBranding(pool, pool.users.get('agent'));
  assert.equal(eff.agencyName, 'Top Agency');
  assert.equal(eff.agencyLogo, 'data:image/png;base64,TOP');
  assert.equal(eff.brandingLockedByUpline, true);
  assert.equal(eff.brandingLockedByName, 'Top Owner');

  const cyc = await resolveEffectiveBranding(pool, pool.users.get('c1'));
  assert.equal(cyc.agencyName, 'C1 Agency');
  assert.equal(cyc.brandingLockedByUpline, false);
});

test('locked downline user is blocked (403) from changing agency name, logo, or lock toggle', async () => {
  const pool = makeBrandingPool([
    {
      id: 'top',
      name: 'Top Owner',
      agency_name: 'Top Agency',
      agency_logo: 'data:image/png;base64,TOP',
      upline_id: null,
      branding_locked: true,
    },
    {
      id: 'child',
      name: 'Child User',
      agency_name: 'Child Agency',
      agency_logo: '',
      upline_id: 'top',
      branding_locked: false,
    },
  ]);

  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, _res, next) => {
    const u = pool.users.get('child');
    req.user = {
      id: u.id,
      name: u.name,
      agencyName: u.agency_name,
      agencyLogo: u.agency_logo,
      uplineId: u.upline_id,
      role: 'owner',
      isLeader: true,
      brandingLocked: u.branding_locked,
      inviteCode: 'CHLD1',
      appearance: 'standard',
      defaultMode: 'agent',
    };
    next();
  };
  mountProfileRoutes(app, pool, requireDb, requireAuth);

  const meRes = await callRoute(app, 'PATCH', '/api/me', { agencyName: 'Hack Agency' });
  assert.equal(meRes.status, 403);
  assert.equal(meRes.data.code, 'branding_locked_by_upline');

  const passRes = await callRoute(app, 'PUT', '/api/passport', { agencyLogo: 'data:image/png;base64,HACK' });
  assert.equal(passRes.status, 403);
  assert.equal(passRes.data.code, 'branding_locked_by_upline');

  const brandRes = await callRoute(app, 'PATCH', '/api/agency/branding', { brandingLocked: false });
  assert.equal(brandRes.status, 403);
  assert.equal(brandRes.data.code, 'branding_locked_by_upline');
});

test('non-leader cannot toggle branding lock even when unlocked by upline', async () => {
  const pool = makeBrandingPool([
    {
      id: 'solo',
      name: 'Solo Agent',
      agency_name: 'Solo Agency',
      agency_logo: '',
      upline_id: null,
      branding_locked: false,
    },
  ]);

  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, _res, next) => {
    const u = pool.users.get('solo');
    req.user = {
      id: u.id,
      name: u.name,
      agencyName: u.agency_name,
      agencyLogo: u.agency_logo,
      role: 'agent',
      isLeader: false,
      isAdmin: false,
      brandingLocked: false,
    };
    next();
  };
  mountProfileRoutes(app, pool, requireDb, requireAuth);

  const denied = await callRoute(app, 'PATCH', '/api/agency/branding', { brandingLocked: true });
  assert.equal(denied.status, 403);
  assert.equal(denied.data.code, 'leader_required');

  const allowedName = await callRoute(app, 'PATCH', '/api/agency/branding', { agencyName: 'My New Name' });
  assert.equal(allowedName.status, 200);
  assert.equal(allowedName.data.user.agencyName, 'My New Name');
});
