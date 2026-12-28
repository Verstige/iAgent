import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLocalCoachChatReply, buildCoachContext } from '../coach.mjs';
import { formatBilling } from '../billing.mjs';

function makeCtx({ enabledSources = ['crm', 'tasks'], clients = [], overdue = [] } = {}) {
  const all = ['email', 'messages', 'crm', 'calendar', 'campaigns', 'tasks', 'performance', 'transcripts'];
  const disabledSources = all.filter((s) => !enabledSources.includes(s));
  return {
    user: { id: 'u1', name: 'Alex Carter', firstName: 'Alex', role: 'agent', agencyName: 'Apex Life', canViewDownline: false },
    permissions: { enabledSources, disabledSources },
    crm: {
      totalClients: clients.length,
      issuedCount: 1,
      issuedAP: 2400,
      writingCount: 1,
      writingAP: 1200,
      closeRatePct: 50,
      staleLeadsCount: 0,
      pendingCases: clients.filter((c) => c.stage === 'pending_uw'),
      clients,
    },
    tasks: {
      openCount: overdue.length,
      overdueCount: overdue.length,
      dueTodayCount: 0,
      topOverdue: overdue,
      topDueToday: [],
    },
    appointments: { upcomingBookingsCount: 1, upcomingBookings: [] },
    campaigns: { activeCampaigns: 1 },
    inbox: { unreadCount: 2 },
    goals: { activeCount: 1, avgProgressPct: 40 },
    focus: { todayMinutes: 25, weekMinutes: 75 },
    downline: null,
  };
}

test('CoachAI chat never leaks internal env vars, API keys, or local-mode copy', () => {
  const forbidden = /OPENAI_API_KEY|API_KEY|rule-based|local mode|100% local|no api|zero external|0 credits|\bLLM\b/i;
  const ctx = makeCtx({ enabledSources: [] });
  for (const q of [
    'help me',
    'what can you do?',
    'give me a daily briefing',
    'summarize my business & AP',
    'what can you access?',
  ]) {
    const res = buildLocalCoachChatReply(q, ctx);
    assert.doesNotMatch(res.reply, forbidden, `Reply for "${q}" leaked internal text: ${res.reply}`);
    assert.doesNotMatch(String(res.title || ''), forbidden);
    assert.doesNotMatch(String(res.badge || ''), forbidden);
  }
});

test('CoachAI respects AI permissions for CRM and tasks', () => {
  const locked = makeCtx({
    enabledSources: [],
    clients: [{ id: 'c1', name: 'Margaret Reed', stage: 'pending_uw', coverageAmount: 15000, monthlyPremium: 85 }],
    overdue: [{ id: 't1', title: 'Call Margaret', dueDate: '2026-12-01' }],
  });

  const pendingDenied = buildLocalCoachChatReply('who is pending underwriting?', locked);
  assert.doesNotMatch(pendingDenied.reply, /Margaret/);
  assert.ok(pendingDenied.actions.some((a) => a.type === 'open_permissions'));

  const tasksDenied = buildLocalCoachChatReply('show my overdue tasks', locked);
  assert.doesNotMatch(tasksDenied.reply, /Call Margaret/);
  assert.ok(tasksDenied.actions.some((a) => a.type === 'open_permissions'));

  const clientDenied = buildLocalCoachChatReply('draft a follow-up text for Margaret', locked);
  assert.equal(clientDenied.script, undefined);
  assert.doesNotMatch(clientDenied.reply, /Margaret Reed/);

  const perms = buildLocalCoachChatReply('what can you access?', locked);
  assert.equal(perms.badge, '0/8 Sources');
});

test('CoachAI supports client lookup, follow-up draft, pending UW, and tasks when permitted', () => {
  const open = makeCtx({
    enabledSources: ['crm', 'tasks'],
    clients: [{ id: 'c1', name: 'Margaret Reed', age: 64, state: 'TX', stage: 'pending_uw', coverageAmount: 15000, carrierId: 'moo', product: 'Living Promise', monthlyPremium: 85 }],
    overdue: [{ id: 't1', title: 'Follow up on bank draft', dueDate: '2026-12-01' }],
  });

  const draft = buildLocalCoachChatReply('draft a follow-up text for Margaret', open);
  assert.match(draft.script, /Margaret/);
  assert.match(draft.script, /\$15,000/);
  assert.ok(draft.actions.some((a) => a.type === 'copy_text'));
  assert.ok(draft.actions.some((a) => a.type === 'open_client' && a.payload.clientId === 'c1'));

  const lookup = buildLocalCoachChatReply('tell me about Margaret', open);
  assert.equal(lookup.title, 'Margaret Reed');
  assert.ok(lookup.bullets.some((b) => /Living Promise/.test(b)));

  const pending = buildLocalCoachChatReply('who is pending underwriting?', open);
  assert.ok(pending.bullets.some((b) => /Margaret Reed/.test(b)));

  const tasks = buildLocalCoachChatReply('what are my overdue tasks?', open);
  assert.ok(tasks.bullets.some((b) => /Follow up on bank draft/.test(b)));
});

test('buildCoachContext exposes permission state and gates reads via scopedPool', async () => {
  const queries = [];
  const pool = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes('FROM ai_permissions')) {
        return { rows: [{ permissions: { crm: 'off', tasks: 'read' } }] };
      }
      if (sql.includes('FROM clients')) {
        return { rows: [{ id: 'c_secret', data: { name: 'Secret Client', stage: 'quoted' } }] };
      }
      if (sql.includes('FROM tasks')) {
        return { rows: [{ id: 't1', data: { title: 'My task', dueDate: '2026-12-01', completed: false } }] };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const ctx = await buildCoachContext(pool, { id: 'u1', name: 'Alex Carter', role: 'agent', agencyName: 'Apex' });
  assert.deepEqual(ctx.permissions.enabledSources, ['tasks']);
  assert.equal(ctx.crm.totalClients, 0);
  assert.equal(ctx.crm.clients.length, 0);
  assert.equal(ctx.tasks.openCount, 1);
  assert.ok(!queries.some((s) => s.includes('FROM clients')));
});

test('formatBilling exposes hasCoachAccess for Growth+ and overrides', () => {
  const base = { status: 'active', stripe_subscription_id: 'sub_1', monthly_credits: 300, credits_used: 0, addon_credits: 0 };
  const user = { role: 'agent', email: 'a@b.com' };
  assert.equal(formatBilling({ ...base, plan_id: 'starter' }, user).hasCoachAccess, false);
  assert.equal(formatBilling({ ...base, plan_id: 'growth' }, user).hasCoachAccess, true);
  assert.equal(formatBilling({ ...base, plan_id: 'pro' }, user).hasCoachAccess, true);
  assert.equal(formatBilling({ ...base, plan_id: 'agency' }, user).hasCoachAccess, true);
  assert.equal(formatBilling({ ...base, status: 'inactive', plan_id: 'starter', tier_override: 'growth' }, user).hasCoachAccess, true);
});
