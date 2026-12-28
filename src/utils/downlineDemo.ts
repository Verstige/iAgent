import type {
  DownlineMemberSummary,
  DownlineOverviewPayload,
  DownlinePolicyStatusCounts,
  DownlineSnapshotPayload,
} from '../services/api';
import type { DownlineCustomerRow } from '../services/downlineClientsApi';
import type { CrmClient, CrmTask, TeamMember } from '../types';

const PIPELINE_STAGES = [
  'new_lead',
  'ai_call_center',
  'quoted',
  'app_submitted',
  'pending_uw',
  'issued',
  'follow_up',
];

const POLICY_STATUSES = [
  'quoting',
  'submitted',
  'pending_uw',
  'approved',
  'issued',
  'declined',
  'lapsed',
];

const DEMO_DATA_GAPS = [
  {
    key: 'payout_ledger',
    title: 'Carrier Payout & Deposit Ledger',
    detail:
      'iAgent stores policy records (monthly premium, status, draft day, submitted/effective/issued-paid dates). Actual carrier commission deposits, advance settlements, and chargebacks are not stored in the database.',
  },
  {
    key: 'passport_hood',
    title: 'Passport Status Label',
    detail:
      'There is no literal "passport hood" field in iAgent’s data model. This snapshot maps it to Agent Passport & Dashboard Status (licensing status, onboarding completion, lifecycle stage, NPN, approved carriers, and policy statuses).',
  },
  {
    key: 'google_calendar_events',
    title: 'External Google Calendar Events',
    detail:
      'Scheduled appointments include iAgent public bookings (/book/:id) and open call tasks. Google Calendar events are fetched live using each user’s private OAuth token and are not stored in Postgres or exposed in leader snapshots.',
  },
  {
    key: 'compensation_hidden',
    title: 'Compensation Level Excluded',
    detail:
      'Per agency privacy policy, compensation levels, commission percentages, and override spreads are excluded from all downline endpoints and views.',
  },
];

const DEMO_DATA_SOURCES = {
  clients: 'clients table (owner_id = user.id)',
  analysis: 'Computed from clients table (stage, policy.carrierId, policy.monthlyPremium, source)',
  weeklyMonthlyPerformance:
    'Computed from clients table timestamps (policy.issuedPaidDate → effectiveDate → submittedDate → updatedAt for issued; submittedDate → createdAt for written; createdAt for new leads)',
  issuedPolicies: 'clients.data.policy (status, monthlyPremium, issuedPaidDate, effectiveDate, submittedDate, draftDay)',
  passportStatus:
    'users table (lifecycle_stage, licensed_status, onboarding_completed, onboarding_progress, license_state, npn, carrier_config, writing_numbers)',
  downlineCount: 'users table recursive upline_id hierarchy (cycle-safe, same agency only)',
  tasks: 'tasks table (owner_id = user.id)',
  appointments:
    'public_bookings table (agent_id = user.id) + open call tasks from tasks table + boolean calendar_connections check',
};

function toDateKey(raw?: string): string {
  if (!raw) return '';
  const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function startOfWeekMonday(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function getDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getAnnualAP(c: CrmClient): number {
  const mo = Number(c.policy?.monthlyPremium || 0);
  return Number.isFinite(mo) && mo > 0 ? Math.round(mo * 12) : 0;
}

function isIssued(c: CrmClient): boolean {
  const ps = String(c.policy?.status || '').toLowerCase();
  if (ps === 'lapsed' || ps === 'declined') return false;
  if (ps === 'issued') return true;
  if (ps && ['quoting', 'submitted', 'pending_uw', 'approved'].includes(ps)) return false;
  return c.stage === 'issued';
}

function isWriting(c: CrmClient): boolean {
  if (isIssued(c)) return false;
  const ps = String(c.policy?.status || '').toLowerCase();
  if (ps === 'lapsed' || ps === 'declined') return false;
  return (
    c.stage === 'app_submitted' ||
    c.stage === 'pending_uw' ||
    ps === 'submitted' ||
    ps === 'pending_uw' ||
    ps === 'approved'
  );
}

function derivePolicyStatus(c: CrmClient): keyof DownlinePolicyStatusCounts | null {
  const raw = String(c.policy?.status || '').toLowerCase();
  if (POLICY_STATUSES.includes(raw)) return raw as keyof DownlinePolicyStatusCounts;
  if (c.stage === 'issued') return 'issued';
  if (c.stage === 'pending_uw') return 'pending_uw';
  if (c.stage === 'app_submitted') return 'submitted';
  if (c.stage === 'quoted') return 'quoting';
  return null;
}

function collectDownline(rootId: string, team: TeamMember[]) {
  const result: Array<{ member: TeamMember; depth: number }> = [];
  const visited = new Set([rootId]);
  const queue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const m of team) {
      if (m.uplineId === cur.id && !visited.has(m.id)) {
        visited.add(m.id);
        result.push({ member: m, depth: cur.depth + 1 });
        queue.push({ id: m.id, depth: cur.depth + 1 });
      }
    }
  }
  return result;
}

function memberToProfile(m: TeamMember, depth: number, uplineName: string | null) {
  const approvedCarrierKeys = Object.entries(m.carrierConfig || {})
    .filter(([, entry]) => Boolean(entry?.approved))
    .map(([k]) => k);
  const writingNumberKeys = Object.entries(m.writingNumbers || {})
    .filter(([, v]) => String(v || '').trim().length > 0)
    .map(([k]) => k);
  return {
    id: m.id,
    name: m.name,
    email: m.email,
    phone: m.phone || '',
    npn: m.npn || '',
    role: m.role,
    uplineId: m.uplineId || null,
    uplineName,
    depth,
    agencyName: m.agencyName || 'Demo Agency',
    active: m.active,
    avatarData: m.avatarData || '',
    licenseState: m.licenseState || '',
    licensedStatus: m.licensedStatus || 'licensed',
    lifecycleStage: m.lifecycleStage || (m.onboardingCompleted === false ? 'onboarding' : 'active'),
    onboardingCompleted: m.onboardingCompleted !== false,
    onboardingCompletedAt: m.onboardingCompletedAt || null,
    onboardingCheckedCount: m.onboardingProgress?.checkedIds?.length || 0,
    approvedCarriersCount: approvedCarrierKeys.length,
    writingNumbersCount: writingNumberKeys.length,
    approvedCarrierKeys,
    writingNumberKeys,
    joinedAt: m.joinedAt || '',
  };
}

export function buildDemoDownlineSnapshot(
  memberId: string,
  activeUser: TeamMember,
  team: TeamMember[],
  clients: CrmClient[],
  tasks: CrmTask[]
): DownlineSnapshotPayload | null {
  const tree = collectDownline(activeUser.id, team);
  const nameMap = new Map(team.map((m) => [m.id, m.name]));
  const isSelf = memberId === activeUser.id;
  const targetEntry = isSelf
    ? { member: activeUser, depth: 0 }
    : tree.find((x) => x.member.id === memberId);
  if (!targetEntry) return null;

  const target = targetEntry.member;
  const profile = memberToProfile(
    target,
    targetEntry.depth,
    target.uplineId ? nameMap.get(target.uplineId) || null : null
  );

  const memberClients = clients.filter((c) => c.ownerId === target.id);
  const clientNameById = new Map(memberClients.map((c) => [c.id, c.name]));
  // In demo mode, tasks have no ownerId — show active user's tasks for self, or client-linked tasks for members
  const memberTasks = isSelf
    ? tasks
    : tasks.filter((t) => t.clientId && clientNameById.has(t.clientId));

  const now = new Date();
  const todayKey = getDateKey(now);
  const stageCounts: Record<string, number> = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0]));
  const policyStatusCounts: DownlinePolicyStatusCounts = {
    quoting: 0,
    submitted: 0,
    pending_uw: 0,
    approved: 0,
    issued: 0,
    declined: 0,
    lapsed: 0,
  };

  const curWeekStart = startOfWeekMonday(now);
  const weekly = Array.from({ length: 8 }, (_, idx) => {
    const start = addDays(curWeekStart, -(7 - idx) * 7);
    const end = addDays(start, 6);
    return {
      key: getDateKey(start),
      start: getDateKey(start),
      end: getDateKey(end),
      label: `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}–${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
      newClients: 0,
      writtenCount: 0,
      issuedCount: 0,
      writingAP: 0,
      issuedAP: 0,
    };
  });
  const monthly = Array.from({ length: 6 }, (_, idx) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - idx), 1);
    return {
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
      newClients: 0,
      writtenCount: 0,
      issuedCount: 0,
      writingAP: 0,
      issuedAP: 0,
    };
  });
  const monthMap = new Map(monthly.map((m) => [m.key, m]));
  const findWeek = (dk: string) => weekly.find((w) => dk && dk >= w.start && dk <= w.end) || null;

  let issuedCount = 0;
  let issuedMonthly = 0;
  let issuedAP = 0;
  let writingCount = 0;
  let writingAP = 0;
  let totalTrackedAP = 0;
  let confirmedPaidDateCount = 0;
  let missingPaidDateCount = 0;
  const carrierMap = new Map<string, { carrierId: string; count: number; ap: number }>();
  const sourceMap = new Map<string, number>();
  const issuedPolicies: DownlineSnapshotPayload['issuedAndPolicies']['issuedPolicies'] = [];
  const pipelinePolicies: DownlineSnapshotPayload['issuedAndPolicies']['pipelinePolicies'] = [];

  for (const c of memberClients) {
    stageCounts[c.stage] = (stageCounts[c.stage] || 0) + 1;
    const src = c.source || 'Unspecified';
    sourceMap.set(src, (sourceMap.get(src) || 0) + 1);
    const ap = getAnnualAP(c);
    const mo = Number(c.policy?.monthlyPremium || 0) || 0;
    totalTrackedAP += ap;
    const ps = derivePolicyStatus(c);
    if (ps) policyStatusCounts[ps] += 1;
    if (ap > 0 || c.policy?.carrierId) {
      const cid = c.policy?.carrierId || c.recommendedCarrierId || 'unknown';
      const cur = carrierMap.get(cid) || { carrierId: cid, count: 0, ap: 0 };
      cur.count += 1;
      cur.ap += ap;
      carrierMap.set(cid, cur);
    }

    const ck = toDateKey(c.createdAt) || toDateKey(c.updatedAt);
    const cw = findWeek(ck);
    if (cw) cw.newClients += 1;
    const cm = monthMap.get(ck.slice(0, 7));
    if (cm) cm.newClients += 1;

    if (isIssued(c)) {
      issuedCount += 1;
      issuedMonthly += mo;
      issuedAP += ap;
      const paid = toDateKey(c.policy?.issuedPaidDate);
      const eff = toDateKey(c.policy?.effectiveDate);
      const sub = toDateKey(c.policy?.submittedDate);
      const dateKey = paid || eff || sub || toDateKey(c.updatedAt);
      const dateSource = paid ? 'issuedPaidDate' : eff ? 'effectiveDate' : sub ? 'submittedDate' : 'updatedAt';
      if (paid) confirmedPaidDateCount += 1;
      else missingPaidDateCount += 1;
      const iw = findWeek(dateKey);
      if (iw) {
        iw.issuedCount += 1;
        iw.issuedAP += ap;
      }
      const im = monthMap.get(dateKey.slice(0, 7));
      if (im) {
        im.issuedCount += 1;
        im.issuedAP += ap;
      }
      issuedPolicies.push({
        clientId: c.id,
        clientName: c.name,
        carrierId: c.policy?.carrierId || c.recommendedCarrierId || '',
        productName: c.policy?.productName || c.recommendedProduct || '',
        policyNumber: c.policy?.policyNumber || '',
        coverageAmount: c.policy?.coverageAmount || c.coverageAmount || 0,
        monthlyPremium: mo,
        annualizedAP: ap,
        draftDay: c.policy?.draftDay || '',
        effectiveDate: eff,
        submittedDate: sub,
        issuedPaidDate: paid,
        dateSource,
        status: ps || 'issued',
      });
    } else if (isWriting(c)) {
      writingCount += 1;
      writingAP += ap;
      const wk = toDateKey(c.policy?.submittedDate) || ck;
      const ww = findWeek(wk);
      if (ww) {
        ww.writtenCount += 1;
        ww.writingAP += ap;
      }
      const wm = monthMap.get(wk.slice(0, 7));
      if (wm) {
        wm.writtenCount += 1;
        wm.writingAP += ap;
      }
      pipelinePolicies.push({
        clientId: c.id,
        clientName: c.name,
        carrierId: c.policy?.carrierId || c.recommendedCarrierId || '',
        productName: c.policy?.productName || c.recommendedProduct || '',
        policyNumber: c.policy?.policyNumber || '',
        coverageAmount: c.policy?.coverageAmount || c.coverageAmount || 0,
        monthlyPremium: mo,
        annualizedAP: ap,
        draftDay: c.policy?.draftDay || '',
        effectiveDate: toDateKey(c.policy?.effectiveDate),
        submittedDate: toDateKey(c.policy?.submittedDate),
        issuedPaidDate: '',
        dateSource: 'submittedDate',
        status: ps || 'submitted',
      });
    } else if (ps) {
      pipelinePolicies.push({
        clientId: c.id,
        clientName: c.name,
        carrierId: c.policy?.carrierId || c.recommendedCarrierId || '',
        productName: c.policy?.productName || c.recommendedProduct || '',
        policyNumber: c.policy?.policyNumber || '',
        coverageAmount: c.policy?.coverageAmount || c.coverageAmount || 0,
        monthlyPremium: mo,
        annualizedAP: ap,
        draftDay: c.policy?.draftDay || '',
        effectiveDate: toDateKey(c.policy?.effectiveDate),
        submittedDate: toDateKey(c.policy?.submittedDate),
        issuedPaidDate: '',
        dateSource: 'updatedAt',
        status: ps,
      });
    }
  }

  const subTree = collectDownline(target.id, team);
  const subMembers = subTree.map(({ member: sm, depth }) => {
    const sc = clients.filter((c) => c.ownerId === sm.id);
    const issued = sc.filter(isIssued);
    return {
      id: sm.id,
      name: sm.name,
      role: sm.role,
      depth,
      uplineId: sm.uplineId || null,
      uplineName: sm.uplineId ? nameMap.get(sm.uplineId) || null : null,
      active: sm.active,
      lifecycleStage: sm.lifecycleStage || (sm.onboardingCompleted === false ? 'onboarding' : 'active'),
      licensedStatus: sm.licensedStatus || 'licensed',
      onboardingCompleted: sm.onboardingCompleted !== false,
      clientCount: sc.length,
      issuedCount: issued.length,
      issuedAP: issued.reduce((s, c) => s + getAnnualAP(c), 0),
    };
  });

  const openTasks = memberTasks.filter((t) => !t.completed);
  const overdueCount = openTasks.filter((t) => toDateKey(t.dueDate) < todayKey).length;
  const dueTodayCount = openTasks.filter((t) => toDateKey(t.dueDate) === todayKey).length;
  const completedCount = memberTasks.filter((t) => t.completed).length;
  const taskItems = memberTasks.map((t) => ({
    id: t.id,
    title: t.title,
    dueDate: toDateKey(t.dueDate),
    dueTime: t.dueTime || '',
    priority: t.priority,
    category: t.category,
    completed: t.completed,
    linkedClientName: t.clientId ? clientNameById.get(t.clientId) || null : null,
    createdAt: t.createdAt,
  }));
  const callTasks = taskItems.filter((t) => !t.completed && t.category === 'call');
  const totalClients = memberClients.length;
  const writtenOrIssued = issuedCount + writingCount;
  const carrierTotal = Array.from(carrierMap.values()).reduce((s, r) => s + r.ap, 0);

  return {
    profile,
    clients: {
      totalCount: totalClients,
      activeLeadsCount: Math.max(0, totalClients - issuedCount),
      issuedCount,
      writingCount,
      totalTrackedAP,
      issuedMonthly: Number(issuedMonthly.toFixed(2)),
      issuedAP,
      writingAP,
      stageCounts,
      policyStatusCounts,
      recentClients: memberClients.map((c): DownlineCustomerRow => {
        const linked = memberTasks.filter((t) => t.clientId === c.id);
        const openLinked = linked.filter((t) => !t.completed);
        const nextTask = [...openLinked]
          .filter((t) => toDateKey(t.dueDate))
          .sort((a, b) => toDateKey(a.dueDate).localeCompare(toDateKey(b.dueDate)))[0];
        const latestAct = Array.isArray(c.activity) && c.activity.length > 0
          ? [...c.activity].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))[0]
          : null;
        const nextDate = nextTask ? toDateKey(nextTask.dueDate) : '';
        return {
          id: c.id,
          name: c.name,
          state: c.state,
          stage: c.stage,
          goal: c.goal,
          source: c.source,
          coverageAmount: c.policy?.coverageAmount || c.coverageAmount || 0,
          monthlyPremium: Number(c.policy?.monthlyPremium || 0) || 0,
          annualizedAP: getAnnualAP(c),
          carrierId: c.policy?.carrierId || c.recommendedCarrierId || '',
          productName: c.policy?.productName || c.recommendedProduct || '',
          policyStatus: derivePolicyStatus(c),
          policyNumber: c.policy?.policyNumber || '',
          draftDay: c.policy?.draftDay || '',
          submittedDate: toDateKey(c.policy?.submittedDate),
          effectiveDate: toDateKey(c.policy?.effectiveDate),
          issuedPaidDate: toDateKey(c.policy?.issuedPaidDate),
          lastActivityAt: latestAct?.timestamp || c.updatedAt || c.createdAt || null,
          lastActivityType: latestAct?.type || 'updated',
          openTasksCount: openLinked.length,
          nextAppointmentAt: nextDate || null,
          nextAppointmentTime: nextTask?.dueTime || '',
          nextAppointmentKind: nextTask ? (nextTask.category === 'call' ? 'call_task' : 'task') : null,
          nextAppointmentStatus: nextDate
            ? nextDate < todayKey
              ? 'overdue'
              : nextDate === todayKey
              ? 'today'
              : 'upcoming'
            : null,
          nextAppointmentSource: nextTask ? 'client_id_task' : null,
          lastAppointmentAt: null,
          updatedAt: c.updatedAt,
          createdAt: c.createdAt,
        };
      }),
    },
    analysis: {
      writeRatePct: totalClients > 0 ? Math.round((writtenOrIssued / totalClients) * 100) : 0,
      issueRatePct: totalClients > 0 ? Math.round((issuedCount / totalClients) * 100) : 0,
      avgCaseSizeAP: writtenOrIssued > 0 ? Math.round((issuedAP + writingAP) / writtenOrIssued) : 0,
      carrierMix: Array.from(carrierMap.values())
        .map((r) => ({ ...r, sharePct: carrierTotal > 0 ? Math.round((r.ap / carrierTotal) * 100) : 0 }))
        .sort((a, b) => b.ap - a.ap),
      sourceMix: Array.from(sourceMap.entries())
        .map(([source, count]) => ({ source, count }))
        .sort((a, b) => b.count - a.count),
      stageFunnel: PIPELINE_STAGES.map((stage) => ({
        stage,
        count: stageCounts[stage] || 0,
        pct: totalClients > 0 ? Math.round(((stageCounts[stage] || 0) / totalClients) * 100) : 0,
      })),
    },
    performance: {
      currentWeek: weekly[weekly.length - 1],
      previousWeek: weekly[weekly.length - 2],
      currentMonth: monthly[monthly.length - 1],
      previousMonth: monthly[monthly.length - 2],
      weekly,
      monthly,
      missingIssuedPaidDatesCount: missingPaidDateCount,
    },
    issuedAndPolicies: {
      issuedPolicies,
      pipelinePolicies,
      totals: {
        issuedCount,
        issuedMonthly: Number(issuedMonthly.toFixed(2)),
        issuedAP,
        writingCount,
        writingAP,
        approvedCount: policyStatusCounts.approved,
        pendingUwCount: policyStatusCounts.pending_uw,
        submittedCount: policyStatusCounts.submitted,
        quotingCount: policyStatusCounts.quoting,
        declinedCount: policyStatusCounts.declined,
        lapsedCount: policyStatusCounts.lapsed,
        confirmedPaidDateCount,
        missingPaidDateCount,
      },
      payoutLedgerAvailable: false,
    },
    passportStatus: {
      lifecycleStage: profile.lifecycleStage,
      licensedStatus: profile.licensedStatus,
      onboardingCompleted: profile.onboardingCompleted,
      onboardingCompletedAt: profile.onboardingCompletedAt,
      onboardingCheckedCount: profile.onboardingCheckedCount,
      licenseState: profile.licenseState,
      npn: profile.npn,
      active: profile.active,
      approvedCarriersCount: profile.approvedCarriersCount,
      writingNumbersCount: profile.writingNumbersCount,
      approvedCarrierKeys: profile.approvedCarrierKeys,
      writingNumberKeys: profile.writingNumberKeys,
      labelNote:
        'Interpreted from iAgent Agent Passport & lifecycle fields (no separate "passport hood" field exists in the data model).',
    },
    downline: {
      directCount: subMembers.filter((m) => m.depth === 1).length,
      indirectCount: subMembers.filter((m) => m.depth > 1).length,
      totalCount: subMembers.length,
      activeCount: subMembers.filter((m) => m.active).length,
      onboardingCount: subMembers.filter((m) => !m.onboardingCompleted).length,
      members: subMembers,
    },
    tasks: {
      totalCount: taskItems.length,
      openCount: openTasks.length,
      overdueCount,
      dueTodayCount,
      upcomingCount: Math.max(0, openTasks.length - overdueCount - dueTodayCount),
      completedCount,
      items: taskItems,
    },
    appointments: {
      bookingsCount: 0,
      upcomingBookingsCount: 0,
      callTasksCount: callTasks.length,
      googleCalendarConnected: false,
      bookings: [],
      callTasks,
      externalCalendarNote:
        'Demo mode has no Postgres public_bookings table or Google Calendar OAuth connection.',
    },
    dataSources: DEMO_DATA_SOURCES,
    dataGaps: DEMO_DATA_GAPS,
    updatedAt: now.toISOString(),
  };
}

export function buildDemoDownlineOverview(
  activeUser: TeamMember,
  team: TeamMember[],
  clients: CrmClient[],
  tasks: CrmTask[]
): DownlineOverviewPayload {
  const tree = collectDownline(activeUser.id, team);
  const members: DownlineMemberSummary[] = tree
    .map(({ member }) => {
      const snap = buildDemoDownlineSnapshot(member.id, activeUser, team, clients, tasks)!;
      return {
        ...snap.profile,
        clientCount: snap.clients.totalCount,
        activeLeadsCount: snap.clients.activeLeadsCount,
        issuedCount: snap.clients.issuedCount,
        issuedMonthly: snap.clients.issuedMonthly,
        issuedAP: snap.clients.issuedAP,
        writingCount: snap.clients.writingCount,
        writingAP: snap.clients.writingAP,
        totalTrackedAP: snap.clients.totalTrackedAP,
        weeklyIssuedAP: snap.performance.currentWeek?.issuedAP || 0,
        monthlyIssuedAP: snap.performance.currentMonth?.issuedAP || 0,
        weeklyNewClients: snap.performance.currentWeek?.newClients || 0,
        monthlyNewClients: snap.performance.currentMonth?.newClients || 0,
        openTasksCount: snap.tasks.openCount,
        overdueTasksCount: snap.tasks.overdueCount,
        upcomingBookingsCount: snap.appointments.upcomingBookingsCount,
        callTasksCount: snap.appointments.callTasksCount,
        ownDownlineCount: snap.downline.totalCount,
        directDownlineCount: snap.downline.directCount,
        googleCalendarConnected: false,
        policyStatusCounts: snap.clients.policyStatusCounts,
      };
    })
    .sort((a, b) => b.issuedAP - a.issuedAP || b.clientCount - a.clientCount || a.name.localeCompare(b.name));

  const summary = members.reduce(
    (acc, m) => {
      acc.totalDownline += 1;
      if (m.active) acc.activeDownline += 1;
      if (m.depth === 1) acc.directCount += 1;
      else acc.indirectCount += 1;
      if (!m.onboardingCompleted) acc.onboardingCount += 1;
      acc.totalClients += m.clientCount;
      acc.totalIssuedPolicies += m.issuedCount;
      acc.totalIssuedAP += m.issuedAP;
      acc.totalWritingPolicies += m.writingCount;
      acc.totalWritingAP += m.writingAP;
      acc.totalOpenTasks += m.openTasksCount;
      acc.totalOverdueTasks += m.overdueTasksCount;
      acc.totalUpcomingBookings += m.upcomingBookingsCount;
      return acc;
    },
    {
      totalDownline: 0,
      activeDownline: 0,
      directCount: 0,
      indirectCount: 0,
      onboardingCount: 0,
      totalClients: 0,
      totalIssuedPolicies: 0,
      totalIssuedAP: 0,
      totalWritingPolicies: 0,
      totalWritingAP: 0,
      totalOpenTasks: 0,
      totalOverdueTasks: 0,
      totalUpcomingBookings: 0,
    }
  );

  return {
    agencyName: activeUser.agencyName || 'Demo Agency',
    viewerRole: activeUser.role,
    summary,
    members,
    dataSources: DEMO_DATA_SOURCES,
    dataGaps: DEMO_DATA_GAPS,
    updatedAt: new Date().toISOString(),
  };
}
