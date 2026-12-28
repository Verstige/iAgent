import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PIPELINE_COLUMNS,
  formatStageLabel,
  mountKanbanColumns,
  resolveKanbanColumns,
  resolveStageLabelMap,
  sanitizeKanbanColumns,
} from '../kanbanColumns.mjs';
import {
  evaluateAutomationsForEvent,
  interpolateTemplate,
  matchesTrigger,
} from '../campaigns.mjs';

function createMockKanbanPool({ users = [], configs = [], clients = [], automations = [] } = {}) {
  const state = {
    users: new Map(users.map((u) => [u.id, u])),
    configs: new Map(configs.map((c) => [`${c.scope}:${c.scope_key}`, structuredClone(c)])),
    clients: new Map(clients.map((c) => [c.id, structuredClone(c)])),
    automations: new Map(automations.map((a) => [a.id, structuredClone(a)])),
    runs: [],
    tasks: [],
    notifications: [],
  };

  const pool = {
    state,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('SELECT tier_override')) {
        return { rows: [], rowCount: 0 };
      }

      if (q.includes('FROM kanban_column_configs') && q.startsWith('SELECT scope, scope_key, columns_json')) {
        const [userId, agencyKey] = params;
        const rows = [];
        const u = state.configs.get(`user:${userId}`);
        const a = state.configs.get(`agency:${agencyKey}`);
        if (u) rows.push(structuredClone(u));
        if (a) rows.push(structuredClone(a));
        return { rows, rowCount: rows.length };
      }

      if (q.includes('FROM kanban_column_configs') && q.startsWith('SELECT scope, columns_json')) {
        const [userId, agencyKey] = params;
        const rows = [];
        const a = state.configs.get(`agency:${agencyKey}`);
        const u = state.configs.get(`user:${userId}`);
        if (a) rows.push({ scope: 'agency', columns_json: structuredClone(a.columns_json) });
        if (u) rows.push({ scope: 'user', columns_json: structuredClone(u.columns_json) });
        return { rows, rowCount: rows.length };
      }

      if (q.startsWith('INSERT INTO kanban_column_configs')) {
        const [scope, scope_key, columnsJson, updated_by, updated_by_name] = params;
        const row = {
          scope,
          scope_key,
          columns_json: JSON.parse(columnsJson),
          updated_by,
          updated_by_name,
          updated_at: new Date().toISOString(),
        };
        state.configs.set(`${scope}:${scope_key}`, row);
        return { rows: [row], rowCount: 1 };
      }

      if (q.startsWith('DELETE FROM kanban_column_configs')) {
        const [scope, scope_key] = params;
        const existed = state.configs.delete(`${scope}:${scope_key}`);
        return { rows: [], rowCount: existed ? 1 : 0 };
      }

      if (q.startsWith("UPDATE clients SET data = jsonb_set( jsonb_set( jsonb_set(data, '{stage}'")) {
        const [ownerId, oldStage, targetStage, updatedAt, activityJson] = params;
        const activity = JSON.parse(activityJson);
        let count = 0;
        for (const row of state.clients.values()) {
          if (row.owner_id === ownerId && row.data?.stage === oldStage) {
            row.data = {
              ...row.data,
              stage: targetStage,
              updatedAt,
              activity: [...activity, ...(Array.isArray(row.data.activity) ? row.data.activity : [])],
            };
            count += 1;
          }
        }
        return { rows: [], rowCount: count };
      }

      if (q.startsWith('UPDATE clients SET data = $2::jsonb')) {
        const [clientId, dataJson] = params;
        const parsed = JSON.parse(dataJson);
        const existing = state.clients.get(clientId);
        if (existing) existing.data = parsed;
        return { rows: [], rowCount: existing ? 1 : 0 };
      }

      if (q.startsWith('SELECT id, name, agency_name, role, is_admin, is_leader FROM users WHERE id = $1')) {
        const u = state.users.get(params[0]);
        return u ? { rows: [u], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('SELECT id, agency_name FROM users WHERE id = $1')) {
        const u = state.users.get(params[0]);
        return u ? { rows: [{ id: u.id, agency_name: u.agency_name }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('SELECT * FROM campaign_automations WHERE active = TRUE')) {
        const [ownerId, agencyKey] = params;
        const rows = Array.from(state.automations.values()).filter(
          (a) => a.active && (a.owner_id === ownerId || (a.visibility === 'agency' && a.agency_key === agencyKey))
        );
        return { rows: rows.map((r) => structuredClone(r)), rowCount: rows.length };
      }

      if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM automation_runs')) {
        return { rows: [{ cnt: 0 }], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO automation_runs')) {
        const [
          id, automation_id, automation_name, owner_id, agency_key, client_id, client_name,
          trigger_type, trigger_payload, status, is_test, variant, depth, step_results, error_message, duration_ms,
        ] = params;
        state.runs.push({
          id, automation_id, automation_name, owner_id, agency_key, client_id, client_name,
          trigger_type, trigger_payload: JSON.parse(trigger_payload), status, is_test, variant,
          depth, step_results: JSON.parse(step_results), error_message, duration_ms,
          created_at: new Date().toISOString(),
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('UPDATE campaign_automations SET metrics =')) {
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO tasks')) {
        state.tasks.push(JSON.parse(params[2]));
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
  };

  return pool;
}

function createFakeApp() {
  const routes = new Map();
  const makeRegistrar = (method) => (routePath, ...handlers) => {
    routes.set(`${method} ${routePath}`, handlers);
  };
  return {
    get: makeRegistrar('GET'),
    put: makeRegistrar('PUT'),
    delete: makeRegistrar('DELETE'),
    async call(method, routePath, { user, body = {}, query = {} }) {
      const handlers = routes.get(`${method} ${routePath}`);
      assert.ok(handlers, `route ${method} ${routePath} missing`);
      const req = { user, body, query };
      const res = {
        statusCode: 200,
        payload: null,
        status(code) { this.statusCode = code; return this; },
        json(data) { this.payload = data; return this; },
      };
      for (const fn of handlers) {
        let nextCalled = false;
        await fn(req, res, () => { nextCalled = true; });
        if (!nextCalled) break;
      }
      return res;
    },
  };
}

test('default pipeline columns preserve all 7 built-in stages', () => {
  const ids = DEFAULT_PIPELINE_COLUMNS.map((c) => c.id);
  assert.deepEqual(ids, [
    'new_lead',
    'ai_call_center',
    'follow_up',
    'quoted',
    'app_submitted',
    'pending_uw',
    'issued',
  ]);
  for (const col of DEFAULT_PIPELINE_COLUMNS) {
    assert.equal(col.isDefault, true);
    assert.match(col.color, /^#[0-9a-f]{6}$/i);
  }
});

test('sanitizeKanbanColumns validates, slugifies, deduplicates, and rejects invalid inputs', () => {
  assert.equal(sanitizeKanbanColumns([]).ok, false);
  assert.equal(sanitizeKanbanColumns([{ label: '   ' }]).ok, false);
  assert.equal(
    sanitizeKanbanColumns(Array.from({ length: 31 }, (_, i) => ({ label: `Col ${i}` }))).ok,
    false
  );

  const res = sanitizeKanbanColumns([
    { id: 'new_lead', label: 'Fresh Leads', color: '#2563EB' },
    { label: 'Hot Call!', color: '#dc2626' },
    { label: 'Hot Call!', color: 'invalid' },
  ]);
  assert.equal(res.ok, true);
  assert.equal(res.columns.length, 3);
  assert.equal(res.columns[0].id, 'new_lead');
  assert.equal(res.columns[0].isDefault, true);
  assert.equal(res.columns[0].color, '#2563eb');
  assert.equal(res.columns[1].id, 'hot_call');
  assert.equal(res.columns[1].isDefault, false);
  assert.equal(res.columns[1].bg, 'rgba(220,38,38,0.12)');
  assert.equal(res.columns[2].id, 'hot_call_2');
  assert.match(res.columns[2].color, /^#[0-9a-f]{6}$/);
});

test('per-user overrides agency-shared, agency-shared overrides default, agencies stay isolated', async () => {
  const leader = { id: 'u1', name: 'Leader', agencyName: 'Alpha Agency', role: 'leader', isLeader: true, isAdmin: false };
  const agentSame = { id: 'u2', name: 'Agent A', agencyName: 'Alpha Agency', role: 'agent', isLeader: false, isAdmin: false };
  const agentOther = { id: 'u3', name: 'Agent B', agencyName: 'Beta Agency', role: 'agent', isLeader: false, isAdmin: false };

  const pool = createMockKanbanPool({
    configs: [
      {
        scope: 'agency',
        scope_key: 'alpha agency',
        columns_json: [{ id: 'intake', label: 'Agency Intake', color: '#0891b2' }],
        updated_by: 'u1',
        updated_by_name: 'Leader',
      },
      {
        scope: 'user',
        scope_key: 'u2',
        columns_json: [{ id: 'vip_track', label: 'VIP Fast Track', color: '#9333ea' }],
        updated_by: 'u2',
        updated_by_name: 'Agent A',
      },
    ],
  });

  const sLeader = await resolveKanbanColumns(pool, leader);
  assert.equal(sLeader.source, 'agency');
  assert.equal(sLeader.columns[0].label, 'Agency Intake');

  const sAgentSame = await resolveKanbanColumns(pool, agentSame);
  assert.equal(sAgentSame.source, 'user');
  assert.equal(sAgentSame.columns[0].label, 'VIP Fast Track');
  assert.equal(sAgentSame.agencyColumns[0].label, 'Agency Intake');

  const sAgentOther = await resolveKanbanColumns(pool, agentOther);
  assert.equal(sAgentOther.source, 'default');
  assert.equal(sAgentOther.columns.length, 7);
});

test('API routes enforce agency permissions, allow per-user customization, and reassign deleted columns', async () => {
  const leader = { id: 'u1', name: 'Leader', agencyName: 'Alpha Agency', role: 'leader', isLeader: true, isAdmin: false };
  const agent = { id: 'u2', name: 'Agent', agencyName: 'Alpha Agency', role: 'agent', isLeader: false, isAdmin: false };
  const pool = createMockKanbanPool({
    clients: [
      { id: 'c1', owner_id: 'u2', data: { id: 'c1', name: 'Pat', stage: 'follow_up', activity: [] } },
      { id: 'c2', owner_id: 'u1', data: { id: 'c2', name: 'Sam', stage: 'follow_up', activity: [] } },
    ],
  });
  const app = createFakeApp();
  mountKanbanColumns(app, pool, (_req, _res, next) => next(), (_req, _res, next) => next());

  // Regular agent blocked from editing agency shared board
  const forbidden = await app.call('PUT', '/api/crm/columns', {
    user: agent,
    body: { scope: 'agency', columns: [{ id: 'new_lead', label: 'Leads', color: '#2563eb' }] },
  });
  assert.equal(forbidden.statusCode, 403);

  // Leader sets agency shared board
  const agencySave = await app.call('PUT', '/api/crm/columns', {
    user: leader,
    body: {
      scope: 'agency',
      columns: [
        { id: 'new_lead', label: 'Fresh Inquiry', color: '#2563eb' },
        { id: 'booked_call', label: 'Booked Call', color: '#0891b2' },
      ],
    },
  });
  assert.equal(agencySave.statusCode, 200);
  assert.equal(agencySave.payload.agencyColumns.length, 2);

  // Agent saves personal board removing follow_up and reassigning Pat -> vip_hot
  const userSave = await app.call('PUT', '/api/crm/columns', {
    user: agent,
    body: {
      scope: 'user',
      columns: [
        { id: 'new_lead', label: 'New Lead', color: '#475569' },
        { id: 'vip_hot', label: 'VIP Hot', color: '#dc2626' },
      ],
      reassignMap: { follow_up: 'vip_hot' },
    },
  });
  assert.equal(userSave.statusCode, 200);
  assert.equal(userSave.payload.source, 'user');
  assert.equal(userSave.payload.reassignedCount, 1);
  // Agent's client moved, leader's client untouched
  assert.equal(pool.state.clients.get('c1').data.stage, 'vip_hot');
  assert.equal(pool.state.clients.get('c1').data.activity[0].text, 'Stage moved to VIP Hot (column removed).');
  assert.equal(pool.state.clients.get('c2').data.stage, 'follow_up');

  // Agent resets personal board -> reverts to agency shared board
  const reset = await app.call('DELETE', '/api/crm/columns', {
    user: agent,
    query: { scope: 'user' },
  });
  assert.equal(reset.statusCode, 200);
  assert.equal(reset.payload.source, 'agency');
  assert.equal(reset.payload.columns[1].id, 'booked_call');
});

test('automations trigger on custom stage transitions and interpolate custom stage labels', async () => {
  assert.equal(
    matchesTrigger(
      { type: 'kanban_transition', fromStage: 'any', toStage: 'hot_consultation' },
      { type: 'kanban_transition', fromStage: 'new_lead', toStage: 'hot_consultation' }
    ),
    true
  );

  const owner = {
    id: 'u1',
    name: 'Julylan',
    agency_name: 'Vithena Financial',
    role: 'owner',
    is_admin: true,
    is_leader: true,
  };
  const client = {
    id: 'c10',
    name: 'Taylor Brooks',
    phone: '+14435550123',
    state: 'TX',
    stage: 'new_lead',
    tags: [],
  };
  const auto = {
    id: 'auto_custom',
    owner_id: 'u1',
    agency_key: 'vithena financial',
    visibility: 'private',
    name: 'Hot Consultation Alert',
    active: true,
    trigger_config: { type: 'kanban_transition', fromStage: 'any', toStage: 'hot_consultation' },
    conditions_config: { match: 'all', rules: [] },
    actions_config: [
      {
        id: 'a1',
        type: 'send_sms',
        config: { message: 'Hi {{firstName}}, you moved from {{fromStage}} to {{toStage}}!' },
        onError: 'continue',
      },
      {
        id: 'a2',
        type: 'move_stage',
        config: { toStage: 'vip_closing' },
        onError: 'continue',
      },
    ],
    safety: { cooldownMinutes: 0, maxRunsPerDay: 100, maxDepth: 3 },
    metrics: {},
  };

  const pool = createMockKanbanPool({
    users: [owner],
    clients: [{ id: 'c10', owner_id: 'u1', data: client }],
    automations: [auto],
    configs: [
      {
        scope: 'user',
        scope_key: 'u1',
        columns_json: [
          { id: 'new_lead', label: 'Fresh Leads', color: '#475569' },
          { id: 'hot_consultation', label: 'Hot Consultation', color: '#dc2626' },
          { id: 'vip_closing', label: 'VIP Closing Table', color: '#1f7a4d' },
        ],
      },
    ],
  });

  const labelMap = await resolveStageLabelMap(pool, 'u1');
  assert.equal(formatStageLabel('hot_consultation', labelMap), 'Hot Consultation');
  assert.equal(
    interpolateTemplate('Stage={{stage}}', { client: { stage: 'vip_closing' }, event: { stageLabels: labelMap } }),
    'Stage=VIP Closing Table'
  );

  const sentSms = [];
  const res = await evaluateAutomationsForEvent(pool, {
    type: 'kanban_transition',
    ownerId: 'u1',
    client,
    fromStage: 'new_lead',
    toStage: 'hot_consultation',
    services: {
      sendSms: async (p) => { sentSms.push(p); return { simulated: false }; },
    },
  });

  assert.equal(res.length, 1);
  assert.equal(res[0].status, 'completed');
  assert.equal(sentSms[0].body, 'Hi Taylor, you moved from Fresh Leads to Hot Consultation!');
  assert.equal(pool.state.clients.get('c10').data.stage, 'vip_closing');
  assert.match(pool.state.clients.get('c10').data.activity[0].text, /VIP Closing Table/);
});
