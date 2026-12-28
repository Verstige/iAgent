import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNextContactStep,
  confirmAndSaveCoachContact,
  extractContactFields,
  handleCoachContactChatTurn,
  isCancelIntent,
  isConfirmIntent,
  isCreateContactIntent,
  isSkipIntent,
  matchDripCampaign,
  matchKanbanColumn,
  undoCoachContact,
  updateSavedCoachContact,
} from '../coachContacts.mjs';

function makeFakePool({ columns = null, dripCampaigns = [], clients = [], enrollments = [], notifications = [], drafts = new Map(), messages = [] } = {}) {
  const state = {
    columns,
    dripCampaigns: [...dripCampaigns],
    clients: new Map(clients.map((c) => [c.id, { ...c }])),
    enrollments: new Map(enrollments.map((e) => [e.id, { ...e }])),
    deliveries: new Map(),
    notifications,
    drafts,
    messages: new Map(messages.map((m) => [m.id, { ...m }])),
    queries: [],
  };

  const pool = {
    state,
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      state.queries.push({ sql: s, params });

      if (s.includes('FROM kanban_column_configs')) {
        const rows = [];
        if (state.columns?.user) {
          rows.push({ scope: 'user', scope_key: params[0], columns_json: state.columns.user, updated_by_name: 'Owner' });
        }
        if (state.columns?.agency) {
          rows.push({ scope: 'agency', scope_key: params[1], columns_json: state.columns.agency, updated_by_name: 'Agency' });
        }
        return { rows, rowCount: rows.length };
      }

      if (s.includes('FROM user_billing')) {
        return { rows: [{ plan_id: 'growth', status: 'active', tier_override: null, tier_override_expires_at: null }], rowCount: 1 };
      }

      if (s.includes('FROM users WHERE id =')) {
        return { rows: [{ id: params[0], agency_name: 'Apex Life' }], rowCount: 1 };
      }

      if (s.includes('FROM drip_campaigns') && s.startsWith('SELECT')) {
        if (s.includes('WHERE id = $1')) {
          const hit = state.dripCampaigns.find((d) => d.id === params[0]);
          return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
        }
        return { rows: [...state.dripCampaigns], rowCount: state.dripCampaigns.length };
      }

      if (s.startsWith('UPDATE drip_campaigns')) {
        const camp = state.dripCampaigns.find((d) => d.id === params[0]);
        if (camp) {
          camp.metrics = { ...(camp.metrics || {}), enrolled: Number(camp.metrics?.enrolled || 0) + 1 };
        }
        return { rows: [], rowCount: camp ? 1 : 0 };
      }

      if (s.startsWith('SELECT step, draft_json, status')) {
        const key = `${params[0]}::${params[1]}`;
        const row = state.drafts.get(key);
        if (!row || row.status !== 'active') return { rows: [], rowCount: 0 };
        return { rows: [{ step: row.step, draft_json: row.draft_json, status: row.status, updated_at: row.updated_at }], rowCount: 1 };
      }

      if (s.startsWith('INSERT INTO coach_contact_drafts')) {
        const key = `${params[0]}::${params[1]}`;
        state.drafts.set(key, {
          owner_id: params[0],
          session_id: params[1],
          step: params[2],
          draft_json: JSON.parse(params[3]),
          status: 'active',
          updated_at: new Date().toISOString(),
        });
        return { rows: [], rowCount: 1 };
      }

      if (s.startsWith('UPDATE coach_contact_drafts')) {
        const key = `${params[0]}::${params[1]}`;
        const row = state.drafts.get(key);
        if (row) row.status = params[2];
        return { rows: [], rowCount: row ? 1 : 0 };
      }

      if (s.startsWith('INSERT INTO clients')) {
        const data = JSON.parse(params[2]);
        state.clients.set(params[0], { id: params[0], owner_id: params[1], data });
        return { rows: [], rowCount: 1 };
      }

      if (s.startsWith('SELECT owner_id, data FROM clients WHERE id = $1')) {
        const row = state.clients.get(params[0]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      if (s.startsWith('UPDATE clients SET data = $3')) {
        const row = state.clients.get(params[0]);
        if (row && row.owner_id === params[1]) {
          row.data = JSON.parse(params[2]);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (s.startsWith('DELETE FROM clients WHERE id = $1')) {
        const row = state.clients.get(params[0]);
        if (row && row.owner_id === params[1]) {
          state.clients.delete(params[0]);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (s.startsWith('INSERT INTO campaign_enrollments')) {
        const id = params[0];
        state.enrollments.set(id, {
          id,
          campaign_id: params[1],
          owner_id: params[2],
          agency_key: params[3],
          client_id: params[4],
          client_name: params[5],
          client_phone: params[6],
          status: params[7],
          source: 'coach_ai',
        });
        return { rows: [], rowCount: 1 };
      }

      if (s.includes('FROM campaign_enrollments WHERE client_id = $1')) {
        const rows = Array.from(state.enrollments.values()).filter(
          (e) => e.client_id === params[0] && e.owner_id === params[1] && ['active', 'paused'].includes(e.status)
        );
        return { rows, rowCount: rows.length };
      }

      if (s.startsWith('UPDATE campaign_enrollments SET status = \'cancelled\'')) {
        if (s.includes('WHERE client_id = $1')) {
          const cancelled = [];
          for (const e of state.enrollments.values()) {
            if (e.client_id === params[0] && e.owner_id === params[1] && ['active', 'paused'].includes(e.status)) {
              e.status = 'cancelled';
              cancelled.push({ id: e.id });
            }
          }
          return { rows: cancelled, rowCount: cancelled.length };
        }
        const e = state.enrollments.get(params[0]);
        if (e && e.owner_id === params[1]) {
          e.status = 'cancelled';
          return { rows: [{ id: e.id }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (s.startsWith('UPDATE drip_deliveries SET status = \'cancelled\'')) {
        return { rows: [], rowCount: 0 };
      }

      if (s.startsWith('INSERT INTO notifications')) {
        state.notifications.push({ id: params[0], userId: params[1], category: params[2], eventType: params[3], title: params[4], body: params[5] });
        return { rows: [{ id: params[0] }], rowCount: 1 };
      }

      if (s.includes('FROM notification_preferences') || s.includes('FROM push_subscriptions')) {
        return { rows: [], rowCount: 0 };
      }

      if (s.includes('FROM coach_messages WHERE id = $1')) {
        const m = state.messages.get(params[0]);
        if (m && m.owner_id === params[1]) return { rows: [m], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }

      if (s.startsWith('UPDATE coach_messages SET meta = $3')) {
        const m = state.messages.get(params[0]);
        if (m && m.owner_id === params[1]) {
          m.meta = JSON.parse(params[2]);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      return { rows: [], rowCount: 0 };
    },
  };
  return pool;
}

const USER = { id: 'u_growth', name: 'Julylan Johnson', role: 'agent', agencyName: 'Apex Life', email: 'test@apex.com' };
const OTHER_USER = { id: 'u_other', name: 'Other Agent', role: 'agent', agencyName: 'Other Agency', email: 'other@agency.com' };

const CUSTOM_COLUMNS = [
  { id: 'new_lead', label: 'New Lead', color: '#475569', bg: 'rgba(71,85,105,0.10)' },
  { id: 'vip_warm', label: 'VIP Warm', color: '#9333ea', bg: 'rgba(147,51,234,0.12)' },
  { id: 'quoted', label: 'Quoted', color: '#475a7d', bg: 'rgba(71,90,125,0.10)' },
  { id: 'issued', label: 'Issued / In Force', color: '#1f7a4d', bg: 'rgba(31,122,77,0.10)' },
];

const SAVED_DRIPS = [
  {
    id: 'drip_fe_7',
    owner_id: 'u_growth',
    agency_key: 'apex life',
    visibility: 'private',
    name: 'FE 7-Day Follow-Up',
    description: 'Warm final expense check-in sequence',
    active: true,
    delivery_enabled: false,
    trigger_stage: 'quoted',
    steps: [{ day: 0, channel: 'sms' }, { day: 2, channel: 'sms' }, { day: 5, channel: 'email' }],
  },
  {
    id: 'drip_agency_mp',
    owner_id: 'u_leader',
    agency_key: 'apex life',
    visibility: 'agency',
    name: 'Mortgage Protection Welcome',
    description: 'Shared agency sequence',
    active: true,
    delivery_enabled: false,
    trigger_stage: 'new_lead',
    steps: [{ day: 0, channel: 'email' }],
  },
  {
    id: 'drip_secret_other',
    owner_id: 'u_other',
    agency_key: 'other agency',
    visibility: 'private',
    name: 'Other Agency Secret Drip',
    active: true,
    steps: [{ day: 0, channel: 'sms' }],
  },
];

test('intent detectors distinguish create-contact requests from general questions', () => {
  assert.equal(isCreateContactIntent('Add a new CRM contact'), true);
  assert.equal(isCreateContactIntent('Create contact Maria Lopez 555-234-5678 TX'), true);
  assert.equal(isCreateContactIntent('Add Maria Lopez, 512-555-0199, Austin, TX, age 62'), true);
  assert.equal(isCreateContactIntent('New lead: Bob Miller in FL'), true);
  assert.equal(isCreateContactIntent('Put John Smith into my CRM'), true);
  assert.equal(isCreateContactIntent('How do I add a contact in CRM?'), false);
  assert.equal(isCreateContactIntent('Tell me about Margaret'), false);
  assert.equal(isConfirmIntent('Confirm & Save'), true);
  assert.equal(isConfirmIntent('yes'), true);
  assert.equal(isCancelIntent('cancel'), true);
  assert.equal(isSkipIntent('No, skip drip campaign'), true);
  assert.equal(isSkipIntent('none'), true);
});

test('extractContactFields parses natural language contact details accurately', () => {
  const fields = extractContactFields(
    'Add Maria Lopez, (512) 555-0199, maria@example.com, Austin, TX, age 62, non-smoker, final expense, $15k coverage, $85/mo budget, Facebook lead #spanish notes: prefers evening calls',
    { columns: CUSTOM_COLUMNS, dripCampaigns: SAVED_DRIPS }
  );
  assert.equal(fields.name, 'Maria Lopez');
  assert.equal(fields.phone, '(512) 555-0199');
  assert.equal(fields.email, 'maria@example.com');
  assert.equal(fields.city, 'Austin');
  assert.equal(fields.state, 'TX');
  assert.equal(fields.age, 62);
  assert.equal(fields.tobacco, 'non_smoker');
  assert.equal(fields.goal, 'final_expense');
  assert.equal(fields.coverageAmount, 15000);
  assert.equal(fields.monthlyBudget, 85);
  assert.equal(fields.source, 'Facebook');
  assert.deepEqual(fields.tags, ['spanish']);
  assert.equal(fields.notes, 'prefers evening calls');
  assert.equal(fields.timezone, 'America/Chicago');
});

test('extractContactFields avoids false state matches on common English words', () => {
  const fields = extractContactFields('Add a contact in my crm or send to me please', {
    columns: CUSTOM_COLUMNS,
    dripCampaigns: SAVED_DRIPS,
  });
  assert.equal(fields.state, undefined);
});

test('matchKanbanColumn and matchDripCampaign match custom columns and saved drip campaigns', () => {
  assert.equal(matchKanbanColumn('VIP Warm', CUSTOM_COLUMNS)?.id, 'vip_warm');
  assert.equal(matchKanbanColumn('2', CUSTOM_COLUMNS)?.id, 'vip_warm');
  assert.equal(matchKanbanColumn('put in quoted column', CUSTOM_COLUMNS)?.id, 'quoted');
  assert.equal(matchDripCampaign('FE 7-Day Follow-Up', SAVED_DRIPS)?.id, 'drip_fe_7');
  assert.equal(matchDripCampaign('mortgage protection welcome', SAVED_DRIPS)?.id, 'drip_agency_mp');
  assert.equal(matchDripCampaign('7 day follow up', SAVED_DRIPS)?.id, 'drip_fe_7');
});

test('full conversational flow asks column, asks drip campaign or skip, shows confirm card, and never saves early', async () => {
  const pool = makeFakePool({
    columns: { user: CUSTOM_COLUMNS },
    dripCampaigns: SAVED_DRIPS,
  });

  // Turn 1: start with no details
  const t1 = await handleCoachContactChatTurn(pool, USER, { message: 'Add a new CRM contact', sessionId: 's1' });
  assert.equal(t1.contactFlow.step, 'collect_name');
  assert.equal(pool.state.clients.size, 0);

  // Turn 2: give name + phone + state + goal + budget
  const t2 = await handleCoachContactChatTurn(pool, USER, {
    message: 'Maria Lopez, 512-555-0199, Austin, TX, age 62, final expense $15k $85/mo',
    sessionId: 's1',
  });
  assert.equal(t2.contactFlow.step, 'choose_stage');
  assert.ok(t2.contactFlow.options.some((o) => o.id === 'vip_warm' && o.label === 'VIP Warm'));
  assert.equal(pool.state.clients.size, 0);

  // Turn 3: select custom Kanban column via picker
  const t3 = await handleCoachContactChatTurn(pool, USER, {
    sessionId: 's1',
    contactAction: { type: 'select_stage', stage: 'vip_warm' },
  });
  assert.equal(t3.contactFlow.step, 'choose_drip');
  // Shows own + agency shared drip campaigns, NEVER another agency's private campaign
  assert.ok(t3.contactFlow.options.some((o) => o.id === 'drip_fe_7'));
  assert.ok(t3.contactFlow.options.some((o) => o.id === 'drip_agency_mp'));
  assert.ok(!t3.contactFlow.options.some((o) => o.id === 'drip_secret_other'));
  assert.ok(t3.contactFlow.options.some((o) => o.kind === 'skip_drip'));
  assert.equal(pool.state.clients.size, 0);

  // Turn 4: select saved drip campaign
  const t4 = await handleCoachContactChatTurn(pool, USER, {
    sessionId: 's1',
    contactAction: { type: 'select_drip', dripCampaignId: 'drip_fe_7' },
  });
  assert.equal(t4.contactCard.status, 'pending_confirm');
  assert.equal(t4.contactCard.draft.name, 'Maria Lopez');
  assert.equal(t4.contactCard.draft.stage, 'vip_warm');
  assert.equal(t4.contactCard.stageMeta.label, 'VIP Warm');
  assert.equal(t4.contactCard.draft.dripCampaignId, 'drip_fe_7');
  assert.equal(t4.contactCard.draft.dripCampaignName, 'FE 7-Day Follow-Up');
  // STILL NOT SAVED before confirmation!
  assert.equal(pool.state.clients.size, 0);
});

test('no saved drip campaigns gracefully skips drip step straight to confirm card', () => {
  const next = buildNextContactStep({
    draft: { name: 'Tom Reed', phone: '(555) 111-2222', stage: 'quoted', dripDecision: 'pending' },
    columns: CUSTOM_COLUMNS,
    dripCampaigns: [],
  });
  assert.equal(next.step, 'confirm');
  assert.equal(next.contactCard.status, 'pending_confirm');
  assert.equal(next.contactCard.draft.dripDecision, 'skip');
  assert.match(next.reply, /don’t have any saved drip campaigns/i);
});

test('confirm saves client, enrolls in drip, emits notifications, edit updates, and undo removes & cancels drip', async () => {
  const pool = makeFakePool({
    columns: { user: CUSTOM_COLUMNS },
    dripCampaigns: SAVED_DRIPS,
    messages: [{ id: 'msg_1', owner_id: USER.id, meta: { title: 'Review & Confirm Contact' } }],
  });

  // Confirm & Save
  const saved = await confirmAndSaveCoachContact(pool, USER, {
    draftInput: {
      name: 'Maria Lopez',
      phone: '512-555-0199',
      email: 'maria@example.com',
      city: 'Austin',
      state: 'TX',
      age: 62,
      goal: 'final_expense',
      coverageAmount: 15000,
      monthlyBudget: 85,
      stage: 'vip_warm',
      dripDecision: 'enroll',
      dripCampaignId: 'drip_fe_7',
      consentToContact: true,
      timezone: 'America/Chicago',
      source: 'Facebook',
    },
    sessionId: 's1',
    messageId: 'msg_1',
  });

  assert.equal(saved.ok, true);
  assert.equal(pool.state.clients.size, 1);
  assert.equal(saved.client.stage, 'vip_warm');
  assert.equal(saved.client.consentToContact, true);
  assert.equal(saved.enrollment.campaignId, 'drip_fe_7');
  assert.equal(saved.enrollmentStatus, 'enrolled_setup_required'); // delivery_enabled=false on fixture
  assert.ok(saved.notifications.some((n) => n.type === 'crm.client_created'));
  assert.ok(saved.notifications.some((n) => n.type === 'workflows.drip_enrolled'));
  assert.equal(pool.state.messages.get('msg_1').meta.contactCard.status, 'saved');

  // Edit saved contact: move to Quoted and switch off drip campaign
  const edited = await updateSavedCoachContact(
    pool,
    USER,
    saved.client.id,
    { stage: 'quoted', monthlyBudget: 95, dripCampaignId: null, dripDecision: 'skip' },
    'msg_1'
  );
  assert.equal(edited.ok, true);
  assert.equal(edited.client.stage, 'quoted');
  assert.equal(edited.client.monthlyBudget, 95);
  assert.equal(edited.enrollment, null);
  assert.equal(pool.state.enrollments.get(saved.enrollment.id).status, 'cancelled');

  // Cross-owner security: another agent CANNOT edit or undo
  const blockedEdit = await updateSavedCoachContact(pool, OTHER_USER, saved.client.id, { name: 'Hacked' });
  assert.equal(blockedEdit.ok, false);
  assert.equal(blockedEdit.status, 403);
  const blockedUndo = await undoCoachContact(pool, OTHER_USER, saved.client.id);
  assert.equal(blockedUndo.ok, false);
  assert.equal(blockedUndo.status, 403);

  // Cross-agency drip block: cannot enroll into other agency private drip campaign
  const blockedDrip = await confirmAndSaveCoachContact(pool, USER, {
    draftInput: { name: 'Bad Ref', stage: 'new_lead', dripDecision: 'enroll', dripCampaignId: 'drip_secret_other' },
  });
  assert.equal(blockedDrip.ok, false);
  assert.equal(blockedDrip.status, 404);

  // Re-enroll before undo to verify undo cancels active drip enrollments too
  await updateSavedCoachContact(pool, USER, saved.client.id, { dripDecision: 'enroll', dripCampaignId: 'drip_agency_mp' }, 'msg_1');
  const undone = await undoCoachContact(pool, USER, saved.client.id, 'msg_1');
  assert.equal(undone.ok, true);
  assert.equal(undone.cancelledEnrollments, 1);
  assert.equal(pool.state.clients.size, 0);
  assert.equal(pool.state.messages.get('msg_1').meta.contactCard.status, 'undone');
});

test('skipping drip campaign creates contact with no enrollment and emits crm.client_created only', async () => {
  const pool = makeFakePool({ columns: { user: CUSTOM_COLUMNS }, dripCampaigns: SAVED_DRIPS });
  const saved = await confirmAndSaveCoachContact(pool, USER, {
    draftInput: {
      name: 'David Kim',
      phone: '214-555-0102',
      stage: 'new_lead',
      dripDecision: 'skip',
      dripCampaignId: null,
    },
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.enrollment, null);
  assert.equal(saved.enrollmentStatus, 'skipped');
  assert.equal(saved.notifications.length, 1);
  assert.equal(saved.notifications[0].type, 'crm.client_created');
  assert.equal(pool.state.enrollments.size, 0);
});
