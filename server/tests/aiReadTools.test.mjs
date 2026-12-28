import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_READ_TOOLS, executeAiReadTool } from '../aiReadTools.mjs';
import { SOURCES } from '../aiPermissions.mjs';

function createScopedMockPool({ granted = {}, clients = [], tasks = [] } = {}) {
  const perms = Object.fromEntries(SOURCES.map((s) => [s, granted[s] ? 'read' : 'off']));
  const auditLogs = [];
  const queries = [];

  return {
    perms,
    auditLogs,
    queries,
    async query(sql, params = []) {
      const s = String(sql).trim();
      queries.push({ sql: s, params });
      if (s.includes('FROM user_billing')) return { rows: [{plan_id:'starter',status:'active',stripe_subscription_id:'sub_test'}] };
      if (/SELECT \* FROM ai_permissions WHERE owner_id=\$1/i.test(s)) {
        return { rows: [{ owner_id: params[0], permissions: perms, consent_version: '2026-12-27' }], rowCount: 1 };
      }
      if (/INSERT INTO ai_permission_audit/i.test(s)) {
        auditLogs.push({ owner_id: params[0], event: params[1], details: JSON.parse(params[2]) });
        return { rows: [], rowCount: 1 };
      }
      if (/FROM clients WHERE owner_id = \$1/i.test(s)) {
        const ownerId = params[0];
        const rows = clients.filter((c) => c.owner_id === ownerId);
        return { rows, rowCount: rows.length };
      }
      if (/FROM tasks WHERE owner_id = \$1/i.test(s)) {
        const ownerId = params[0];
        const rows = tasks.filter((t) => t.owner_id === ownerId);
        return { rows, rowCount: rows.length };
      }
      if (/FROM public_bookings WHERE agent_id = \$1/i.test(s)) {
        return { rows: [], rowCount: 0 };
      }
      if (/FROM calendar_connections WHERE user_id = \$1/i.test(s)) {
        return { rows: [{ '?column?': 1 }], rowCount: 1 };
      }
      if (/FROM mail_thread_state/i.test(s)) {
        return {
          rows: [
            { channel: 'gmail', is_read: false, is_starred: true, is_archived: false, is_trashed: false, category: 'important', cnt: 3 },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

test('AI_READ_TOOLS exposes only strictly read-only, no-extra-props schemas', () => {
  assert.ok(AI_READ_TOOLS.length >= 10);
  const forbiddenVerb = /(create|update|delete|remove|send|write|drop|exec|sql|admin|other|all_users|export)/i;

  for (const tool of AI_READ_TOOLS) {
    assert.equal(tool.type, 'function');
    assert.ok(tool.function?.name);
    assert.equal(forbiddenVerb.test(tool.function.name), false, `Forbidden tool verb in ${tool.function.name}`);
    assert.equal(tool.function.parameters.type, 'object');
    assert.equal(tool.function.parameters.additionalProperties, false);
    const propKeys = Object.keys(tool.function.parameters.properties || {});
    for (const k of propKeys) {
      assert.equal(/user_?id|owner_?id|agent_?id|agency_?id|sql/i.test(k), false, `Forbidden arg ${k}`);
    }
  }
});

test('executeAiReadTool rejects unknown tools and cross-user argument smuggling', async () => {
  const pool = createScopedMockPool({ granted: { crm: true } });
  const user = { id: 'u_alice', name: 'Alice' };

  const badTool = await executeAiReadTool(pool, user, 'delete_client', { id: 'c1' });
  assert.equal(badTool.ok, false);
  assert.equal(badTool.code, 'tool_not_allowed');

  const smuggle = await executeAiReadTool(pool, user, 'search_my_clients', { owner_id: 'u_bob' });
  assert.equal(smuggle.ok, false);
  assert.equal(smuggle.code, 'forbidden_argument');

  const smuggleSql = await executeAiReadTool(pool, user, 'search_my_clients', { sql: 'SELECT * FROM users' });
  assert.equal(smuggleSql.ok, false);
  assert.equal(smuggleSql.code, 'forbidden_argument');

  assert.equal(pool.queries.length, 0);
});

test('executeAiReadTool enforces default-off ai_permissions and never queries denied tables', async () => {
  const pool = createScopedMockPool({
    granted: {}, // all off
    clients: [{ id: 'c1', owner_id: 'u_alice', data: { name: 'John Doe', stage: 'quoted' } }],
  });
  const user = { id: 'u_alice', name: 'Alice' };

  const denied = await executeAiReadTool(pool, user, 'search_my_clients', {});
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'permission_denied');
  assert.equal(denied.source, 'crm');
  assert.equal(pool.queries.some((q) => /FROM clients/i.test(q.sql)), false);
  assert.equal(pool.auditLogs.length, 0);

  // Self metadata tools remain available safely with zero secrets
  const profile = await executeAiReadTool(pool, { ...user, password_hash: 'secret' }, 'get_my_profile', {});
  assert.equal(profile.ok, true);
  assert.equal(profile.readOnly, true);
  assert.equal('password_hash' in profile.data, false);
  assert.equal('id' in profile.data, false);
});

test('executeAiReadTool strictly isolates to req.user.id, audits reads, and redacts PII numbers', async () => {
  const pool = createScopedMockPool({
    granted: { crm: true, tasks: true, email: true, calendar: true, performance: true },
    clients: [
      {
        id: 'c_alice',
        owner_id: 'u_alice',
        data: {
          name: 'John Carter',
          stage: 'issued',
          state: 'TX',
          coverageAmount: 25000,
          policy: { monthlyPremium: 100, status: 'issued', carrierId: 'americo' },
          notes: 'SSN 123-45-6789 routing 123456789012',
        },
        updated_at: new Date(),
      },
      {
        id: 'c_bob',
        owner_id: 'u_bob',
        data: { name: 'Secret Bob Client', stage: 'issued', policy: { monthlyPremium: 500, status: 'issued' } },
        updated_at: new Date(),
      },
    ],
    tasks: [
      {
        id: 't_alice',
        owner_id: 'u_alice',
        data: { title: 'Call John back', dueDate: '2020-01-01', completed: false, priority: 'high' },
      },
      {
        id: 't_bob',
        owner_id: 'u_bob',
        data: { title: 'Bob secret task', dueDate: '2020-01-01', completed: false },
      },
    ],
  });
  const alice = { id: 'u_alice', name: 'Alice' };

  const crm = await executeAiReadTool(pool, alice, 'search_my_clients', {});
  assert.equal(crm.ok, true);
  assert.equal(crm.data.count, 1);
  assert.equal(crm.data.clients[0].name, 'John Carter');
  assert.ok(!crm.data.clients[0].notesSnippet.includes('123-45-6789'));
  assert.ok(crm.data.clients[0].notesSnippet.includes('[redacted-ssn]'));

  const perf = await executeAiReadTool(pool, alice, 'get_my_performance', {});
  assert.equal(perf.ok, true);
  assert.equal(perf.data.totalClients, 1);
  assert.equal(perf.data.issuedAP, 1200);

  const tasks = await executeAiReadTool(pool, alice, 'get_my_tasks', { filter: 'overdue' });
  assert.equal(tasks.ok, true);
  assert.equal(tasks.data.overdueCount, 1);
  assert.equal(tasks.data.tasks[0].title, 'Call John back');

  const inbox = await executeAiReadTool(pool, alice, 'get_my_inbox_summary', {});
  assert.equal(inbox.ok, true);
  assert.equal(inbox.data.unread, 3);
  assert.equal(inbox.data.starred, 3);

  const cal = await executeAiReadTool(pool, alice, 'get_my_appointments', {});
  assert.equal(cal.ok, true);
  assert.equal(cal.data.googleCalendarConnected, true);

  assert.equal(pool.auditLogs.length, 5);
  assert.ok(pool.auditLogs.every((l) => l.owner_id === 'u_alice' && l.event === 'read'));
});
