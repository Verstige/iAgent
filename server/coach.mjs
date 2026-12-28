import { scopedPool, permissions, audit } from './aiPermissions.mjs';
import crypto from 'node:crypto';
import {
  checkAndReserveCoachCredits,
  getCoachRates,
  getCoachUsageSummary,
  initCoachCreditSchema,
  isCoachAdmin,
  recordCoachCreditEvent,
  updateCoachCaps,
  updateCoachRate,
} from './coachCredits.mjs';
import { hasDownlineAccess, isSameAgency } from './downline.mjs';
import {
  confirmAndSaveCoachContact,
  getActiveContactDraft,
  handleCoachContactChatTurn,
  initCoachContactsSchema,
  loadUserDripCampaigns,
  undoCoachContact,
  updateSavedCoachContact,
} from './coachContacts.mjs';
import { resolveKanbanColumns } from './kanbanColumns.mjs';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
const GOAL_CATEGORIES = new Set(['business', 'calls', 'pipeline', 'learning', 'personal']);
const FOCUS_MODES = new Set(['stopwatch', '25m', '45m', '60m']);
const PIPELINE_STAGES = [
  'new_lead',
  'ai_call_center',
  'quoted',
  'app_submitted',
  'pending_uw',
  'issued',
  'follow_up',
];

function todayKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function safeDateKey(raw) {
  if (!raw) return '';
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? '' : todayKey(raw);
  const s = String(raw).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function getMonthlyPremium(client) {
  const n = Number(client?.policy?.monthlyPremium || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function isIssuedClient(client) {
  const st = String(client?.policy?.status || '').toLowerCase();
  if (st === 'lapsed' || st === 'declined') return false;
  if (st === 'issued') return true;
  if (st && ['quoting', 'submitted', 'pending_uw', 'approved'].includes(st)) return false;
  return String(client?.stage || '').toLowerCase() === 'issued';
}

function isWritingClient(client) {
  if (isIssuedClient(client)) return false;
  const st = String(client?.policy?.status || '').toLowerCase();
  if (st === 'lapsed' || st === 'declined') return false;
  const stage = String(client?.stage || '').toLowerCase();
  return (
    stage === 'app_submitted' ||
    stage === 'pending_uw' ||
    st === 'submitted' ||
    st === 'pending_uw' ||
    st === 'approved'
  );
}

/**
 * Cycle-safe, agency-scoped recursive downline lookup.
 * Never returns users from another agency and never exposes compensation levels.
 */
export async function resolveCoachScope(pool, user) {
  const ownId = user?.id;
  if (!pool || !ownId) {
    return { canViewDownline: false, ownId, downlineIds: [], scopeUserIds: ownId ? [ownId] : [], memberNames: new Map() };
  }
  const canViewDownline = hasDownlineAccess(user);
  if (!canViewDownline) {
    return {
      canViewDownline: false,
      ownId,
      downlineIds: [],
      scopeUserIds: [ownId],
      memberNames: new Map([[ownId, user.name || 'You']]),
    };
  }

  const uq = await pool.query(
    `SELECT id, name, upline_id, agency_name, active, role FROM users`
  );
  const viewerAgency = user.agencyName || '';
  const sameAgencyRows = uq.rows.filter((r) => r.id === ownId || isSameAgency(r.agency_name, viewerAgency));
  const childrenByUpline = new Map();
  const memberNames = new Map();
  for (const r of sameAgencyRows) {
    memberNames.set(r.id, r.name || 'Agent');
    if (!r.upline_id) continue;
    const list = childrenByUpline.get(r.upline_id) || [];
    list.push(r.id);
    childrenByUpline.set(r.upline_id, list);
  }

  const visited = new Set([ownId]);
  const queue = [ownId];
  const downlineIds = [];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const childId of childrenByUpline.get(cur) || []) {
      if (visited.has(childId)) continue;
      visited.add(childId);
      downlineIds.push(childId);
      queue.push(childId);
    }
  }

  return {
    canViewDownline,
    ownId,
    downlineIds,
    scopeUserIds: [ownId, ...downlineIds],
    memberNames,
  };
}

async function safeQuery(pool, text, params = []) {
  if (!pool) return { rows: [], rowCount: 0 };
  try {
    return await pool.query(text, params);
  } catch {
    return { rows: [], rowCount: 0 };
  }
}

/**
 * Aggregates a comprehensive, strictly permission-scoped snapshot across every domain:
 * CRM/pipeline, appointments, tasks, campaigns/drips, inbox/outreach, performance, and goals/focus.
 *
 * Security guarantee:
 * - Own account data uses owner_id = req.user.id.
 * - Downline data is ONLY included for leaders/owners within the SAME agency, and strictly
 *   aggregates non-PHI, non-PII, non-compensation metrics.
 */
export async function buildCoachContext(pool, user, { now = new Date() } = {}) {
  const consent = await permissions(pool, user.id).catch(() => ({ permissions: {} }));
  const permMap = consent?.permissions || {};
  const enabledSources = Object.keys(permMap).filter((k) => permMap[k] === 'read');
  const allSources = ['email', 'messages', 'crm', 'calendar', 'campaigns', 'tasks', 'performance', 'transcripts'];
  const disabledSources = allSources.filter((k) => permMap[k] !== 'read');
  pool = scopedPool(pool, user.id);
  const scope = await resolveCoachScope(pool, user);
  const today = todayKey(now);
  const weekAgoIso = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const monthStart = `${today.slice(0, 7)}-01`;

  const [
    ownClientsQ,
    ownTasksQ,
    ownBookingsQ,
    calConnQ,
    campaignsQ,
    automationsQ,
    enrollmentsQ,
    runsQ,
    mailStateQ,
    outreachMsgQ,
    outreachCallsQ,
    goalsQ,
    focusQ,
    reflectionQ,
    downlineClientsQ,
    downlineTasksQ,
  ] = await Promise.all([
    safeQuery(pool, `SELECT id, data, updated_at FROM clients WHERE owner_id = $1`, [scope.ownId]),
    safeQuery(pool, `SELECT id, data, updated_at FROM tasks WHERE owner_id = $1`, [scope.ownId]),
    safeQuery(pool, `SELECT id, client_name, booking_date, booking_time, status FROM public_bookings WHERE agent_id = $1 ORDER BY booking_date ASC LIMIT 40`, [scope.ownId]),
    safeQuery(pool, `SELECT 1 FROM calendar_connections WHERE user_id = $1 LIMIT 1`, [scope.ownId]),
    safeQuery(pool, `SELECT id, name, active, status FROM drip_campaigns WHERE owner_id = $1`, [scope.ownId]),
    safeQuery(pool, `SELECT id, name, enabled, status FROM campaign_automations WHERE owner_id = $1`, [scope.ownId]),
    safeQuery(pool, `SELECT status, COUNT(*)::int AS cnt FROM campaign_enrollments WHERE owner_id = $1 GROUP BY status`, [scope.ownId]),
    safeQuery(pool, `SELECT status, COUNT(*)::int AS cnt FROM automation_runs WHERE owner_id = $1 AND created_at >= $2::timestamptz GROUP BY status`, [scope.ownId, weekAgoIso]),
    safeQuery(pool, `SELECT folder, is_read, starred, COUNT(*)::int AS cnt FROM mail_thread_state WHERE user_id = $1 GROUP BY folder, is_read, starred`, [scope.ownId]),
    safeQuery(pool, `SELECT direction, COUNT(*)::int AS cnt FROM ai_outreach_messages WHERE owner_id = $1 AND created_at >= $2::timestamptz GROUP BY direction`, [scope.ownId, weekAgoIso]),
    safeQuery(pool, `SELECT status, sentiment, duration_sec FROM ai_outreach_calls WHERE owner_id = $1 AND created_at >= $2::timestamptz`, [scope.ownId, weekAgoIso]),
    safeQuery(pool, `SELECT * FROM coach_goals WHERE owner_id = $1 ORDER BY (status = 'completed') ASC, updated_at DESC LIMIT 40`, [scope.ownId]),
    safeQuery(pool, `SELECT id, label, mode, duration_ms, goal_id, started_at, ended_at FROM coach_focus_sessions WHERE owner_id = $1 AND started_at >= $2::timestamptz ORDER BY started_at DESC LIMIT 100`, [scope.ownId, weekAgoIso]),
    safeQuery(pool, `SELECT north_star, win, reflection_date FROM coach_reflections WHERE owner_id = $1 ORDER BY reflection_date DESC LIMIT 1`, [scope.ownId]),
    scope.downlineIds.length > 0
      ? safeQuery(pool, `SELECT owner_id, data FROM clients WHERE owner_id = ANY($1::text[])`, [scope.downlineIds])
      : Promise.resolve({ rows: [] }),
    scope.downlineIds.length > 0
      ? safeQuery(pool, `SELECT owner_id, data FROM tasks WHERE owner_id = ANY($1::text[])`, [scope.downlineIds])
      : Promise.resolve({ rows: [] }),
  ]);

  // 1. Own CRM & Pipeline
  const stageCounts = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0]));
  const carrierTotals = new Map();
  let issuedCount = 0;
  let issuedAP = 0;
  let issuedThisMonthAP = 0;
  let writingCount = 0;
  let writingAP = 0;
  let staleLeadsCount = 0;
  const staleLeads = [];
  const pendingCases = [];
  const clientDirectory = [];
  const sevenDaysAgoMs = now.getTime() - 7 * 86400_000;

  for (const row of ownClientsQ.rows) {
    const c = row.data && typeof row.data === 'object' ? row.data : {};
    const stage = PIPELINE_STAGES.includes(c.stage) ? c.stage : 'new_lead';
    stageCounts[stage] += 1;
    const ap = Math.round(getMonthlyPremium(c) * 12);

    if (clientDirectory.length < 40 && c.name) {
      clientDirectory.push({
        id: String(c.id || row.id),
        name: String(c.name).slice(0, 80),
        age: c.age || null,
        state: String(c.state || '').slice(0, 24),
        city: String(c.city || '').slice(0, 40),
        stage,
        coverageAmount: Number(c.coverageAmount || 0) || 0,
        carrierId: String(c.policy?.carrierId || c.recommendedCarrierId || ''),
        product: String(c.policy?.productName || c.recommendedProduct || '').slice(0, 60),
        monthlyPremium: getMonthlyPremium(c),
        policyStatus: String(c.policy?.status || ''),
        notes: String(c.notes || '').slice(0, 140),
        updatedAt: safeDateKey(c.updatedAt || row.updated_at),
      });
    }
    if (stage === 'pending_uw' || stage === 'app_submitted') {
      pendingCases.push({
        id: String(c.id || row.id),
        name: String(c.name || 'Client'),
        stage,
        carrierId: String(c.policy?.carrierId || c.recommendedCarrierId || ''),
        product: String(c.policy?.productName || c.recommendedProduct || '').slice(0, 60),
        ap,
      });
    }

    if (isIssuedClient(c)) {
      issuedCount += 1;
      issuedAP += ap;
      const issuedDate = safeDateKey(c.policy?.issuedPaidDate || c.policy?.effectiveDate || c.policy?.submittedDate || row.updated_at);
      if (issuedDate >= monthStart) issuedThisMonthAP += ap;
    } else if (isWritingClient(c)) {
      writingCount += 1;
      writingAP += ap;
    }

    if (ap > 0) {
      const cid = String(c.policy?.carrierId || c.recommendedCarrierId || 'other');
      carrierTotals.set(cid, (carrierTotals.get(cid) || 0) + ap);
    }

    const updatedMs = new Date(c.updatedAt || row.updated_at || 0).getTime();
    if (
      (stage === 'new_lead' || stage === 'quoted' || stage === 'follow_up') &&
      Number.isFinite(updatedMs) &&
      updatedMs > 0 &&
      updatedMs < sevenDaysAgoMs
    ) {
      staleLeadsCount += 1;
      if (staleLeads.length < 5) {
        staleLeads.push({
          id: String(c.id || row.id),
          name: String(c.name || 'Prospect'),
          stage,
          daysStale: Math.max(7, Math.floor((now.getTime() - updatedMs) / 86400_000)),
        });
      }
    }
  }

  const totalClients = ownClientsQ.rows.length;
  const writtenOrIssued = issuedCount + writingCount;
  const closeRatePct = totalClients > 0 ? Math.round((writtenOrIssued / totalClients) * 100) : 0;

  // 2. Tasks & Call Schedule
  const openTasks = [];
  const overdueTasks = [];
  const dueTodayTasks = [];
  const callTasksUpcoming = [];
  for (const row of ownTasksQ.rows) {
    const t = row.data && typeof row.data === 'object' ? row.data : {};
    if (t.completed) continue;
    const due = safeDateKey(t.dueDate);
    const item = {
      id: String(t.id || row.id),
      title: String(t.title || 'Task'),
      dueDate: due,
      dueTime: String(t.dueTime || ''),
      priority: t.priority || 'medium',
      category: t.category || 'general',
      clientId: t.clientId || null,
    };
    openTasks.push(item);
    if (due && due < today) overdueTasks.push(item);
    else if (due === today) dueTodayTasks.push(item);
    if (item.category === 'call' && (!due || due >= today)) callTasksUpcoming.push(item);
  }

  // 3. Appointments
  const upcomingBookings = ownBookingsQ.rows
    .filter((b) => String(b.status || '').toLowerCase() !== 'cancelled' && safeDateKey(b.booking_date) >= today)
    .map((b) => ({
      id: b.id,
      clientName: b.client_name || 'Client',
      date: safeDateKey(b.booking_date),
      time: b.booking_time || '',
      status: b.status || 'confirmed',
    }));

  // 4. Campaigns & Automations
  const activeCampaigns = campaignsQ.rows.filter(
    (c) => Boolean(c.active) || String(c.status || '').toLowerCase() === 'active'
  ).length;
  const activeAutomations = automationsQ.rows.filter(
    (a) => Boolean(a.enabled) || String(a.status || '').toLowerCase() === 'active'
  ).length;
  const activeEnrollments = enrollmentsQ.rows
    .filter((r) => String(r.status || '').toLowerCase() === 'active')
    .reduce((s, r) => s + (Number(r.cnt) || 0), 0);
  const runsLast7d = runsQ.rows.reduce((s, r) => s + (Number(r.cnt) || 0), 0);

  // 5. Inbox & Outreach
  let unreadInbox = 0;
  let starredInbox = 0;
  for (const r of mailStateQ.rows) {
    if (r.folder === 'inbox' && !r.is_read) unreadInbox += Number(r.cnt) || 0;
    if (r.starred) starredInbox += Number(r.cnt) || 0;
  }
  const inboundSms7d = outreachMsgQ.rows
    .filter((r) => r.direction === 'inbound')
    .reduce((s, r) => s + (Number(r.cnt) || 0), 0);
  const outboundSms7d = outreachMsgQ.rows
    .filter((r) => r.direction === 'outbound')
    .reduce((s, r) => s + (Number(r.cnt) || 0), 0);
  const aiCalls7d = outreachCallsQ.rows.length;
  const aiPositiveCalls7d = outreachCallsQ.rows.filter(
    (c) => String(c.sentiment || '').toLowerCase() === 'positive'
  ).length;
  const aiCallMinutes7d = Math.round(
    outreachCallsQ.rows.reduce((s, c) => s + (Number(c.duration_sec) || 0), 0) / 60
  );

  // 6. Goals & Focus Sessions
  const goals = goalsQ.rows.map(rowToGoal);
  const activeGoals = goals.filter((g) => g.status !== 'completed');
  const completedGoals = goals.filter((g) => g.status === 'completed');
  const avgGoalProgressPct = goals.length
    ? Math.round(
        (goals.reduce((s, g) => s + Math.min(1, g.current / Math.max(0.01, g.target)), 0) /
          goals.length) *
          100
      )
    : 0;
  const focusTodayMs = focusQ.rows
    .filter((s) => safeDateKey(s.started_at) === today)
    .reduce((sum, s) => sum + (Number(s.duration_ms) || 0), 0);
  const focusWeekMs = focusQ.rows.reduce((sum, s) => sum + (Number(s.duration_ms) || 0), 0);

  // 7. Downline Summary (STRICTLY non-PHI, non-PII, non-compensation!)
  let downlineSummary = null;
  if (scope.canViewDownline && scope.downlineIds.length > 0) {
    let dlIssuedAP = 0;
    let dlWritingAP = 0;
    let dlIssuedCount = 0;
    let dlClients = downlineClientsQ.rows.length;
    const perMember = new Map();
    for (const id of scope.downlineIds) {
      perMember.set(id, { id, name: scope.memberNames.get(id) || 'Agent', clients: 0, issuedAP: 0, writingAP: 0, overdueTasks: 0 });
    }
    for (const row of downlineClientsQ.rows) {
      const c = row.data && typeof row.data === 'object' ? row.data : {};
      const ap = Math.round(getMonthlyPremium(c) * 12);
      const m = perMember.get(row.owner_id);
      if (m) m.clients += 1;
      if (isIssuedClient(c)) {
        dlIssuedCount += 1;
        dlIssuedAP += ap;
        if (m) m.issuedAP += ap;
      } else if (isWritingClient(c)) {
        dlWritingAP += ap;
        if (m) m.writingAP += ap;
      }
    }
    let dlOverdueTasks = 0;
    for (const row of downlineTasksQ.rows) {
      const t = row.data && typeof row.data === 'object' ? row.data : {};
      if (t.completed) continue;
      const due = safeDateKey(t.dueDate);
      if (due && due < today) {
        dlOverdueTasks += 1;
        const m = perMember.get(row.owner_id);
        if (m) m.overdueTasks += 1;
      }
    }
    const topMembers = Array.from(perMember.values())
      .sort((a, b) => (b.issuedAP + b.writingAP) - (a.issuedAP + a.writingAP))
      .slice(0, 5);
    downlineSummary = {
      teamSize: scope.downlineIds.length,
      totalClients: dlClients,
      issuedCount: dlIssuedCount,
      issuedAP: dlIssuedAP,
      writingAP: dlWritingAP,
      overdueTasks: dlOverdueTasks,
      topMembers,
    };
  }

  return {
    generatedAt: now.toISOString(),
    today,
    user: {
      id: user.id,
      name: String(user.name || 'Agent'),
      firstName: String(user.name || 'Agent').split(' ')[0],
      role: user.role || 'agent',
      agencyName: user.agencyName || 'Independent Agency',
      canViewDownline: scope.canViewDownline,
    },
    permissions: {
      enabledSources,
      disabledSources,
    },
    crm: {
      totalClients,
      stageCounts,
      issuedCount,
      issuedAP,
      issuedThisMonthAP,
      writingCount,
      writingAP,
      closeRatePct,
      staleLeadsCount,
      staleLeads,
      pendingCases: pendingCases.slice(0, 12),
      clients: clientDirectory,
      carrierMix: Array.from(carrierTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([carrierId, ap]) => ({ carrierId, ap })),
    },
    tasks: {
      openCount: openTasks.length,
      overdueCount: overdueTasks.length,
      dueTodayCount: dueTodayTasks.length,
      upcomingCallsCount: callTasksUpcoming.length,
      topOverdue: overdueTasks.slice(0, 4),
      topDueToday: dueTodayTasks.slice(0, 4),
    },
    appointments: {
      upcomingBookingsCount: upcomingBookings.length,
      upcomingBookings: upcomingBookings.slice(0, 5),
      googleCalendarConnected: calConnQ.rowCount > 0,
    },
    campaigns: {
      totalCampaigns: campaignsQ.rows.length,
      activeCampaigns,
      totalAutomations: automationsQ.rows.length,
      activeAutomations,
      activeEnrollments,
      runsLast7d,
    },
    inbox: {
      unreadCount: unreadInbox,
      starredCount: starredInbox,
      inboundSms7d,
      outboundSms7d,
      aiCalls7d,
      aiPositiveCalls7d,
      aiCallMinutes7d,
    },
    goals: {
      activeCount: activeGoals.length,
      completedCount: completedGoals.length,
      avgProgressPct: avgGoalProgressPct,
      items: activeGoals.slice(0, 6),
    },
    focus: {
      todayMinutes: Math.round(focusTodayMs / 60000),
      weekMinutes: Math.round(focusWeekMs / 60000),
      sessions7d: focusQ.rows.length,
    },
    reflection: reflectionQ.rows[0]
      ? {
          date: safeDateKey(reflectionQ.rows[0].reflection_date),
          northStar: reflectionQ.rows[0].north_star || '',
          win: reflectionQ.rows[0].win || '',
        }
      : null,
    downline: downlineSummary,
  };
}

export function buildLocalCoachSnapshot(ctx) {
  const first = ctx.user?.firstName || 'Agent';
  const crm = ctx.crm || {};
  const tasks = ctx.tasks || {};
  const appts = ctx.appointments || {};
  const camp = ctx.campaigns || {};
  const inbox = ctx.inbox || {};
  const goals = ctx.goals || {};
  const focus = ctx.focus || {};
  const dl = ctx.downline;

  // Transparent momentum score (0-100) based strictly on observed workspace activity
  let score = 50;
  if (crm.writingAP > 0) score += 10;
  if (crm.issuedAP > 0) score += 12;
  if (tasks.overdueCount === 0) score += 10;
  else score -= Math.min(20, tasks.overdueCount * 4);
  if (appts.upcomingBookingsCount > 0 || tasks.upcomingCallsCount > 0) score += 8;
  if (focus.todayMinutes >= 25) score += 8;
  if (goals.activeCount > 0) score += 5;
  if (crm.staleLeadsCount > 3) score -= 6;
  const momentumScore = Math.max(15, Math.min(98, score));

  const priorityActions = [];
  if (tasks.overdueCount > 0) {
    priorityActions.push({
      id: 'act_overdue',
      title: `Clear ${tasks.overdueCount} overdue reminder${tasks.overdueCount === 1 ? '' : 's'}`,
      detail: tasks.topOverdue?.[0]?.title
        ? `Start with "${tasks.topOverdue[0].title}" to protect follow-up speed.`
        : 'Work overdue call and underwriting follow-ups before new prospecting.',
      actionType: 'navigate',
      tab: 'tasks',
      cta: 'Open Tasks',
      priority: 'high',
    });
  }
  if (crm.staleLeadsCount > 0) {
    const firstStale = crm.staleLeads?.[0];
    priorityActions.push({
      id: 'act_stale',
      title: `Re-engage ${crm.staleLeadsCount} quiet lead${crm.staleLeadsCount === 1 ? '' : 's'} (7d+)`,
      detail: firstStale
        ? `${firstStale.name} has been in ${firstStale.stage.replace('_', ' ')} for ${firstStale.daysStale}d.`
        : 'Schedule a short check-in call block to revive warm quotes.',
      actionType: 'schedule_call',
      clientId: firstStale?.id || undefined,
      clientName: firstStale?.name || undefined,
      cta: firstStale ? `Call ${firstStale.name.split(' ')[0]}` : 'Schedule Call',
      priority: 'high',
    });
  }
  if (inbox.unreadCount > 0 || inbox.inboundSms7d > 0) {
    priorityActions.push({
      id: 'act_inbox',
      title: `Respond to ${inbox.unreadCount || inbox.inboundSms7d} unread conversation${(inbox.unreadCount || inbox.inboundSms7d) === 1 ? '' : 's'}`,
      detail: 'Speed-to-reply drives appointment show rate across email and SMS.',
      actionType: 'navigate',
      tab: 'inbox',
      cta: 'Open Inbox',
      priority: 'medium',
    });
  }
  if (appts.upcomingBookingsCount === 0 && tasks.upcomingCallsCount === 0) {
    priorityActions.push({
      id: 'act_book',
      title: 'Lock in your next call block',
      detail: 'No upcoming booked appointments detected — run a 25m focus sprint on outreach.',
      actionType: 'start_focus',
      minutes: 25,
      cta: 'Start 25m Sprint',
      priority: 'medium',
    });
  }
  if (goals.activeCount === 0) {
    priorityActions.push({
      id: 'act_goal',
      title: 'Set a weekly AP or dial goal',
      detail: 'Agents with visible weekly targets convert faster and stay consistent.',
      actionType: 'create_goal',
      cta: 'Set Goal',
      priority: 'low',
    });
  }
  if (dl && dl.overdueTasks > 0) {
    priorityActions.push({
      id: 'act_downline',
      title: `Coach ${dl.teamSize} downline agent${dl.teamSize === 1 ? '' : 's'} (${dl.overdueTasks} overdue)`,
      detail: `Team holds $${dl.issuedAP.toLocaleString('en-US')} issued AP and $${dl.writingAP.toLocaleString('en-US')} pending writing.`,
      actionType: 'navigate',
      tab: 'downline',
      cta: 'Open Downline',
      priority: 'medium',
    });
  }

  const suggestedGoals = [];
  if (goals.activeCount < 3) {
    suggestedGoals.push({
      title: 'Weekly Outbound Calls',
      category: 'calls',
      target: 25,
      current: Math.min(25, (inbox.aiCalls7d || 0) + (tasks.upcomingCallsCount || 0)),
      unit: 'calls',
    });
    suggestedGoals.push({
      title: 'Monthly Issued AP',
      category: 'business',
      target: Math.max(5000, Math.ceil(((crm.issuedThisMonthAP || 0) + 3000) / 1000) * 1000),
      current: crm.issuedThisMonthAP || 0,
      unit: 'USD',
    });
    suggestedGoals.push({
      title: 'Daily Focus Minutes',
      category: 'personal',
      target: 60,
      current: focus.todayMinutes || 0,
      unit: 'min',
    });
  }

  const headline =
    tasks.overdueCount > 0
      ? `${first}, clear ${tasks.overdueCount} overdue item${tasks.overdueCount === 1 ? '' : 's'} first, then work ${crm.staleLeadsCount || crm.writingCount} high-leverage case${(crm.staleLeadsCount || crm.writingCount) === 1 ? '' : 's'}.`
      : crm.writingAP > 0
      ? `${first}, $${crm.writingAP.toLocaleString('en-US')} AP is pending — stay sharp on underwriting and keep your dial block moving.`
      : `${first}, clean slate today — lock a 25-minute outreach sprint and book 2 discovery calls.`;

  const summaryParts = [
    `Pipeline tracks ${crm.totalClients} client${crm.totalClients === 1 ? '' : 's'} ($${crm.issuedAP.toLocaleString('en-US')} issued AP · $${crm.writingAP.toLocaleString('en-US')} writing AP · ${crm.closeRatePct}% write rate).`,
    `${tasks.dueTodayCount} task${tasks.dueTodayCount === 1 ? '' : 's'} due today, ${tasks.overdueCount} overdue, and ${appts.upcomingBookingsCount} upcoming booking${appts.upcomingBookingsCount === 1 ? '' : 's'}.`,
    `${camp.activeCampaigns} active drip${camp.activeCampaigns === 1 ? '' : 's'}, ${camp.activeAutomations} automation${camp.activeAutomations === 1 ? '' : 's'}, ${inbox.unreadCount} unread inbox thread${inbox.unreadCount === 1 ? '' : 's'}.`,
    dl ? `Scoped downline (${dl.teamSize}): $${dl.issuedAP.toLocaleString('en-US')} issued AP across ${dl.totalClients} client${dl.totalClients === 1 ? '' : 's'}.` : null,
  ].filter(Boolean);

  const motivations = [
    'Momentum compounds from one focused call block — win the next 25 minutes.',
    'Every clear follow-up protects a family and builds predictable cash flow.',
    'Consistency beats intensity: close the overdue loop, then dial forward.',
    'Top producers treat their calendar like a pipeline asset. Keep your next slot filled.',
  ];
  const daySeed = Number(String(ctx.today || '').replace(/\D/g, '')) || 1;
  const motivation = motivations[daySeed % motivations.length];

  return {
    engine: 'local',
    headline,
    summary: summaryParts.join(' '),
    motivation,
    momentumScore,
    priorityActions: priorityActions.slice(0, 4),
    suggestedGoals,
    generatedAt: ctx.generatedAt,
  };
}

export function buildLocalLiveCallSuggestion({ transcript = '', objection = '', clientSummary = null }) {
  const text = `${objection} ${transcript}`.toLowerCase();
  const clientName = clientSummary?.name ? String(clientSummary.name).split(' ')[0] : 'there';

  if (/(think about it|sleep on it|talk to my|spouse|wife|husband|son|daughter|family)/.test(text)) {
    return {
      engine: 'local',
      category: 'Objection · Think / Spouse',
      headline: 'Isolate the real question before hanging up',
      sayNext: `"That makes complete sense, ${clientName} — smart decisions deserve clarity. When folks tell me they want to think it over, it's usually either the monthly comfort zone or making sure the coverage truly fits their family. Which one should we double-check right now?"`,
      nextQuestion: 'Offer to loop the spouse in for a 5-minute recap call at a specific time today or tomorrow.',
      complianceCue: 'Never pressure or create artificial urgency; confirm the exact follow-up time.',
    };
  }
  if (/(expensive|too much|can't afford|budget|fixed income|price|money|cost)/.test(text)) {
    return {
      engine: 'local',
      category: 'Objection · Budget',
      headline: 'Anchor to comfort zone, not face amount',
      sayNext: `"I hear you 100%, ${clientName}. We never want coverage that squeezes your month. If we dial the face amount down so it fits comfortably inside what you'd barely notice, having something locked in beats leaving the family exposed — what monthly number feels easy?"`,
      nextQuestion: 'Show 3 options (lowest, middle, target) and verify bank draft day aligns with Social Security / pay schedule.',
      complianceCue: 'Quote only verified carrier illustrations — never guarantee final rate before underwriting.',
    };
  }
  if (/(already have|got coverage|covered|work policy|sgli|group|term)/.test(text)) {
    return {
      engine: 'local',
      category: 'Objection · Existing Coverage',
      headline: 'Compliment it, then spot the gap',
      sayNext: `"That's great that you planned ahead! Most families I speak with either want to check if their policy expires or falls short of today's burial/mortgage costs. When was the last time someone reviewed your beneficiary and whether the rate stays locked for life?"`,
      nextQuestion: 'Ask whether it is permanent vs term/group, monthly premium, and approximate remaining term.',
      complianceCue: 'Never advise cancelling an existing policy before new coverage is issued and paid.',
    };
  }
  if (/(health|med|medication|eliquis|chf|oxygen|dialysis|cancer|copd|diabetes|heart|a-fib|afib|insulin)/.test(text)) {
    return {
      engine: 'local',
      category: 'Underwriting Pivot',
      headline: 'Check GI triggers & Pivot Ladder',
      sayNext: `"Thank you for being upfront about that — it actually saves you time. Because we're independent and work with multiple A-rated carriers, we match your exact health profile to the carrier that treats it most fairly instead of guessing."`,
      nextQuestion: 'Confirm exact medication name, dosage, diagnosis date, and any hospitalization in the last 24 months.',
      complianceCue: 'Verify condition & Rx rules inside Walkthrough / Rx Lookup before quoting level vs graded vs GI.',
    };
  }
  if (/(not interested|remove me|stop calling|don't call|busy|bad time)/.test(text)) {
    return {
      engine: 'local',
      category: 'Soft Exit / Callback',
      headline: 'Respect immediately & protect compliance',
      sayNext: /(remove|stop calling|don't call)/.test(text)
        ? `"Understood, ${clientName} — I'll mark your preference right now so we respect your time. Have a great day."`
        : `"No problem at all, ${clientName} — I caught you at a busy moment. Would tomorrow morning or late afternoon work better for a quick 5-minute check-in?"`,
      nextQuestion: 'If DNC/opt-out requested, tag the client and suppress outbound campaigns immediately.',
      complianceCue: 'Honor all opt-out requests immediately and document in CRM.',
    };
  }

  return {
    engine: 'local',
    category: 'Discovery & Flow',
    headline: 'Ask one warm, open question and listen',
    sayNext: `"I appreciate you taking a minute, ${clientName}. Just so I point you to the smartest option and don't waste your time — is your main goal covering final expenses, protecting the home, or leaving something behind for family?"`,
    nextQuestion: 'Pause after asking. Confirm age, tobacco status, monthly comfort range, and health snapshot next.',
    complianceCue: 'Never ask for SSN, bank routing, or card details until the client is ready to submit the e-app.',
  };
}

export function buildLocalCoachChatReply(question, ctx) {
  const q = String(question || '').trim();
  const ql = q.toLowerCase();
  const first = ctx.user?.firstName || 'Agent';
  const crm = ctx.crm || {};
  const tasks = ctx.tasks || {};
  const appts = ctx.appointments || {};
  const focus = ctx.focus || {};
  const goals = ctx.goals || {};
  const dl = ctx.downline;
  const enabledSources = ctx.permissions?.enabledSources || [];
  const disabledSources = ctx.permissions?.disabledSources || [];
  const crmEnabled = enabledSources.includes('crm');
  const tasksEnabled = enabledSources.includes('tasks');
  const clients = Array.isArray(crm.clients) ? crm.clients : [];

  const actions = [];
  if (/(schedule|book|call)\b/.test(ql) && !/(what|who|how|when|upcoming)/.test(ql)) {
    actions.push({
      type: 'schedule_call',
      label: 'Schedule follow-up call',
      payload: { title: `Follow-up call: ${q.slice(0, 48)}`, priority: 'high' },
    });
  }
  if (/(goal|target|quota)/.test(ql)) {
    actions.push({
      type: 'create_goal',
      label: 'Create weekly dial goal',
      payload: { title: 'Weekly Outbound Calls', category: 'calls', target: 25, unit: 'calls' },
    });
  }
  if (/(add|create|make)\s+(a\s+)?(task|todo|reminder)/.test(ql)) {
    actions.push({
      type: 'create_task',
      label: 'Add task to queue',
      payload: { title: q.replace(/^(add|create|make)\s+(a\s+)?(task|todo|reminder)\s*(to|for|:)?\s*/i, '').slice(0, 80) || 'Coach action item', priority: 'medium' },
    });
  }

  // Permission / access inquiry
  if (/(permission|access|what can you read|what data|privacy|connected source)/.test(ql)) {
    return {
      engine: 'coach',
      title: 'CoachAI Access & Permissions',
      badge: `${enabledSources.length}/8 Sources`,
      reply: `I only read account data you explicitly enable in **Settings → AI Permissions**.\n• **Enabled (${enabledSources.length})**: ${enabledSources.length ? enabledSources.join(', ') : 'None yet'}\n• **Off (${disabledSources.length})**: ${disabledSources.length ? disabledSources.join(', ') : 'All enabled'}\n\nYou can turn any source on or off anytime — changes take effect immediately.`,
      actions: [{ type: 'open_permissions', label: 'Manage AI Permissions', payload: {} }],
      followUps: ['Summarize my business & AP', 'Show my overdue tasks', 'Give me a daily briefing'],
    };
  }

  // Named client lookup or follow-up draft (strictly permission-scoped via crm.clients)
  const matchedClient = crmEnabled
    ? clients.find((c) => {
        const full = String(c.name || '').toLowerCase();
        const firstName = full.split(' ')[0];
        return full && (ql.includes(full) || (firstName.length >= 3 && new RegExp(`\\b${firstName}\\b`).test(ql)));
      })
    : null;

  if (matchedClient && /(text|sms|message|draft|follow.?up|script|email)/.test(ql)) {
    const clientFirst = String(matchedClient.name || 'there').split(' ')[0];
    const prod = matchedClient.product || 'your coverage option';
    const coverageStr = matchedClient.coverageAmount ? `$${Number(matchedClient.coverageAmount).toLocaleString('en-US')}` : 'your requested coverage';
    const script = `Hi ${clientFirst}, it's ${first} checking in about ${prod} for ${coverageStr}. Do you have 5 minutes today or tomorrow morning to review the details and answer any questions?`;
    return {
      engine: 'coach',
      title: `Follow-up Draft for ${matchedClient.name}`,
      badge: 'Client Draft',
      reply: `Here's a ready-to-send message tailored to **${matchedClient.name}** (${String(matchedClient.stage || '').replace('_', ' ')}). Keep the ask low-friction and lock a specific 5-minute window.`,
      script,
      actions: [
        { type: 'copy_text', label: 'Copy Message', payload: { text: script } },
        { type: 'open_client', label: `Open ${clientFirst} in CRM`, payload: { clientId: matchedClient.id } },
      ],
      followUps: [`Tell me about ${clientFirst}`, 'Coach me on the next call', 'Show my overdue tasks'],
    };
  }

  if (matchedClient) {
    const ap = Math.round((Number(matchedClient.monthlyPremium) || 0) * 12);
    const bullets = [
      `**Stage**: ${String(matchedClient.stage || '').replace('_', ' ')}${matchedClient.coverageAmount ? ` · Target: $${Number(matchedClient.coverageAmount).toLocaleString('en-US')}` : ''}`,
      matchedClient.product || matchedClient.carrierId ? `**Carrier / Product**: ${matchedClient.carrierId || 'Unassigned'}${matchedClient.product ? ` (${matchedClient.product})` : ''}` : '',
      matchedClient.monthlyPremium ? `**Policy**: $${matchedClient.monthlyPremium}/mo ($${ap.toLocaleString('en-US')} AP)` : 'No quoted monthly premium recorded yet.',
      matchedClient.notes ? `**Notes**: ${matchedClient.notes}` : '',
    ].filter(Boolean);
    return {
      engine: 'coach',
      title: matchedClient.name,
      badge: String(matchedClient.stage || 'client').replace('_', ' ').toUpperCase(),
      reply: `${matchedClient.age ? `${matchedClient.age} yrs · ` : ''}${matchedClient.city ? `${matchedClient.city}, ` : ''}${matchedClient.state || 'Profile on file'}. Here's the latest snapshot and coaching angle:`,
      bullets,
      actions: [
        { type: 'open_client', label: 'Open in CRM', payload: { clientId: matchedClient.id } },
        { type: 'copy_text', label: 'Draft Follow-Up', payload: { text: `Hi ${String(matchedClient.name).split(' ')[0]}, it's ${first} checking in about your coverage option. Is today a good time for a quick 5-minute chat?` } },
      ],
      followUps: [`Draft a follow-up text for ${String(matchedClient.name).split(' ')[0]}`, 'Who is pending underwriting?'],
    };
  }

  // Pending underwriting / submitted cases
  if (/(pending|underwriting|submitted|in uw|waiting approval)/.test(ql)) {
    if (!crmEnabled) {
      return {
        engine: 'coach',
        title: 'CRM access is turned off',
        badge: 'Permissions',
        reply: 'Enable **CRM** read access in Settings → AI Permissions so I can inspect your submitted and pending underwriting cases.',
        actions: [{ type: 'open_permissions', label: 'Enable CRM Access', payload: {} }],
      };
    }
    const pending = Array.isArray(crm.pendingCases) ? crm.pendingCases : [];
    return {
      engine: 'coach',
      title: `Submitted & Pending Underwriting (${pending.length})`,
      badge: 'Pipeline',
      reply: pending.length
        ? `Keep these **${pending.length} pending case${pending.length === 1 ? '' : 's'}** warm so placement stays strong:`
        : 'You have no submitted or pending underwriting cases right now — great window to book new discovery calls.',
      bullets: pending.map((c) => `**${c.name}** — ${c.product || c.carrierId || 'Policy'} · $${Number(c.ap || 0).toLocaleString('en-US')} AP · *${String(c.stage).replace('_', ' ')}*`),
      actions: pending[0]
        ? [
            { type: 'open_client', label: `Open ${String(pending[0].name).split(' ')[0]}`, payload: { clientId: pending[0].id } },
            { type: 'navigate', label: 'View CRM Pipeline', payload: { tab: 'crm' } },
          ]
        : [{ type: 'navigate', label: 'Open CRM', payload: { tab: 'crm' } }],
      followUps: ['What are my overdue tasks?', 'Give me a daily briefing'],
    };
  }

  // Tasks & overdue reminders
  if (/(task|tasks|overdue|reminder|reminders|due today|schedule|to-do|todo)/.test(ql)) {
    if (!tasksEnabled) {
      return {
        engine: 'coach',
        title: 'Tasks access is turned off',
        badge: 'Permissions',
        reply: 'Enable **Tasks** read access in Settings → AI Permissions so I can surface your overdue items, reminders, and focus blocks.',
        actions: [{ type: 'open_permissions', label: 'Enable Tasks Access', payload: {} }],
      };
    }
    const overdue = tasks.topOverdue || [];
    const dueToday = tasks.topDueToday || [];
    return {
      engine: 'coach',
      title: `Task Queue (${tasks.overdueCount || 0} overdue · ${tasks.dueTodayCount || 0} today)`,
      badge: tasks.overdueCount > 0 ? 'Action Needed' : 'On Track',
      reply: tasks.overdueCount + tasks.dueTodayCount > 0
        ? 'Knock out overdue follow-ups first to protect speed-to-lead, then clear today’s block:'
        : 'You are completely caught up on overdue and today’s reminders! Great time to dial new prospects.',
      bullets: [
        ...overdue.map((t) => `**Overdue (${t.dueDate})**: ${t.title}`),
        ...dueToday.map((t) => `**Today ${t.dueTime || ''}**: ${t.title}`),
      ],
      actions: [
        { type: 'navigate', label: 'Open Tasks Hub', payload: { tab: 'tasks' } },
        { type: 'start_focus', label: 'Start 25m Sprint', payload: { minutes: 25, label: 'Clear task queue' } },
      ],
      followUps: ['Summarize my business & AP', 'Who is pending underwriting?'],
    };
  }

  // Downline / team coaching (strictly non-PII/non-PHI/non-comp)
  if (/(downline|team|agency|leader)/.test(ql)) {
    if (!dl) {
      return {
        engine: 'coach',
        title: 'Your Account Scope',
        badge: 'Personal Scope',
        reply: `Your coach scope covers your own account (${crm.totalClients} clients, $${(crm.issuedAP || 0).toLocaleString('en-US')} issued AP). Team insights appear automatically for leader and owner accounts within the same agency.`,
        actions: [{ type: 'navigate', label: 'Open CRM', payload: { tab: 'crm' } }],
        followUps: ['Summarize my business & AP', 'Give me a daily briefing'],
      };
    }
    return {
      engine: 'coach',
      title: `Team Coaching Snapshot (${dl.teamSize} agents)`,
      badge: 'Leadership',
      reply: `Across your **${dl.teamSize} same-agency downline agent${dl.teamSize === 1 ? '' : 's'}**, you have **$${dl.issuedAP.toLocaleString('en-US')} issued AP**, **$${dl.writingAP.toLocaleString('en-US')} writing AP**, and **${dl.overdueTasks} overdue tasks**.\n\nFocus coaching on unblocking stale leads and clearing overdue tasks.`,
      actions: [{ type: 'navigate', label: 'Open Downline', payload: { tab: 'downline' } }],
      followUps: ['Summarize my business & AP', 'Coach me through a slump'],
    };
  }

  // Motivation / focus / coaching pep talk
  if (/(motivat|burnout|slump|focus|tired|stuck|pep|briefing|daily|coach me|game plan|next move)/.test(ql)) {
    const topPriority = tasks.overdueCount > 0
      ? `clearing **${tasks.overdueCount} overdue task${tasks.overdueCount === 1 ? '' : 's'}**`
      : crm.staleLeadsCount > 0
      ? `re-engaging **${crm.staleLeadsCount} quiet lead${crm.staleLeadsCount === 1 ? '' : 's'}**`
      : 'running a focused **25-minute outbound dial sprint**';
    return {
      engine: 'coach',
      title: `${first}'s Coaching Game Plan`,
      badge: 'CoachAI',
      reply: `${first}, you don't need to solve the whole month at once — win the next **25 minutes**.\n\nStart by ${topPriority}. Today you have **${focus.todayMinutes || 0} focus min** logged, **${tasks.dueTodayCount || 0} due today**, and **$${(crm.writingAP || 0).toLocaleString('en-US')} AP** already in motion.`,
      actions: [
        { type: 'start_focus', label: 'Start 25m Focus Sprint', payload: { minutes: 25, label: 'Coach Power Block' } },
        { type: 'navigate', label: 'Open Tasks', payload: { tab: 'tasks' } },
      ],
      followUps: ['Summarize my business & AP', 'Who is pending underwriting?', 'Client says I need to think about it'],
    };
  }

  // Business / AP / pipeline summary
  if (/(summary|snapshot|business|pipeline|ap|numbers|stats|how am i|account|profile)/.test(ql)) {
    const disabledNote = disabledSources.length
      ? `\n\n*${disabledSources.length} source${disabledSources.length === 1 ? '' : 's'} currently off (${disabledSources.slice(0, 4).join(', ')}${disabledSources.length > 4 ? '…' : ''}).*`
      : '';
    return {
      engine: 'coach',
      title: `Account Snapshot — ${ctx.user?.name || first}`,
      badge: `${enabledSources.length}/8 Sources`,
      reply: `Here's your live scoped snapshot, **${first}** (${ctx.user?.agencyName || 'Workspace'}):${disabledNote}`,
      bullets: [
        crmEnabled
          ? `**CRM & Pipeline**: ${crm.totalClients} clients · $${(crm.issuedAP || 0).toLocaleString('en-US')} issued AP · $${(crm.writingAP || 0).toLocaleString('en-US')} writing AP (${crm.closeRatePct}% write rate)`
          : '**CRM**: Turn on CRM access in AI Permissions to include pipeline totals.',
        tasksEnabled
          ? `**Queue & Focus**: ${tasks.overdueCount} overdue · ${tasks.dueTodayCount} due today · ${focus.todayMinutes}m focus today · ${goals.activeCount} active goals`
          : '**Tasks & Goals**: Turn on Tasks access in AI Permissions to include reminders & focus stats.',
        `**Appointments & Reach**: ${appts.upcomingBookingsCount} upcoming bookings · ${ctx.campaigns.activeCampaigns} active drips · ${ctx.inbox.unreadCount} unread inbox`,
      ],
      actions: [
        { type: 'navigate', label: 'Open CRM', payload: { tab: 'crm' } },
        { type: 'navigate', label: 'Open Tasks', payload: { tab: 'tasks' } },
        ...(disabledSources.length ? [{ type: 'open_permissions', label: 'Manage AI Permissions', payload: {} }] : []),
      ],
      followUps: ['Who is pending underwriting?', 'Give me a daily briefing', 'What are my overdue tasks?'],
    };
  }

  return {
    engine: 'coach',
    title: 'CoachAI is ready',
    badge: 'Growth Coach',
    reply: enabledSources.length === 0
      ? `I'm your **CoachAI** assistant! Right now all account data sources are turned off for privacy. Turn on the sources you want in **Settings → AI Permissions**, or ask me any insurance, objection, script, medication, or coaching question right now.`
      : `I'm tracking **${enabledSources.length} enabled source${enabledSources.length === 1 ? '' : 's'}** (${crm.totalClients} clients, ${tasks.openCount} open tasks, ${goals.activeCount} active goals, ${focus.weekMinutes}m focus this week).\n\nYour highest-leverage next move is **${tasks.overdueCount > 0 ? `clearing ${tasks.overdueCount} overdue task(s)` : crm.staleLeadsCount > 0 ? `re-engaging ${crm.staleLeadsCount} quiet lead(s)` : 'running a 25m outbound dial sprint'}**.`,
    actions:
      actions.length > 0
        ? actions
        : enabledSources.length === 0
        ? [{ type: 'open_permissions', label: 'Manage AI Permissions', payload: {} }]
        : [
            { type: 'start_focus', label: 'Start 25m Sprint', payload: { minutes: 25 } },
            { type: 'navigate', label: 'Open Tasks', payload: { tab: 'tasks' } },
          ],
    followUps: ['Give me a daily briefing', 'Summarize my business & AP', 'What can you access?', 'Client says I need to think about it'],
  };
}

async function callOpenAIJson({ system, userPrompt, maxTokens = 700 }) {
  const apiKey = String(process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) return null;
  const model = process.env.COACH_OPENAI_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      throw new Error(`OpenAI HTTP ${r.status}: ${txt.slice(0, 180)}`);
    }
    const data = await r.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;
    return JSON.parse(content);
  } finally {
    clearTimeout(timer);
  }
}

export async function generateCoachSnapshot(pool, user, { forceLive = true } = {}) {
  const ctx = await buildCoachContext(pool, user);
  const canUseOpenAI = forceLive && Boolean(String(process.env.OPENAI_API_KEY || '').trim());

  let creditDecision = { allowed: false, credits: 0 };
  if (canUseOpenAI) {
    creditDecision = await checkAndReserveCoachCredits(pool, user, {
      actionKey: 'coach_snapshot',
      useLiveAi: true,
    });
  }

  let snapshot = null;
  if (canUseOpenAI && creditDecision.allowed) {
    try {
      const ai = await callOpenAIJson({
        system: [
          'You are iAgent Enterprise Coach — a crisp, motivating, high-performing life insurance sales director and business coach.',
          'Use ONLY the supplied scoped JSON metrics. Never invent names, numbers, rates, or client health details.',
          'Respond strictly as JSON with keys: headline (string, <=140 chars), summary (string, 2-3 tight sentences), motivation (string, 1 crisp sentence), momentumScore (integer 15..98), priorityActions (array of up to 4 objects: {id, title, detail, actionType: "navigate"|"schedule_call"|"start_focus"|"create_goal", tab?: "crm"|"tasks"|"inbox"|"calendar"|"campaigns"|"downline", minutes?: number, cta: string, priority: "high"|"medium"|"low"}), suggestedGoals (array of up to 3 objects: {title, category: "business"|"calls"|"pipeline"|"learning"|"personal", target: number, current: number, unit: string}).',
        ].join(' '),
        userPrompt: JSON.stringify(ctx),
        maxTokens: 750,
      });
      if (ai && typeof ai.headline === 'string' && typeof ai.summary === 'string') {
        snapshot = {
          engine: 'openai',
          headline: ai.headline.slice(0, 180),
          summary: ai.summary.slice(0, 600),
          motivation: String(ai.motivation || '').slice(0, 220),
          momentumScore: Math.max(15, Math.min(98, Math.round(Number(ai.momentumScore) || 70))),
          priorityActions: Array.isArray(ai.priorityActions) ? ai.priorityActions.slice(0, 4) : [],
          suggestedGoals: Array.isArray(ai.suggestedGoals) ? ai.suggestedGoals.slice(0, 3) : [],
          generatedAt: new Date().toISOString(),
        };
        await recordCoachCreditEvent(pool, user, {
          actionKey: 'coach_snapshot',
          engine: 'openai',
          credits: creditDecision.credits,
          meta: { scopedClients: ctx.crm.totalClients, downlineCount: ctx.downline?.teamSize || 0 },
        });
      }
    } catch (err) {
      console.error('[coach/snapshot] OpenAI fallback:', err.message);
    }
  }

  if (!snapshot) {
    snapshot = buildLocalCoachSnapshot(ctx);
    if (!creditDecision.allowed && creditDecision.error) {
      snapshot.capNotice = creditDecision.error;
    }
  }

  if (pool && user?.id) {
    try {
      await pool.query(
        `
        INSERT INTO coach_snapshots (id, owner_id, scope_mode, snapshot_json, engine, credits_charged)
        VALUES ($1, $2, $3, $4::jsonb, $5, $6)
        `,
        [
          makeId('csnap'),
          user.id,
          ctx.user.canViewDownline ? 'owner_plus_downline' : 'self',
          JSON.stringify(snapshot),
          snapshot.engine,
          snapshot.engine === 'openai' ? creditDecision.credits : 0,
        ]
      );
    } catch {
      // non-fatal
    }
  }

  return { snapshot, context: ctx };
}

function rowToGoal(row) {
  return {
    id: row.id,
    title: row.title,
    category: GOAL_CATEGORIES.has(row.category) ? row.category : 'business',
    target: Number(row.target) || 1,
    current: Number(row.current) || 0,
    unit: row.unit || '',
    deadline: row.deadline ? safeDateKey(row.deadline) : '',
    notes: row.notes || '',
    milestones: Array.isArray(row.milestones) ? row.milestones : [],
    status: row.status || (Number(row.current) >= Number(row.target) ? 'completed' : 'active'),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : '',
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : '',
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
  };
}

export async function initCoachSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS coach_goals (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'business',
      target NUMERIC(14, 2) NOT NULL DEFAULT 100,
      current NUMERIC(14, 2) NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT '',
      deadline DATE,
      notes TEXT NOT NULL DEFAULT '',
      milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_coach_goals_owner ON coach_goals(owner_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS coach_focus_sessions (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT 'Focused work',
      mode TEXT NOT NULL DEFAULT '25m',
      target_ms INTEGER,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      goal_id TEXT,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_coach_focus_owner_time ON coach_focus_sessions(owner_id, started_at DESC);

    CREATE TABLE IF NOT EXISTS coach_reflections (
      owner_id TEXT NOT NULL,
      reflection_date DATE NOT NULL,
      north_star TEXT NOT NULL DEFAULT '',
      win TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (owner_id, reflection_date)
    );

    CREATE TABLE IF NOT EXISTS coach_snapshots (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      scope_mode TEXT NOT NULL DEFAULT 'self',
      snapshot_json JSONB NOT NULL,
      engine TEXT NOT NULL DEFAULT 'local',
      credits_charged NUMERIC(10, 2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_coach_snapshots_owner_time ON coach_snapshots(owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS coach_messages (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      session_id TEXT NOT NULL DEFAULT 'default',
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_coach_messages_owner_time ON coach_messages(owner_id, created_at DESC);
  `);
  await initCoachCreditSchema(pool);
  await initCoachContactsSchema(pool);
}

export function mountCoach(app, pool, requireDb, requireAuth) {
  // Status & capability probe
  app.get('/api/coach/status', requireDb, requireAuth, async (req, res) => {
    const [usage, rates] = await Promise.all([
      getCoachUsageSummary(pool, req.user),
      getCoachRates(pool),
    ]);
    return res.json({
      ok: true,
      voiceAvailable: Boolean(String(process.env.OPENAI_API_KEY || '').trim()),
      canViewDownline: hasDownlineAccess(req.user),
      isAdmin: isCoachAdmin(req.user),
      rates,
      usage,
    });
  });

  // Fetch latest snapshot + live scoped context (zero credit cost on cached read)
  app.get('/api/coach/snapshot', requireDb, requireAuth, async (req, res) => {
    try {
      const [ctx, cachedQ, usage] = await Promise.all([
        buildCoachContext(pool, req.user),
        pool.query(
          `SELECT snapshot_json, engine, created_at FROM coach_snapshots WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [req.user.id]
        ),
        getCoachUsageSummary(pool, req.user),
      ]);
      const cached = cachedQ.rows[0]?.snapshot_json || null;
      const snapshot = cached || buildLocalCoachSnapshot(ctx);
      return res.json({ snapshot, context: ctx, usage, cached: Boolean(cached) });
    } catch (err) {
      console.error('[coach/snapshot GET]', err);
      return res.status(500).json({ error: 'Could not load coach snapshot.' });
    }
  });

  // Refresh AI coaching snapshot (uses OpenAI if configured + under cap, else local engine)
  app.post('/api/coach/snapshot/refresh', requireDb, requireAuth, async (req, res) => {
    try {
      const forceLive = req.body?.mode !== 'local';
      const { snapshot, context } = await generateCoachSnapshot(pool, req.user, { forceLive });
      const usage = await getCoachUsageSummary(pool, req.user);
      return res.json({ snapshot, context, usage });
    } catch (err) {
      console.error('[coach/snapshot/refresh]', err);
      return res.status(500).json({ error: 'Could not generate coach snapshot.' });
    }
  });

  // Conversational Chat / Voice Coach
  app.get('/api/coach/messages', requireDb, requireAuth, async (req, res) => {
    try {
      const sessionId = String(req.query.sessionId || 'default').slice(0, 64);
      const q = await pool.query(
        `SELECT id, role, content, meta, created_at FROM coach_messages WHERE owner_id = $1 AND session_id = $2 ORDER BY created_at ASC LIMIT 80`,
        [req.user.id, sessionId]
      );
      return res.json({
        messages: q.rows.map((r) => ({
          id: r.id,
          role: r.role,
          content: r.content,
          meta: r.meta || {},
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
        })),
      });
    } catch (err) {
      console.error('[coach/messages GET]', err);
      return res.status(500).json({ error: 'Could not load coach history.' });
    }
  });

  app.post('/api/coach/chat', requireDb, requireAuth, async (req, res) => {
    try {
      const contactAction = req.body?.contactAction && typeof req.body.contactAction === 'object' ? req.body.contactAction : null;
      const rawMessage = String(req.body?.message || '').trim().slice(0, 2000);
      const message = rawMessage || (contactAction ? String(contactAction.displayText || '').trim().slice(0, 200) : '');
      const voiceMode = Boolean(req.body?.voiceMode);
      const sessionId = String(req.body?.sessionId || 'default').slice(0, 64);
      if (!message && !contactAction) return res.status(400).json({ error: 'Message is required.' });

      const userMsgId = makeId('cmsg');
      if (message) {
        await pool.query(
          `INSERT INTO coach_messages (id, owner_id, session_id, role, content, meta) VALUES ($1,$2,$3,'user',$4,$5::jsonb)`,
          [userMsgId, req.user.id, sessionId, message, JSON.stringify({ voiceMode })]
        );
      }

      // Conversational CRM contact creation flow (asks column & drip campaign, confirms card before save)
      const contactTurn = await handleCoachContactChatTurn(pool, req.user, {
        message: rawMessage || message,
        sessionId,
        contactAction,
      });
      if (contactTurn) {
        const metaPayload = {
          title: contactTurn.title || 'CoachAI',
          badge: contactTurn.badge || 'CoachAI',
          bullets: contactTurn.bullets || [],
          script: null,
          actions: [],
          followUps: contactTurn.followUps || [],
          contactFlow: contactTurn.contactFlow || null,
          contactCard: contactTurn.contactCard || null,
        };
        const botMsgId = makeId('cmsg');
        await pool.query(
          `INSERT INTO coach_messages (id, owner_id, session_id, role, content, meta) VALUES ($1,$2,$3,'assistant',$4,$5::jsonb)`,
          [botMsgId, req.user.id, sessionId, contactTurn.reply, JSON.stringify(metaPayload)]
        );
        const usage = await getCoachUsageSummary(pool, req.user);
        return res.json({
          message: {
            id: botMsgId,
            role: 'assistant',
            content: contactTurn.reply,
            meta: metaPayload,
            createdAt: new Date().toISOString(),
          },
          usage,
          savedClient: contactTurn.savedClient || null,
        });
      }

      const ctx = await buildCoachContext(pool, req.user);

      const actionKey = voiceMode ? 'coach_voice_turn' : 'coach_chat_turn';
      const hasOpenAI = Boolean(String(process.env.OPENAI_API_KEY || '').trim());
      const creditCheck = hasOpenAI
        ? await checkAndReserveCoachCredits(pool, req.user, { actionKey, useLiveAi: true })
        : { allowed: false, credits: 0 };

      let replyPayload = null;
      if (hasOpenAI && creditCheck.allowed) {
        try {
          const history = ''; // Past replies can contain data whose consent has since been revoked.
          const ai = await callOpenAIJson({
            system: [
              'You are CoachAI — a crisp, warm, high-performing executive sales coach and workspace assistant for licensed life insurance agents inside iAgent.',
              'Use ONLY the supplied permission-scoped context. Never mention API keys, environment variables, server internals, LLM provider names, model names, or database details.',
              'If a source is listed in permissions.disabledSources, never guess or claim to see data from it; politely mention it can be enabled in Settings → AI Permissions.',
              'You can help with everything: client lookups, follow-up SMS/email drafts, underwriting/medication/carrier guidance, objection scripts, pipeline summaries, tasks, goals, focus sprints, and daily coaching.',
              'If the user wants to schedule a call, add a task, start a focus timer, open permissions, or set a goal, return structured action objects so the app can execute them.',
              'Respond strictly as JSON: { "title": string (short heading), "badge": string (1-2 word tag), "reply": string (concise, actionable, markdown bold allowed, <=160 words), "bullets": string[] (optional up to 4), "script": string (optional ready-to-send SMS or spoken line), "actions": Array<{ "type": "schedule_call"|"create_task"|"create_goal"|"start_focus"|"navigate"|"open_client"|"copy_text"|"open_permissions", "label": string, "payload": object }>, "followUps": string[] (optional up to 3 short prompt chips) }.',
            ].join(' '),
            userPrompt: JSON.stringify({ question: message, voiceMode, recentConversation: history, context: ctx }),
            maxTokens: 650,
          });
          if (ai && typeof ai.reply === 'string') {
            replyPayload = {
              engine: 'coach',
              title: typeof ai.title === 'string' ? ai.title.slice(0, 100) : 'CoachAI',
              badge: typeof ai.badge === 'string' ? ai.badge.slice(0, 28) : 'CoachAI',
              reply: ai.reply.slice(0, 2000),
              bullets: Array.isArray(ai.bullets) ? ai.bullets.slice(0, 6).map((b) => String(b).slice(0, 260)) : undefined,
              script: typeof ai.script === 'string' && ai.script.trim() ? ai.script.slice(0, 600) : undefined,
              actions: Array.isArray(ai.actions) ? ai.actions.slice(0, 4) : [],
              followUps: Array.isArray(ai.followUps) ? ai.followUps.slice(0, 4).map((f) => String(f).slice(0, 80)) : undefined,
            };
            await recordCoachCreditEvent(pool, req.user, {
              actionKey,
              engine: 'openai',
              credits: creditCheck.credits,
              meta: { voiceMode },
            });
          }
        } catch (err) {
          console.error('[coach/chat] fallback:', err.message);
        }
      }

      if (!replyPayload) {
        replyPayload = buildLocalCoachChatReply(message, ctx);
        if (!creditCheck.allowed && creditCheck.error) {
          replyPayload.capNotice = creditCheck.error;
        }
      }

      const metaPayload = {
        title: replyPayload.title || 'CoachAI',
        badge: replyPayload.badge || 'CoachAI',
        bullets: replyPayload.bullets || [],
        script: replyPayload.script || null,
        actions: replyPayload.actions || [],
        followUps: replyPayload.followUps || [],
        capNotice: replyPayload.capNotice || null,
      };
      const botMsgId = makeId('cmsg');
      await pool.query(
        `INSERT INTO coach_messages (id, owner_id, session_id, role, content, meta) VALUES ($1,$2,$3,'assistant',$4,$5::jsonb)`,
        [botMsgId, req.user.id, sessionId, replyPayload.reply, JSON.stringify(metaPayload)]
      );

      const usage = await getCoachUsageSummary(pool, req.user);
      return res.json({
        message: {
          id: botMsgId,
          role: 'assistant',
          content: replyPayload.reply,
          meta: metaPayload,
          createdAt: new Date().toISOString(),
        },
        usage,
      });
    } catch (err) {
      console.error('[coach/chat]', err);
      return res.status(500).json({ error: 'Coach chat failed.' });
    }
  });

  // Conversational CRM Contact Creation endpoints (Growth CoachAI gated via /api/coach)
  app.get('/api/coach/contacts/options', requireDb, requireAuth, async (req, res) => {
    try {
      const sessionId = String(req.query.sessionId || 'coach_sheet').slice(0, 64);
      const [columnsState, dripCampaigns, activeDraft] = await Promise.all([
        resolveKanbanColumns(pool, req.user),
        loadUserDripCampaigns(pool, req.user),
        getActiveContactDraft(pool, req.user.id, sessionId),
      ]);
      return res.json({
        columns: columnsState.columns || [],
        dripCampaigns,
        activeDraft,
      });
    } catch (err) {
      console.error('[coach/contacts/options]', err);
      return res.status(500).json({ error: 'Could not load contact options.' });
    }
  });

  app.post('/api/coach/contacts/confirm', requireDb, requireAuth, async (req, res) => {
    try {
      const sessionId = String(req.body?.sessionId || 'coach_sheet').slice(0, 64);
      const messageId = String(req.body?.messageId || '').slice(0, 64);
      const draftInput = req.body?.draft && typeof req.body.draft === 'object' ? req.body.draft : null;
      if (!draftInput) {
        return res.status(400).json({ error: 'Contact draft details are required.' });
      }
      const result = await confirmAndSaveCoachContact(pool, req.user, {
        draftInput,
        sessionId,
        messageId,
      });
      if (!result.ok) {
        return res.status(result.status || 400).json({ error: result.error });
      }
      return res.status(201).json(result);
    } catch (err) {
      console.error('[coach/contacts/confirm]', err);
      return res.status(500).json({ error: 'Could not save contact to CRM.' });
    }
  });

  app.patch('/api/coach/contacts/:id', requireDb, requireAuth, async (req, res) => {
    try {
      const clientId = String(req.params.id || '').trim();
      const messageId = String(req.body?.messageId || '').slice(0, 64);
      const patch = req.body?.patch && typeof req.body.patch === 'object' ? req.body.patch : req.body;
      const result = await updateSavedCoachContact(pool, req.user, clientId, patch || {}, messageId);
      if (!result.ok) {
        return res.status(result.status || 400).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('[coach/contacts PATCH]', err);
      return res.status(500).json({ error: 'Could not update contact.' });
    }
  });

  app.post('/api/coach/contacts/:id/undo', requireDb, requireAuth, async (req, res) => {
    try {
      const clientId = String(req.params.id || '').trim();
      const messageId = String(req.body?.messageId || '').slice(0, 64);
      const result = await undoCoachContact(pool, req.user, clientId, messageId);
      if (!result.ok) {
        return res.status(result.status || 400).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('[coach/contacts/undo]', err);
      return res.status(500).json({ error: 'Could not undo contact creation.' });
    }
  });

  app.post('/api/coach/contacts/draft/cancel', requireDb, requireAuth, async (req, res) => {
    try {
      const sessionId = String(req.body?.sessionId || 'coach_sheet').slice(0, 64);
      const out = await handleCoachContactChatTurn(pool, req.user, {
        sessionId,
        contactAction: { type: 'cancel' },
      });
      return res.json({ ok: true, result: out });
    } catch (err) {
      console.error('[coach/contacts/draft/cancel]', err);
      return res.status(500).json({ error: 'Could not cancel contact draft.' });
    }
  });

  // Live Call Real-Time Coaching Cue
  app.post('/api/coach/live-call/suggest', requireDb, requireAuth, async (req, res) => {
    try {
      const consent = await permissions(pool, req.user.id);
      if (consent.permissions.transcripts !== 'read') return res.status(403).json({ error: 'Transcript permission required.' });
      await audit(pool, req.user.id, 'read', { source: 'transcripts' });
      const transcript = String(req.body?.transcript || '').trim().slice(0, 3000);
      const objection = String(req.body?.objection || '').trim().slice(0, 600);
      const clientId = req.body?.clientId ? String(req.body.clientId).trim() : '';

      // Strictly own-account client lookup for live underwriting/objection coaching
      let clientSummary = null;
      if (clientId && consent.permissions.crm === 'read') {
        const cq = await pool.query(`SELECT data FROM clients WHERE id = $1 AND owner_id = $2 LIMIT 1`, [clientId, req.user.id]);
        if (cq.rowCount > 0) {
          const c = cq.rows[0].data || {};
          clientSummary = {
            name: c.name || 'Client',
            age: c.age || null,
            state: c.state || '',
            stage: c.stage || '',
            goal: c.goal || '',
            coverageAmount: c.coverageAmount || 0,
            conditions: Array.isArray(c.conditions) ? c.conditions.slice(0, 10) : [],
            medications: Array.isArray(c.medications) ? c.medications.slice(0, 10) : [],
            recommendedCarrierId: c.recommendedCarrierId || '',
            recommendedProduct: c.recommendedProduct || '',
          };
        }
      }

      const hasOpenAI = Boolean(String(process.env.OPENAI_API_KEY || '').trim());
      const creditCheck = hasOpenAI
        ? await checkAndReserveCoachCredits(pool, req.user, { actionKey: 'coach_live_call_suggest', useLiveAi: true })
        : { allowed: false, credits: 0 };

      let suggestion = null;
      if (hasOpenAI && creditCheck.allowed && (transcript || objection)) {
        try {
          const ai = await callOpenAIJson({
            system: [
              'You are a real-time whisper sales coach assisting a licensed life insurance agent on a live phone call.',
              'Give concise, ethical, compliant guidance. Never guarantee approvals or quote binding rates.',
              'Respond strictly as JSON: { "category": string, "headline": string (<=70 chars), "sayNext": string (exact quoted line to speak now), "nextQuestion": string, "complianceCue": string }.',
            ].join(' '),
            userPrompt: JSON.stringify({ transcript, objection, client: clientSummary }),
            maxTokens: 320,
          });
          if (ai && ai.sayNext) {
            suggestion = {
              engine: 'openai',
              category: String(ai.category || 'Live Cue').slice(0, 60),
              headline: String(ai.headline || 'Suggested response').slice(0, 100),
              sayNext: String(ai.sayNext).slice(0, 600),
              nextQuestion: String(ai.nextQuestion || '').slice(0, 260),
              complianceCue: String(ai.complianceCue || '').slice(0, 240),
            };
            await recordCoachCreditEvent(pool, req.user, {
              actionKey: 'coach_live_call_suggest',
              engine: 'openai',
              credits: creditCheck.credits,
              meta: { hasClient: Boolean(clientSummary) },
            });
          }
        } catch (err) {
          console.error('[coach/live-call/suggest] fallback:', err.message);
        }
      }

      if (!suggestion) {
        suggestion = buildLocalLiveCallSuggestion({ transcript, objection, clientSummary });
        if (!creditCheck.allowed && creditCheck.error) {
          suggestion.capNotice = creditCheck.error;
        }
      }

      const usage = await getCoachUsageSummary(pool, req.user);
      return res.json({ suggestion, usage });
    } catch (err) {
      console.error('[coach/live-call/suggest]', err);
      return res.status(500).json({ error: 'Could not generate live coaching cue.' });
    }
  });

  // One-click real-time action execution (strictly scoped to req.user.id)
  app.post('/api/coach/actions/execute', requireDb, requireAuth, async (req, res) => {
    try {
      return res.status(403).json({ error: 'AI action permissions are not enabled.' });
      const actionType = String(req.body?.type || '').trim();
      const payload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {};

      if (actionType === 'create_task' || actionType === 'schedule_call') {
        const isCall = actionType === 'schedule_call';
        const title = String(payload.title || (isCall ? 'Follow-up call' : 'Coach task')).trim().slice(0, 160);
        const dueDate = safeDateKey(payload.dueDate) || todayKey();
        const dueTime = String(payload.dueTime || (isCall ? '10:00' : '')).slice(0, 20);
        const priority = ['high', 'medium', 'low'].includes(payload.priority) ? payload.priority : isCall ? 'high' : 'medium';
        const task = {
          id: makeId('task'),
          clientId: payload.clientId ? String(payload.clientId) : undefined,
          title,
          dueDate,
          dueTime,
          completed: false,
          priority,
          category: isCall ? 'call' : String(payload.category || 'follow_up'),
          notes: String(payload.notes || 'Created via iAgent Enterprise Coach').slice(0, 500),
          createdAt: new Date().toISOString(),
        };
        await pool.query(
          `INSERT INTO tasks (id, owner_id, data, updated_at) VALUES ($1, $2, $3::jsonb, NOW())`,
          [task.id, req.user.id, JSON.stringify(task)]
        );
        return res.json({ ok: true, kind: 'task', task });
      }

      if (actionType === 'create_goal') {
        const title = String(payload.title || 'New Goal').trim().slice(0, 140);
        const category = GOAL_CATEGORIES.has(payload.category) ? payload.category : 'business';
        const target = Math.max(1, Number(payload.target) || 100);
        const current = Math.max(0, Number(payload.current) || 0);
        const unit = String(payload.unit || '').trim().slice(0, 24);
        const deadline = safeDateKey(payload.deadline) || null;
        const id = makeId('goal');
        const q = await pool.query(
          `
          INSERT INTO coach_goals (id, owner_id, title, category, target, current, unit, deadline, status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
          RETURNING *
          `,
          [id, req.user.id, title, category, target, current, unit, deadline, current >= target ? 'completed' : 'active']
        );
        return res.json({ ok: true, kind: 'goal', goal: rowToGoal(q.rows[0]) });
      }

      return res.status(400).json({ error: 'Unsupported action type.' });
    } catch (err) {
      console.error('[coach/actions/execute]', err);
      return res.status(500).json({ error: 'Could not execute coach action.' });
    }
  });

  // Goals CRUD
  app.get('/api/coach/goals', requireDb, requireAuth, async (req, res) => {
    try {
      const [goalsQ, reflQ] = await Promise.all([
        pool.query(`SELECT * FROM coach_goals WHERE owner_id = $1 ORDER BY (status = 'completed') ASC, updated_at DESC`, [req.user.id]),
        pool.query(`SELECT reflection_date, north_star, win FROM coach_reflections WHERE owner_id = $1 AND reflection_date = $2::date LIMIT 1`, [req.user.id, todayKey()]),
      ]);
      return res.json({
        goals: goalsQ.rows.map(rowToGoal),
        todayReflection: reflQ.rows[0]
          ? {
              date: safeDateKey(reflQ.rows[0].reflection_date),
              northStar: reflQ.rows[0].north_star || '',
              win: reflQ.rows[0].win || '',
            }
          : null,
      });
    } catch (err) {
      console.error('[coach/goals GET]', err);
      return res.status(500).json({ error: 'Could not load goals.' });
    }
  });

  app.post('/api/coach/goals', requireDb, requireAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const title = String(b.title || '').trim().slice(0, 160);
      if (!title) return res.status(400).json({ error: 'Goal title is required.' });
      const category = GOAL_CATEGORIES.has(b.category) ? b.category : 'business';
      const target = Math.max(0.01, Number(b.target) || 100);
      const current = Math.max(0, Number(b.current) || 0);
      const unit = String(b.unit || '').trim().slice(0, 24);
      const deadline = safeDateKey(b.deadline) || null;
      const notes = String(b.notes || '').trim().slice(0, 500);
      const milestones = Array.isArray(b.milestones)
        ? b.milestones.slice(0, 20).map((m) => ({
            id: String(m.id || makeId('ms')),
            title: String(m.title || '').slice(0, 140),
            done: Boolean(m.done),
          }))
        : [];
      const id = b.id && /^goal_/.test(String(b.id)) ? String(b.id) : makeId('goal');
      const status = current >= target ? 'completed' : 'active';
      const q = await pool.query(
        `
        INSERT INTO coach_goals (id, owner_id, title, category, target, current, unit, deadline, notes, milestones, status, completed_at, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,CASE WHEN $11='completed' THEN NOW() ELSE NULL END,NOW())
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          category = EXCLUDED.category,
          target = EXCLUDED.target,
          current = EXCLUDED.current,
          unit = EXCLUDED.unit,
          deadline = EXCLUDED.deadline,
          notes = EXCLUDED.notes,
          milestones = EXCLUDED.milestones,
          status = EXCLUDED.status,
          completed_at = CASE WHEN EXCLUDED.status='completed' THEN COALESCE(coach_goals.completed_at, NOW()) ELSE NULL END,
          updated_at = NOW()
        WHERE coach_goals.owner_id = EXCLUDED.owner_id
        RETURNING *
        `,
        [id, req.user.id, title, category, target, current, unit, deadline, notes, JSON.stringify(milestones), status]
      );
      if (q.rowCount === 0) return res.status(403).json({ error: 'Not allowed to update this goal.' });
      return res.json({ goal: rowToGoal(q.rows[0]) });
    } catch (err) {
      console.error('[coach/goals POST]', err);
      return res.status(500).json({ error: 'Could not save goal.' });
    }
  });

  app.delete('/api/coach/goals/:id', requireDb, requireAuth, async (req, res) => {
    try {
      const q = await pool.query(`DELETE FROM coach_goals WHERE id = $1 AND owner_id = $2 RETURNING id`, [req.params.id, req.user.id]);
      if (q.rowCount === 0) return res.status(404).json({ error: 'Goal not found.' });
      return res.json({ ok: true });
    } catch (err) {
      console.error('[coach/goals DELETE]', err);
      return res.status(500).json({ error: 'Could not delete goal.' });
    }
  });

  app.put('/api/coach/reflection', requireDb, requireAuth, async (req, res) => {
    try {
      const date = safeDateKey(req.body?.date) || todayKey();
      const northStar = String(req.body?.northStar || '').trim().slice(0, 280);
      const win = String(req.body?.win || '').trim().slice(0, 280);
      await pool.query(
        `
        INSERT INTO coach_reflections (owner_id, reflection_date, north_star, win, updated_at)
        VALUES ($1, $2::date, $3, $4, NOW())
        ON CONFLICT (owner_id, reflection_date) DO UPDATE
          SET north_star = EXCLUDED.north_star, win = EXCLUDED.win, updated_at = NOW()
        `,
        [req.user.id, date, northStar, win]
      );
      return res.json({ ok: true, date, northStar, win });
    } catch (err) {
      console.error('[coach/reflection PUT]', err);
      return res.status(500).json({ error: 'Could not save reflection.' });
    }
  });

  // Focus Sessions
  app.get('/api/coach/focus', requireDb, requireAuth, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT * FROM coach_focus_sessions WHERE owner_id = $1 ORDER BY started_at DESC LIMIT 40`,
        [req.user.id]
      );
      const sessions = q.rows.map((r) => ({
        id: r.id,
        label: r.label,
        mode: r.mode,
        targetMs: r.target_ms ? Number(r.target_ms) : null,
        durationMs: Number(r.duration_ms) || 0,
        goalId: r.goal_id || null,
        startedAt: r.started_at ? new Date(r.started_at).toISOString() : '',
        endedAt: r.ended_at ? new Date(r.ended_at).toISOString() : '',
      }));
      return res.json({ sessions });
    } catch (err) {
      console.error('[coach/focus GET]', err);
      return res.status(500).json({ error: 'Could not load focus sessions.' });
    }
  });

  app.post('/api/coach/focus', requireDb, requireAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const label = String(b.label || 'Focused work').trim().slice(0, 120);
      const mode = FOCUS_MODES.has(b.mode) ? b.mode : 'stopwatch';
      const durationMs = Math.max(1000, Math.min(12 * 3600_000, Math.round(Number(b.durationMs) || 0)));
      const targetMs = b.targetMs ? Math.max(0, Math.round(Number(b.targetMs))) : null;
      const goalId = b.goalId ? String(b.goalId) : null;
      const startedAt = b.startedAt && !Number.isNaN(new Date(b.startedAt).getTime()) ? new Date(b.startedAt).toISOString() : new Date(Date.now() - durationMs).toISOString();
      const endedAt = b.endedAt && !Number.isNaN(new Date(b.endedAt).getTime()) ? new Date(b.endedAt).toISOString() : new Date().toISOString();
      const id = makeId('focus');
      await pool.query(
        `
        INSERT INTO coach_focus_sessions (id, owner_id, label, mode, target_ms, duration_ms, goal_id, started_at, ended_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9::timestamptz)
        `,
        [id, req.user.id, label, mode, targetMs, durationMs, goalId, startedAt, endedAt]
      );
      return res.json({
        session: { id, label, mode, targetMs, durationMs, goalId, startedAt, endedAt },
      });
    } catch (err) {
      console.error('[coach/focus POST]', err);
      return res.status(500).json({ error: 'Could not record focus session.' });
    }
  });

  // Credit Usage, Caps & Configurable Rates
  app.get('/api/coach/credits', requireDb, requireAuth, async (req, res) => {
    try {
      const usage = await getCoachUsageSummary(pool, req.user);
      return res.json(usage);
    } catch (err) {
      console.error('[coach/credits GET]', err);
      return res.status(500).json({ error: 'Could not load coach credit usage.' });
    }
  });

  app.put('/api/coach/credits/caps', requireDb, requireAuth, async (req, res) => {
    try {
      const targetUserId = req.body?.userId && isCoachAdmin(req.user) ? String(req.body.userId) : req.user.id;
      const caps = await updateCoachCaps(pool, targetUserId, {
        dailyCap: req.body?.dailyCap,
        monthlyCap: req.body?.monthlyCap,
        enabled: req.body?.enabled,
      });
      const usage = await getCoachUsageSummary(pool, req.user);
      return res.json({ caps, usage });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Invalid cap settings.' });
    }
  });

  app.put('/api/coach/credits/config', requireDb, requireAuth, async (req, res) => {
    if (!isCoachAdmin(req.user)) {
      return res.status(403).json({ error: 'Admin access required to update credit rates.' });
    }
    try {
      const rate = await updateCoachRate(pool, req.user, {
        key: req.body?.key,
        rateCredits: req.body?.rateCredits,
        label: req.body?.label,
        description: req.body?.description,
      });
      const rates = await getCoachRates(pool);
      return res.json({ rate, rates });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Could not update credit rate.' });
    }
  });
}
