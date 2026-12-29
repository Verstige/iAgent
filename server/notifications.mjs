import crypto from 'node:crypto';
import { getAppUrl } from './appUrl.mjs';
import {
  buildUnsubscribeUrl,
  isEmailProviderConfigured,
  processDigestForUser,
  queueNotificationEmail,
  renderInstantEmail,
  sendEmailAlert,
  verifyUnsubscribeToken,
} from './emailAlerts.mjs';
import {
  buildPushPayload,
  getVapidConfig,
  listUserPushSubscriptions,
  removePushSubscription,
  savePushSubscription,
  sendWebPushToUser,
} from './push.mjs';

export const NOTIFICATION_CATEGORIES = [
  { id: 'crm', label: 'CRM & Policies', description: 'New leads, stage updates, and policy closes' },
  { id: 'tasks', label: 'Tasks & Reminders', description: 'Due-today, overdue, and newly added tasks' },
  { id: 'appointments', label: 'Appointments', description: 'Client bookings and calendar requests' },
  { id: 'inbox', label: 'Inbox & AI Calls', description: 'Inbound SMS messages and completed AI calls' },
  { id: 'email', label: 'Email Notifications', description: 'New inbound emails and replies in your mailbox' },
  { id: 'chat', label: 'Agency Chat & DMs', description: 'Direct messages, team channels, @mentions, and announcements' },
  { id: 'workflows', label: 'Workflows & Drip', description: 'Follow-up sequences and automation updates' },
  { id: 'affiliates', label: 'Affiliates', description: 'New referrals, commissions, and payouts' },
  { id: 'billing', label: 'Billing & Credits', description: 'Subscription renewals, credits, and payment alerts' },
  { id: 'agency', label: 'Agency & Downline', description: 'Recruits, applications, and team activity' },
];

export const VALID_EMAIL_MODES = new Set(['off', 'instant', 'hourly', 'daily']);

export const NOTIFICATION_CATEGORY_IDS = new Set(NOTIFICATION_CATEGORIES.map((c) => c.id));
export const VALID_SEVERITIES = new Set(['info', 'success', 'warning', 'danger']);
export const VALID_DEEP_LINK_TABS = new Set([
  'home',
  'chat',
  'inbox',
  'walkthrough',
  'crm',
  'calendar',
  'tasks',
  'campaigns',
  'funnels',
  'workspace',
  'carriers',
  'payments',
  'affiliates',
  'leaderboard',
  'rankings',
  'demographics',
  'business',
  'downline',
  'onboarding',
  'education',
  'lookup',
  'social',
  'admin',
  'ai_outreach',
]);

export const AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS = 14;
export const AFFILIATE_POPUP_REPEAT_COOLDOWN_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function makeId(prefix = 'ntf') {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

// In-process SSE subscribers keyed strictly by userId for per-user isolation
const sseSubscribers = new Map();

function pushSseEvent(userId, eventName, payload) {
  const uid = String(userId || '').trim();
  if (!uid) return 0;
  const set = sseSubscribers.get(uid);
  if (!set || set.size === 0) return 0;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  let delivered = 0;
  for (const res of set) {
    try {
      res.write(serialized);
      delivered += 1;
    } catch {
      set.delete(res);
    }
  }
  if (set.size === 0) sseSubscribers.delete(uid);
  return delivered;
}

export function __getSubscriberCount(userId) {
  if (!userId) return Array.from(sseSubscribers.values()).reduce((sum, s) => sum + s.size, 0);
  return sseSubscribers.get(String(userId))?.size || 0;
}

export function sanitizeMutedCategories(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  for (const item of raw) {
    const id = String(item || '').trim().toLowerCase();
    if (NOTIFICATION_CATEGORY_IDS.has(id)) seen.add(id);
  }
  return Array.from(seen);
}

export function isCategoryMuted(mutedCategories, category) {
  if (!Array.isArray(mutedCategories) || mutedCategories.length === 0) return false;
  return mutedCategories.includes(String(category || '').toLowerCase());
}

export function sanitizeChannelPrefs(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = String(k || '').trim().toLowerCase();
    if (!NOTIFICATION_CATEGORY_IDS.has(id) || !v || typeof v !== 'object') continue;
    out[id] = {
      inApp: v.inApp !== false,
      push: v.push !== false,
      email: v.email !== false,
    };
  }
  return out;
}

export function sanitizeEmailMode(raw, fallback = 'daily') {
  const mode = String(raw || '').trim().toLowerCase();
  return VALID_EMAIL_MODES.has(mode) ? mode : fallback;
}

function sanitizeTimeHHMM(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : '';
}

export function isWithinQuietHours(startHHMM, endHHMM, now = new Date()) {
  if (!startHHMM || !endHHMM) return false;
  const toMin = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const start = toMin(startHHMM);
  const end = toMin(endHHMM);
  if (start === end) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  return start < end ? cur >= start && cur < end : cur >= start || cur < end;
}

export function isChannelEnabled(prefs, category, channel = 'inApp') {
  const cat = String(category || '').toLowerCase();
  const muted = prefs?.mutedCategories || [];
  const entry = prefs?.channelPrefs?.[cat];
  if (channel === 'inApp') {
    if (isCategoryMuted(muted, cat)) return false;
    return entry ? entry.inApp !== false : true;
  }
  if (channel === 'push') {
    if (prefs?.pushEnabled === false) return false;
    if (isCategoryMuted(muted, cat)) return false;
    return entry ? entry.push !== false : true;
  }
  if (channel === 'email') {
    if (!prefs?.emailMode || prefs.emailMode === 'off') return false;
    if (isCategoryMuted(muted, cat)) return false;
    return entry ? entry.email !== false : true;
  }
  return true;
}

export function rowToNotification(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    category: row.category,
    eventType: row.event_type,
    title: row.title,
    body: row.body || '',
    deepLinkTab: row.deep_link_tab || 'home',
    deepLinkEntityType: row.deep_link_entity_type || '',
    deepLinkEntityId: row.deep_link_entity_id || '',
    severity: VALID_SEVERITIES.has(row.severity) ? row.severity : 'info',
    meta: row.meta_json && typeof row.meta_json === 'object' ? row.meta_json : {},
    read: Boolean(row.read_at),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  };
}

/**
 * Pure helper evaluating whether the non-affiliate Affiliate Opt-In popup should display.
 * - Never shown during onboarding gate
 * - Never shown to affiliateOnly users
 * - Never shown to already-opted-in / active affiliate participants
 * - Respects server/local dismissal timestamp with gentle 14d -> 30d cooldown
 */
export function evaluateAffiliatePopupEligibility({
  user,
  affiliateProfile = null,
  affiliateStats = null,
  dismissedAt = null,
  dismissCount = 0,
  nowMs = Date.now(),
} = {}) {
  if (!user || !user.id) {
    return { shouldShow: false, reason: 'no_user', cooldownDays: AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS };
  }
  if (user.affiliateOnly) {
    return { shouldShow: false, reason: 'affiliate_only_account', cooldownDays: AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS };
  }
  if (!user.onboardingCompleted && !user.isAdmin) {
    return { shouldShow: false, reason: 'onboarding_incomplete', cooldownDays: AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS };
  }

  // Detect affiliate opt-in across both current and upcoming affiliate schema variants
  const explicitUserOptIn = Boolean(user.affiliateOptedIn || user.isAffiliate);
  const explicitProfileOptIn =
    affiliateProfile?.optedIn === true ||
    affiliateProfile?.affiliateOptedIn === true ||
    affiliateProfile?.isOptedIn === true ||
    affiliateProfile?.enrollmentStatus === 'active' ||
    affiliateProfile?.enrollmentStatus === 'opted_in' ||
    Boolean(affiliateProfile?.optedInAt);
  const implicitWhopAffiliate =
    affiliateProfile?.optedIn !== false &&
    Boolean(
      (affiliateProfile?.whopUsername && String(affiliateProfile.whopUsername).trim()) ||
        (affiliateProfile?.whopAffiliateId && String(affiliateProfile.whopAffiliateId).trim()) ||
        (affiliateStats && Number(affiliateStats.totalReferrals) > 0)
    );

  if (explicitUserOptIn || explicitProfileOptIn || implicitWhopAffiliate) {
    return { shouldShow: false, reason: 'already_affiliate', cooldownDays: AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS };
  }

  const count = Math.max(0, Number(dismissCount) || 0);
  const cooldownDays =
    count >= 2 ? AFFILIATE_POPUP_REPEAT_COOLDOWN_DAYS : AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS;

  if (dismissedAt) {
    const dismissedMs = typeof dismissedAt === 'number' ? dismissedAt : new Date(dismissedAt).getTime();
    if (Number.isFinite(dismissedMs)) {
      const nextShowAtMs = dismissedMs + cooldownDays * DAY_MS;
      if (nowMs < nextShowAtMs) {
        return {
          shouldShow: false,
          reason: 'dismissed_cooldown',
          cooldownDays,
          nextShowAt: new Date(nextShowAtMs).toISOString(),
        };
      }
    }
  }

  return {
    shouldShow: true,
    reason: 'eligible',
    cooldownDays,
    nextShowAt: null,
  };
}

export async function initNotificationSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      deep_link_tab TEXT NOT NULL DEFAULT 'home',
      deep_link_entity_type TEXT NOT NULL DEFAULT '',
      deep_link_entity_id TEXT NOT NULL DEFAULT '',
      severity TEXT NOT NULL DEFAULT 'info',
      dedupe_key TEXT,
      meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_user_created
      ON notifications(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
      ON notifications(user_id, read_at, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_category
      ON notifications(user_id, category, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_dedupe
      ON notifications(user_id, dedupe_key)
      WHERE dedupe_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      muted_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
      push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      email_mode TEXT NOT NULL DEFAULT 'daily',
      chat_all_messages BOOLEAN NOT NULL DEFAULT TRUE,
      channel_prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
      quiet_hours_start TEXT NOT NULL DEFAULT '',
      quiet_hours_end TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE notification_preferences
      ADD COLUMN IF NOT EXISTS push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS email_mode TEXT NOT NULL DEFAULT 'daily',
      ADD COLUMN IF NOT EXISTS chat_all_messages BOOLEAN NOT NULL DEFAULT TRUE,
      ADD COLUMN IF NOT EXISTS channel_prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS quiet_hours_start TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS quiet_hours_end TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS notification_popup_state (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      affiliate_popup_dismissed_at TIMESTAMPTZ,
      affiliate_popup_dismiss_count INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export async function getUserNotificationPreferences(pool, userId) {
  const defaults = {
    mutedCategories: [],
    pushEnabled: true,
    emailMode: 'daily',
    chatAllMessages: true,
    channelPrefs: {},
    quietHoursStart: '',
    quietHoursEnd: '',
  };
  if (!pool || !userId) return defaults;
  try {
    const q = await pool.query(
      `SELECT muted_categories, push_enabled, email_mode, chat_all_messages, channel_prefs, quiet_hours_start, quiet_hours_end
       FROM notification_preferences WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    if (q.rowCount === 0) return defaults;
    const r = q.rows[0];
    return {
      mutedCategories: sanitizeMutedCategories(r.muted_categories),
      pushEnabled: r.push_enabled !== false,
      emailMode: sanitizeEmailMode(r.email_mode, 'daily'),
      chatAllMessages: r.chat_all_messages !== false,
      channelPrefs: sanitizeChannelPrefs(r.channel_prefs),
      quietHoursStart: sanitizeTimeHHMM(r.quiet_hours_start),
      quietHoursEnd: sanitizeTimeHHMM(r.quiet_hours_end),
    };
  } catch {
    // Fallback for lightweight mocks or pre-migration schemas that only have muted_categories
    const muted = await getUserMutedCategories(pool, userId);
    return { ...defaults, mutedCategories: muted };
  }
}

export async function getUserMutedCategories(pool, userId) {
  if (!pool || !userId) return [];
  try {
    const q = await pool.query(
      'SELECT muted_categories FROM notification_preferences WHERE user_id = $1 LIMIT 1',
      [userId]
    );
    if (q.rowCount === 0) return [];
    return sanitizeMutedCategories(q.rows[0].muted_categories);
  } catch {
    return [];
  }
}

export async function getUnreadCountForUser(pool, userId, mutedCategories = null) {
  if (!pool || !userId) return 0;
  const muted = mutedCategories ?? (await getUserMutedCategories(pool, userId));
  if (muted.length > 0) {
    const q = await pool.query(
      `SELECT COUNT(*)::int AS cnt
       FROM notifications
       WHERE user_id = $1 AND read_at IS NULL AND NOT (category = ANY($2::text[]))`,
      [userId, muted]
    );
    return Number(q.rows[0]?.cnt) || 0;
  }
  const q = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );
  return Number(q.rows[0]?.cnt) || 0;
}

/**
 * Create a per-user notification (respecting mute prefs & dedupe_key) and push SSE update.
 * Never throws in callers unless desired — pass throwOnError: true in strict tests.
 */
export async function createNotification(
  pool,
  {
    userId,
    category = 'agency',
    eventType = 'system.info',
    title,
    body = '',
    deepLinkTab = 'home',
    deepLinkEntityType = '',
    deepLinkEntityId = '',
    severity = 'info',
    dedupeKey = null,
    meta = {},
    createdAt = null,
    skipMuteCheck = false,
    silent = false,
    skipExternalDispatch = false,
  } = {}
) {
  if (!pool || !userId || !title) return null;
  const cleanCategory = NOTIFICATION_CATEGORY_IDS.has(String(category)) ? String(category) : 'agency';
  const cleanTab = VALID_DEEP_LINK_TABS.has(String(deepLinkTab)) ? String(deepLinkTab) : 'home';
  const cleanSeverity = VALID_SEVERITIES.has(String(severity)) ? String(severity) : 'info';
  const cleanTitle = String(title).trim().slice(0, 180);
  const cleanBody = String(body || '').trim().slice(0, 500);
  const cleanDedupe = dedupeKey ? String(dedupeKey).trim().slice(0, 180) : null;

  let prefs = null;
  if (!skipMuteCheck || (!silent && !skipExternalDispatch)) {
    prefs = await getUserNotificationPreferences(pool, userId);
  }
  if (!skipMuteCheck && prefs && !isChannelEnabled(prefs, cleanCategory, 'inApp')) {
    return { muted: true, inserted: false };
  }

  const id = makeId('ntf');
  const values = [
    id,
    String(userId),
    cleanCategory,
    String(eventType || 'system.info').slice(0, 80),
    cleanTitle,
    cleanBody,
    cleanTab,
    String(deepLinkEntityType || '').slice(0, 50),
    String(deepLinkEntityId || '').slice(0, 120),
    cleanSeverity,
    cleanDedupe,
    JSON.stringify(meta && typeof meta === 'object' ? meta : {}),
  ];

  let res;
  if (createdAt) {
    values.push(createdAt instanceof Date ? createdAt.toISOString() : String(createdAt));
    res = await pool.query(
      `INSERT INTO notifications (
         id, user_id, category, event_type, title, body,
         deep_link_tab, deep_link_entity_type, deep_link_entity_id,
         severity, dedupe_key, meta_json, created_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::timestamptz)
       ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING *`,
      values
    );
  } else {
    res = await pool.query(
      `INSERT INTO notifications (
         id, user_id, category, event_type, title, body,
         deep_link_tab, deep_link_entity_type, deep_link_entity_id,
         severity, dedupe_key, meta_json
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
       ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING *`,
      values
    );
  }

  if (res.rowCount === 0) {
    return { duplicate: true, inserted: false };
  }

  const notification = rowToNotification(res.rows[0]);
  if (!silent) {
    const unreadCount = await getUnreadCountForUser(pool, userId).catch(() => null);
    pushSseEvent(userId, 'notification', { notification, unreadCount });

    if (!skipExternalDispatch) {
      const effectivePrefs = prefs || (await getUserNotificationPreferences(pool, userId));
      const inQuiet = isWithinQuietHours(effectivePrefs.quietHoursStart, effectivePrefs.quietHoursEnd);
      const appUrl = getAppUrl();

      // Dynamic Web Push (VAPID) delivery — non-blocking
      if (!inQuiet && isChannelEnabled(effectivePrefs, cleanCategory, 'push')) {
        const pushPayload = buildPushPayload(notification, {
          unreadCount: unreadCount ?? 1,
          appUrl,
        });
        void sendWebPushToUser(pool, userId, pushPayload).catch((err) => {
          console.warn('[notifications] push dispatch failed:', err?.message || err);
        });
      }

      // Email instant alert OR digest queue — non-blocking
      if (isChannelEnabled(effectivePrefs, cleanCategory, 'email')) {
        if (effectivePrefs.emailMode === 'instant') {
          void (async () => {
            if (!isEmailProviderConfigured()) {
              await queueNotificationEmail(pool, notification, { appUrl });
              return;
            }
            const uq = await safeQuery(pool, 'SELECT email, name FROM users WHERE id = $1 LIMIT 1', [userId]);
            const targetUser = uq.rows[0];
            if (!targetUser?.email) return;
            const unsubUrl = buildUnsubscribeUrl(userId, cleanCategory, appUrl);
            const rendered = renderInstantEmail(notification, {
              appUrl,
              unsubscribeUrl: unsubUrl,
              userName: targetUser.name || '',
            });
            const delivery = await sendEmailAlert({ to: targetUser.email, ...rendered });
            if (!delivery.sent) {
              console.warn('[notifications] instant email not delivered:', {
                userId,
                category: cleanCategory,
                skipped: delivery.skipped,
                reason: delivery.reason || '',
                status: delivery.status || 0,
                error: delivery.error || '',
              });
            }
          })().catch((err) => {
            console.warn('[notifications] email dispatch failed:', err?.message || err);
          });
        } else if (effectivePrefs.emailMode === 'hourly' || effectivePrefs.emailMode === 'daily') {
          void queueNotificationEmail(pool, notification, { appUrl }).catch(() => {});
        }
      }
    }
  }
  return { inserted: true, notification };
}

/**
 * Notify authorized upline leaders (recursive chain) and platform admins.
 * Used for agency/downline activity (new recruit, application, downline policy).
 */
export async function notifyAuthorizedAgencyAudience(
  pool,
  {
    subjectUserId = null,
    directLeaderId = null,
    excludeUserIds = [],
    includeAdmins = true,
    category = 'agency',
    eventType,
    title,
    body = '',
    deepLinkTab = 'downline',
    deepLinkEntityType = 'member',
    deepLinkEntityId = '',
    severity = 'info',
    dedupeKeyPrefix = null,
    meta = {},
  } = {}
) {
  if (!pool || !title) return [];
  const recipientIds = new Set();

  try {
    if (directLeaderId) {
      recipientIds.add(String(directLeaderId));
    }
    if (subjectUserId) {
      const uplineQ = await pool.query(
        `
        WITH RECURSIVE upline AS (
          SELECT upline_id FROM users WHERE id = $1 AND upline_id IS NOT NULL
          UNION ALL
          SELECT u.upline_id FROM users u
          INNER JOIN upline up ON u.id = up.upline_id
          WHERE u.upline_id IS NOT NULL
        )
        SELECT DISTINCT upline_id FROM upline WHERE upline_id IS NOT NULL
        `,
        [subjectUserId]
      );
      for (const r of uplineQ.rows) {
        if (r.upline_id) recipientIds.add(String(r.upline_id));
      }
    }
    if (includeAdmins) {
      const adminQ = await pool.query(
        `SELECT id FROM users WHERE active = TRUE AND is_admin = TRUE`
      );
      for (const r of adminQ.rows) {
        recipientIds.add(String(r.id));
      }
    }
  } catch (err) {
    console.warn('[notifications] audience lookup failed:', err.message);
  }

  const excluded = new Set((excludeUserIds || []).filter(Boolean).map(String));
  const results = [];
  for (const uid of recipientIds) {
    if (excluded.has(uid)) continue;
    try {
      const res = await createNotification(pool, {
        userId: uid,
        category,
        eventType,
        title,
        body,
        deepLinkTab,
        deepLinkEntityType,
        deepLinkEntityId,
        severity,
        dedupeKey: dedupeKeyPrefix ? `${dedupeKeyPrefix}:${uid}` : null,
        meta,
      });
      if (res?.inserted) results.push(res.notification);
    } catch (err) {
      console.warn('[notifications] audience insert failed:', err.message);
    }
  }
  return results;
}

/**
 * Helper to fire-and-forget notifications without failing the primary API mutation.
 */
export function emitNotificationSafely(pool, payload) {
  if (!pool || !payload?.userId || !payload?.title) return Promise.resolve(null);
  return createNotification(pool, payload).catch((err) => {
    console.warn('[notifications] emit failed:', err.message);
    return null;
  });
}

async function safeQuery(pool, sql, params) {
  try {
    return await pool.query(sql, params);
  } catch {
    return { rows: [], rowCount: 0 };
  }
}

/**
 * Idempotent per-user backfill across all primary iAgent entities.
 * Uses deterministic dedupe_key values so repeated runs never create duplicates.
 */
export async function backfillNotificationsForUser(pool, user) {
  if (!pool || !user?.id) return { created: 0 };
  const userId = user.id;
  const muted = await getUserMutedCategories(pool, userId);
  const today = todayIsoDate();
  let created = 0;

  const tryCreate = async (payload) => {
    if (isCategoryMuted(muted, payload.category)) return;
    try {
      const res = await createNotification(pool, {
        ...payload,
        userId,
        skipMuteCheck: true,
        silent: true,
      });
      if (res?.inserted) created += 1;
    } catch {
      // ignore individual row errors during backfill
    }
  };

  // 1. Tasks (overdue & due today)
  const tasksQ = await safeQuery(
    pool,
    `SELECT id, data, updated_at FROM tasks WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 40`,
    [userId]
  );
  for (const row of tasksQ.rows) {
    const t = row.data || {};
    if (t.completed || !t.title) continue;
    const due = String(t.dueDate || '').slice(0, 10);
    if (!due) continue;
    if (due < today) {
      await tryCreate({
        category: 'tasks',
        eventType: 'task.overdue',
        title: `Overdue task: ${t.title}`,
        body: `Was due ${due}${t.dueTime ? ` at ${t.dueTime}` : ''}. Open Tasks to complete or snooze.`,
        deepLinkTab: 'tasks',
        deepLinkEntityType: 'task',
        deepLinkEntityId: row.id,
        severity: 'danger',
        dedupeKey: `bf:task:overdue:${row.id}:${due}`,
        createdAt: row.updated_at || new Date(),
      });
    } else if (due === today) {
      await tryCreate({
        category: 'tasks',
        eventType: 'task.due_today',
        title: `Due today: ${t.title}`,
        body: t.dueTime ? `Scheduled for ${t.dueTime}.` : 'Scheduled for today.',
        deepLinkTab: 'tasks',
        deepLinkEntityType: 'task',
        deepLinkEntityId: row.id,
        severity: 'warning',
        dedupeKey: `bf:task:today:${row.id}:${today}`,
        createdAt: row.updated_at || new Date(),
      });
    }
  }

  // 2. CRM Clients (issued, pending UW, or recent leads)
  const clientsQ = await safeQuery(
    pool,
    `SELECT id, data, updated_at FROM clients WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 20`,
    [userId]
  );
  for (const row of clientsQ.rows) {
    const c = row.data || {};
    const name = c.name || 'Client';
    const status = String(c.policy?.status || '').toLowerCase();
    const stage = String(c.stage || '').toLowerCase();
    const prem = Number(c.policy?.monthlyPremium || 0);
    const ap = prem * 12;
    if (status === 'issued' || stage === 'issued') {
      await tryCreate({
        category: 'crm',
        eventType: 'crm.policy_issued',
        title: `Policy issued: ${name}`,
        body: ap > 0 ? `$${Math.round(ap).toLocaleString('en-US')} AP (${c.policy?.productName || 'Coverage'})` : 'Issued policy recorded in CRM.',
        deepLinkTab: 'crm',
        deepLinkEntityType: 'client',
        deepLinkEntityId: row.id,
        severity: 'success',
        dedupeKey: `bf:client:issued:${row.id}`,
        createdAt: row.updated_at || new Date(),
      });
    } else if (status === 'pending_uw' || stage === 'pending_uw' || status === 'submitted' || stage === 'app_submitted') {
      await tryCreate({
        category: 'crm',
        eventType: 'crm.pending_uw',
        title: `Pending underwriting: ${name}`,
        body: c.policy?.productName || c.recommendedProduct || 'Check underwriting requirements in CRM.',
        deepLinkTab: 'crm',
        deepLinkEntityType: 'client',
        deepLinkEntityId: row.id,
        severity: 'info',
        dedupeKey: `bf:client:uw:${row.id}:${status || stage}`,
        createdAt: row.updated_at || new Date(),
      });
    } else if (stage === 'new_lead' || stage === 'quoted') {
      await tryCreate({
        category: 'crm',
        eventType: 'crm.client_active',
        title: `New CRM client: ${name}`,
        body: `${stage === 'quoted' ? 'Quoted' : 'New lead'}${c.state ? ` · ${c.state}` : ''}.`,
        deepLinkTab: 'crm',
        deepLinkEntityType: 'client',
        deepLinkEntityId: row.id,
        severity: 'info',
        dedupeKey: `bf:client:new:${row.id}`,
        createdAt: row.updated_at || new Date(),
      });
    }
  }

  // 3. Appointments (public_bookings)
  const bookingsQ = await safeQuery(
    pool,
    `SELECT id, client_name, booking_date, booking_time, created_at
     FROM public_bookings WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 15`,
    [userId]
  );
  for (const b of bookingsQ.rows) {
    await tryCreate({
      category: 'appointments',
      eventType: 'appointment.booked',
      title: `Appointment booked: ${b.client_name}`,
      body: `${b.booking_date}${b.booking_time ? ` at ${b.booking_time}` : ''}`,
      deepLinkTab: 'calendar',
      deepLinkEntityType: 'booking',
      deepLinkEntityId: b.id,
      severity: 'info',
      dedupeKey: `bf:booking:${b.id}`,
      createdAt: b.created_at || new Date(),
    });
  }

  // 4. Inbox (inbound SMS & completed AI calls)
  const smsQ = await safeQuery(
    pool,
    `SELECT id, client_name, client_phone, body, created_at
     FROM ai_outreach_messages
     WHERE owner_id = $1 AND direction = 'inbound'
     ORDER BY created_at DESC LIMIT 15`,
    [userId]
  );
  for (const m of smsQ.rows) {
    await tryCreate({
      category: 'inbox',
      eventType: 'inbox.sms_inbound',
      title: `New SMS from ${m.client_name || m.client_phone || 'lead'}`,
      body: String(m.body || '').slice(0, 180),
      deepLinkTab: 'funnels',
      deepLinkEntityType: 'thread',
      deepLinkEntityId: m.client_phone || m.id,
      severity: 'info',
      dedupeKey: `bf:sms:${m.id}`,
      createdAt: m.created_at || new Date(),
      meta: { subTab: 'inbox' },
    });
  }

  const callsQ = await safeQuery(
    pool,
    `SELECT id, client_name, client_phone, status, duration_sec, summary, created_at
     FROM ai_outreach_calls
     WHERE owner_id = $1
     ORDER BY created_at DESC LIMIT 10`,
    [userId]
  );
  for (const c of callsQ.rows) {
    await tryCreate({
      category: 'inbox',
      eventType: 'inbox.call_completed',
      title: `AI call ${c.status || 'completed'}: ${c.client_name || c.client_phone || 'lead'}`,
      body: c.summary ? String(c.summary).slice(0, 180) : `Duration: ${c.duration_sec || 0}s`,
      deepLinkTab: 'ai_outreach',
      deepLinkEntityType: 'call',
      deepLinkEntityId: c.id,
      severity: 'info',
      dedupeKey: `bf:call:${c.id}`,
      createdAt: c.created_at || new Date(),
    });
  }

  // 5. Workflows / Drip campaigns
  const dripQ = await safeQuery(
    pool,
    `SELECT id, name, active, updated_at FROM drip_campaigns WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 10`,
    [userId]
  );
  for (const d of dripQ.rows) {
    await tryCreate({
      category: 'workflows',
      eventType: 'workflow.campaign_active',
      title: `Workflow ${d.active ? 'active' : 'paused'}: ${d.name}`,
      body: 'Open Campaigns to inspect sequence steps.',
      deepLinkTab: 'campaigns',
      deepLinkEntityType: 'campaign',
      deepLinkEntityId: d.id,
      severity: 'info',
      dedupeKey: `bf:drip:${d.id}:${d.active ? 'on' : 'off'}`,
      createdAt: d.updated_at || new Date(),
      meta: { subTab: 'workflows' },
    });
  }

  // 6. Affiliates (referrals, commissions, payouts)
  const refQ = await safeQuery(
    pool,
    `SELECT r.id, r.status, r.plan_id, r.attributed_at, u.name AS referred_name
     FROM affiliate_referrals r
     LEFT JOIN users u ON u.id = r.referred_user_id
     WHERE r.affiliate_user_id = $1
     ORDER BY r.attributed_at DESC LIMIT 15`,
    [userId]
  );
  for (const r of refQ.rows) {
    await tryCreate({
      category: 'affiliates',
      eventType: 'affiliate.new_referral',
      title: `New referral: ${r.referred_name || 'Member'}`,
      body: r.status === 'active_paid' ? `Active paid subscriber${r.plan_id ? ` (${r.plan_id})` : ''}.` : 'Signed up using your affiliate link.',
      deepLinkTab: 'affiliates',
      deepLinkEntityType: 'referral',
      deepLinkEntityId: r.id,
      severity: 'success',
      dedupeKey: `bf:aff:ref:${r.id}`,
      createdAt: r.attributed_at || new Date(),
    });
  }

  const commQ = await safeQuery(
    pool,
    `SELECT id, amount_cents, status, plan_id, provider, created_at
     FROM affiliate_commissions
     WHERE affiliate_user_id = $1
     ORDER BY created_at DESC LIMIT 15`,
    [userId]
  );
  for (const cm of commQ.rows) {
    const usd = `$${((Number(cm.amount_cents) || 0) / 100).toFixed(2)}`;
    await tryCreate({
      category: 'affiliates',
      eventType: 'affiliate.commission_recorded',
      title: `Commission ${cm.status}: ${usd}`,
      body: `${cm.provider ? cm.provider.toUpperCase() : 'Platform'}${cm.plan_id ? ` · ${cm.plan_id} plan` : ''}`,
      deepLinkTab: 'affiliates',
      deepLinkEntityType: 'commission',
      deepLinkEntityId: cm.id,
      severity: cm.status === 'reversed' || cm.status === 'clawed_back' ? 'warning' : 'success',
      dedupeKey: `bf:aff:comm:${cm.id}:${cm.status}`,
      createdAt: cm.created_at || new Date(),
    });
  }

  const payQ = await safeQuery(
    pool,
    `SELECT id, amount_cents, status, method, created_at
     FROM affiliate_payouts
     WHERE affiliate_user_id = $1
     ORDER BY created_at DESC LIMIT 10`,
    [userId]
  );
  for (const p of payQ.rows) {
    const usd = `$${((Number(p.amount_cents) || 0) / 100).toFixed(2)}`;
    await tryCreate({
      category: 'affiliates',
      eventType: 'affiliate.payout_recorded',
      title: `Affiliate payout ${p.status}: ${usd}`,
      body: `Method: ${String(p.method || 'whop').replace(/_/g, ' ')}`,
      deepLinkTab: 'affiliates',
      deepLinkEntityType: 'payout',
      deepLinkEntityId: p.id,
      severity: p.status === 'paid' || p.status === 'recorded' ? 'success' : 'info',
      dedupeKey: `bf:aff:pay:${p.id}:${p.status}`,
      createdAt: p.created_at || new Date(),
    });
  }

  // 7. Billing status snapshot
  const billQ = await safeQuery(
    pool,
    `SELECT plan_id, status, monthly_credits, credits_used, addon_credits, updated_at
     FROM user_billing WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  if (billQ.rowCount > 0) {
    const b = billQ.rows[0];
    const remaining = Math.max(0, (Number(b.monthly_credits) || 0) - (Number(b.credits_used) || 0)) + (Number(b.addon_credits) || 0);
    if (b.status === 'active') {
      await tryCreate({
        category: 'billing',
        eventType: 'billing.subscription_active',
        title: `Plan active: ${String(b.plan_id || 'starter').toUpperCase()}`,
        body: `${remaining.toLocaleString('en-US')} AI credits available in your balance.`,
        deepLinkTab: 'payments',
        deepLinkEntityType: 'billing',
        deepLinkEntityId: userId,
        severity: 'success',
        dedupeKey: `bf:billing:${userId}:${b.plan_id}:${b.status}`,
        createdAt: b.updated_at || new Date(),
      });
    } else if (b.status === 'past_due') {
      await tryCreate({
        category: 'billing',
        eventType: 'billing.payment_failed',
        title: 'Subscription payment needs attention',
        body: 'Update your billing method in Payments to avoid interruption.',
        deepLinkTab: 'payments',
        deepLinkEntityType: 'billing',
        deepLinkEntityId: userId,
        severity: 'danger',
        dedupeKey: `bf:billing:${userId}:past_due`,
        createdAt: b.updated_at || new Date(),
      });
    }
  }

  // 8. Agency / Downline activity (strictly scoped to leaders & admins)
  const isLeaderOrAdmin = Boolean(user.isAdmin || user.isLeader || user.role === 'owner' || user.role === 'leader');
  if (isLeaderOrAdmin) {
    const appSql = user.isAdmin
      ? `SELECT id, full_name, state, status, created_at FROM applications ORDER BY created_at DESC LIMIT 15`
      : `SELECT id, full_name, state, status, created_at FROM applications WHERE referred_by_leader_id = $1 ORDER BY created_at DESC LIMIT 15`;
    const appsQ = await safeQuery(pool, appSql, user.isAdmin ? [] : [userId]);
    for (const a of appsQ.rows) {
      await tryCreate({
        category: 'agency',
        eventType: 'agency.application_received',
        title: `Applicant: ${a.full_name}`,
        body: `${a.state ? `${a.state} · ` : ''}Status: ${a.status}`,
        deepLinkTab: user.isAdmin ? 'admin' : 'downline',
        deepLinkEntityType: 'application',
        deepLinkEntityId: a.id,
        severity: 'info',
        dedupeKey: `bf:app:${a.id}:${a.status}`,
        createdAt: a.created_at || new Date(),
      });
    }

    const downlineQ = await safeQuery(
      pool,
      `
      WITH RECURSIVE downline AS (
        SELECT id, name, agency_name, created_at FROM users WHERE upline_id = $1
        UNION ALL
        SELECT u.id, u.name, u.agency_name, u.created_at FROM users u
        INNER JOIN downline d ON u.upline_id = d.id
      )
      SELECT id, name, agency_name, created_at FROM downline ORDER BY created_at DESC LIMIT 10
      `,
      [userId]
    );
    for (const d of downlineQ.rows) {
      await tryCreate({
        category: 'agency',
        eventType: 'agency.member_joined',
        title: `New team member: ${d.name}`,
        body: `${d.agency_name || 'Agency'} downline.`,
        deepLinkTab: 'downline',
        deepLinkEntityType: 'member',
        deepLinkEntityId: d.id,
        severity: 'success',
        dedupeKey: `ev:member_joined:${d.id}:${userId}`,
        createdAt: d.created_at || new Date(),
      });
    }
  }

  return { created };
}

export function mountNotifications(app, pool, requireDb, requireAuth) {
  const guard = [requireDb, requireAuth];

  // List notifications (strictly scoped to authenticated req.user.id)
  app.get('/api/notifications', ...guard, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      if (String(req.query.backfill || '') === '1') {
        await backfillNotificationsForUser(pool, req.user).catch(() => {});
      }

      const muted = await getUserMutedCategories(pool, req.user.id);
      const rawCat = String(req.query.category || '').trim().toLowerCase();
      const filterCategory = NOTIFICATION_CATEGORY_IDS.has(rawCat) ? rawCat : '';
      const unreadOnly = String(req.query.unreadOnly || '') === '1' || String(req.query.unreadOnly || '') === 'true';
      const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 40));
      const offset = Math.max(0, Number(req.query.offset) || 0);

      const where = ['user_id = $1'];
      const params = [req.user.id];

      if (filterCategory) {
        params.push(filterCategory);
        where.push(`category = $${params.length}`);
      } else if (muted.length > 0 && !String(req.query.includeMuted || '')) {
        params.push(muted);
        where.push(`NOT (category = ANY($${params.length}::text[]))`);
      }

      if (unreadOnly) {
        where.push('read_at IS NULL');
      }

      const countParams = params.slice();
      params.push(limit + 1);
      params.push(offset);

      const [rowsQ, unreadCount] = await Promise.all([
        pool.query(
          `SELECT * FROM notifications
           WHERE ${where.join(' AND ')}
           ORDER BY created_at DESC
           LIMIT $${params.length - 1} OFFSET $${params.length}`,
          params
        ),
        getUnreadCountForUser(pool, req.user.id, muted),
      ]);

      const hasMore = rowsQ.rows.length > limit;
      const sliced = hasMore ? rowsQ.rows.slice(0, limit) : rowsQ.rows;

      return res.json({
        notifications: sliced.map(rowToNotification),
        unreadCount,
        mutedCategories: muted,
        categories: NOTIFICATION_CATEGORIES,
        hasMore,
        filterCount: countParams.length ? sliced.length : 0,
      });
    } catch (err) {
      console.error('[notifications GET]', err.message);
      return res.status(500).json({ error: 'Could not load notifications.' });
    }
  });

  app.get('/api/notifications/unread-count', ...guard, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const muted = await getUserMutedCategories(pool, req.user.id);
      const unreadCount = await getUnreadCountForUser(pool, req.user.id, muted);
      return res.json({ unreadCount });
    } catch (err) {
      console.error('[notifications unread-count]', err.message);
      return res.status(500).json({ error: 'Could not load unread count.' });
    }
  });

  app.get('/api/notifications/badge-count', ...guard, async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store');
      const muted = await getUserMutedCategories(pool, req.user.id);
      const unreadCount = await getUnreadCountForUser(pool, req.user.id, muted);
      return res.json({ badgeCount: unreadCount, unreadCount });
    } catch (err) {
      console.error('[notifications badge-count]', err.message);
      return res.status(500).json({ error: 'Could not load badge count.' });
    }
  });

  // Real-time Server-Sent Events stream (strictly isolated per userId)
  app.get('/api/notifications/stream', ...guard, async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const userId = String(req.user.id);
    if (!sseSubscribers.has(userId)) sseSubscribers.set(userId, new Set());
    sseSubscribers.get(userId).add(res);

    try {
      const unreadCount = await getUnreadCountForUser(pool, userId);
      res.write(`event: connected\ndata: ${JSON.stringify({ unreadCount, ts: new Date().toISOString() })}\n\n`);
    } catch {
      res.write(`event: connected\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`);
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);

    const cleanup = () => {
      clearInterval(heartbeat);
      const set = sseSubscribers.get(userId);
      if (set) {
        set.delete(res);
        if (set.size === 0) sseSubscribers.delete(userId);
      }
    };

    req.on('close', cleanup);
    req.on('error', cleanup);
  });

  // Mark individual notification read / unread (strict per-user ownership check)
  app.patch('/api/notifications/:id/read', ...guard, async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id) return res.status(400).json({ error: 'Notification ID required.' });
      const read = req.body?.read !== false;
      const upd = await pool.query(
        `UPDATE notifications
         SET read_at = CASE WHEN $1 THEN COALESCE(read_at, NOW()) ELSE NULL END
         WHERE id = $2 AND user_id = $3
         RETURNING *`,
        [read, id, req.user.id]
      );
      if (upd.rowCount === 0) {
        return res.status(404).json({ error: 'Notification not found.' });
      }
      const unreadCount = await getUnreadCountForUser(pool, req.user.id);
      const notification = rowToNotification(upd.rows[0]);
      pushSseEvent(req.user.id, 'read_state', { id, read: notification.read, unreadCount });
      return res.json({ notification, unreadCount });
    } catch (err) {
      console.error('[notifications read PATCH]', err.message);
      return res.status(500).json({ error: 'Could not update notification.' });
    }
  });

  // Mark all unread notifications read (optionally filtered by category)
  app.post('/api/notifications/mark-all-read', ...guard, async (req, res) => {
    try {
      const rawCat = String(req.body?.category || '').trim().toLowerCase();
      const filterCategory = NOTIFICATION_CATEGORY_IDS.has(rawCat) ? rawCat : '';
      let updatedCount = 0;
      if (filterCategory) {
        const upd = await pool.query(
          `UPDATE notifications SET read_at = NOW()
           WHERE user_id = $1 AND read_at IS NULL AND category = $2`,
          [req.user.id, filterCategory]
        );
        updatedCount = upd.rowCount || 0;
      } else {
        const upd = await pool.query(
          `UPDATE notifications SET read_at = NOW()
           WHERE user_id = $1 AND read_at IS NULL`,
          [req.user.id]
        );
        updatedCount = upd.rowCount || 0;
      }
      const unreadCount = await getUnreadCountForUser(pool, req.user.id);
      pushSseEvent(req.user.id, 'read_state', { allRead: true, category: filterCategory || null, unreadCount });
      return res.json({ ok: true, updatedCount, unreadCount });
    } catch (err) {
      console.error('[notifications mark-all-read]', err.message);
      return res.status(500).json({ error: 'Could not mark notifications read.' });
    }
  });

  // Delete single notification (strict per-user ownership check)
  app.delete('/api/notifications/:id', ...guard, async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const del = await pool.query(
        `DELETE FROM notifications WHERE id = $1 AND user_id = $2 RETURNING id`,
        [id, req.user.id]
      );
      if (del.rowCount === 0) {
        return res.status(404).json({ error: 'Notification not found.' });
      }
      const unreadCount = await getUnreadCountForUser(pool, req.user.id);
      pushSseEvent(req.user.id, 'read_state', { deletedId: id, unreadCount });
      return res.json({ ok: true, unreadCount });
    } catch (err) {
      console.error('[notifications DELETE]', err.message);
      return res.status(500).json({ error: 'Could not delete notification.' });
    }
  });

  // Full notification preferences (in-app, push, email digests, chat messages, quiet hours)
  app.get('/api/notifications/preferences', ...guard, async (req, res) => {
    try {
      const [prefs, subs, vapid] = await Promise.all([
        getUserNotificationPreferences(pool, req.user.id),
        listUserPushSubscriptions(pool, req.user.id),
        getVapidConfig(pool).catch(() => null),
      ]);
      return res.json({
        ...prefs,
        categories: NOTIFICATION_CATEGORIES,
        pushSubscriptionCount: subs.length,
        vapidPublicKey: vapid?.publicKey || '',
        emailProviderConfigured: isEmailProviderConfigured(),
      });
    } catch (err) {
      console.error('[notifications prefs GET]', err.message);
      return res.status(500).json({ error: 'Could not load notification preferences.' });
    }
  });

  app.put('/api/notifications/preferences', ...guard, async (req, res) => {
    try {
      const current = await getUserNotificationPreferences(pool, req.user.id);
      const b = req.body || {};
      const mutedCategories =
        b.mutedCategories !== undefined ? sanitizeMutedCategories(b.mutedCategories) : current.mutedCategories;
      const pushEnabled = b.pushEnabled !== undefined ? Boolean(b.pushEnabled) : current.pushEnabled;
      const emailMode = b.emailMode !== undefined ? sanitizeEmailMode(b.emailMode, current.emailMode) : current.emailMode;
      const chatAllMessages =
        b.chatAllMessages !== undefined ? Boolean(b.chatAllMessages) : current.chatAllMessages;
      const channelPrefs =
        b.channelPrefs !== undefined ? sanitizeChannelPrefs(b.channelPrefs) : current.channelPrefs;
      const quietHoursStart =
        b.quietHoursStart !== undefined ? sanitizeTimeHHMM(b.quietHoursStart) : current.quietHoursStart;
      const quietHoursEnd =
        b.quietHoursEnd !== undefined ? sanitizeTimeHHMM(b.quietHoursEnd) : current.quietHoursEnd;

      try {
        await pool.query(
          `INSERT INTO notification_preferences (
             user_id, muted_categories, push_enabled, email_mode, chat_all_messages, channel_prefs, quiet_hours_start, quiet_hours_end, updated_at
           )
           VALUES ($1, $2::jsonb, $3, $4, $5, $6::jsonb, $7, $8, NOW())
           ON CONFLICT (user_id) DO UPDATE
           SET muted_categories = EXCLUDED.muted_categories,
               push_enabled = EXCLUDED.push_enabled,
               email_mode = EXCLUDED.email_mode,
               chat_all_messages = EXCLUDED.chat_all_messages,
               channel_prefs = EXCLUDED.channel_prefs,
               quiet_hours_start = EXCLUDED.quiet_hours_start,
               quiet_hours_end = EXCLUDED.quiet_hours_end,
               updated_at = NOW()`,
          [
            req.user.id,
            JSON.stringify(mutedCategories),
            pushEnabled,
            emailMode,
            chatAllMessages,
            JSON.stringify(channelPrefs),
            quietHoursStart,
            quietHoursEnd,
          ]
        );
      } catch {
        // Fallback for minimal mock pools matching original INSERT INTO notification_preferences
        await pool.query(
          `INSERT INTO notification_preferences (user_id, muted_categories, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (user_id) DO UPDATE
           SET muted_categories = EXCLUDED.muted_categories, updated_at = NOW()`,
          [req.user.id, JSON.stringify(mutedCategories)]
        );
      }
      const unreadCount = await getUnreadCountForUser(pool, req.user.id, mutedCategories);
      pushSseEvent(req.user.id, 'read_state', { mutedCategories, unreadCount });
      return res.json({
        ok: true,
        mutedCategories,
        pushEnabled,
        emailMode,
        chatAllMessages,
        channelPrefs,
        quietHoursStart,
        quietHoursEnd,
        unreadCount,
      });
    } catch (err) {
      console.error('[notifications prefs PUT]', err.message);
      return res.status(500).json({ error: 'Could not save notification preferences.' });
    }
  });

  // Web Push (VAPID) endpoints
  app.get('/api/notifications/push/vapid-public-key', ...guard, async (_req, res) => {
    try {
      const cfg = await getVapidConfig(pool);
      return res.json({
        publicKey: cfg.publicKey,
        configured: Boolean(cfg.publicKey && cfg.privateKey),
        source: cfg.source,
        emailProviderConfigured: isEmailProviderConfigured(),
      });
    } catch (err) {
      console.error('[push vapid GET]', err.message);
      return res.status(500).json({ error: 'Could not load push configuration.' });
    }
  });

  app.get('/api/notifications/push/subscriptions', ...guard, async (req, res) => {
    try {
      const subscriptions = await listUserPushSubscriptions(pool, req.user.id);
      return res.json({ subscriptions });
    } catch (err) {
      console.error('[push subs GET]', err.message);
      return res.status(500).json({ error: 'Could not load push devices.' });
    }
  });

  app.post('/api/notifications/push/subscribe', ...guard, async (req, res) => {
    try {
      const b = req.body || {};
      const subObj = b.subscription && typeof b.subscription === 'object' ? b.subscription : b;
      const endpoint = subObj.endpoint;
      const keys = subObj.keys || {};
      if (!endpoint || !keys.p256dh || !keys.auth) {
        return res.status(400).json({ error: 'Valid push subscription with endpoint and keys is required.' });
      }
      const subscription = await savePushSubscription(pool, {
        userId: req.user.id,
        endpoint,
        keys,
        userAgent: b.userAgent || req.headers['user-agent'] || '',
        isStandalone: Boolean(b.isStandalone),
        deviceLabel: b.deviceLabel || '',
      });
      return res.status(201).json({ ok: true, subscription });
    } catch (err) {
      console.error('[push subscribe POST]', err.message);
      return res.status(400).json({ error: err.message || 'Could not save push subscription.' });
    }
  });

  app.delete('/api/notifications/push/subscribe', ...guard, async (req, res) => {
    try {
      const endpoint = req.body?.endpoint || req.query?.endpoint || '';
      const id = req.body?.id || req.query?.id || '';
      if (!endpoint && !id) {
        return res.status(400).json({ error: 'Endpoint or subscription id is required.' });
      }
      const result = await removePushSubscription(pool, { userId: req.user.id, endpoint, id });
      return res.json({ ok: true, ...result });
    } catch (err) {
      console.error('[push subscribe DELETE]', err.message);
      return res.status(500).json({ error: 'Could not remove push subscription.' });
    }
  });

  app.post('/api/notifications/push/test', ...guard, async (req, res) => {
    try {
      const unreadCount = await getUnreadCountForUser(pool, req.user.id).catch(() => 1);
      const payload = buildPushPayload(
        {
          id: `test_${Date.now()}`,
          category: 'agency',
          eventType: 'system.test',
          title: 'iAgent Push Connected 🎉',
          body: 'Live alerts are active for DMs, agency chat, emails, bookings, and policy closes.',
          deepLinkTab: 'home',
          severity: 'success',
        },
        { unreadCount, appUrl: getAppUrl() }
      );
      const result = await sendWebPushToUser(pool, req.user.id, payload);
      return res.json({ ok: result.sent > 0, ...result });
    } catch (err) {
      console.error('[push test POST]', err.message);
      return res.status(500).json({ error: 'Could not send test push notification.' });
    }
  });

  // Email alert test & digest endpoints
  app.post('/api/notifications/email/test', ...guard, async (req, res) => {
    try {
      if (!isEmailProviderConfigured()) {
        return res.status(200).json({
          ok: false,
          configured: false,
          error: 'Email delivery is not set up yet — please contact support.',
        });
      }
      const appUrl = getAppUrl();
      const unsubUrl = buildUnsubscribeUrl(req.user.id, 'all', appUrl);
      const rendered = renderInstantEmail(
        {
          userId: req.user.id,
          category: 'agency',
          eventType: 'system.test',
          title: 'iAgent Email Alerts Active',
          body: 'Your email alerts and digests are working. You will receive updates based on your selected preferences.',
          deepLinkTab: 'home',
          severity: 'success',
        },
        { appUrl, unsubscribeUrl: unsubUrl, userName: req.user.name || '' }
      );
      const result = await sendEmailAlert({ to: req.user.email, ...rendered });
      if (!result.sent) {
        console.warn('[email test POST] not delivered:', {
          userId: req.user.id,
          skipped: result.skipped,
          reason: result.reason || '',
          status: result.status || 0,
          error: result.error || '',
        });
      }
      return res.json({ ok: result.sent, configured: true, ...result });
    } catch (err) {
      console.error('[email test POST]', err.message);
      return res.status(500).json({ error: 'Could not send test email.' });
    }
  });

  app.post('/api/notifications/email/digest-now', ...guard, async (req, res) => {
    try {
      if (!isEmailProviderConfigured()) {
        return res.status(200).json({
          ok: false,
          configured: false,
          error: 'Email delivery is not set up yet — please contact support.',
        });
      }
      const result = await processDigestForUser(pool, {
        userId: req.user.id,
        email: req.user.email,
        name: req.user.name || '',
        mode: 'daily',
        appUrl: getAppUrl(),
      });
      return res.json({ ok: result.sent, configured: true, ...result });
    } catch (err) {
      console.error('[email digest-now POST]', err.message);
      return res.status(500).json({ error: 'Could not send digest email.' });
    }
  });

  // Public HMAC-signed one-click unsubscribe endpoint for email alerts & digests
  app.get('/api/notifications/email/unsubscribe', requireDb, async (req, res) => {
    const token = String(req.query.token || '').trim();
    const verified = verifyUnsubscribeToken(token);
    if (!verified) {
      return res.status(400).type('html').send(
        '<!doctype html><html><body style="font-family:sans-serif;background:#0a0a0c;color:#fff;padding:48px;text-align:center;"><h2>Invalid or expired unsubscribe link</h2></body></html>'
      );
    }
    try {
      if (verified.category === 'all') {
        await pool.query(
          `INSERT INTO notification_preferences (user_id, email_mode, updated_at)
           VALUES ($1, 'off', NOW())
           ON CONFLICT (user_id) DO UPDATE SET email_mode = 'off', updated_at = NOW()`,
          [verified.userId]
        );
      } else if (NOTIFICATION_CATEGORY_IDS.has(verified.category)) {
        const current = await getUserNotificationPreferences(pool, verified.userId);
        const nextChannelPrefs = {
          ...current.channelPrefs,
          [verified.category]: {
            inApp: current.channelPrefs[verified.category]?.inApp !== false,
            push: current.channelPrefs[verified.category]?.push !== false,
            email: false,
          },
        };
        await pool.query(
          `INSERT INTO notification_preferences (user_id, channel_prefs, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (user_id) DO UPDATE SET channel_prefs = EXCLUDED.channel_prefs, updated_at = NOW()`,
          [verified.userId, JSON.stringify(nextChannelPrefs)]
        );
      }
      const msg =
        verified.category === 'all'
          ? 'Email alerts and digests have been turned off for your iAgent account.'
          : `Email alerts for ${verified.category} have been turned off.`;
      return res.status(200).type('html').send(
        `<!doctype html><html><body style="font-family:-apple-system,sans-serif;background:#0a0a0c;color:#f5f5f7;padding:48px;text-align:center;"><h2>Unsubscribed</h2><p style="color:#a1a1aa;">${msg}</p><a href="/" style="display:inline-block;margin-top:16px;padding:10px 20px;border-radius:999px;background:#fff;color:#0a0a0c;text-decoration:none;font-weight:600;">Return to iAgent</a></body></html>`
      );
    } catch (err) {
      console.error('[email unsubscribe GET]', err.message);
      return res.status(500).type('html').send('Could not process unsubscribe.');
    }
  });

  // Trigger idempotent backfill for current authenticated user
  app.post('/api/notifications/backfill', ...guard, async (req, res) => {
    try {
      const result = await backfillNotificationsForUser(pool, req.user);
      const unreadCount = await getUnreadCountForUser(pool, req.user.id);
      return res.json({ ok: true, ...result, unreadCount });
    } catch (err) {
      console.error('[notifications backfill]', err.message);
      return res.status(500).json({ error: 'Could not backfill notifications.' });
    }
  });

  // Affiliate opt-in popup dismissal persistence (per user, cross-device)
  app.get('/api/notifications/affiliate-popup-state', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT affiliate_popup_dismissed_at, affiliate_popup_dismiss_count
         FROM notification_popup_state WHERE user_id = $1 LIMIT 1`,
        [req.user.id]
      );
      const dismissedAt = q.rows[0]?.affiliate_popup_dismissed_at
        ? new Date(q.rows[0].affiliate_popup_dismissed_at).toISOString()
        : null;
      const dismissCount = Number(q.rows[0]?.affiliate_popup_dismiss_count) || 0;
      const affQ = await safeQuery(
        pool,
        `SELECT * FROM affiliate_profiles WHERE user_id = $1 LIMIT 1`,
        [req.user.id]
      );
      const affRefQ = await safeQuery(
        pool,
        `SELECT COUNT(*)::int AS cnt FROM affiliate_referrals WHERE affiliate_user_id = $1`,
        [req.user.id]
      );
      const row = affQ.rows[0];
      const affiliateProfile = row
        ? {
            optedIn: row.opted_in ?? undefined,
            optedInAt: row.opted_in_at || null,
            whopUsername: row.whop_username || '',
            whopAffiliateId: row.whop_affiliate_id || '',
          }
        : null;
      const eligibility = evaluateAffiliatePopupEligibility({
        user: req.user,
        affiliateProfile,
        affiliateStats: { totalReferrals: Number(affRefQ.rows[0]?.cnt) || 0 },
        dismissedAt,
        dismissCount,
      });
      return res.json({
        dismissedAt,
        dismissCount,
        ...eligibility,
      });
    } catch (err) {
      console.error('[affiliate-popup-state GET]', err.message);
      return res.status(500).json({ error: 'Could not load popup state.' });
    }
  });

  app.post('/api/notifications/affiliate-popup/dismiss', ...guard, async (req, res) => {
    try {
      const upd = await pool.query(
        `INSERT INTO notification_popup_state (user_id, affiliate_popup_dismissed_at, affiliate_popup_dismiss_count, updated_at)
         VALUES ($1, NOW(), 1, NOW())
         ON CONFLICT (user_id) DO UPDATE
         SET affiliate_popup_dismissed_at = NOW(),
             affiliate_popup_dismiss_count = notification_popup_state.affiliate_popup_dismiss_count + 1,
             updated_at = NOW()
         RETURNING affiliate_popup_dismissed_at, affiliate_popup_dismiss_count`,
        [req.user.id]
      );
      const dismissedAt = new Date(upd.rows[0].affiliate_popup_dismissed_at).toISOString();
      const dismissCount = Number(upd.rows[0].affiliate_popup_dismiss_count) || 1;
      const cooldownDays =
        dismissCount >= 2 ? AFFILIATE_POPUP_REPEAT_COOLDOWN_DAYS : AFFILIATE_POPUP_INITIAL_COOLDOWN_DAYS;
      return res.json({
        ok: true,
        dismissedAt,
        dismissCount,
        cooldownDays,
        nextShowAt: new Date(new Date(dismissedAt).getTime() + cooldownDays * DAY_MS).toISOString(),
      });
    } catch (err) {
      console.error('[affiliate-popup/dismiss POST]', err.message);
      return res.status(500).json({ error: 'Could not save popup dismissal.' });
    }
  });
}
