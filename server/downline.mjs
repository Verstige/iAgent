import { requireStarterAccess } from './billing.mjs';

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

const DATA_GAPS = [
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
  {
    key: 'customer_privacy_fields',
    title: 'Customer List Privacy Scope',
    detail:
      'Downline customer lists show CRM status, stage, policy/issued details, last activity type/date, and linked appointment timing. SSN, bank/routing details, health conditions, medications, free-text notes, call transcripts, and contact PII (phone, email, address, DOB) are intentionally excluded.',
  },
  {
    key: 'booking_client_link',
    title: 'Public Booking Matching',
    detail:
      'Tasks link to CRM customers by clientId. Public bookings (/book/:id) store only client name/contact without a clientId foreign key, so any booking shown on a customer row is flagged as a name match.',
  },
];

const DATA_SOURCES = {
  clients: 'clients table (owner_id = user.id)',
  customerList:
    'GET /api/downline/:memberId/clients — clients table (non-PHI/non-PII projection) joined with client.activity timestamps, tasks (linked by clientId), and public_bookings (flagged exact-name match)',
  analysis: 'Computed from clients table (stage, policy.carrierId, policy.monthlyPremium, source)',
  weeklyMonthlyPerformance:
    'Computed from clients table timestamps (policy.issuedPaidDate → effectiveDate → submittedDate → updatedAt for issued; submittedDate → createdAt for written; createdAt for new leads)',
  issuedPolicies: 'clients.data.policy (status, monthlyPremium, issuedPaidDate, effectiveDate, submittedDate, draftDay)',
  passportStatus:
    'users table (lifecycle_stage, licensed_status, onboarding_completed, onboarding_progress, license_state, npn, carrier_config, writing_numbers)',
  downlineCount: 'users table recursive upline_id hierarchy (cycle-safe, recursive own-downline across recruited agencies)',
  tasks: 'tasks table (owner_id = user.id)',
  appointments:
    'public_bookings table (agent_id = user.id) + open call tasks from tasks table + boolean calendar_connections check',
};

export function hasDownlineAccess(user) {
  if (!user) return false;
  return Boolean(
    user.role === 'owner' || user.role === 'leader' || user.isLeader
  );
}

export function normalizeAgency(value) {
  const s = String(value || '').trim().toLowerCase();
  return s || 'independent agency';
}

export function isSameAgency(a, b) {
  return normalizeAgency(a) === normalizeAgency(b);
}

function toDateKey(raw) {
  if (!raw) return '';
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return '';
    return `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}-${String(raw.getDate()).padStart(2, '0')}`;
  }
  const s = String(raw).trim();
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
}

function parseLocalDateKey(dateKey) {
  const m = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function startOfWeekMonday(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function formatShortMonthDay(date) {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatMonthLabel(year, monthIndex) {
  return new Date(year, monthIndex, 1).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}

function getMonthlyPremium(client) {
  const n = Number(client?.policy?.monthlyPremium || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function getAnnualAP(client) {
  return Math.round(getMonthlyPremium(client) * 12);
}

function isIssuedClient(client) {
  const policyStatus = String(client?.policy?.status || '').toLowerCase();
  if (policyStatus === 'lapsed' || policyStatus === 'declined') return false;
  if (policyStatus === 'issued') return true;
  if (policyStatus && ['quoting', 'submitted', 'pending_uw', 'approved'].includes(policyStatus)) {
    return false;
  }
  return String(client?.stage || '').toLowerCase() === 'issued';
}

function isWritingClient(client) {
  if (isIssuedClient(client)) return false;
  const policyStatus = String(client?.policy?.status || '').toLowerCase();
  if (policyStatus === 'lapsed' || policyStatus === 'declined') return false;
  const stage = String(client?.stage || '').toLowerCase();
  return (
    stage === 'app_submitted' ||
    stage === 'pending_uw' ||
    policyStatus === 'submitted' ||
    policyStatus === 'pending_uw' ||
    policyStatus === 'approved'
  );
}

function derivePolicyStatus(client) {
  const raw = String(client?.policy?.status || '').toLowerCase();
  if (POLICY_STATUSES.includes(raw)) return raw;
  const stage = String(client?.stage || '').toLowerCase();
  if (stage === 'issued') return 'issued';
  if (stage === 'pending_uw') return 'pending_uw';
  if (stage === 'app_submitted') return 'submitted';
  if (stage === 'quoted') return 'quoting';
  return null;
}

function resolveIssuedDate(client, rowUpdatedAt) {
  const paid = toDateKey(client?.policy?.issuedPaidDate);
  if (paid) return { dateKey: paid, source: 'issuedPaidDate' };
  const eff = toDateKey(client?.policy?.effectiveDate);
  if (eff) return { dateKey: eff, source: 'effectiveDate' };
  const sub = toDateKey(client?.policy?.submittedDate);
  if (sub) return { dateKey: sub, source: 'submittedDate' };
  const upd = toDateKey(client?.updatedAt || rowUpdatedAt);
  return { dateKey: upd, source: upd ? 'updatedAt' : 'unknown' };
}

function resolveWrittenDate(client, rowUpdatedAt) {
  return (
    toDateKey(client?.policy?.submittedDate) ||
    toDateKey(client?.createdAt) ||
    toDateKey(client?.updatedAt || rowUpdatedAt)
  );
}

function resolveCreatedDate(client, rowUpdatedAt) {
  return toDateKey(client?.createdAt) || toDateKey(client?.updatedAt || rowUpdatedAt);
}

export function sanitizeUserProfile(row, { depth = 0, uplineName = null } = {}) {
  const onboardingProgress = row.onboarding_progress || { checkedIds: [] };
  const checkedIds = Array.isArray(onboardingProgress.checkedIds)
    ? onboardingProgress.checkedIds
    : [];
  const carrierConfig =
    row.carrier_config && typeof row.carrier_config === 'object' ? row.carrier_config : {};
  const writingNumbers =
    row.writing_numbers && typeof row.writing_numbers === 'object' ? row.writing_numbers : {};
  const approvedCarrierKeys = Object.entries(carrierConfig)
    .filter(([, entry]) => Boolean(entry?.approved))
    .map(([key]) => key);
  const writingNumberKeys = Object.entries(writingNumbers)
    .filter(([, val]) => String(val || '').trim().length > 0)
    .map(([key]) => key);

  return {
    id: row.id,
    name: row.name || 'Unnamed User',
    email: row.email || '',
    phone: row.phone || '',
    npn: row.npn || '',
    role: row.role || 'agent',
    uplineId: row.upline_id || null,
    uplineName: uplineName || null,
    depth,
    agencyName: row.agency_name || 'Independent Agency',
    active: Boolean(row.active),
    avatarData: row.avatar_data || '',
    licenseState: row.license_state || '',
    licensedStatus: row.licensed_status || 'unlicensed',
    lifecycleStage: row.lifecycle_stage || (row.onboarding_completed ? 'active' : 'onboarding'),
    onboardingCompleted: Boolean(row.onboarding_completed),
    onboardingCompletedAt: row.onboarding_completed_at
      ? new Date(row.onboarding_completed_at).toISOString()
      : null,
    onboardingCheckedCount: checkedIds.length,
    approvedCarriersCount: approvedCarrierKeys.length,
    writingNumbersCount: writingNumberKeys.length,
    approvedCarrierKeys,
    writingNumberKeys,
    joinedAt: row.created_at ? toDateKey(row.created_at) : '',
  };
}

function normalizeNameKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function toTimestampMs(raw) {
  if (!raw) return 0;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0).getTime();
  }
  const ms = new Date(s).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function buildBookingTimestamp(dateKey, timeStr) {
  if (!dateKey) return 0;
  const [y, m, d] = dateKey.split('-').map(Number);
  const tm = String(timeStr || '').match(/(\d{1,2}):(\d{2})/);
  const hh = tm ? Math.min(23, Math.max(0, Number(tm[1]))) : 9;
  const mm = tm ? Math.min(59, Math.max(0, Number(tm[2]))) : 0;
  return new Date(y, m - 1, d, hh, mm, 0).getTime();
}

function deriveLastActivity(client, rowUpdatedAt) {
  let bestMs = 0;
  let bestIso = '';
  let bestType = null;

  const consider = (raw, type) => {
    const ms = toTimestampMs(raw);
    if (ms > bestMs) {
      bestMs = ms;
      bestIso = new Date(ms).toISOString();
      bestType = type;
    }
  };

  if (Array.isArray(client?.activity)) {
    for (const a of client.activity) {
      if (!a || typeof a !== 'object') continue;
      const t = String(a.type || 'note').toLowerCase();
      const allowed = ['note', 'call', 'sms', 'email', 'walkthrough', 'stage', 'policy', 'task'].includes(t)
        ? t
        : 'note';
      consider(a.timestamp, allowed);
    }
  }
  if (Array.isArray(client?.aiCalls)) {
    for (const ac of client.aiCalls) {
      if (!ac || typeof ac !== 'object') continue;
      consider(ac.createdAt, 'ai_call');
    }
  }
  if (bestMs === 0) {
    consider(client?.updatedAt || rowUpdatedAt, 'updated');
  } else {
    const updMs = toTimestampMs(client?.updatedAt || rowUpdatedAt);
    if (updMs > bestMs + 60_000) {
      consider(client?.updatedAt || rowUpdatedAt, 'updated');
    }
  }

  return {
    lastActivityAt: bestIso || null,
    lastActivityType: bestType,
  };
}

function buildClientScheduleIndex(taskRows = [], bookingRows = [], now = new Date()) {
  const todayKey = toDateKey(now);
  const tasksByClientId = new Map();
  const bookingsByName = new Map();

  for (const row of taskRows) {
    const t = row?.data && typeof row.data === 'object' ? row.data : {};
    const cid = t.clientId ? String(t.clientId).trim() : '';
    if (!cid) continue;
    const list = tasksByClientId.get(cid) || [];
    list.push({
      id: String(t.id || row?.id || ''),
      dueDate: toDateKey(t.dueDate),
      dueTime: String(t.dueTime || ''),
      category: String(t.category || 'general'),
      completed: Boolean(t.completed),
      priority: ['high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium',
      createdAt: t.createdAt || (row?.updated_at ? new Date(row.updated_at).toISOString() : ''),
    });
    tasksByClientId.set(cid, list);
  }

  for (const b of bookingRows) {
    const key = normalizeNameKey(b.client_name);
    if (!key) continue;
    const list = bookingsByName.get(key) || [];
    const dateKey = toDateKey(b.booking_date);
    list.push({
      id: String(b.id || ''),
      bookingDate: dateKey,
      bookingTime: String(b.booking_time || ''),
      status: String(b.status || 'confirmed'),
      ts: buildBookingTimestamp(dateKey, b.booking_time),
    });
    bookingsByName.set(key, list);
  }

  const getScheduleForClient = (clientId, clientName) => {
    const linkedTasks = tasksByClientId.get(clientId) || [];
    const openTasks = linkedTasks.filter((t) => !t.completed);
    const openTasksCount = openTasks.length;

    const upcomingTasks = openTasks
      .filter((t) => t.dueDate)
      .sort((a, b) => {
        const aCall = a.category === 'call' ? 0 : 1;
        const bCall = b.category === 'call' ? 0 : 1;
        const aPast = a.dueDate < todayKey ? 0 : 1;
        const bPast = b.dueDate < todayKey ? 0 : 1;
        if (aPast !== bPast) return bPast - aPast; // prefer today/future before overdue
        if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (aCall !== bCall) return aCall - bCall;
        return String(a.dueTime || '').localeCompare(String(b.dueTime || ''));
      });

    const nameKey = normalizeNameKey(clientName);
    const matchedBookings = (nameKey ? bookingsByName.get(nameKey) || [] : []).filter(
      (b) => b.status !== 'cancelled' && b.bookingDate
    );
    const upcomingBookings = matchedBookings
      .filter((b) => b.bookingDate >= todayKey)
      .sort((a, b) => a.ts - b.ts);
    const pastBookings = matchedBookings
      .filter((b) => b.bookingDate < todayKey)
      .sort((a, b) => b.ts - a.ts);

    const pastCompletedCalls = linkedTasks
      .filter((t) => t.completed && t.category === 'call' && t.dueDate)
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate));

    let nextAppointmentAt = null;
    let nextAppointmentTime = '';
    let nextAppointmentKind = null;
    let nextAppointmentStatus = null;
    let nextAppointmentSource = null;

    const nextTask = upcomingTasks.find((t) => t.dueDate >= todayKey && t.category === 'call')
      || upcomingTasks.find((t) => t.dueDate >= todayKey)
      || upcomingTasks[0];
    const nextBooking = upcomingBookings[0];

    const pickBooking =
      nextBooking &&
      (!nextTask || nextTask.dueDate < todayKey || nextBooking.bookingDate <= nextTask.dueDate);

    if (pickBooking) {
      nextAppointmentAt = nextBooking.bookingDate;
      nextAppointmentTime = nextBooking.bookingTime;
      nextAppointmentKind = 'booking';
      nextAppointmentStatus = nextBooking.status;
      nextAppointmentSource = 'booking_name_match';
    } else if (nextTask) {
      nextAppointmentAt = nextTask.dueDate;
      nextAppointmentTime = nextTask.dueTime;
      nextAppointmentKind = nextTask.category === 'call' ? 'call_task' : 'task';
      nextAppointmentStatus =
        nextTask.dueDate < todayKey ? 'overdue' : nextTask.dueDate === todayKey ? 'today' : 'upcoming';
      nextAppointmentSource = 'client_id_task';
    }

    let lastAppointmentAt = null;
    if (pastBookings[0] && pastCompletedCalls[0]) {
      lastAppointmentAt =
        pastBookings[0].bookingDate >= pastCompletedCalls[0].dueDate
          ? pastBookings[0].bookingDate
          : pastCompletedCalls[0].dueDate;
    } else if (pastBookings[0]) {
      lastAppointmentAt = pastBookings[0].bookingDate;
    } else if (pastCompletedCalls[0]) {
      lastAppointmentAt = pastCompletedCalls[0].dueDate;
    }

    return {
      openTasksCount,
      nextAppointmentAt,
      nextAppointmentTime,
      nextAppointmentKind,
      nextAppointmentStatus,
      nextAppointmentSource,
      lastAppointmentAt,
    };
  };

  return { getScheduleForClient };
}

/**
 * Privacy-safe CRM customer projection for leader downline views.
 * Explicitly excludes SSN, bank/routing, DOB, address, phone, email, health conditions,
 * medications, free-text notes, and call transcripts.
 */
export function sanitizeClientRow(row, scheduleIndex) {
  const c = row?.data && typeof row.data === 'object' ? row.data : {};
  const cid = String(c.id || row?.id || '');
  const name = String(c.name || 'Unnamed Client');
  const stage = PIPELINE_STAGES.includes(c.stage) ? c.stage : 'new_lead';
  const monthlyPrem = getMonthlyPremium(c);
  const ap = getAnnualAP(c);
  const policyStatus = derivePolicyStatus(c);
  const { lastActivityAt, lastActivityType } = deriveLastActivity(c, row?.updated_at);
  const schedule = scheduleIndex
    ? scheduleIndex.getScheduleForClient(cid, name)
    : {
        openTasksCount: 0,
        nextAppointmentAt: null,
        nextAppointmentTime: '',
        nextAppointmentKind: null,
        nextAppointmentStatus: null,
        nextAppointmentSource: null,
        lastAppointmentAt: null,
      };

  return {
    id: cid,
    name,
    state: String(c.state || '').toUpperCase().slice(0, 2),
    stage,
    goal: String(c.goal || ''),
    source: String(c.source || 'Unspecified').trim() || 'Unspecified',
    coverageAmount: Number(c.policy?.coverageAmount || c.coverageAmount || 0) || 0,
    monthlyPremium: Number(monthlyPrem.toFixed(2)),
    annualizedAP: ap,
    carrierId: String(c.policy?.carrierId || c.recommendedCarrierId || ''),
    productName: String(c.policy?.productName || c.recommendedProduct || ''),
    policyStatus: policyStatus || null,
    policyNumber: String(c.policy?.policyNumber || ''),
    draftDay: String(c.policy?.draftDay || ''),
    submittedDate: toDateKey(c.policy?.submittedDate),
    effectiveDate: toDateKey(c.policy?.effectiveDate),
    issuedPaidDate: toDateKey(c.policy?.issuedPaidDate),
    lastActivityAt,
    lastActivityType,
    openTasksCount: schedule.openTasksCount,
    nextAppointmentAt: schedule.nextAppointmentAt,
    nextAppointmentTime: schedule.nextAppointmentTime,
    nextAppointmentKind: schedule.nextAppointmentKind,
    nextAppointmentStatus: schedule.nextAppointmentStatus,
    nextAppointmentSource: schedule.nextAppointmentSource,
    lastAppointmentAt: schedule.lastAppointmentAt,
    updatedAt: c.updatedAt || (row?.updated_at ? new Date(row.updated_at).toISOString() : ''),
    createdAt: c.createdAt || '',
  };
}

const STAGE_SORT_RANK = new Map(PIPELINE_STAGES.map((s, i) => [s, i]));

export function buildMemberClientsPayload({
  clientRows = [],
  taskRows = [],
  bookingRows = [],
  query = {},
  now = new Date(),
}) {
  const scheduleIndex = buildClientScheduleIndex(taskRows, bookingRows, now);
  const stageCounts = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0]));
  const policyStatusCounts = Object.fromEntries(POLICY_STATUSES.map((s) => [s, 0]));

  const allItems = clientRows.map((row) => {
    const item = sanitizeClientRow(row, scheduleIndex);
    stageCounts[item.stage] = (stageCounts[item.stage] || 0) + 1;
    if (item.policyStatus) {
      policyStatusCounts[item.policyStatus] = (policyStatusCounts[item.policyStatus] || 0) + 1;
    }
    return item;
  });

  const q = String(query.q || '').trim().toLowerCase();
  const stageFilter = String(query.stage || 'all').trim().toLowerCase();
  const policyFilter = String(query.policyStatus || 'all').trim().toLowerCase();
  const sortKey = ['last_activity', 'name', 'stage', 'ap', 'next_appt', 'issued_date'].includes(
    String(query.sort || '')
  )
    ? String(query.sort)
    : 'last_activity';
  const defaultDir = sortKey === 'name' || sortKey === 'next_appt' ? 'asc' : 'desc';
  const dir = query.dir === 'asc' || query.dir === 'desc' ? query.dir : defaultDir;
  const mult = dir === 'asc' ? 1 : -1;

  const filtered = allItems.filter((item) => {
    if (stageFilter && stageFilter !== 'all' && item.stage !== stageFilter) return false;
    if (policyFilter && policyFilter !== 'all') {
      if (policyFilter === 'issued_only') {
        if (item.policyStatus !== 'issued' && item.stage !== 'issued') return false;
      } else if (policyFilter === 'declined_lapsed') {
        if (item.policyStatus !== 'declined' && item.policyStatus !== 'lapsed') return false;
      } else if (policyFilter === 'none') {
        if (item.policyStatus) return false;
      } else if (item.policyStatus !== policyFilter) {
        return false;
      }
    }
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.state.toLowerCase().includes(q) ||
      item.source.toLowerCase().includes(q) ||
      item.carrierId.toLowerCase().includes(q) ||
      item.productName.toLowerCase().includes(q) ||
      item.policyNumber.toLowerCase().includes(q) ||
      item.stage.toLowerCase().includes(q) ||
      (item.policyStatus || '').toLowerCase().includes(q)
    );
  });

  filtered.sort((a, b) => {
    let cmp = 0;
    if (sortKey === 'name') {
      cmp = a.name.localeCompare(b.name);
    } else if (sortKey === 'stage') {
      cmp = (STAGE_SORT_RANK.get(a.stage) ?? -1) - (STAGE_SORT_RANK.get(b.stage) ?? -1);
    } else if (sortKey === 'ap') {
      cmp = a.annualizedAP - b.annualizedAP || a.monthlyPremium - b.monthlyPremium;
    } else if (sortKey === 'issued_date') {
      const aD = a.issuedPaidDate || a.effectiveDate || a.submittedDate || '';
      const bD = b.issuedPaidDate || b.effectiveDate || b.submittedDate || '';
      if (!aD && bD) return 1;
      if (aD && !bD) return -1;
      cmp = aD.localeCompare(bD);
    } else if (sortKey === 'next_appt') {
      const aD = a.nextAppointmentAt || '';
      const bD = b.nextAppointmentAt || '';
      if (!aD && bD) return 1;
      if (aD && !bD) return -1;
      cmp = `${aD} ${a.nextAppointmentTime || ''}`.localeCompare(
        `${bD} ${b.nextAppointmentTime || ''}`
      );
    } else {
      cmp = String(a.lastActivityAt || a.updatedAt || '').localeCompare(
        String(b.lastActivityAt || b.updatedAt || '')
      );
    }
    if (cmp !== 0) return cmp * mult;
    return a.name.localeCompare(b.name);
  });

  const rawLimit = Number(query.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(250, Math.round(rawLimit)) : 50;
  const rawOffset = Number(query.offset);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.round(rawOffset) : 0;

  return {
    totalCount: allItems.length,
    filteredCount: filtered.length,
    limit,
    offset,
    hasMore: offset + limit < filtered.length,
    stageCounts,
    policyStatusCounts,
    items: filtered.slice(offset, offset + limit),
    sort: sortKey,
    dir,
  };
}

export function buildMemberAnalytics({
  clientRows = [],
  taskRows = [],
  bookingRows = [],
  now = new Date(),
}) {
  const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toDateKey(todayDate);
  const scheduleIndex = buildClientScheduleIndex(taskRows, bookingRows, now);

  // Stage & policy status counts
  const stageCounts = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0]));
  const policyStatusCounts = Object.fromEntries(POLICY_STATUSES.map((s) => [s, 0]));
  const carrierMap = new Map();
  const sourceMap = new Map();

  let issuedCount = 0;
  let issuedMonthly = 0;
  let issuedAP = 0;
  let writingCount = 0;
  let writingAP = 0;
  let totalTrackedAP = 0;
  let confirmedPaidDateCount = 0;
  let missingPaidDateCount = 0;

  const issuedPolicies = [];
  const pipelinePolicies = [];
  const clientNameById = new Map();

  // Build 8 weekly buckets (Mon–Sun) ending in current week
  const curWeekStart = startOfWeekMonday(todayDate);
  const weekly = [];
  for (let i = 7; i >= 0; i -= 1) {
    const start = addDays(curWeekStart, -i * 7);
    const end = addDays(start, 6);
    weekly.push({
      key: toDateKey(start),
      start: toDateKey(start),
      end: toDateKey(end),
      label: `${formatShortMonthDay(start)}–${formatShortMonthDay(end)}`,
      newClients: 0,
      writtenCount: 0,
      issuedCount: 0,
      writingAP: 0,
      issuedAP: 0,
    });
  }

  // Build 6 monthly buckets ending in current month
  const monthly = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(todayDate.getFullYear(), todayDate.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    monthly.push({
      key,
      label: formatMonthLabel(d.getFullYear(), d.getMonth()),
      newClients: 0,
      writtenCount: 0,
      issuedCount: 0,
      writingAP: 0,
      issuedAP: 0,
    });
  }
  const monthByKey = new Map(monthly.map((m) => [m.key, m]));

  const findWeekBucket = (dateKey) => {
    if (!dateKey) return null;
    for (const w of weekly) {
      if (dateKey >= w.start && dateKey <= w.end) return w;
    }
    return null;
  };

  const recentClients = [];

  for (const row of clientRows) {
    const c = row?.data && typeof row.data === 'object' ? row.data : {};
    const cid = String(c.id || row?.id || '');
    if (cid && c.name) clientNameById.set(cid, String(c.name));

    const stage = PIPELINE_STAGES.includes(c.stage) ? c.stage : 'new_lead';
    stageCounts[stage] += 1;

    const source = String(c.source || 'Unspecified').trim() || 'Unspecified';
    sourceMap.set(source, (sourceMap.get(source) || 0) + 1);

    const issued = isIssuedClient(c);
    const writing = isWritingClient(c);
    const monthlyPrem = getMonthlyPremium(c);
    const ap = getAnnualAP(c);
    totalTrackedAP += ap;

    const policyStatus = derivePolicyStatus(c);
    if (policyStatus) {
      policyStatusCounts[policyStatus] += 1;
    }

    if (ap > 0 || c.policy?.carrierId) {
      const carrierId = String(c.policy?.carrierId || c.recommendedCarrierId || 'unknown');
      const cur = carrierMap.get(carrierId) || { carrierId, count: 0, ap: 0 };
      cur.count += 1;
      cur.ap += ap;
      carrierMap.set(carrierId, cur);
    }

    // Weekly / Monthly roll-ups
    const createdKey = resolveCreatedDate(c, row?.updated_at);
    const createdWeek = findWeekBucket(createdKey);
    if (createdWeek) createdWeek.newClients += 1;
    const createdMonth = createdKey ? monthByKey.get(createdKey.slice(0, 7)) : null;
    if (createdMonth) createdMonth.newClients += 1;

    if (issued) {
      issuedCount += 1;
      issuedMonthly += monthlyPrem;
      issuedAP += ap;

      const resolved = resolveIssuedDate(c, row?.updated_at);
      if (resolved.source === 'issuedPaidDate') confirmedPaidDateCount += 1;
      else missingPaidDateCount += 1;

      const iw = findWeekBucket(resolved.dateKey);
      if (iw) {
        iw.issuedCount += 1;
        iw.issuedAP += ap;
      }
      const im = resolved.dateKey ? monthByKey.get(resolved.dateKey.slice(0, 7)) : null;
      if (im) {
        im.issuedCount += 1;
        im.issuedAP += ap;
      }

      issuedPolicies.push({
        clientId: cid,
        clientName: String(c.name || 'Unnamed Client'),
        carrierId: String(c.policy?.carrierId || c.recommendedCarrierId || ''),
        productName: String(c.policy?.productName || c.recommendedProduct || ''),
        policyNumber: String(c.policy?.policyNumber || ''),
        coverageAmount: Number(c.policy?.coverageAmount || c.coverageAmount || 0) || 0,
        monthlyPremium: Number(monthlyPrem.toFixed(2)),
        annualizedAP: ap,
        draftDay: String(c.policy?.draftDay || ''),
        effectiveDate: toDateKey(c.policy?.effectiveDate),
        submittedDate: toDateKey(c.policy?.submittedDate),
        issuedPaidDate: toDateKey(c.policy?.issuedPaidDate),
        dateSource: resolved.source,
        status: policyStatus || 'issued',
      });
    } else if (writing) {
      writingCount += 1;
      writingAP += ap;

      const wKey = resolveWrittenDate(c, row?.updated_at);
      const ww = findWeekBucket(wKey);
      if (ww) {
        ww.writtenCount += 1;
        ww.writingAP += ap;
      }
      const wm = wKey ? monthByKey.get(wKey.slice(0, 7)) : null;
      if (wm) {
        wm.writtenCount += 1;
        wm.writingAP += ap;
      }

      pipelinePolicies.push({
        clientId: cid,
        clientName: String(c.name || 'Unnamed Client'),
        carrierId: String(c.policy?.carrierId || c.recommendedCarrierId || ''),
        productName: String(c.policy?.productName || c.recommendedProduct || ''),
        policyNumber: String(c.policy?.policyNumber || ''),
        coverageAmount: Number(c.policy?.coverageAmount || c.coverageAmount || 0) || 0,
        monthlyPremium: Number(monthlyPrem.toFixed(2)),
        annualizedAP: ap,
        draftDay: String(c.policy?.draftDay || ''),
        effectiveDate: toDateKey(c.policy?.effectiveDate),
        submittedDate: toDateKey(c.policy?.submittedDate),
        issuedPaidDate: '',
        dateSource: 'submittedDate',
        status: policyStatus || 'submitted',
      });
    } else if (policyStatus) {
      pipelinePolicies.push({
        clientId: cid,
        clientName: String(c.name || 'Unnamed Client'),
        carrierId: String(c.policy?.carrierId || c.recommendedCarrierId || ''),
        productName: String(c.policy?.productName || c.recommendedProduct || ''),
        policyNumber: String(c.policy?.policyNumber || ''),
        coverageAmount: Number(c.policy?.coverageAmount || c.coverageAmount || 0) || 0,
        monthlyPremium: Number(monthlyPrem.toFixed(2)),
        annualizedAP: ap,
        draftDay: String(c.policy?.draftDay || ''),
        effectiveDate: toDateKey(c.policy?.effectiveDate),
        submittedDate: toDateKey(c.policy?.submittedDate),
        issuedPaidDate: '',
        dateSource: 'updatedAt',
        status: policyStatus,
      });
    }

    // Sanitized client record (NO SSN, NO bank info, NO health conditions, NO medications, NO contact PII)
    recentClients.push(sanitizeClientRow(row, scheduleIndex));
  }

  recentClients.sort((a, b) =>
    String(b.lastActivityAt || b.updatedAt || '').localeCompare(
      String(a.lastActivityAt || a.updatedAt || '')
    )
  );
  issuedPolicies.sort((a, b) =>
    String(b.issuedPaidDate || b.effectiveDate || b.submittedDate).localeCompare(
      String(a.issuedPaidDate || a.effectiveDate || a.submittedDate)
    )
  );
  pipelinePolicies.sort((a, b) => b.annualizedAP - a.annualizedAP);

  const totalClients = clientRows.length;
  const activeLeadsCount = Math.max(0, totalClients - issuedCount);
  const writtenOrIssuedCount = issuedCount + writingCount;
  const writeRatePct = totalClients > 0 ? Math.round((writtenOrIssuedCount / totalClients) * 100) : 0;
  const issueRatePct = totalClients > 0 ? Math.round((issuedCount / totalClients) * 100) : 0;
  const avgCaseSizeAP =
    writtenOrIssuedCount > 0 ? Math.round((issuedAP + writingAP) / writtenOrIssuedCount) : 0;

  const carrierTotalAP = Array.from(carrierMap.values()).reduce((s, r) => s + r.ap, 0);
  const carrierMix = Array.from(carrierMap.values())
    .map((r) => ({
      ...r,
      sharePct: carrierTotalAP > 0 ? Math.round((r.ap / carrierTotalAP) * 100) : 0,
    }))
    .sort((a, b) => b.ap - a.ap || b.count - a.count);

  const sourceMix = Array.from(sourceMap.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));

  const stageFunnel = PIPELINE_STAGES.map((stage) => ({
    stage,
    count: stageCounts[stage],
    pct: totalClients > 0 ? Math.round((stageCounts[stage] / totalClients) * 100) : 0,
  }));

  // Tasks breakdown
  const tasks = [];
  let openCount = 0;
  let overdueCount = 0;
  let dueTodayCount = 0;
  let upcomingCount = 0;
  let completedCount = 0;
  const callTasks = [];

  for (const row of taskRows) {
    const t = row?.data && typeof row.data === 'object' ? row.data : {};
    const completed = Boolean(t.completed);
    const dueDateKey = toDateKey(t.dueDate);
    if (completed) {
      completedCount += 1;
    } else {
      openCount += 1;
      if (dueDateKey && dueDateKey < todayKey) overdueCount += 1;
      else if (dueDateKey && dueDateKey === todayKey) dueTodayCount += 1;
      else upcomingCount += 1;
    }

    const item = {
      id: String(t.id || row?.id || ''),
      title: String(t.title || 'Untitled task'),
      dueDate: dueDateKey,
      dueTime: String(t.dueTime || ''),
      priority: ['high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium',
      category: String(t.category || 'general'),
      completed,
      linkedClientName: t.clientId ? clientNameById.get(String(t.clientId)) || null : null,
      createdAt: t.createdAt || (row?.updated_at ? new Date(row.updated_at).toISOString() : ''),
    };
    tasks.push(item);
    if (!completed && item.category === 'call') {
      callTasks.push(item);
    }
  }

  tasks.sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
  });
  callTasks.sort((a, b) =>
    String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'))
  );

  // Public bookings (appointments)
  const bookings = bookingRows
    .map((b) => ({
      id: String(b.id || ''),
      clientName: String(b.client_name || 'Lead'),
      bookingDate: toDateKey(b.booking_date),
      bookingTime: String(b.booking_time || ''),
      status: String(b.status || 'confirmed'),
      notes: String(b.notes || '').slice(0, 240),
      createdAt: b.created_at ? new Date(b.created_at).toISOString() : '',
    }))
    .sort((a, b) => {
      const aKey = `${a.bookingDate || '9999-99-99'} ${a.bookingTime || ''}`;
      const bKey = `${b.bookingDate || '9999-99-99'} ${b.bookingTime || ''}`;
      return aKey.localeCompare(bKey);
    });

  const upcomingBookingsCount = bookings.filter(
    (b) => b.status !== 'cancelled' && (!b.bookingDate || b.bookingDate >= todayKey)
  ).length;

  const currentWeek = weekly[weekly.length - 1];
  const previousWeek = weekly[weekly.length - 2];
  const currentMonth = monthly[monthly.length - 1];
  const previousMonth = monthly[monthly.length - 2];

  return {
    clients: {
      totalCount: totalClients,
      activeLeadsCount,
      issuedCount,
      writingCount,
      totalTrackedAP,
      issuedMonthly: Number(issuedMonthly.toFixed(2)),
      issuedAP,
      writingAP,
      stageCounts,
      policyStatusCounts,
      recentClients: recentClients.slice(0, 50),
    },
    analysis: {
      writeRatePct,
      issueRatePct,
      avgCaseSizeAP,
      carrierMix,
      sourceMix,
      stageFunnel,
    },
    performance: {
      currentWeek,
      previousWeek,
      currentMonth,
      previousMonth,
      weekly,
      monthly,
      missingIssuedPaidDatesCount: missingPaidDateCount,
    },
    issuedAndPolicies: {
      issuedPolicies,
      pipelinePolicies: pipelinePolicies.slice(0, 50),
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
    tasks: {
      totalCount: tasks.length,
      openCount,
      overdueCount,
      dueTodayCount,
      upcomingCount,
      completedCount,
      items: tasks.slice(0, 100),
    },
    appointments: {
      bookingsCount: bookings.length,
      upcomingBookingsCount,
      callTasksCount: callTasks.length,
      bookings,
      callTasks: callTasks.slice(0, 50),
    },
  };
}

/**
 * Cycle-safe recursive downline lookup scoped strictly to the requester's own upline tree.
 * Includes recruited agency owners and all descendants beneath them regardless of agency_name.
 * Returns ONLY explicit non-compensation columns.
 */
export async function queryAuthorizedDownlineTree(pool, rootUserId) {
  const res = await pool.query(
    `
    WITH RECURSIVE tree AS (
      SELECT id, upline_id, 0 AS depth, ARRAY[id] AS path
      FROM users
      WHERE id = $1
      UNION ALL
      SELECT u.id, u.upline_id, t.depth + 1, t.path || u.id
      FROM users u
      INNER JOIN tree t ON u.upline_id = t.id
      WHERE NOT (u.id = ANY(t.path))
    )
    SELECT
      u.id,
      u.name,
      u.email,
      u.phone,
      u.npn,
      u.role,
      u.upline_id,
      u.agency_name,
      u.active,
      u.onboarding_completed,
      u.onboarding_completed_at,
      u.onboarding_progress,
      u.license_state,
      u.licensed_status,
      u.lifecycle_stage,
      u.writing_numbers,
      u.carrier_config,
      u.avatar_data,
      u.created_at,
      t.depth
    FROM tree t
    INNER JOIN users u ON u.id = t.id
    WHERE t.depth > 0
    ORDER BY t.depth ASC, u.name ASC
    `,
    [rootUserId]
  );
  return res.rows;
}

function buildSubtreeCounts(rows, rootId) {
  const childrenByParent = new Map();
  for (const r of rows) {
    const pid = r.upline_id || '';
    const arr = childrenByParent.get(pid) || [];
    arr.push(r.id);
    childrenByParent.set(pid, arr);
  }

  const countSubtree = (id, visited = new Set()) => {
    if (visited.has(id)) return 0;
    visited.add(id);
    const direct = childrenByParent.get(id) || [];
    let total = 0;
    for (const childId of direct) {
      total += 1 + countSubtree(childId, visited);
    }
    return total;
  };

  const result = new Map();
  for (const r of rows) {
    result.set(r.id, {
      directDownlineCount: (childrenByParent.get(r.id) || []).length,
      ownDownlineCount: countSubtree(r.id),
    });
  }
  result.set(rootId, {
    directDownlineCount: (childrenByParent.get(rootId) || []).length,
    ownDownlineCount: rows.length,
  });
  return result;
}

export function mountDownline(app, pool, requireDb, requireAuth) {
  const guard = [requireDb, requireAuth];
  const detailedViewGate = requireStarterAccess(pool, {
    code: 'downline_upgrade_required',
    error: 'Detailed member snapshots and CRM views require Starter ($49.99/month) or higher. Free includes basic downline monitoring.',
  });

  // GET /api/downline — leader/owner scoped downline overview (no compensation levels)
  app.get('/api/downline', ...guard, async (req, res) => {
    if (!hasDownlineAccess(req.user)) {
      return res.status(403).json({ error: 'Leader or agency access required.' });
    }
    try {
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const memberRows = await queryAuthorizedDownlineTree(pool, req.user.id);
      const memberIds = memberRows.map((r) => r.id);

      const userNameMap = new Map([[req.user.id, req.user.name]]);
      for (const r of memberRows) userNameMap.set(r.id, r.name);

      const subtreeCounts = buildSubtreeCounts(memberRows, req.user.id);

      if (memberIds.length === 0) {
        return res.json({
          agencyName,
          viewerRole: req.user.role,
          summary: {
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
          },
          members: [],
          dataSources: DATA_SOURCES,
          dataGaps: DATA_GAPS,
          updatedAt: new Date().toISOString(),
        });
      }

      const [clientsQ, tasksQ, bookingsQ, calQ] = await Promise.all([
        pool.query(
          'SELECT id, owner_id, data, updated_at FROM clients WHERE owner_id = ANY($1::text[])',
          [memberIds]
        ),
        pool.query(
          'SELECT id, owner_id, data, updated_at FROM tasks WHERE owner_id = ANY($1::text[])',
          [memberIds]
        ),
        pool.query(
          'SELECT id, agent_id, client_name, booking_date, booking_time, notes, status, created_at FROM public_bookings WHERE agent_id = ANY($1::text[])',
          [memberIds]
        ),
        pool.query(
          'SELECT user_id FROM calendar_connections WHERE user_id = ANY($1::text[])',
          [memberIds]
        ),
      ]);

      const clientsByOwner = new Map();
      for (const row of clientsQ.rows) {
        const arr = clientsByOwner.get(row.owner_id) || [];
        arr.push(row);
        clientsByOwner.set(row.owner_id, arr);
      }
      const tasksByOwner = new Map();
      for (const row of tasksQ.rows) {
        const arr = tasksByOwner.get(row.owner_id) || [];
        arr.push(row);
        tasksByOwner.set(row.owner_id, arr);
      }
      const bookingsByAgent = new Map();
      for (const row of bookingsQ.rows) {
        const arr = bookingsByAgent.get(row.agent_id) || [];
        arr.push(row);
        bookingsByAgent.set(row.agent_id, arr);
      }
      const calConnectedSet = new Set(calQ.rows.map((r) => r.user_id));

      const now = new Date();
      const members = memberRows.map((row) => {
        const profile = sanitizeUserProfile(row, {
          depth: Number(row.depth) || 1,
          uplineName: row.upline_id ? userNameMap.get(row.upline_id) || null : null,
        });
        const analytics = buildMemberAnalytics({
          clientRows: clientsByOwner.get(row.id) || [],
          taskRows: tasksByOwner.get(row.id) || [],
          bookingRows: bookingsByAgent.get(row.id) || [],
          now,
        });
        const subCounts = subtreeCounts.get(row.id) || {
          directDownlineCount: 0,
          ownDownlineCount: 0,
        };
        return {
          ...profile,
          clientCount: analytics.clients.totalCount,
          activeLeadsCount: analytics.clients.activeLeadsCount,
          issuedCount: analytics.clients.issuedCount,
          issuedMonthly: analytics.clients.issuedMonthly,
          issuedAP: analytics.clients.issuedAP,
          writingCount: analytics.clients.writingCount,
          writingAP: analytics.clients.writingAP,
          totalTrackedAP: analytics.clients.totalTrackedAP,
          weeklyIssuedAP: analytics.performance.currentWeek?.issuedAP || 0,
          monthlyIssuedAP: analytics.performance.currentMonth?.issuedAP || 0,
          weeklyNewClients: analytics.performance.currentWeek?.newClients || 0,
          monthlyNewClients: analytics.performance.currentMonth?.newClients || 0,
          openTasksCount: analytics.tasks.openCount,
          overdueTasksCount: analytics.tasks.overdueCount,
          upcomingBookingsCount: analytics.appointments.upcomingBookingsCount,
          callTasksCount: analytics.appointments.callTasksCount,
          ownDownlineCount: subCounts.ownDownlineCount,
          directDownlineCount: subCounts.directDownlineCount,
          googleCalendarConnected: calConnectedSet.has(row.id),
          policyStatusCounts: analytics.clients.policyStatusCounts,
        };
      });

      members.sort(
        (a, b) =>
          b.issuedAP - a.issuedAP ||
          b.clientCount - a.clientCount ||
          a.name.localeCompare(b.name)
      );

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

      return res.json({
        agencyName,
        viewerRole: req.user.role,
        summary,
        members,
        dataSources: DATA_SOURCES,
        dataGaps: DATA_GAPS,
        updatedAt: now.toISOString(),
      });
    } catch (err) {
      console.error('[downline overview]', err.message);
      return res.status(500).json({ error: 'Could not load downline overview.' });
    }
  });

  // GET /api/downline/:memberId/snapshot — full individual profile snapshot (strictly authorized)
  app.get('/api/downline/:memberId/snapshot', ...guard, detailedViewGate, async (req, res) => {
    if (!hasDownlineAccess(req.user)) {
      return res.status(403).json({ error: 'Leader or agency access required.' });
    }
    const targetId = String(req.params.memberId || '').trim();
    if (!targetId) {
      return res.status(400).json({ error: 'Member ID is required.' });
    }
    try {
      const authorizedRows = await queryAuthorizedDownlineTree(pool, req.user.id);

      const isSelf = targetId === req.user.id;
      const targetRow = isSelf
        ? (
            await pool.query(
              `SELECT id, name, email, phone, npn, role, upline_id, agency_name, active,
                      onboarding_completed, onboarding_completed_at, onboarding_progress,
                      license_state, licensed_status, lifecycle_stage, writing_numbers,
                      carrier_config, avatar_data, created_at
               FROM users WHERE id = $1 LIMIT 1`,
              [req.user.id]
            )
          ).rows[0]
        : authorizedRows.find((r) => r.id === targetId);

      if (!targetRow) {
        return res.status(403).json({ error: 'Not authorized to view this user.' });
      }

      const subRows = isSelf
        ? authorizedRows
        : await queryAuthorizedDownlineTree(pool, targetRow.id);

      const userNameMap = new Map([[req.user.id, req.user.name]]);
      for (const r of authorizedRows) userNameMap.set(r.id, r.name);
      userNameMap.set(targetRow.id, targetRow.name);
      for (const r of subRows) userNameMap.set(r.id, r.name);

      const profile = sanitizeUserProfile(targetRow, {
        depth: isSelf ? 0 : Number(targetRow.depth) || 1,
        uplineName: targetRow.upline_id ? userNameMap.get(targetRow.upline_id) || null : null,
      });

      const subIds = subRows.map((r) => r.id);
      const [clientsQ, tasksQ, bookingsQ, calQ, subClientsQ] = await Promise.all([
        pool.query(
          'SELECT id, owner_id, data, updated_at FROM clients WHERE owner_id = $1',
          [targetRow.id]
        ),
        pool.query(
          'SELECT id, owner_id, data, updated_at FROM tasks WHERE owner_id = $1',
          [targetRow.id]
        ),
        pool.query(
          'SELECT id, agent_id, client_name, booking_date, booking_time, notes, status, created_at FROM public_bookings WHERE agent_id = $1 ORDER BY booking_date ASC, booking_time ASC LIMIT 100',
          [targetRow.id]
        ),
        pool.query(
          'SELECT 1 FROM calendar_connections WHERE user_id = $1 LIMIT 1',
          [targetRow.id]
        ),
        subIds.length > 0
          ? pool.query(
              'SELECT id, owner_id, data, updated_at FROM clients WHERE owner_id = ANY($1::text[])',
              [subIds]
            )
          : Promise.resolve({ rows: [] }),
      ]);

      const now = new Date();
      const analytics = buildMemberAnalytics({
        clientRows: clientsQ.rows,
        taskRows: tasksQ.rows,
        bookingRows: bookingsQ.rows,
        now,
      });

      const subClientsByOwner = new Map();
      for (const r of subClientsQ.rows) {
        const arr = subClientsByOwner.get(r.owner_id) || [];
        arr.push(r);
        subClientsByOwner.set(r.owner_id, arr);
      }

      const subMembers = subRows.map((sr) => {
        const ownClients = subClientsByOwner.get(sr.id) || [];
        let sIssuedCount = 0;
        let sIssuedAP = 0;
        for (const cr of ownClients) {
          if (isIssuedClient(cr.data)) {
            sIssuedCount += 1;
            sIssuedAP += getAnnualAP(cr.data);
          }
        }
        return {
          id: sr.id,
          name: sr.name || 'Unnamed User',
          role: sr.role || 'agent',
          depth: Number(sr.depth) || 1,
          uplineId: sr.upline_id || null,
          uplineName: sr.upline_id ? userNameMap.get(sr.upline_id) || null : null,
          active: Boolean(sr.active),
          lifecycleStage: sr.lifecycle_stage || (sr.onboarding_completed ? 'active' : 'onboarding'),
          licensedStatus: sr.licensed_status || 'unlicensed',
          onboardingCompleted: Boolean(sr.onboarding_completed),
          clientCount: ownClients.length,
          issuedCount: sIssuedCount,
          issuedAP: sIssuedAP,
        };
      });

      const directCount = subMembers.filter((m) => m.depth === 1).length;
      const activeCount = subMembers.filter((m) => m.active).length;
      const onboardingCount = subMembers.filter((m) => !m.onboardingCompleted).length;

      return res.json({
        profile,
        clients: analytics.clients,
        analysis: analytics.analysis,
        performance: analytics.performance,
        issuedAndPolicies: analytics.issuedAndPolicies,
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
          directCount,
          indirectCount: Math.max(0, subMembers.length - directCount),
          totalCount: subMembers.length,
          activeCount,
          onboardingCount,
          members: subMembers,
        },
        tasks: analytics.tasks,
        appointments: {
          ...analytics.appointments,
          googleCalendarConnected: calQ.rowCount > 0,
          externalCalendarNote:
            'Google Calendar events are fetched live with each agent’s private OAuth token and are not exposed here.',
        },
        dataSources: DATA_SOURCES,
        dataGaps: DATA_GAPS,
        updatedAt: now.toISOString(),
      });
    } catch (err) {
      console.error('[downline snapshot]', err.message);
      return res.status(500).json({ error: 'Could not load user snapshot.' });
    }
  });

  // GET /api/downline/:memberId/clients — full searchable/sortable CRM customer list (strictly authorized, privacy-safe)
  app.get('/api/downline/:memberId/clients', ...guard, detailedViewGate, async (req, res) => {
    if (!hasDownlineAccess(req.user)) {
      return res.status(403).json({ error: 'Leader or agency access required.' });
    }
    const targetId = String(req.params.memberId || '').trim();
    if (!targetId) {
      return res.status(400).json({ error: 'Member ID is required.' });
    }
    try {
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const authorizedRows = await queryAuthorizedDownlineTree(pool, req.user.id);

      const isSelf = targetId === req.user.id;
      const targetRow = isSelf
        ? (
            await pool.query(
              `SELECT id, name, agency_name FROM users WHERE id = $1 LIMIT 1`,
              [req.user.id]
            )
          ).rows[0]
        : authorizedRows.find((r) => r.id === targetId);

      if (!targetRow) {
        return res.status(403).json({ error: 'Not authorized to view this user.' });
      }

      const [clientsQ, tasksQ, bookingsQ] = await Promise.all([
        pool.query(
          'SELECT id, owner_id, data, updated_at FROM clients WHERE owner_id = $1',
          [targetRow.id]
        ),
        pool.query(
          'SELECT id, owner_id, data, updated_at FROM tasks WHERE owner_id = $1',
          [targetRow.id]
        ),
        pool.query(
          'SELECT id, agent_id, client_name, booking_date, booking_time, status, created_at FROM public_bookings WHERE agent_id = $1 ORDER BY booking_date DESC LIMIT 500',
          [targetRow.id]
        ),
      ]);

      const now = new Date();
      const payload = buildMemberClientsPayload({
        clientRows: clientsQ.rows,
        taskRows: tasksQ.rows,
        bookingRows: bookingsQ.rows,
        query: req.query || {},
        now,
      });

      return res.json({
        memberId: targetRow.id,
        memberName: targetRow.name || 'Unnamed User',
        agencyName,
        ...payload,
        dataSource: DATA_SOURCES.customerList,
        updatedAt: now.toISOString(),
      });
    } catch (err) {
      console.error('[downline clients]', err.message);
      return res.status(500).json({ error: 'Could not load downline customers.' });
    }
  });
}

// Re-export helpers for reuse and unit testing
export { derivePolicyStatus, getAnnualAP, getMonthlyPremium, isIssuedClient, isWritingClient, parseLocalDateKey, toDateKey };
