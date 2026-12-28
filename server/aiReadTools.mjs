import { userHasBasicCopilotAccess } from './copilotAccess.mjs';
import { userHasProAccess } from './billing.mjs';
import { audit, permissions, SOURCES } from './aiPermissions.mjs';

/**
 * Strictly READ-ONLY, personal-account-scoped tool definitions (OpenAI function-calling schema).
 *
 * Security invariants:
 * 1. EVERY tool executes strictly against `req.user.id` — NEVER accepts userId/ownerId from args,
 *    NEVER queries downline or other agencies, NEVER exposes admin or billing secret tables.
 * 2. EVERY data source check enforces `server/aiPermissions.mjs` (all sources default 'off')
 *    and records every allowed read in `ai_permission_audit`.
 * 3. NO write tools, NO SQL tool, NO arbitrary HTTP/fetch tool, NO delete/send/export-all tool.
 * 4. Sensitive fields (password hashes, tokens, API keys, SSN, bank/routing numbers) are NEVER selected or returned.
 */
export const AI_READ_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_my_profile',
      description: 'Read basic profile details for the signed-in user only (name, role, agency name, license state, onboarding status). No secrets or other users.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_permissions',
      description: 'Check personal data source permissions, Growth+ action access, and separate confirmation-based action permissions.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_crm_summary',
      description: 'Read pipeline stage counts, issued/writing AP totals, and stale-lead counts for the signed-in user only. Requires crm permission.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_my_clients',
      description: 'Search and read up to 20 of the signed-in user’s own CRM clients (name, stage, state, product, premium, notes snippet). Requires crm permission.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional name, city, state, or product search term.' },
          stage: { type: 'string', description: 'Optional pipeline stage filter (e.g. new_lead, quoted, pending_uw, issued).' },
          limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Max records to return (default 10, max 20).' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_tasks',
      description: 'Read the signed-in user’s own open, due-today, and overdue tasks. Requires tasks permission.',
      parameters: {
        type: 'object',
        properties: {
          filter: { type: 'string', enum: ['open', 'overdue', 'today', 'all'], description: 'Filter tasks (default open).' },
          limit: { type: 'integer', minimum: 1, maximum: 25, description: 'Max tasks to return (default 15, max 25).' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_goals',
      description: 'Read the signed-in user’s own goals and recent 7-day focus minutes. Requires tasks permission.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_appointments',
      description: 'Read upcoming appointments and Google Calendar connection status for the signed-in user only. Requires calendar permission.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Max appointments to return (default 10, max 20).' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_campaigns',
      description: 'Read the signed-in user’s own drip campaigns, automations, active enrollments, and recent 7-day run count. Requires campaigns permission.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_inbox_summary',
      description: 'Read unread/starred/archived email thread counts (metadata only, no raw external body) for the signed-in user only. Requires email permission.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_messages_summary',
      description: 'Read the signed-in user’s own SMS/outreach message counts and latest message previews from the last 14 days. Requires messages permission.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 15, description: 'Max recent messages to return (default 8, max 15).' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_call_activity',
      description: 'Read the signed-in user’s own recent AI call summaries, sentiment, and duration stats (no raw audio URLs). Requires transcripts permission.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 15, description: 'Max recent calls to return (default 8, max 15).' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_my_performance',
      description: 'Read the signed-in user’s own aggregate production metrics (issued policies, issued AP, writing AP, close rate). Requires performance permission.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
];

const TOOL_SOURCE_MAP = {
  get_my_profile: null, // always safe self-metadata
  get_my_permissions: null, // always safe self-metadata
  get_my_crm_summary: 'crm',
  search_my_clients: 'crm',
  get_my_tasks: 'tasks',
  get_my_goals: 'tasks',
  get_my_appointments: 'calendar',
  get_my_campaigns: 'campaigns',
  get_my_inbox_summary: 'email',
  get_my_messages_summary: 'messages',
  get_my_call_activity: 'transcripts',
  get_my_performance: 'performance',
};

function todayKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function safeDateKey(raw) {
  if (!raw) return '';
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? '' : todayKey(raw);
  const m = String(raw).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function clampInt(val, fallback, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function redactTextPii(text, maxLen = 160) {
  return String(text || '')
    // Mask SSN-like sequences
    .replace(/\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g, '[redacted-ssn]')
    // Mask long card/account/routing digit runs (9-19 digits)
    .replace(/\b(?:\d[ -]?){9,19}\b/g, '[redacted-number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function monthlyPremiumOf(c) {
  const n = Number(c?.policy?.monthlyPremium || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function isIssuedClient(c) {
  const st = String(c?.policy?.status || '').toLowerCase();
  if (st === 'lapsed' || st === 'declined') return false;
  if (st === 'issued') return true;
  if (st && ['quoting', 'submitted', 'pending_uw', 'approved'].includes(st)) return false;
  return String(c?.stage || '').toLowerCase() === 'issued';
}

function isWritingClient(c) {
  if (isIssuedClient(c)) return false;
  const st = String(c?.policy?.status || '').toLowerCase();
  if (st === 'lapsed' || st === 'declined') return false;
  const stage = String(c?.stage || '').toLowerCase();
  return (
    stage === 'app_submitted' ||
    stage === 'pending_uw' ||
    st === 'submitted' ||
    st === 'pending_uw' ||
    st === 'approved'
  );
}

function projectClientSafe(row) {
  const c = row?.data && typeof row.data === 'object' ? row.data : {};
  const mp = monthlyPremiumOf(c);
  return {
    id: String(c.id || row.id || ''),
    name: String(c.name || 'Unnamed').slice(0, 80),
    stage: String(c.stage || 'new_lead'),
    state: String(c.state || '').slice(0, 24),
    city: String(c.city || '').slice(0, 40),
    coverageAmount: Number(c.coverageAmount || 0) || 0,
    carrierId: String(c.policy?.carrierId || c.recommendedCarrierId || '').slice(0, 40),
    product: String(c.policy?.productName || c.recommendedProduct || '').slice(0, 60),
    monthlyPremium: mp,
    annualizedPremium: Math.round(mp * 12),
    policyStatus: String(c.policy?.status || '').slice(0, 32),
    notesSnippet: redactTextPii(c.notes, 140),
    updatedAt: safeDateKey(c.updatedAt || row.updated_at),
  };
}

async function safeQuery(pool, sql, params) {
  try {
    return await pool.query(sql, params);
  } catch {
    return { rows: [], rowCount: 0 };
  }
}

/**
 * Executes a single allowlisted read-only tool strictly scoped to `user.id`.
 * Never accepts ownerId/userId overrides from `args`.
 */
export async function executeAiReadTool(pool, user, toolName, rawArgs = {}) {
  const name = String(toolName || '').trim();
  if (!Object.prototype.hasOwnProperty.call(TOOL_SOURCE_MAP, name)) {
    return {
      ok: false,
      error: `Tool "${name}" is not allowed. Use an advertised personal data tool or a separate advertised action proposal tool. Actions require permission and user confirmation.`,
      code: 'tool_not_allowed',
    };
  }

  const ownerId = user?.id ? String(user.id) : '';
  if (!ownerId) {
    return { ok: false, error: 'Authentication required.', code: 'unauthenticated' };
  }

  // Reject explicit attempts to smuggle another user's ID through tool arguments
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  const forbiddenKeys = ['userId', 'user_id', 'ownerId', 'owner_id', 'agentId', 'agent_id', 'agencyId', 'agency_id', 'sql', 'querySql'];
  if (forbiddenKeys.some((k) => k in args)) {
    return {
      ok: false,
      error: 'Cross-user or raw query arguments are strictly forbidden.',
      code: 'forbidden_argument',
    };
  }

  if (!await userHasBasicCopilotAccess(pool, user)) return { ok: false, code: 'copilot_upgrade_required', error: 'Basic Copilot reads and insights require Starter ($49.99/month) or higher.' };
  const requiredSource = TOOL_SOURCE_MAP[name];
  if (requiredSource) {
    if (!pool) {
      return { ok: false, error: 'Database unavailable.', code: 'db_unavailable' };
    }
    const permState = await permissions(pool, ownerId);
    const permMap = permState?.permissions || {};
    if (permMap[requiredSource] !== 'read') {
      return {
        ok: false,
        source: requiredSource,
        code: 'permission_denied',
        error: `Read access for "${requiredSource}" is turned off. Enable it in AI Permissions to let the assistant read your own ${requiredSource} data.`,
      };
    }
    await audit(pool, ownerId, 'read', { source: requiredSource, tool: name });
  }

  const now = new Date();
  const today = todayKey(now);
  const weekAgoIso = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const twoWeeksAgoIso = new Date(now.getTime() - 14 * 86400_000).toISOString();

  if (name === 'get_my_profile') {
    return {
      ok: true,
      readOnly: true,
      data: {
        name: String(user.name || 'Agent'),
        role: String(user.role || 'agent'),
        agencyName: String(user.agencyName || 'Independent Agency'),
        licenseState: String(user.licenseState || ''),
        licensedStatus: String(user.licensedStatus || ''),
        onboardingCompleted: Boolean(user.onboardingCompleted),
      },
    };
  }

  if (name === 'get_my_permissions') {
    const permState = pool ? await permissions(pool, ownerId) : { permissions: {} };
    const map = permState?.permissions || {};
    const growthAccess = await userHasProAccess(pool, user);
    const writeState = pool ? await pool.query('SELECT permissions FROM ai_write_permissions WHERE owner_id=$1', [ownerId]) : { rows: [] };
    const writePermissions = Object.fromEntries(['tasks','crm','calendar','messages','email'].map(source => [source, growthAccess && writeState.rows[0]?.permissions?.[source] === true]));
    const status = Object.fromEntries(SOURCES.map((s) => [s, map[s] === 'read' ? 'read' : 'off']));
    return {
      ok: true,
      readOnly: true,
      data: {
        permissions: status,
        growthAccess,
        writePermissions,
        enabledSources: SOURCES.filter((s) => status[s] === 'read'),
        disabledSources: SOURCES.filter((s) => status[s] !== 'read'),
        note: 'These source toggles authorize personal data reads. Separate action permissions authorize Growth+ proposals to create tasks, edit client contact details, reschedule local meetings, and text or email customers. Every action requires a confirmation card before execution. Deletion is unavailable. All access is limited to your own account.',
      },
    };
  }

  if (name === 'get_my_crm_summary') {
    const q = await safeQuery(pool, `SELECT id, data, updated_at FROM clients WHERE owner_id = $1`, [ownerId]);
    const stageCounts = {};
    let issuedCount = 0;
    let issuedAP = 0;
    let writingCount = 0;
    let writingAP = 0;
    let staleLeadsCount = 0;
    const sevenDaysAgoMs = now.getTime() - 7 * 86400_000;

    for (const row of q.rows) {
      const c = row.data && typeof row.data === 'object' ? row.data : {};
      const stage = String(c.stage || 'new_lead');
      stageCounts[stage] = (stageCounts[stage] || 0) + 1;
      const ap = Math.round(monthlyPremiumOf(c) * 12);
      if (isIssuedClient(c)) {
        issuedCount += 1;
        issuedAP += ap;
      } else if (isWritingClient(c)) {
        writingCount += 1;
        writingAP += ap;
      }
      const updatedMs = new Date(c.updatedAt || row.updated_at || 0).getTime();
      if (
        (stage === 'new_lead' || stage === 'quoted' || stage === 'follow_up') &&
        Number.isFinite(updatedMs) &&
        updatedMs > 0 &&
        updatedMs < sevenDaysAgoMs
      ) {
        staleLeadsCount += 1;
      }
    }

    return {
      ok: true,
      readOnly: true,
      source: 'crm',
      data: {
        totalClients: q.rows.length,
        stageCounts,
        issuedCount,
        issuedAP,
        writingCount,
        writingAP,
        staleLeadsCount,
      },
    };
  }

  if (name === 'search_my_clients') {
    const limit = clampInt(args.limit, 10, 1, 20);
    const term = String(args.query || '').trim().toLowerCase().slice(0, 80);
    const stageFilter = String(args.stage || '').trim().toLowerCase().slice(0, 40);
    const q = await safeQuery(
      pool,
      `SELECT id, data, updated_at FROM clients WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 200`,
      [ownerId]
    );
    const matches = [];
    for (const row of q.rows) {
      const projected = projectClientSafe(row);
      if (stageFilter && projected.stage.toLowerCase() !== stageFilter) continue;
      if (term) {
        const hay = `${projected.name} ${projected.state} ${projected.city} ${projected.product} ${projected.carrierId} ${projected.stage}`.toLowerCase();
        if (!hay.includes(term)) continue;
      }
      matches.push(projected);
      if (matches.length >= limit) break;
    }
    return {
      ok: true,
      readOnly: true,
      source: 'crm',
      data: { count: matches.length, clients: matches },
    };
  }

  if (name === 'get_my_tasks') {
    const filter = ['open', 'overdue', 'today', 'all'].includes(args.filter) ? args.filter : 'open';
    const limit = clampInt(args.limit, 15, 1, 25);
    const q = await safeQuery(
      pool,
      `SELECT id, data, updated_at FROM tasks WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 200`,
      [ownerId]
    );
    const items = [];
    let overdueCount = 0;
    let dueTodayCount = 0;
    let openCount = 0;

    for (const row of q.rows) {
      const t = row.data && typeof row.data === 'object' ? row.data : {};
      const dueDate = safeDateKey(t.dueDate);
      const completed = Boolean(t.completed);
      if (!completed) {
        openCount += 1;
        if (dueDate && dueDate < today) overdueCount += 1;
        else if (dueDate === today) dueTodayCount += 1;
      }
      if (filter === 'open' && completed) continue;
      if (filter === 'overdue' && (completed || !dueDate || dueDate >= today)) continue;
      if (filter === 'today' && (completed || dueDate !== today)) continue;

      if (items.length < limit) {
        items.push({
          id: String(t.id || row.id || ''),
          title: String(t.title || 'Task').slice(0, 120),
          dueDate,
          dueTime: String(t.dueTime || '').slice(0, 16),
          priority: String(t.priority || 'medium'),
          category: String(t.category || 'general'),
          completed,
        });
      }
    }

    return {
      ok: true,
      readOnly: true,
      source: 'tasks',
      data: { openCount, overdueCount, dueTodayCount, tasks: items },
    };
  }

  if (name === 'get_my_goals') {
    const [goalsQ, focusQ] = await Promise.all([
      safeQuery(
        pool,
        `SELECT id, title, category, target, current, unit, deadline, status FROM coach_goals WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 20`,
        [ownerId]
      ),
      safeQuery(
        pool,
        `SELECT duration_ms, started_at FROM coach_focus_sessions WHERE owner_id = $1 AND started_at >= $2::timestamptz ORDER BY started_at DESC LIMIT 100`,
        [ownerId, weekAgoIso]
      ),
    ]);
    const focusTodayMs = focusQ.rows
      .filter((s) => safeDateKey(s.started_at) === today)
      .reduce((sum, s) => sum + (Number(s.duration_ms) || 0), 0);
    const focusWeekMs = focusQ.rows.reduce((sum, s) => sum + (Number(s.duration_ms) || 0), 0);

    return {
      ok: true,
      readOnly: true,
      source: 'tasks',
      data: {
        goals: goalsQ.rows.map((g) => ({
          id: g.id,
          title: String(g.title || '').slice(0, 100),
          category: g.category || 'business',
          target: Number(g.target) || 0,
          current: Number(g.current) || 0,
          unit: String(g.unit || '').slice(0, 24),
          deadline: safeDateKey(g.deadline),
          status: g.status || 'active',
        })),
        focusTodayMinutes: Math.round(focusTodayMs / 60000),
        focusWeekMinutes: Math.round(focusWeekMs / 60000),
      },
    };
  }

  if (name === 'get_my_appointments') {
    const limit = clampInt(args.limit, 10, 1, 20);
    const [bookingsQ, calQ] = await Promise.all([
      safeQuery(
        pool,
        `SELECT id, client_name, booking_date, booking_time, status, notes FROM public_bookings WHERE agent_id = $1 AND booking_date >= $2 ORDER BY booking_date ASC, booking_time ASC LIMIT $3`,
        [ownerId, today, limit]
      ),
      safeQuery(pool, `SELECT 1 FROM calendar_connections WHERE user_id = $1 LIMIT 1`, [ownerId]),
    ]);
    return {
      ok: true,
      readOnly: true,
      source: 'calendar',
      data: {
        googleCalendarConnected: calQ.rowCount > 0,
        appointments: bookingsQ.rows
          .filter((b) => String(b.status || '').toLowerCase() !== 'cancelled')
          .map((b) => ({
            id: b.id,
            clientName: String(b.client_name || 'Client').slice(0, 80),
            date: safeDateKey(b.booking_date),
            time: String(b.booking_time || '').slice(0, 16),
            status: String(b.status || 'confirmed'),
            notesSnippet: redactTextPii(b.notes, 100),
          })),
      },
    };
  }

  if (name === 'get_my_campaigns') {
    const [campaignsQ, automationsQ, enrollQ, runsQ] = await Promise.all([
      safeQuery(pool, `SELECT id, name, trigger_stage, active FROM drip_campaigns WHERE owner_id = $1 LIMIT 30`, [ownerId]),
      safeQuery(pool, `SELECT id, name, active, last_run_at FROM campaign_automations WHERE owner_id = $1 LIMIT 30`, [ownerId]),
      safeQuery(pool, `SELECT status, COUNT(*)::int AS cnt FROM campaign_enrollments WHERE owner_id = $1 GROUP BY status`, [ownerId]),
      safeQuery(pool, `SELECT status, COUNT(*)::int AS cnt FROM automation_runs WHERE owner_id = $1 AND created_at >= $2::timestamptz GROUP BY status`, [ownerId, weekAgoIso]),
    ]);
    return {
      ok: true,
      readOnly: true,
      source: 'campaigns',
      data: {
        campaigns: campaignsQ.rows.map((c) => ({
          id: c.id,
          name: String(c.name || '').slice(0, 80),
          triggerStage: c.trigger_stage || '',
          active: Boolean(c.active),
        })),
        automations: automationsQ.rows.map((a) => ({
          id: a.id,
          name: String(a.name || '').slice(0, 80),
          active: Boolean(a.active),
          lastRunAt: a.last_run_at ? new Date(a.last_run_at).toISOString() : null,
        })),
        enrollmentsByStatus: Object.fromEntries(enrollQ.rows.map((r) => [r.status, Number(r.cnt) || 0])),
        runsLast7dByStatus: Object.fromEntries(runsQ.rows.map((r) => [r.status, Number(r.cnt) || 0])),
      },
    };
  }

  if (name === 'get_my_inbox_summary') {
    const q = await safeQuery(
      pool,
      `SELECT channel, is_read, is_starred, is_archived, is_trashed, category, COUNT(*)::int AS cnt
       FROM mail_thread_state
       WHERE owner_id = $1
       GROUP BY channel, is_read, is_starred, is_archived, is_trashed, category`,
      [ownerId]
    );
    let unread = 0;
    let starred = 0;
    let archived = 0;
    const byChannel = {};
    for (const r of q.rows) {
      const cnt = Number(r.cnt) || 0;
      if (r.is_trashed) continue;
      if (r.is_archived) archived += cnt;
      if (r.is_starred) starred += cnt;
      if (r.is_read === false && !r.is_archived) unread += cnt;
      const ch = String(r.channel || 'gmail');
      byChannel[ch] = (byChannel[ch] || 0) + cnt;
    }
    return {
      ok: true,
      readOnly: true,
      source: 'email',
      data: { unread, starred, archived, threadsByChannel: byChannel },
    };
  }

  if (name === 'get_my_messages_summary') {
    const limit = clampInt(args.limit, 8, 1, 15);
    const [aggQ, recentQ] = await Promise.all([
      safeQuery(
        pool,
        `SELECT direction, COUNT(*)::int AS cnt FROM ai_outreach_messages WHERE owner_id = $1 AND created_at >= $2::timestamptz GROUP BY direction`,
        [ownerId, twoWeeksAgoIso]
      ),
      safeQuery(
        pool,
        `SELECT id, client_name, direction, channel, body, status, created_at FROM ai_outreach_messages WHERE owner_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [ownerId, limit]
      ),
    ]);
    return {
      ok: true,
      readOnly: true,
      source: 'messages',
      data: {
        inbound14d: aggQ.rows.filter((r) => r.direction === 'inbound').reduce((s, r) => s + (Number(r.cnt) || 0), 0),
        outbound14d: aggQ.rows.filter((r) => r.direction === 'outbound').reduce((s, r) => s + (Number(r.cnt) || 0), 0),
        recentMessages: recentQ.rows.map((m) => ({
          id: m.id,
          clientName: String(m.client_name || '').slice(0, 60),
          direction: m.direction,
          channel: m.channel || 'sms',
          status: m.status || '',
          snippet: redactTextPii(m.body, 140),
          createdAt: m.created_at ? new Date(m.created_at).toISOString() : '',
        })),
      },
    };
  }

  if (name === 'get_my_call_activity') {
    const limit = clampInt(args.limit, 8, 1, 15);
    const q = await safeQuery(
      pool,
      `SELECT id, client_name, direction, status, duration_sec, sentiment, summary, next_action, created_at
       FROM ai_outreach_calls
       WHERE owner_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [ownerId, limit]
    );
    const totalDurationSec = q.rows.reduce((s, c) => s + (Number(c.duration_sec) || 0), 0);
    return {
      ok: true,
      readOnly: true,
      source: 'transcripts',
      data: {
        callCount: q.rows.length,
        totalMinutes: Math.round(totalDurationSec / 60),
        calls: q.rows.map((c) => ({
          id: c.id,
          clientName: String(c.client_name || 'Unknown').slice(0, 60),
          direction: c.direction || 'outbound',
          status: c.status || '',
          durationSec: Number(c.duration_sec) || 0,
          sentiment: c.sentiment || 'neutral',
          summarySnippet: redactTextPii(c.summary, 180),
          nextAction: redactTextPii(c.next_action, 100),
          createdAt: c.created_at ? new Date(c.created_at).toISOString() : '',
        })),
      },
    };
  }

  if (name === 'get_my_performance') {
    const q = await safeQuery(pool, `SELECT id, data, updated_at FROM clients WHERE owner_id = $1`, [ownerId]);
    let issuedCount = 0;
    let issuedAP = 0;
    let issuedThisMonthAP = 0;
    let writingCount = 0;
    let writingAP = 0;
    const monthStart = `${today.slice(0, 7)}-01`;

    for (const row of q.rows) {
      const c = row.data && typeof row.data === 'object' ? row.data : {};
      const ap = Math.round(monthlyPremiumOf(c) * 12);
      if (isIssuedClient(c)) {
        issuedCount += 1;
        issuedAP += ap;
        const dt = safeDateKey(c.policy?.issuedPaidDate || c.policy?.effectiveDate || row.updated_at);
        if (dt >= monthStart) issuedThisMonthAP += ap;
      } else if (isWritingClient(c)) {
        writingCount += 1;
        writingAP += ap;
      }
    }
    const totalClients = q.rows.length;
    const closeRatePct = totalClients > 0 ? Math.round(((issuedCount + writingCount) / totalClients) * 100) : 0;
    return {
      ok: true,
      readOnly: true,
      source: 'performance',
      data: {
        totalClients,
        issuedCount,
        issuedAP,
        issuedThisMonthAP,
        writingCount,
        writingAP,
        closeRatePct,
      },
    };
  }

  return { ok: false, error: 'Unsupported tool.', code: 'tool_not_allowed' };
}
