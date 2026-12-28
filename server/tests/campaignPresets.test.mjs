import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {
  canUserModifyPreset,
  canUserReadPreset,
  formatTimingLabel,
  mountCampaignPresets,
  normalizeAgencyKey,
  sanitizePresetPayload,
} from '../campaignPresets.mjs';

function createMockPresetPool(initial = []) {
  const rows = initial.map((r) => ({ ...r }));

  return {
    rows,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('SELECT * FROM user_billing WHERE user_id = $1')) {
        return {
          rows: [{ user_id: params[0], plan_id: 'growth', status: 'active', stripe_subscription_id: 'sub_growth' }],
          rowCount: 1,
        };
      }

      if (q.startsWith('SELECT * FROM campaign_presets WHERE id = $1')) {
        const found = rows.filter((r) => r.id === params[0]);
        return { rows: found, rowCount: found.length };
      }

      if (q.startsWith('SELECT * FROM campaign_presets WHERE')) {
        const userId = params[0];
        const agencyKey = params[1];
        let filtered = rows.filter(
          (r) => r.owner_id === userId || (r.scope === 'agency' && r.agency_key === agencyKey)
        );
        if (q.includes('AND scope = \'agency\'')) {
          filtered = filtered.filter((r) => r.scope === 'agency' && r.agency_key === agencyKey);
        }
        if (q.includes('AND owner_id = $1')) {
          filtered = filtered.filter((r) => r.owner_id === userId);
        }
        return { rows: filtered, rowCount: filtered.length };
      }

      if (q.startsWith('INSERT INTO campaign_presets')) {
        if (q.includes("'personal'")) {
          const [
            id, owner_id, owner_name, agency_key, agency_name,
            category, channel, icon, name, description, subject, copy,
            timing_label, delay_value, delay_unit, configJson, tagsJson,
          ] = params;
          const row = {
            id, owner_id, owner_name, agency_key, agency_name, scope: 'personal',
            category, channel, icon, name, description, subject, copy,
            timing_label, delay_value, delay_unit,
            config: JSON.parse(configJson),
            tags: JSON.parse(tagsJson),
            favorite: false,
            use_count: 0,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          rows.push(row);
          return { rows: [row], rowCount: 1 };
        }
        const [
          id, owner_id, owner_name, agency_key, agency_name, scope,
          category, channel, icon, name, description, subject, copy,
          timing_label, delay_value, delay_unit, configJson, tagsJson, favorite,
        ] = params;
        const row = {
          id, owner_id, owner_name, agency_key, agency_name, scope,
          category, channel, icon, name, description, subject, copy,
          timing_label, delay_value, delay_unit,
          config: JSON.parse(configJson),
          tags: JSON.parse(tagsJson),
          favorite,
          use_count: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        rows.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('UPDATE campaign_presets SET use_count = use_count + 1')) {
        const row = rows.find((r) => r.id === params[0]);
        if (!row) return { rows: [], rowCount: 0 };
        row.use_count = (row.use_count || 0) + 1;
        return { rows: [{ use_count: row.use_count }], rowCount: 1 };
      }

      if (q.startsWith('UPDATE campaign_presets SET')) {
        const row = rows.find((r) => r.id === params[0]);
        if (!row) return { rows: [], rowCount: 0 };
        const [
          , scope, category, channel, icon, name, description, subject, copy,
          timing_label, delay_value, delay_unit, configJson, tagsJson, favorite,
        ] = params;
        Object.assign(row, {
          scope, category, channel, icon, name, description, subject, copy,
          timing_label, delay_value, delay_unit,
          config: JSON.parse(configJson),
          tags: JSON.parse(tagsJson),
          favorite,
          updated_at: new Date().toISOString(),
        });
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM campaign_presets WHERE id = $1')) {
        const idx = rows.findIndex((r) => r.id === params[0]);
        if (idx >= 0) rows.splice(idx, 1);
        return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
      }

      throw new Error(`Unhandled query in mock pool: ${q}`);
    },
  };
}

function makeTestApp(pool, userRef) {
  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, res, next) => {
    if (!userRef.current) return res.status(401).json({ error: 'Authentication required' });
    req.user = userRef.current;
    next();
  };
  mountCampaignPresets(app, pool, requireDb, requireAuth);
  return app;
}

async function request(app, method, url, body) {
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, json };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('sanitizePresetPayload validates all 9 consumer communication categories', () => {
  const categories = ['sms', 'email', 'call', 'voicemail', 'wait', 'condition', 'task', 'tag', 'appointment'];
  for (const cat of categories) {
    const res = sanitizePresetPayload({
      name: `Preset ${cat}`,
      category: cat,
      copy: 'Hello {{first_name}}',
      delayValue: 2,
      delayUnit: 'hours',
    });
    assert.ok(res.data, `Expected ${cat} to be valid`);
    assert.equal(res.data.category, cat);
    assert.equal(res.data.timingLabel, 'Wait 2 hours');
  }

  const bad = sanitizePresetPayload({ name: 'Bad', category: 'carrier_pigeon' });
  assert.ok(bad.error);
});

test('formatTimingLabel produces clean human-readable labels', () => {
  assert.equal(formatTimingLabel(0, 'days'), 'Immediate');
  assert.equal(formatTimingLabel(1, 'minutes'), 'Wait 1 minute');
  assert.equal(formatTimingLabel(15, 'minutes'), 'Wait 15 minutes');
  assert.equal(formatTimingLabel(1, 'days'), 'Wait 1 day');
  assert.equal(formatTimingLabel(3, 'days'), 'Wait 3 days');
});

test('agency scoping prevents cross-agency reads and unauthorized edits', async () => {
  const agentA = { id: 'u_a', name: 'Alice', agencyName: 'Vithena Financial', role: 'agent', isLeader: false, isAdmin: false };
  const leaderA = { id: 'u_la', name: 'Laura', agencyName: 'Vithena Financial', role: 'leader', isLeader: true, isAdmin: false };
  const agentB = { id: 'u_b', name: 'Bob', agencyName: 'Summit Agency', role: 'agent', isLeader: false, isAdmin: false };
  const colleagueA = { id: 'u_a2', name: 'Chris', agencyName: '  vithena financial ', role: 'agent', isLeader: false, isAdmin: false };

  const pool = createMockPresetPool();
  const userRef = { current: agentA };
  const app = makeTestApp(pool, userRef);

  // Alice creates a personal preset and an agency-shared preset
  const p1 = await request(app, 'POST', '/api/campaigns/presets', {
    name: 'Alice Private SMS',
    category: 'sms',
    scope: 'personal',
    copy: 'Hey {{first_name}}, quick check-in.',
  });
  assert.equal(p1.status, 201);

  const p2 = await request(app, 'POST', '/api/campaigns/presets', {
    name: 'Agency Speed-to-Lead SMS',
    category: 'sms',
    scope: 'agency',
    copy: 'Hi {{first_name}}, this is {{agent_name}} with {{agency_name}}.',
  });
  assert.equal(p2.status, 201);
  assert.equal(p2.json.preset.scope, 'agency');
  assert.equal(p2.json.preset.agencyKey, normalizeAgencyKey(agentA.agencyName));

  // Same-agency colleague sees shared preset but NOT Alice's private preset
  userRef.current = colleagueA;
  const listColleague = await request(app, 'GET', '/api/campaigns/presets');
  assert.equal(listColleague.status, 200);
  assert.deepEqual(listColleague.json.presets.map((p) => p.name), ['Agency Speed-to-Lead SMS']);
  assert.equal(listColleague.json.presets[0].canEdit, false);

  // Colleague cannot edit Alice's agency preset directly, but CAN duplicate it to personal
  const badEdit = await request(app, 'PUT', `/api/campaigns/presets/${p2.json.preset.id}`, { name: 'Hacked' });
  assert.equal(badEdit.status, 403);

  const dup = await request(app, 'POST', `/api/campaigns/presets/${p2.json.preset.id}/duplicate`, {
    name: 'Chris Custom SMS',
  });
  assert.equal(dup.status, 201);
  assert.equal(dup.json.preset.scope, 'personal');
  assert.equal(dup.json.preset.ownerId, colleagueA.id);

  // Same-agency leader CAN edit the agency-shared preset
  userRef.current = leaderA;
  const leaderEdit = await request(app, 'PUT', `/api/campaigns/presets/${p2.json.preset.id}`, {
    name: 'Agency Speed-to-Lead SMS v2',
  });
  assert.equal(leaderEdit.status, 200);
  assert.equal(leaderEdit.json.preset.name, 'Agency Speed-to-Lead SMS v2');

  // Bob from a DIFFERENT agency sees neither and gets 403 on duplicate/use/edit/delete
  userRef.current = agentB;
  const listB = await request(app, 'GET', '/api/campaigns/presets');
  assert.equal(listB.json.presets.length, 0);

  const crossUse = await request(app, 'POST', `/api/campaigns/presets/${p2.json.preset.id}/use`);
  assert.equal(crossUse.status, 403);
  const crossDel = await request(app, 'DELETE', `/api/campaigns/presets/${p2.json.preset.id}`);
  assert.equal(crossDel.status, 403);

  // Unit check helpers directly
  assert.equal(canUserReadPreset(colleagueA, pool.rows[1]), true);
  assert.equal(canUserReadPreset(agentB, pool.rows[1]), false);
  assert.equal(canUserModifyPreset(leaderA, pool.rows[1]), true);
  assert.equal(canUserModifyPreset(colleagueA, pool.rows[1]), false);

  // Alice tracks usage and deletes her private preset
  userRef.current = agentA;
  const useRes = await request(app, 'POST', `/api/campaigns/presets/${p2.json.preset.id}/use`);
  assert.equal(useRes.status, 200);
  assert.equal(useRes.json.useCount, 1);

  const delRes = await request(app, 'DELETE', `/api/campaigns/presets/${p1.json.preset.id}`);
  assert.equal(delRes.status, 200);
});
