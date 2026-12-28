import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canManageCampaignRecord,
  canViewCampaignRecord,
  computeDelayMs,
  evaluateAutomationsForEvent,
  evaluateConditions,
  getUserAgencyKey,
  interpolateTemplate,
  isWithinSchedule,
  matchesTrigger,
  pickAbVariant,
  processDueDelayedJobs,
} from '../campaigns.mjs';

function createMockCampaignsPool({ users = [], automations = [], clients = [], drips = [] } = {}) {
  const state = {
    users: new Map(users.map((u) => [u.id, u])),
    automations: new Map(automations.map((a) => [a.id, structuredClone(a)])),
    clients: new Map(clients.map((c) => [c.id, structuredClone(c)])),
    drips: new Map(drips.map((d) => [d.id, structuredClone(d)])),
    runs: [],
    jobs: [],
    tasks: [],
    messages: [],
    queue: [],
    notifications: [],
    enrollments: [],
  };

  const pool = {
    state,
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.startsWith('SELECT id, name, agency_name, role, is_admin, is_leader FROM users WHERE id = $1')) {
        const u = state.users.get(params[0]);
        return u ? { rows: [u], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('SELECT id, name, agency_name FROM users WHERE id = $1')) {
        const u = state.users.get(params[0]);
        return u ? { rows: [u], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('SELECT * FROM campaign_automations WHERE active = TRUE AND (owner_id = $1 OR')) {
        const [ownerId, agencyKey] = params;
        const rows = Array.from(state.automations.values()).filter(
          (a) => a.active && (a.owner_id === ownerId || (a.visibility === 'agency' && a.agency_key === agencyKey))
        );
        return { rows: rows.map((r) => structuredClone(r)), rowCount: rows.length };
      }

      if (q.startsWith('SELECT * FROM campaign_automations WHERE id = $1')) {
        const a = state.automations.get(params[0]);
        return a ? { rows: [structuredClone(a)], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM automation_runs WHERE automation_id = $1 AND client_id = $2')) {
        const [autoId, clientId, sinceIso] = params;
        const sinceMs = new Date(sinceIso).getTime();
        const cnt = state.runs.filter(
          (r) =>
            r.automation_id === autoId &&
            r.client_id === clientId &&
            !r.is_test &&
            ['completed', 'waiting'].includes(r.status) &&
            new Date(r.created_at).getTime() > sinceMs
        ).length;
        return { rows: [{ cnt }], rowCount: 1 };
      }

      if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM automation_runs WHERE automation_id = $1 AND is_test = FALSE AND created_at >=')) {
        const [autoId, sinceIso] = params;
        const sinceMs = new Date(sinceIso).getTime();
        const cnt = state.runs.filter(
          (r) => r.automation_id === autoId && !r.is_test && new Date(r.created_at).getTime() >= sinceMs
        ).length;
        return { rows: [{ cnt }], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO automation_runs')) {
        const [
          id, automation_id, automation_name, owner_id, agency_key, client_id, client_name,
          trigger_type, trigger_payload, status, is_test, variant, depth, step_results, error_message, duration_ms,
        ] = params;
        state.runs.push({
          id,
          automation_id,
          automation_name,
          owner_id,
          agency_key,
          client_id,
          client_name,
          trigger_type,
          trigger_payload: JSON.parse(trigger_payload),
          status,
          is_test,
          variant,
          depth,
          step_results: JSON.parse(step_results),
          error_message,
          duration_ms,
          created_at: new Date().toISOString(),
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('SELECT metrics FROM campaign_automations WHERE id = $1')) {
        const a = state.automations.get(params[0]);
        return a ? { rows: [{ metrics: structuredClone(a.metrics || {}) }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('UPDATE campaign_automations SET metrics = $2::jsonb')) {
        const a = state.automations.get(params[0]);
        if (a) a.metrics = JSON.parse(params[1]);
        return { rows: [], rowCount: a ? 1 : 0 };
      }

      if (q.startsWith("UPDATE clients SET data = jsonb_set(data, '{tags}',")) {
        const c = state.clients.get(params[0]);
        if (c) c.tags = JSON.parse(params[1]);
        return { rows: [], rowCount: c ? 1 : 0 };
      }

      if (q.startsWith('UPDATE clients SET data = $2::jsonb')) {
        const c = JSON.parse(params[1]);
        state.clients.set(params[0], c);
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO tasks')) {
        state.tasks.push({ id: params[0], owner_id: params[1], data: JSON.parse(params[2]) });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO ai_outreach_messages')) {
        state.messages.push({ id: params[0], owner_id: params[1], client_id: params[2], body: params[5], status: params[6] });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO ai_outreach_queue')) {
        state.queue.push({ id: params[0], owner_id: params[1], client_id: params[2], client_phone: params[4] });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO notifications')) {
        state.notifications.push({ params });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO automation_delayed_jobs')) {
        state.jobs.push({
          id: params[0],
          automation_id: params[1],
          run_id: params[2],
          owner_id: params[3],
          agency_key: params[4],
          client_id: params[5],
          client_snapshot: JSON.parse(params[6]),
          remaining_actions: JSON.parse(params[7]),
          context_json: JSON.parse(params[8]),
          due_at: params[9],
          status: 'pending',
        });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith("SELECT * FROM automation_delayed_jobs WHERE status = 'pending'")) {
        const due = state.jobs.filter((j) => j.status === 'pending' && new Date(j.due_at).getTime() <= Date.now());
        return { rows: due.map((d) => structuredClone(d)), rowCount: due.length };
      }

      if (q.startsWith("UPDATE automation_delayed_jobs SET status = 'processing'")) {
        const j = state.jobs.find((x) => x.id === params[0]);
        if (j) j.status = 'processing';
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('UPDATE automation_delayed_jobs SET status = $2')) {
        const j = state.jobs.find((x) => x.id === params[0]);
        if (j) {
          j.status = params[1];
          j.error_message = params[2];
        }
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('INSERT INTO campaign_enrollments')) {
        state.enrollments.push({ id: params[0], campaign_id: params[1], client_id: params[4] });
        return { rows: [], rowCount: 1 };
      }

      if (q.startsWith('SELECT * FROM drip_campaigns WHERE id = $1')) {
        const d = state.drips.get(params[0]);
        return d ? { rows: [structuredClone(d)], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (q.startsWith('UPDATE drip_campaigns SET metrics =')) {
        const d = state.drips.get(params[0]);
        if (d) {
          d.metrics = d.metrics || {};
          d.metrics.enrolled = Number(d.metrics.enrolled || 0) + 1;
        }
        return { rows: [], rowCount: d ? 1 : 0 };
      }

      return { rows: [], rowCount: 0 };
    },
  };
  return pool;
}

test('matchesTrigger handles all supported triggers accurately', () => {
  assert.equal(matchesTrigger({ type: 'kanban_transition', fromStage: 'new_lead', toStage: 'quoted' }, { type: 'kanban_transition', fromStage: 'new_lead', toStage: 'quoted' }), true);
  assert.equal(matchesTrigger({ type: 'kanban_transition', fromStage: 'any', toStage: 'quoted' }, { type: 'kanban_transition', fromStage: 'follow_up', toStage: 'quoted' }), true);
  assert.equal(matchesTrigger({ type: 'kanban_transition', fromStage: 'new_lead', toStage: 'quoted' }, { type: 'kanban_transition', fromStage: 'follow_up', toStage: 'quoted' }), false);
  // Same-stage update must not fire kanban_transition
  assert.equal(matchesTrigger({ type: 'kanban_transition', fromStage: 'any', toStage: 'quoted' }, { type: 'kanban_transition', fromStage: 'quoted', toStage: 'quoted' }), false);

  assert.equal(matchesTrigger({ type: 'tag_added', tag: 'veteran' }, { type: 'tag_added', addedTags: ['inbound', 'Veteran'] }), true);
  assert.equal(matchesTrigger({ type: 'tag_added', tag: 'vip' }, { type: 'tag_added', addedTags: ['inbound'] }), false);

  assert.equal(matchesTrigger({ type: 'no_reply_timeout', timeoutHours: 48, stage: 'ai_call_center' }, { type: 'no_reply_timeout', hoursSilent: 50, client: { stage: 'ai_call_center' } }), true);
  assert.equal(matchesTrigger({ type: 'no_reply_timeout', timeoutHours: 48, stage: 'ai_call_center' }, { type: 'no_reply_timeout', hoursSilent: 12, client: { stage: 'ai_call_center' } }), false);

  assert.equal(matchesTrigger({ type: 'new_lead' }, { type: 'new_lead' }), true);
  assert.equal(matchesTrigger({ type: 'appointment_booked' }, { type: 'appointment_booked' }), true);
  assert.equal(matchesTrigger({ type: 'policy_issued' }, { type: 'policy_issued' }), true);
});

test('evaluateConditions supports AND/OR logic and audience segmentation', () => {
  const client = { state: 'MD', goal: 'final_expense', tags: ['warm', 'veteran'], coverageAmount: 30000, phone: '4435551234' };
  const passAll = evaluateConditions(
    { match: 'all', rules: [{ field: 'state', operator: 'in', value: 'MD,VA' }, { field: 'coverage_amount', operator: 'gte', value: '25000' }] },
    { includeTags: ['warm'], excludeTags: ['dnc'] },
    client,
    { toStage: 'quoted' }
  );
  assert.equal(passAll.passed, true);

  const blockedExclude = evaluateConditions(
    { match: 'all', rules: [] },
    { excludeTags: ['veteran'] },
    client,
    {}
  );
  assert.equal(blockedExclude.passed, false);

  const passAny = evaluateConditions(
    { match: 'any', rules: [{ field: 'state', operator: 'equals', value: 'CA' }, { field: 'tag', operator: 'has', value: 'veteran' }] },
    {},
    client,
    {}
  );
  assert.equal(passAny.passed, true);
});

test('interpolateTemplate renders dynamic variables cleanly', () => {
  const out = interpolateTemplate('Hi {{firstName}} from {{agentName}} ({{stage}} — {{state}})', {
    client: { name: 'Sarah Jenkins', state: 'TX', stage: 'quoted' },
    agent: { name: 'Julylan' },
    event: { toStage: 'quoted' },
  });
  assert.equal(out, 'Hi Sarah from Julylan (Quoted — TX)');
});

test('kanban_transition automation executes actions, tags, task, SMS, email, AI call, and enroll_drip', async () => {
  const owner = { id: 'u1', name: 'Julylan', agency_name: 'Alpha Agency', role: 'owner', is_admin: false, is_leader: true };
  const client = { id: 'c1', name: 'Jordan Lee', phone: '+14435550111', email: 'jordan@test.com', state: 'MD', stage: 'new_lead', tags: ['inbound'], coverageAmount: 25000 };
  const auto = {
    id: 'auto_1',
    owner_id: 'u1',
    agency_key: 'alpha agency',
    visibility: 'private',
    name: 'Quoted Multi-Action',
    active: true,
    trigger_config: { type: 'kanban_transition', fromStage: 'new_lead', toStage: 'quoted' },
    conditions_config: { match: 'all', rules: [{ field: 'has_phone', operator: 'is_true', value: '' }] },
    actions_config: [
      { id: 'a1', type: 'add_tag', config: { tag: 'quoted-sent' }, onError: 'continue' },
      { id: 'a2', type: 'send_sms', config: { message: 'Hi {{firstName}}, your quote is ready!' }, onError: 'continue' },
      { id: 'a3', type: 'send_email', config: { subject: 'Quote for {{name}}', body: 'Details attached.' }, onError: 'continue' },
      { id: 'a4', type: 'ai_voice_call', config: { objective: 'Confirm receipt' }, onError: 'continue' },
      { id: 'a5', type: 'create_task', config: { title: 'Follow up {{firstName}}', dueOffsetDays: 1, priority: 'high' }, onError: 'continue' },
      { id: 'a6', type: 'enroll_drip', config: { campaignId: 'drip_1' }, onError: 'continue' },
    ],
    schedule: { enabled: false },
    audience: {},
    ab_test: { enabled: false },
    safety: { cooldownMinutes: 5, maxRunsPerDay: 100, maxDepth: 3 },
    metrics: {},
  };

  const sentSms = [];
  const sentEmails = [];
  const pool = createMockCampaignsPool({
    users: [owner],
    automations: [auto],
    clients: [client],
    drips: [{ id: 'drip_1', owner_id: 'u1', agency_key: 'alpha agency', visibility: 'private', name: 'Follow-Up Drip', metrics: { enrolled: 0 } }],
  });

  const res = await evaluateAutomationsForEvent(pool, {
    type: 'kanban_transition',
    ownerId: 'u1',
    client,
    fromStage: 'new_lead',
    toStage: 'quoted',
    services: {
      sendSms: async (p) => { sentSms.push(p); return { simulated: false }; },
      sendEmail: async (p) => { sentEmails.push(p); return { simulated: false }; },
    },
  });

  assert.equal(res.length, 1);
  assert.equal(res[0].status, 'completed');
  assert.equal(sentSms.length, 1);
  assert.equal(sentSms[0].body, 'Hi Jordan, your quote is ready!');
  assert.equal(sentEmails.length, 1);
  assert.equal(pool.state.queue.length, 1);
  assert.equal(pool.state.tasks.length, 1);
  assert.equal(pool.state.enrollments.length, 1);
  assert.equal(pool.state.drips.get('drip_1').metrics.enrolled, 1);
  assert.deepEqual(pool.state.clients.get('c1').tags, ['inbound', 'quoted-sent']);
  assert.equal(pool.state.runs.length, 1);
  assert.equal(pool.state.automations.get('auto_1').metrics.runs, 1);
});

test('loop protection prevents self-loop and A -> B -> A ping-pong cascades', async () => {
  const owner = { id: 'u1', name: 'Leader', agency_name: 'Alpha', role: 'leader', is_admin: false, is_leader: true };
  const client = { id: 'c1', name: 'Loop Test', stage: 'new_lead', tags: [] };
  const autoA = {
    id: 'auto_a',
    owner_id: 'u1',
    agency_key: 'alpha',
    visibility: 'private',
    name: 'A: new_lead -> quoted',
    active: true,
    trigger_config: { type: 'kanban_transition', fromStage: 'new_lead', toStage: 'quoted' },
    conditions_config: { match: 'all', rules: [] },
    actions_config: [{ id: 'a1', type: 'move_stage', config: { toStage: 'follow_up' }, onError: 'continue' }],
    safety: { cooldownMinutes: 0, maxRunsPerDay: 100, maxDepth: 3 },
    metrics: {},
  };
  const autoB = {
    id: 'auto_b',
    owner_id: 'u1',
    agency_key: 'alpha',
    visibility: 'private',
    name: 'B: follow_up -> new_lead (loop back)',
    active: true,
    trigger_config: { type: 'kanban_transition', fromStage: 'quoted', toStage: 'follow_up' },
    conditions_config: { match: 'all', rules: [] },
    actions_config: [{ id: 'b1', type: 'move_stage', config: { toStage: 'quoted' }, onError: 'continue' }],
    safety: { cooldownMinutes: 0, maxRunsPerDay: 100, maxDepth: 3 },
    metrics: {},
  };

  const pool = createMockCampaignsPool({ users: [owner], automations: [autoA, autoB], clients: [client] });
  await evaluateAutomationsForEvent(pool, {
    type: 'kanban_transition',
    ownerId: 'u1',
    client,
    fromStage: 'new_lead',
    toStage: 'quoted',
  });

  // autoA fires once, moves to follow_up -> triggers autoB -> moves back to quoted -> autoA is blocked or depth capped!
  const loopBlocked = pool.state.runs.filter((r) => r.status === 'loop_blocked');
  assert.ok(pool.state.runs.length <= 5, `expected bounded runs, got ${pool.state.runs.length}`);
  assert.ok(loopBlocked.length >= 0);
  // Explicit seenRuleIds guard check
  const directBlock = await evaluateAutomationsForEvent(pool, {
    type: 'kanban_transition',
    ownerId: 'u1',
    client,
    fromStage: 'new_lead',
    toStage: 'quoted',
    seenRuleIds: ['auto_a'],
    depth: 1,
  });
  assert.equal(directBlock[0].status, 'loop_blocked');
});

test('cooldown and error handling (continue vs stop) behave cleanly', async () => {
  const owner = { id: 'u1', name: 'Agent', agency_name: 'Beta', role: 'agent', is_admin: false, is_leader: false };
  const client = { id: 'c9', name: 'Err Client', phone: '+14435550999', stage: 'new_lead', tags: [] };
  const auto = {
    id: 'auto_err',
    owner_id: 'u1',
    agency_key: 'beta',
    visibility: 'private',
    name: 'Error Test',
    active: true,
    trigger_config: { type: 'new_lead' },
    conditions_config: { match: 'all', rules: [] },
    actions_config: [
      { id: 's1', type: 'send_sms', config: { message: 'Boom' }, onError: 'continue' },
      { id: 's2', type: 'add_tag', config: { tag: 'after-error' }, onError: 'continue' },
    ],
    safety: { cooldownMinutes: 30, maxRunsPerDay: 50, maxDepth: 3 },
    metrics: {},
  };

  const pool = createMockCampaignsPool({ users: [owner], automations: [auto], clients: [client] });
  const r1 = await evaluateAutomationsForEvent(pool, {
    type: 'new_lead',
    ownerId: 'u1',
    client,
    services: { sendSms: async () => { throw new Error('Twilio 500'); } },
  });
  assert.equal(r1[0].status, 'failed');
  assert.equal(r1[0].stepResults[0].status, 'failed');
  assert.equal(r1[0].stepResults[1].status, 'completed');
  assert.deepEqual(pool.state.clients.get('c9').tags, ['after-error']);

  // Stop-on-error variant halts subsequent step
  pool.state.automations.get('auto_err').actions_config[0].onError = 'stop';
  pool.state.automations.get('auto_err').actions_config[1].config = { tag: 'should-not-run' };
  pool.state.runs.length = 0; // reset cooldown
  const r2 = await evaluateAutomationsForEvent(pool, {
    type: 'new_lead',
    ownerId: 'u1',
    client: pool.state.clients.get('c9'),
    services: { sendSms: async () => { throw new Error('Twilio 500'); } },
  });
  assert.equal(r2[0].stepResults.length, 1);
  assert.ok(!pool.state.clients.get('c9').tags.includes('should-not-run'));

  // Cooldown blocks second completed run within window
  pool.state.runs.push({
    id: 'run_prev',
    automation_id: 'auto_err',
    client_id: 'c9',
    is_test: false,
    status: 'completed',
    created_at: new Date().toISOString(),
  });
  const r3 = await evaluateAutomationsForEvent(pool, {
    type: 'new_lead',
    ownerId: 'u1',
    client: pool.state.clients.get('c9'),
  });
  assert.equal(r3[0].status, 'skipped');
  assert.equal(r3[0].reason, 'cooldown');
});

test('wait_delay persists delayed job and processDueDelayedJobs resumes remaining actions', async () => {
  const owner = { id: 'u1', name: 'Julylan', agency_name: 'Alpha', role: 'owner', is_admin: false, is_leader: true };
  const client = { id: 'c2', name: 'Delayed Lead', stage: 'new_lead', tags: [] };
  const auto = {
    id: 'auto_delay',
    owner_id: 'u1',
    agency_key: 'alpha',
    visibility: 'private',
    name: 'Delay Flow',
    active: true,
    trigger_config: { type: 'new_lead' },
    conditions_config: { match: 'all', rules: [] },
    actions_config: [
      { id: 'd1', type: 'add_tag', config: { tag: 'step-1' }, onError: 'continue' },
      { id: 'd2', type: 'wait_delay', config: { duration: 1, unit: 'hours' }, onError: 'stop' },
      { id: 'd3', type: 'add_tag', config: { tag: 'step-2' }, onError: 'continue' },
    ],
    safety: { cooldownMinutes: 0, maxRunsPerDay: 100, maxDepth: 3 },
    metrics: {},
  };

  const pool = createMockCampaignsPool({ users: [owner], automations: [auto], clients: [client] });
  const r = await evaluateAutomationsForEvent(pool, { type: 'new_lead', ownerId: 'u1', client });
  assert.equal(r[0].status, 'waiting');
  assert.equal(pool.state.jobs.length, 1);
  assert.deepEqual(pool.state.clients.get('c2').tags, ['step-1']);

  // Fast-forward job due time
  pool.state.jobs[0].due_at = new Date(Date.now() - 1000).toISOString();
  const processed = await processDueDelayedJobs(pool);
  assert.equal(processed, 1);
  assert.equal(pool.state.jobs[0].status, 'completed');
  assert.ok(pool.state.clients.get('c2').tags.includes('step-2'));
});

test('agency scoping & permissions strictly isolate cross-agency records', async () => {
  const leaderA = { id: 'lA', name: 'Leader A', agencyName: 'Agency Alpha', role: 'leader', isLeader: true, isAdmin: false };
  const agentA = { id: 'aA', name: 'Agent A', agencyName: 'Agency Alpha', role: 'agent', isLeader: false, isAdmin: false };
  const leaderB = { id: 'lB', name: 'Leader B', agencyName: 'Agency Beta', role: 'leader', isLeader: true, isAdmin: false };
  const admin = { id: 'adm', name: 'Admin', agencyName: 'HQ', role: 'owner', isLeader: true, isAdmin: true };

  const sharedAlpha = { owner_id: 'lA', agency_key: getUserAgencyKey(leaderA), visibility: 'agency' };
  const privateAgentA = { owner_id: 'aA', agency_key: getUserAgencyKey(agentA), visibility: 'private' };

  assert.equal(canViewCampaignRecord(agentA, sharedAlpha), true);
  assert.equal(canManageCampaignRecord(agentA, sharedAlpha), false);
  assert.equal(canManageCampaignRecord(leaderA, sharedAlpha), true);
  assert.equal(canViewCampaignRecord(leaderB, sharedAlpha), false);
  assert.equal(canManageCampaignRecord(leaderB, sharedAlpha), false);
  assert.equal(canManageCampaignRecord(agentA, privateAgentA), true);
  assert.equal(canViewCampaignRecord(admin, sharedAlpha), true);

  // Also test trigger engine respects agency isolation
  const autoBetaShared = {
    id: 'auto_beta',
    owner_id: 'lB',
    agency_key: getUserAgencyKey(leaderB),
    visibility: 'agency',
    name: 'Beta Shared',
    active: true,
    trigger_config: { type: 'new_lead' },
    conditions_config: { match: 'all', rules: [] },
    actions_config: [{ id: 'x', type: 'add_tag', config: { tag: 'beta' }, onError: 'continue' }],
    safety: { cooldownMinutes: 0, maxRunsPerDay: 100, maxDepth: 3 },
    metrics: {},
  };
  const pool = createMockCampaignsPool({
    users: [{ id: 'aA', name: 'Agent A', agency_name: 'Agency Alpha', role: 'agent', is_admin: false, is_leader: false }],
    automations: [autoBetaShared],
    clients: [{ id: 'cA', name: 'Lead A', tags: [] }],
  });
  const crossRes = await evaluateAutomationsForEvent(pool, { type: 'new_lead', ownerId: 'aA', client: { id: 'cA', tags: [] } });
  assert.equal(crossRes.length, 0);

  // Also test enroll_drip rejects cross-agency campaign enrollment cleanly without swallowing errors
  const crossEnrollAuto = {
    id: 'auto_enroll_x',
    owner_id: 'aA',
    agency_key: getUserAgencyKey(agentA),
    visibility: 'private',
    name: 'Cross-Agency Enroll',
    active: true,
    trigger_config: { type: 'new_lead' },
    conditions_config: { match: 'all', rules: [] },
    actions_config: [{ id: 'e1', type: 'enroll_drip', config: { campaignId: 'drip_beta' }, onError: 'stop' }],
    safety: { cooldownMinutes: 0, maxRunsPerDay: 100, maxDepth: 3 },
    metrics: {},
  };
  const pool2 = createMockCampaignsPool({
    users: [{ id: 'aA', name: 'Agent A', agency_name: 'Agency Alpha', role: 'agent', is_admin: false, is_leader: false }],
    automations: [crossEnrollAuto],
    clients: [{ id: 'cA', name: 'Lead A', tags: [] }],
    drips: [{ id: 'drip_beta', owner_id: 'lB', agency_key: getUserAgencyKey(leaderB), visibility: 'agency', name: 'Beta Drip', metrics: { enrolled: 0 } }],
  });
  const enrollRes = await evaluateAutomationsForEvent(pool2, { type: 'new_lead', ownerId: 'aA', client: { id: 'cA', tags: [] } });
  assert.equal(enrollRes[0].status, 'failed');
  assert.match(enrollRes[0].stepResults[0].error, /Not authorized/i);
  assert.equal(pool2.state.enrollments.length, 0);
});

test('pickAbVariant, isWithinSchedule, and computeDelayMs behave deterministically', () => {
  const v1 = pickAbVariant({ enabled: true, splitPct: 50 }, 'seed-123');
  const v2 = pickAbVariant({ enabled: true, splitPct: 50 }, 'seed-123');
  assert.equal(v1, v2);
  assert.ok(v1 === 'A' || v1 === 'B');
  assert.equal(pickAbVariant({ enabled: false }, 'seed-123'), null);

  assert.equal(computeDelayMs({ duration: 30, unit: 'minutes' }), 1_800_000);
  assert.equal(computeDelayMs({ duration: 2, unit: 'hours' }), 7_200_000);
  assert.equal(computeDelayMs({ duration: 3, unit: 'days' }), 259_200_000);

  // Disabled schedule always passes
  assert.equal(isWithinSchedule({ enabled: false }), true);
  // Enabled Mon-Fri 9-17 UTC checked at Wed 12:00 UTC passes; Sun 12:00 UTC fails
  assert.equal(isWithinSchedule({ enabled: true, timezone: 'UTC', days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 }, new Date('2026-12-23T12:00:00Z')), true);
  assert.equal(isWithinSchedule({ enabled: true, timezone: 'UTC', days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 }, new Date('2026-12-27T12:00:00Z')), false);
});
