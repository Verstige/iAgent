import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemberAnalytics,
  buildMemberClientsPayload,
  hasDownlineAccess,
  isSameAgency,
  mountDownline,
} from '../downline.mjs';

function makeMockApp() {
  const routes = new Map();
  return {
    routes,
    get(path, ...handlers) {
      routes.set(`GET ${path}`, handlers[handlers.length - 1]);
    },
  };
}

function makeMockRes() {
  return {
    code: 200,
    data: null,
    status(c) {
      this.code = c;
      return this;
    },
    json(payload) {
      this.data = JSON.parse(JSON.stringify(payload));
      return this;
    },
  };
}

/**
 * In-memory fake pool that simulates users tree (including comp_level traps!),
 * clients (including SSN/health/bank traps!), tasks, public_bookings, and calendar_connections.
 */
function makeFakePool({ users, clients = [], tasks = [], bookings = [], calUsers = [] }) {
  const executedSql = [];
  const query = async (sql, params = []) => {
    executedSql.push(sql);
    // Strict SQL-level guard: never select comp_level, password_hash, tokens, or SELECT *
    assert.doesNotMatch(sql, /\bcomp_level\b/i, 'SQL must never query comp_level');
    assert.doesNotMatch(sql, /\bpassword_hash\b/i, 'SQL must never query password_hash');
    assert.doesNotMatch(sql, /SELECT\s+\*/i, 'SQL must use explicit columns');

    if (sql.includes('WITH RECURSIVE tree AS')) {
      const [rootId] = params;
      const byId = new Map(users.map((u) => [u.id, u]));
      const root = byId.get(rootId);
      if (!root) return { rows: [], rowCount: 0 };
      const rows = [];
      const visited = new Set([rootId]);
      const queue = [{ id: rootId, depth: 0 }];
      while (queue.length) {
        const cur = queue.shift();
        for (const u of users) {
          if (u.upline_id === cur.id && !visited.has(u.id)) {
            visited.add(u.id);
            rows.push({ ...u, depth: cur.depth + 1 });
            queue.push({ id: u.id, depth: cur.depth + 1 });
          }
        }
      }
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM users WHERE id = $1')) {
      const u = users.find((x) => x.id === params[0]);
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }

    if (sql.includes('FROM clients WHERE owner_id = ANY')) {
      const ids = new Set(params[0]);
      const rows = clients.filter((c) => ids.has(c.owner_id));
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM clients WHERE owner_id = $1')) {
      const rows = clients.filter((c) => c.owner_id === params[0]);
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM tasks WHERE owner_id = ANY')) {
      const ids = new Set(params[0]);
      const rows = tasks.filter((t) => ids.has(t.owner_id));
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM tasks WHERE owner_id = $1')) {
      const rows = tasks.filter((t) => t.owner_id === params[0]);
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM public_bookings WHERE agent_id = ANY')) {
      const ids = new Set(params[0]);
      const rows = bookings.filter((b) => ids.has(b.agent_id));
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM public_bookings WHERE agent_id = $1')) {
      const rows = bookings.filter((b) => b.agent_id === params[0]);
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM calendar_connections WHERE user_id = ANY')) {
      const ids = new Set(params[0]);
      const rows = calUsers.filter((id) => ids.has(id)).map((user_id) => ({ user_id }));
      return { rows, rowCount: rows.length };
    }

    if (sql.includes('FROM calendar_connections WHERE user_id = $1')) {
      const found = calUsers.includes(params[0]);
      return { rows: found ? [{ '?column?': 1 }] : [], rowCount: found ? 1 : 0 };
    }

    throw new Error(`Unexpected SQL in test: ${sql}`);
  };
  return { query, executedSql };
}

function makeFixtures() {
  const users = [
    {
      id: 'owner-a',
      name: 'Alice Owner',
      email: 'alice@a.test',
      role: 'owner',
      isLeader: true,
      agency_name: 'Agency Alpha',
      agencyName: 'Agency Alpha',
      upline_id: null,
      active: true,
      comp_level: 135,
      onboarding_completed: true,
      lifecycle_stage: 'active',
      licensed_status: 'licensed',
      license_state: 'MD',
      npn: '1001',
      carrier_config: { americo: { approved: true } },
      writing_numbers: { americo: 'AM-1' },
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'leader-a1',
      name: 'Bob Leader',
      email: 'bob@a.test',
      role: 'leader',
      isLeader: true,
      agency_name: 'Agency Alpha',
      agencyName: 'Agency Alpha',
      upline_id: 'owner-a',
      active: true,
      comp_level: 110,
      onboarding_completed: true,
      lifecycle_stage: 'active',
      licensed_status: 'licensed',
      license_state: 'VA',
      npn: '1002',
      carrier_config: { moo: { approved: true }, americo: { approved: true } },
      writing_numbers: { moo: 'MOO-2' },
      created_at: '2026-02-01T00:00:00Z',
    },
    {
      id: 'agent-a2',
      name: 'Carol Agent',
      email: 'carol@a.test',
      role: 'agent',
      isLeader: false,
      agency_name: 'Agency Alpha',
      agencyName: 'Agency Alpha',
      upline_id: 'leader-a1',
      active: true,
      comp_level: 85,
      onboarding_completed: false,
      lifecycle_stage: 'contracting',
      licensed_status: 'studying',
      license_state: 'NC',
      npn: '',
      carrier_config: {},
      writing_numbers: {},
      created_at: '2026-03-01T00:00:00Z',
    },
    {
      id: 'leader-a-peer',
      name: 'Dan Peer Leader',
      email: 'dan@a.test',
      role: 'leader',
      isLeader: true,
      agency_name: 'Agency Alpha',
      agencyName: 'Agency Alpha',
      upline_id: 'owner-a',
      active: true,
      comp_level: 105,
      onboarding_completed: true,
      lifecycle_stage: 'active',
      licensed_status: 'licensed',
      created_at: '2026-02-15T00:00:00Z',
    },
    {
      id: 'cross-agency-child',
      name: 'Eve Cross Agency',
      email: 'eve@beta.test',
      role: 'agent',
      isLeader: false,
      agency_name: 'Agency Beta',
      agencyName: 'Agency Beta',
      upline_id: 'owner-a', // Malicious/stale cross-agency link — MUST be blocked!
      active: true,
      comp_level: 90,
      onboarding_completed: true,
      lifecycle_stage: 'active',
      licensed_status: 'licensed',
      created_at: '2026-03-10T00:00:00Z',
    },
    {
      id: 'owner-b',
      name: 'Frank Beta Owner',
      email: 'frank@beta.test',
      role: 'owner',
      isLeader: true,
      agency_name: 'Agency Beta',
      agencyName: 'Agency Beta',
      upline_id: null,
      active: true,
      comp_level: 140,
      onboarding_completed: true,
      lifecycle_stage: 'active',
      licensed_status: 'licensed',
      created_at: '2026-01-02T00:00:00Z',
    },
  ];

  const today = new Date().toISOString().slice(0, 10);
  const clients = [
    {
      id: 'c1',
      owner_id: 'leader-a1',
      updated_at: `${today}T12:00:00Z`,
      data: {
        id: 'c1',
        name: 'Client One',
        state: 'MD',
        stage: 'issued',
        goal: 'final_expense',
        source: 'Facebook Lead',
        coverageAmount: 15000,
        createdAt: `${today}T10:00:00Z`,
        updatedAt: `${today}T12:00:00Z`,
        conditions: ['secret_diabetes'],
        medications: ['secret_insulin'],
        contract: { ssnLast4: '9999', routingHint: 'SECRET-BANK' },
        policy: {
          carrierId: 'americo',
          productName: 'Eagle Premier',
          policyNumber: 'POL-101',
          monthlyPremium: 100,
          issuedPaidDate: today,
          status: 'issued',
        },
      },
    },
    {
      id: 'c2',
      owner_id: 'agent-a2',
      updated_at: `${today}T12:00:00Z`,
      data: {
        id: 'c2',
        name: 'Client Two',
        state: 'NC',
        stage: 'pending_uw',
        goal: 'level_term',
        source: 'Referral',
        coverageAmount: 100000,
        createdAt: `${today}T09:00:00Z`,
        policy: {
          carrierId: 'mutual_of_omaha',
          productName: 'Term Life Express',
          monthlyPremium: 50,
          submittedDate: today,
          status: 'pending_uw',
        },
      },
    },
    {
      id: 'c3',
      owner_id: 'agent-a2',
      updated_at: `${today}T12:00:00Z`,
      data: {
        id: 'c3',
        name: 'Stale Issued Lapsed',
        state: 'NC',
        stage: 'issued', // Stale stage; actual policy status is lapsed!
        createdAt: `${today}T09:00:00Z`,
        policy: {
          carrierId: 'corebridge',
          monthlyPremium: 80,
          status: 'lapsed',
        },
      },
    },
    {
      id: 'c-beta',
      owner_id: 'cross-agency-child',
      updated_at: `${today}T12:00:00Z`,
      data: {
        id: 'c-beta',
        name: 'Beta Secret Client',
        stage: 'issued',
        policy: { carrierId: 'americo', monthlyPremium: 500, status: 'issued' },
      },
    },
  ];

  const tasks = [
    {
      id: 't1',
      owner_id: 'leader-a1',
      updated_at: `${today}T08:00:00Z`,
      data: {
        id: 't1',
        title: 'Follow up with Client One',
        clientId: 'c1',
        dueDate: '2020-01-01',
        priority: 'high',
        category: 'call',
        completed: false,
      },
    },
  ];

  const bookings = [
    {
      id: 'b1',
      agent_id: 'leader-a1',
      client_name: 'Booked Lead',
      booking_date: today,
      booking_time: '14:30',
      notes: 'Interested in mortgage protection',
      status: 'confirmed',
      created_at: `${today}T07:00:00Z`,
    },
  ];

  return { users, clients, tasks, bookings, calUsers: ['leader-a1'] };
}

test('hasDownlineAccess allows only owner/leader roles', () => {
  assert.equal(hasDownlineAccess({ role: 'owner', isLeader: false }), true);
  assert.equal(hasDownlineAccess({ role: 'leader', isLeader: false }), true);
  assert.equal(hasDownlineAccess({ role: 'agent', isLeader: true }), true);
  assert.equal(hasDownlineAccess({ role: 'agent', isLeader: false, isAdmin: false }), false);
  assert.equal(hasDownlineAccess({ role: 'agent', isLeader: false, isAdmin: true }), false);
  assert.equal(hasDownlineAccess(null), false);
});

test('isSameAgency normalizes case, whitespace, and empty defaults', () => {
  assert.equal(isSameAgency('Agency Alpha', '  agency alpha  '), true);
  assert.equal(isSameAgency('', 'Independent Agency'), true);
  assert.equal(isSameAgency('Agency Alpha', 'Agency Beta'), false);
});

test('plain agent receives 403 on overview and snapshot endpoints', async () => {
  const fixtures = makeFixtures();
  const pool = makeFakePool(fixtures);
  const app = makeMockApp();
  mountDownline(app, pool, (_req, _res, n) => n(), (_req, _res, n) => n());

  const agent = fixtures.users.find((u) => u.id === 'agent-a2');
  const res1 = makeMockRes();
  await app.routes.get('GET /api/downline')({ user: agent }, res1);
  assert.equal(res1.code, 403);

  const res2 = makeMockRes();
  await app.routes.get('GET /api/downline/:memberId/snapshot')(
    { user: agent, params: { memberId: 'agent-a2' } },
    res2
  );
  assert.equal(res2.code, 403);
  assert.equal(pool.executedSql.length, 0);
});

test('owner gets recursive downline across recruited agencies, excluding unrelated owners and compensation', async () => {
  const fixtures = makeFixtures();
  const pool = makeFakePool(fixtures);
  const app = makeMockApp();
  mountDownline(app, pool, (_req, _res, n) => n(), (_req, _res, n) => n());

  const ownerA = fixtures.users.find((u) => u.id === 'owner-a');
  const res = makeMockRes();
  await app.routes.get('GET /api/downline')({ user: ownerA }, res);

  assert.equal(res.code, 200);
  const ids = res.data.members.map((m) => m.id).sort();
  assert.deepEqual(ids, ['agent-a2', 'cross-agency-child', 'leader-a-peer', 'leader-a1']);
  assert.equal(ids.includes('cross-agency-child'), true, 'recruited sub-agency owner under upline_id must be visible recursively');
  assert.equal(ids.includes('owner-b'), false, 'unrelated agency owner must remain hidden');

  const bob = res.data.members.find((m) => m.id === 'leader-a1');
  assert.equal(bob.depth, 1);
  assert.equal(bob.ownDownlineCount, 1);
  assert.equal(bob.directDownlineCount, 1);
  assert.equal(bob.clientCount, 1);
  assert.equal(bob.issuedAP, 1200);
  assert.equal(bob.overdueTasksCount, 1);
  assert.equal(bob.upcomingBookingsCount, 1);
  assert.equal(bob.googleCalendarConnected, true);

  const carol = res.data.members.find((m) => m.id === 'agent-a2');
  assert.equal(carol.depth, 2);
  assert.equal(carol.issuedAP, 0, 'lapsed policy must not count as issued AP');
  assert.equal(carol.writingAP, 600);
  assert.equal(carol.policyStatusCounts.lapsed, 1);

  const json = JSON.stringify(res.data);
  assert.doesNotMatch(json, /comp_level|compLevel|commissionLevel|overrideForActive|spreadFromActive/);
  assert.doesNotMatch(json, /Frank Beta Owner/);
});

test('leader cannot access peer leader, cross-agency user, or unrelated owner snapshot', async () => {
  const fixtures = makeFixtures();
  const pool = makeFakePool(fixtures);
  const app = makeMockApp();
  mountDownline(app, pool, (_req, _res, n) => n(), (_req, _res, n) => n());

  const leaderA1 = fixtures.users.find((u) => u.id === 'leader-a1');

  for (const forbiddenId of ['leader-a-peer', 'owner-a', 'cross-agency-child', 'owner-b', 'nonexistent']) {
    const res = makeMockRes();
    await app.routes.get('GET /api/downline/:memberId/snapshot')(
      { user: leaderA1, params: { memberId: forbiddenId } },
      res
    );
    assert.equal(res.code, 403, `Expected 403 for ${forbiddenId}`);
  }

  // Can view their own transitive downline (agent-a2)
  const okRes = makeMockRes();
  await app.routes.get('GET /api/downline/:memberId/snapshot')(
    { user: leaderA1, params: { memberId: 'agent-a2' } },
    okRes
  );
  assert.equal(okRes.code, 200);
  assert.equal(okRes.data.profile.id, 'agent-a2');
  assert.equal(okRes.data.clients.totalCount, 2);
  assert.equal(okRes.data.issuedAndPolicies.payoutLedgerAvailable, false);
  assert.doesNotMatch(JSON.stringify(okRes.data), /comp_level|compLevel|commissionLevel/);
});

test('owner snapshot redacts private SSN, bank, and health fields while exposing honest data gaps', async () => {
  const fixtures = makeFixtures();
  const pool = makeFakePool(fixtures);
  const app = makeMockApp();
  mountDownline(app, pool, (_req, _res, n) => n(), (_req, _res, n) => n());

  const ownerA = fixtures.users.find((u) => u.id === 'owner-a');
  const res = makeMockRes();
  await app.routes.get('GET /api/downline/:memberId/snapshot')(
    { user: ownerA, params: { memberId: 'leader-a1' } },
    res
  );

  assert.equal(res.code, 200);
  assert.equal(res.data.downline.directCount, 1);
  assert.equal(res.data.tasks.overdueCount, 1);
  assert.equal(res.data.tasks.items[0].linkedClientName, 'Client One');
  assert.equal(res.data.appointments.bookingsCount, 1);
  assert.equal(res.data.appointments.googleCalendarConnected, true);
  assert.equal(res.data.issuedAndPolicies.totals.issuedAP, 1200);
  assert.equal(res.data.issuedAndPolicies.totals.confirmedPaidDateCount, 1);

  const json = JSON.stringify(res.data);
  assert.doesNotMatch(json, /9999|SECRET-BANK|secret_diabetes|secret_insulin|comp_level|compLevel/);
});

test('buildMemberAnalytics categorizes weekly/monthly performance with deterministic local dates', () => {
  const now = new Date(2026, 11, 27); // Sun Dec 27, 2026
  const analytics = buildMemberAnalytics({
    now,
    clientRows: [
      {
        id: '1',
        updated_at: '2026-12-23T12:00:00Z',
        data: {
          id: '1',
          name: 'Paid This Week',
          stage: 'issued',
          createdAt: '2026-12-22T12:00:00Z',
          policy: {
            carrierId: 'americo',
            monthlyPremium: 100,
            issuedPaidDate: '2026-12-23',
            status: 'issued',
          },
        },
      },
      {
        id: '2',
        updated_at: '2026-12-10T12:00:00Z',
        data: {
          id: '2',
          name: 'Missing Paid Date',
          stage: 'issued',
          createdAt: '2026-12-08T12:00:00Z',
          policy: {
            carrierId: 'mutual_of_omaha',
            monthlyPremium: 50,
            effectiveDate: '2026-12-10',
            status: 'issued',
          },
        },
      },
      {
        id: '3',
        updated_at: '2026-11-15T12:00:00Z',
        data: {
          id: '3',
          name: 'Last Month Pending',
          stage: 'app_submitted',
          createdAt: '2026-11-14T12:00:00Z',
          policy: {
            carrierId: 'corebridge',
            monthlyPremium: 75,
            submittedDate: '2026-11-15',
            status: 'submitted',
          },
        },
      },
    ],
    taskRows: [],
    bookingRows: [],
  });

  assert.equal(analytics.performance.weekly.length, 8);
  assert.equal(analytics.performance.monthly.length, 6);
  assert.equal(analytics.performance.currentWeek.issuedCount, 1);
  assert.equal(analytics.performance.currentWeek.issuedAP, 1200);
  assert.equal(analytics.performance.currentMonth.issuedCount, 2);
  assert.equal(analytics.performance.currentMonth.issuedAP, 1800);
  assert.equal(analytics.performance.previousMonth.writtenCount, 1);
  assert.equal(analytics.performance.previousMonth.writingAP, 900);
  assert.equal(analytics.performance.missingIssuedPaidDatesCount, 1);
  assert.equal(analytics.issuedAndPolicies.totals.confirmedPaidDateCount, 1);
  assert.equal(analytics.issuedAndPolicies.totals.missingPaidDateCount, 1);
});

test('clients endpoint enforces same leader/downline/agency permissions and returns 403 otherwise', async () => {
  const fixtures = makeFixtures();
  const pool = makeFakePool(fixtures);
  const app = makeMockApp();
  mountDownline(app, pool, (_req, _res, n) => n(), (_req, _res, n) => n());

  const clientsHandler = app.routes.get('GET /api/downline/:memberId/clients');
  assert.ok(clientsHandler, 'GET /api/downline/:memberId/clients must be mounted');

  // Plain agent gets 403 with zero SQL queries
  const plainAgent = fixtures.users.find((u) => u.id === 'agent-a2');
  const agentRes = makeMockRes();
  await clientsHandler({ user: plainAgent, params: { memberId: 'agent-a2' }, query: {} }, agentRes);
  assert.equal(agentRes.code, 403);
  assert.equal(pool.executedSql.length, 0);

  // Leader cannot access peer, owner, cross-agency child, other agency owner, or unknown id
  const leaderA1 = fixtures.users.find((u) => u.id === 'leader-a1');
  for (const forbiddenId of ['leader-a-peer', 'owner-a', 'cross-agency-child', 'owner-b', 'nonexistent']) {
    const res = makeMockRes();
    await clientsHandler({ user: leaderA1, params: { memberId: forbiddenId }, query: {} }, res);
    assert.equal(res.code, 403, `Expected 403 for ${forbiddenId}`);
  }

  // Leader can access own transitive downline (agent-a2) and self (leader-a1)
  const downlineRes = makeMockRes();
  await clientsHandler({ user: leaderA1, params: { memberId: 'agent-a2' }, query: {} }, downlineRes);
  assert.equal(downlineRes.code, 200);
  assert.equal(downlineRes.data.memberId, 'agent-a2');
  assert.equal(downlineRes.data.totalCount, 2);
  assert.doesNotMatch(JSON.stringify(downlineRes.data), /Beta Secret Client|comp_level|compLevel|commissionLevel/);

  // Owner can access leader-a1 and sensitive fields are strictly redacted
  const ownerA = fixtures.users.find((u) => u.id === 'owner-a');
  const ownerRes = makeMockRes();
  await clientsHandler({ user: ownerA, params: { memberId: 'leader-a1' }, query: {} }, ownerRes);
  assert.equal(ownerRes.code, 200);
  assert.equal(ownerRes.data.items.length, 1);
  const c1 = ownerRes.data.items[0];
  assert.equal(c1.name, 'Client One');
  assert.equal(c1.stage, 'issued');
  assert.equal(c1.policyStatus, 'issued');
  assert.equal(c1.policyNumber, 'POL-101');
  assert.equal(c1.openTasksCount, 1);
  assert.equal(c1.nextAppointmentSource, 'client_id_task');

  const json = JSON.stringify(ownerRes.data);
  assert.doesNotMatch(
    json,
    /9999|SECRET-BANK|secret_diabetes|secret_insulin|comp_level|compLevel|commissionLevel|"phone"|"email"|"address"|"dob"|"notes"|"transcript"/
  );
});

test('clients endpoint redacts contact PII, PHI, notes, and transcripts and derives activity & appointments', () => {
  const now = new Date(2026, 11, 27);
  const payload = buildMemberClientsPayload({
    now,
    clientRows: [
      {
        id: 'x1',
        updated_at: '2026-12-20T12:00:00Z',
        data: {
          id: 'x1',
          name: 'Alpha Customer',
          phone: '555-000-1111',
          email: 'alpha@secret.test',
          address: '123 Secret St',
          dob: '1960-01-01',
          stage: 'quoted',
          source: 'Facebook Lead',
          notes: 'SECRET_NOTE_PHI',
          conditions: ['copd'],
          medications: ['spiriva'],
          contract: { ssnLast4: '1234', bankName: 'Secret Bank', routingHint: '999' },
          aiCalls: [{ id: 'ac1', createdAt: '2026-12-26T15:00:00Z', transcript: [{ role: 'client', text: 'SECRET_TRANSCRIPT' }] }],
          activity: [{ id: 'a1', type: 'sms', text: 'SECRET_ACT_TEXT', timestamp: '2026-12-24T10:00:00Z' }],
          policy: { carrierId: 'americo', productName: 'Eagle', monthlyPremium: 80, status: 'quoting' },
        },
      },
      {
        id: 'x2',
        updated_at: '2026-12-22T12:00:00Z',
        data: {
          id: 'x2',
          name: 'Zeta Issued',
          stage: 'issued',
          source: 'Referral',
          activity: [{ id: 'a2', type: 'policy', text: 'Issued', timestamp: '2026-12-25T10:00:00Z' }],
          policy: { carrierId: 'mutual_of_omaha', productName: 'Living Promise', monthlyPremium: 120, issuedPaidDate: '2026-12-25', status: 'issued' },
        },
      },
    ],
    taskRows: [
      {
        id: 'tk1',
        data: { id: 'tk1', clientId: 'x1', dueDate: '2026-12-29', dueTime: '10:30', category: 'call', completed: false },
      },
    ],
    bookingRows: [
      {
        id: 'bk1',
        client_name: '  zeta issued ',
        booking_date: '2026-12-28',
        booking_time: '14:00',
        status: 'confirmed',
      },
    ],
    query: { sort: 'last_activity', dir: 'desc' },
  });

  assert.equal(payload.items[0].id, 'x1');
  assert.equal(payload.items[0].lastActivityType, 'ai_call');
  assert.equal(payload.items[0].nextAppointmentAt, '2026-12-29');
  assert.equal(payload.items[0].nextAppointmentKind, 'call_task');
  assert.equal(payload.items[0].nextAppointmentSource, 'client_id_task');

  assert.equal(payload.items[1].id, 'x2');
  assert.equal(payload.items[1].nextAppointmentAt, '2026-12-28');
  assert.equal(payload.items[1].nextAppointmentKind, 'booking');
  assert.equal(payload.items[1].nextAppointmentSource, 'booking_name_match');

  const raw = JSON.stringify(payload);
  assert.doesNotMatch(
    raw,
    /555-000-1111|alpha@secret\.test|123 Secret St|1960-01-01|SECRET_NOTE_PHI|copd|spiriva|1234|Secret Bank|SECRET_TRANSCRIPT|SECRET_ACT_TEXT/
  );
});

test('clients endpoint supports search, stage/policy filtering, sorting, and pagination beyond 50 rows', () => {
  const rows = Array.from({ length: 65 }, (_, i) => ({
    id: `c-${i}`,
    updated_at: `2026-12-${String((i % 28) + 1).padStart(2, '0')}T12:00:00Z`,
    data: {
      id: `c-${i}`,
      name: i === 64 ? 'Special Target Name' : `Customer ${String(i).padStart(2, '0')}`,
      state: i % 2 === 0 ? 'TX' : 'FL',
      stage: i % 3 === 0 ? 'issued' : 'quoted',
      source: 'Web',
      policy: {
        carrierId: i % 2 === 0 ? 'americo' : 'corebridge',
        monthlyPremium: i + 10,
        status: i % 3 === 0 ? 'issued' : 'quoting',
        issuedPaidDate: i % 3 === 0 ? `2026-12-${String((i % 28) + 1).padStart(2, '0')}` : '',
      },
    },
  }));

  const page1 = buildMemberClientsPayload({ clientRows: rows, query: { limit: '30', offset: '0', sort: 'ap', dir: 'desc' } });
  assert.equal(page1.totalCount, 65);
  assert.equal(page1.filteredCount, 65);
  assert.equal(page1.items.length, 30);
  assert.equal(page1.hasMore, true);
  assert.ok(page1.items[0].annualizedAP >= page1.items[1].annualizedAP);

  const page3 = buildMemberClientsPayload({ clientRows: rows, query: { limit: '30', offset: '60', sort: 'ap', dir: 'desc' } });
  assert.equal(page3.items.length, 5);
  assert.equal(page3.hasMore, false);

  const searchRes = buildMemberClientsPayload({ clientRows: rows, query: { q: 'special target' } });
  assert.equal(searchRes.filteredCount, 1);
  assert.equal(searchRes.items[0].name, 'Special Target Name');

  const issuedRes = buildMemberClientsPayload({ clientRows: rows, query: { policyStatus: 'issued_only' } });
  assert.ok(issuedRes.filteredCount > 0 && issuedRes.filteredCount < 65);
  assert.ok(issuedRes.items.every((c) => c.policyStatus === 'issued'));
});
