import crypto from 'node:crypto';
import * as webpush from 'web-push';

const ICON_192 = '/brand/iagent-icon-192-v3.png';
const BADGE_ICON = '/brand/iagent-icon-192-v3.png';

function makeId(prefix = 'psub') {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function detectDevicePlatform(userAgent = '') {
  const ua = String(userAgent || '');
  const lower = ua.toLowerCase();
  const isIos = /iphone|ipod/.test(lower) || (/ipad/.test(lower));
  const isAndroid = /android/.test(lower);
  const isMac = /macintosh|mac os x/.test(lower) && !isIos;
  const isWindows = /windows/.test(lower);
  const isLinux = /linux/.test(lower) && !isAndroid;

  let browser = 'Browser';
  if (/edg\//.test(lower)) browser = 'Edge';
  else if (/crios|chrome\//.test(lower) && !/edg\//.test(lower)) browser = 'Chrome';
  else if (/fxios|firefox\//.test(lower)) browser = 'Firefox';
  else if (/safari\//.test(lower)) browser = 'Safari';

  if (isIos) {
    const dev = /ipad/.test(lower) ? 'iPad' : 'iPhone';
    return { platform: 'ios', isIos: true, label: `${dev} (${browser})` };
  }
  if (isAndroid) return { platform: 'android', isIos: false, label: `Android (${browser})` };
  if (isMac) return { platform: 'macos', isIos: false, label: `Mac (${browser})` };
  if (isWindows) return { platform: 'windows', isIos: false, label: `Windows (${browser})` };
  if (isLinux) return { platform: 'linux', isIos: false, label: `Linux (${browser})` };
  return { platform: 'web', isIos: false, label: browser };
}

export function buildDeepLinkPath({
  deepLinkTab = 'home',
  deepLinkEntityType = '',
  deepLinkEntityId = '',
  meta = {},
} = {}) {
  const params = new URLSearchParams();
  const tab = String(deepLinkTab || 'home').trim() || 'home';
  params.set('ntfTab', tab);
  if (deepLinkEntityType) params.set('ntfType', String(deepLinkEntityType).trim());
  if (deepLinkEntityId) params.set('ntfId', String(deepLinkEntityId).trim());
  if (meta && typeof meta === 'object' && meta.subTab) {
    params.set('ntfSub', String(meta.subTab).trim());
  }
  return `/?${params.toString()}`;
}

export function buildDeepLinkUrl(notification, appUrl = '') {
  const path = buildDeepLinkPath(notification);
  const base = String(appUrl || '').trim().replace(/\/+$/, '');
  return base ? `${base}${path}` : path;
}

/**
 * Generates dynamic, specific, human-readable push notification titles & bodies
 * for every iAgent event type across DM, agency chat, email, policy close, CRM,
 * tasks, appointments, inbox, campaigns, affiliates, billing, and agency.
 */
export function buildPushPayload(notification, { unreadCount = 1, appUrl = '' } = {}) {
  const n = notification || {};
  const eventType = String(n.eventType || n.event_type || 'system.info');
  const category = String(n.category || 'agency');
  const rawTitle = String(n.title || '').trim();
  const rawBody = String(n.body || '').trim();
  const meta = n.meta && typeof n.meta === 'object' ? n.meta : {};
  const severity = String(n.severity || 'info');
  const entityId = String(n.deepLinkEntityId || '');
  const entityType = String(n.deepLinkEntityType || '');

  let title = rawTitle || 'iAgent Update';
  let body = rawBody;
  let tag = `iagent-${category}`;
  let urgency = 'normal';
  let requireInteraction = false;

  switch (eventType) {
    case 'chat.dm':
      title = rawTitle || 'New Direct Message';
      body = rawBody || 'Tap to reply in Agency Chat.';
      tag = meta.channelId ? `iagent-dm-${meta.channelId}` : `iagent-dm-${entityId || 'msg'}`;
      urgency = 'high';
      break;
    case 'chat.mention':
      title = rawTitle || 'You were mentioned in chat';
      body = rawBody || 'Tap to view the message.';
      tag = meta.channelId ? `iagent-chat-mention-${meta.channelId}` : 'iagent-chat-mention';
      urgency = 'high';
      break;
    case 'chat.announcement':
      title = rawTitle || 'Agency Announcement';
      body = rawBody || 'Tap to read the announcement.';
      tag = meta.channelId ? `iagent-announce-${meta.channelId}` : 'iagent-announce';
      urgency = 'high';
      requireInteraction = true;
      break;
    case 'chat.deal_card':
      title = rawTitle || '🎉 New Policy Closed in Agency!';
      body = rawBody || 'A new deal card was posted in Agency Chat.';
      tag = `iagent-deal-${entityId || n.id || 'card'}`;
      urgency = 'high';
      break;
    case 'chat.message':
      title = rawTitle || 'New Agency Chat Message';
      body = rawBody || 'Tap to open the conversation.';
      tag = meta.channelId ? `iagent-chat-${meta.channelId}` : 'iagent-chat';
      urgency = 'normal';
      break;
    case 'email.received':
      title = rawTitle || 'New Email Received';
      body = rawBody || 'Open Inbox to read and reply.';
      tag = meta.threadId ? `iagent-email-${meta.threadId}` : `iagent-email-${entityId || 'msg'}`;
      urgency = 'high';
      break;
    case 'crm.policy_issued':
      title = rawTitle.startsWith('Policy') ? `🎉 ${rawTitle}` : `🎉 Policy Closed: ${rawTitle || 'Client'}`;
      body = rawBody || 'Issued policy recorded in your CRM.';
      tag = `iagent-policy-${entityId || n.id || 'close'}`;
      urgency = 'high';
      requireInteraction = true;
      break;
    case 'agency.downline_policy_issued':
      title = rawTitle || '🎉 Downline Policy Closed';
      body = rawBody || 'A team member just issued a policy.';
      tag = `iagent-downline-policy-${entityId || n.id || 'close'}`;
      urgency = 'high';
      break;
    case 'crm.client_created':
    case 'crm.inbound_lead':
    case 'crm.intake_submitted':
      title = rawTitle || 'New Lead in CRM';
      body = rawBody || 'Tap to view client details.';
      tag = `iagent-crm-${entityId || 'lead'}`;
      urgency = 'high';
      break;
    case 'crm.review_responded':
      title = rawTitle || 'Client Responded to Coverage Review';
      body = rawBody || 'Tap to check their response in CRM.';
      tag = `iagent-review-${entityId || 'client'}`;
      urgency = 'high';
      break;
    case 'crm.stage_changed':
    case 'crm.pending_uw':
      title = rawTitle || 'CRM Pipeline Update';
      body = rawBody || 'Open CRM to review status.';
      tag = `iagent-crm-${entityId || 'stage'}`;
      break;
    case 'task.overdue':
      title = rawTitle || 'Overdue Task';
      body = rawBody || 'Open Tasks to complete or snooze.';
      tag = `iagent-task-${entityId || 'overdue'}`;
      urgency = 'high';
      requireInteraction = true;
      break;
    case 'task.due_today':
      title = rawTitle || 'Task Due Today';
      body = rawBody || 'Open Tasks to stay on schedule.';
      tag = `iagent-task-${entityId || 'today'}`;
      urgency = 'normal';
      break;
    case 'appointment.booked':
    case 'appointment.created':
      title = rawTitle || 'New Appointment Booked';
      body = rawBody || 'Tap to open Calendar.';
      tag = `iagent-appt-${entityId || 'new'}`;
      urgency = 'high';
      requireInteraction = true;
      break;
    case 'appointment.cancelled':
      title = rawTitle || 'Appointment Cancelled';
      body = rawBody || 'Your calendar has been updated.';
      tag = `iagent-appt-${entityId || 'cancel'}`;
      urgency = 'normal';
      break;
    case 'inbox.sms_inbound':
      title = rawTitle || 'New Inbound SMS';
      body = rawBody || 'Tap to reply from Inbox.';
      tag = `iagent-sms-${entityId || 'msg'}`;
      urgency = 'high';
      break;
    case 'inbox.call_completed':
      title = rawTitle || 'AI Call Completed';
      body = rawBody || 'Tap to review call summary.';
      tag = `iagent-call-${entityId || 'done'}`;
      break;
    case 'affiliate.new_referral':
    case 'affiliate.commission_recorded':
    case 'affiliate.payout_recorded':
    case 'affiliate.payout_updated':
      title = rawTitle || 'Affiliate Update';
      body = rawBody || 'Open Affiliates for details.';
      tag = `iagent-aff-${entityId || eventType}`;
      urgency = 'high';
      break;
    case 'billing.payment_failed':
    case 'billing.subscription_inactive':
      title = rawTitle || 'Billing Action Required';
      body = rawBody || 'Update your payment method in Payments.';
      tag = 'iagent-billing-alert';
      urgency = 'high';
      requireInteraction = true;
      break;
    case 'billing.credits_added':
    case 'billing.subscription_active':
    case 'billing.invoice_paid':
      title = rawTitle || 'Billing Update';
      body = rawBody || 'Open Payments to view your account.';
      tag = `iagent-billing-${eventType}`;
      break;
    case 'workflow.automation_triggered':
    case 'workflow.automation_saved':
    case 'workflow.campaign_saved':
      title = rawTitle || 'Campaign Update';
      body = rawBody || 'Open Campaigns to inspect details.';
      tag = `iagent-workflow-${entityId || 'update'}`;
      break;
    default:
      if (severity === 'danger' || severity === 'warning') {
        urgency = 'high';
      }
      if (eventType.startsWith('inbox.call_')) {
        tag = `iagent-call-${entityId || eventType}`;
      }
      break;
  }

  // Fallback for iOS requirement: never send empty title/body
  title = title.slice(0, 120) || 'iAgent Update';
  body = (body || 'Tap to open in iAgent.').slice(0, 240);

  const deepLinkPath = buildDeepLinkPath(n);
  const url = buildDeepLinkUrl(n, appUrl);
  const badgeCount = Math.max(0, Number(unreadCount) || 0);

  return {
    title,
    body,
    icon: ICON_192,
    badge: BADGE_ICON,
    tag,
    renotify: true,
    requireInteraction,
    urgency,
    unreadCount: badgeCount,
    url,
    deepLinkPath,
    data: {
      url: deepLinkPath,
      fullUrl: url,
      notificationId: n.id || '',
      category,
      eventType,
      severity,
      unreadCount: badgeCount,
      deepLink: {
        tab: n.deepLinkTab || 'home',
        entityType,
        entityId,
        subTab: meta.subTab ? String(meta.subTab) : '',
      },
      title,
      body,
      createdAt: n.createdAt || new Date().toISOString(),
    },
    timestamp: Date.now(),
  };
}

let cachedVapidConfig = null;

export function __resetVapidCache() {
  cachedVapidConfig = null;
}

export async function initPushSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification_vapid_keys (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      public_key TEXT NOT NULL,
      private_key TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT 'mailto:support@iagentsystem.com',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL DEFAULT 'web',
      is_ios BOOLEAN NOT NULL DEFAULT FALSE,
      is_standalone BOOLEAN NOT NULL DEFAULT FALSE,
      device_label TEXT NOT NULL DEFAULT 'Browser',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      last_error TEXT NOT NULL DEFAULT '',
      last_sent_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_push_subs_user_active
      ON push_subscriptions(user_id, active);
  `);
}

export async function getVapidConfig(pool) {
  const envPublic = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const envSubject = String(process.env.VAPID_SUBJECT || 'mailto:support@iagentsystem.com').trim();

  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate, subject: envSubject, source: 'env' };
  }

  if (cachedVapidConfig && cachedVapidConfig.source === 'db') {
    return cachedVapidConfig;
  }

  if (pool) {
    try {
      const existing = await pool.query(
        'SELECT public_key, private_key, subject FROM notification_vapid_keys WHERE id = 1 LIMIT 1'
      );
      if (existing.rowCount > 0 && existing.rows[0].public_key && existing.rows[0].private_key) {
        cachedVapidConfig = {
          publicKey: existing.rows[0].public_key,
          privateKey: existing.rows[0].private_key,
          subject: existing.rows[0].subject || envSubject,
          source: 'db',
        };
        return cachedVapidConfig;
      }

      const generated = webpush.generateVAPIDKeys();
      const ins = await pool.query(
        `INSERT INTO notification_vapid_keys (id, public_key, private_key, subject)
         VALUES (1, $1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET id = notification_vapid_keys.id
         RETURNING public_key, private_key, subject`,
        [generated.publicKey, generated.privateKey, envSubject]
      );
      if (ins.rowCount > 0) {
        cachedVapidConfig = {
          publicKey: ins.rows[0].public_key,
          privateKey: ins.rows[0].private_key,
          subject: ins.rows[0].subject || envSubject,
          source: 'db',
        };
        return cachedVapidConfig;
      }
    } catch (err) {
      console.warn('[push] VAPID DB lookup failed, using transient key:', err.message);
    }
  }

  if (!cachedVapidConfig) {
    const generated = webpush.generateVAPIDKeys();
    cachedVapidConfig = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: envSubject,
      source: 'memory',
    };
  }
  return cachedVapidConfig;
}

export async function savePushSubscription(
  pool,
  {
    userId,
    endpoint,
    keys = {},
    userAgent = '',
    isStandalone = false,
    deviceLabel = '',
  } = {}
) {
  if (!pool || !userId || !endpoint || !keys?.p256dh || !keys?.auth) {
    throw new Error('Invalid push subscription payload.');
  }
  const cleanEndpoint = String(endpoint).trim();
  if (!cleanEndpoint.startsWith('https://')) {
    throw new Error('Push endpoint must use HTTPS.');
  }
  const detected = detectDevicePlatform(userAgent);
  const label = String(deviceLabel || detected.label || 'Device').trim().slice(0, 80);
  const id = makeId('psub');

  const res = await pool.query(
    `INSERT INTO push_subscriptions (
       id, user_id, endpoint, p256dh, auth, user_agent, platform, is_ios, is_standalone, device_label, active, last_error, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE,'',NOW())
     ON CONFLICT (endpoint) DO UPDATE
     SET user_id = EXCLUDED.user_id,
         p256dh = EXCLUDED.p256dh,
         auth = EXCLUDED.auth,
         user_agent = EXCLUDED.user_agent,
         platform = EXCLUDED.platform,
         is_ios = EXCLUDED.is_ios,
         is_standalone = EXCLUDED.is_standalone,
         device_label = EXCLUDED.device_label,
         active = TRUE,
         last_error = '',
         updated_at = NOW()
     RETURNING id, user_id, endpoint, platform, is_ios, is_standalone, device_label, active, last_sent_at, created_at, updated_at`,
    [
      id,
      String(userId),
      cleanEndpoint,
      String(keys.p256dh).trim(),
      String(keys.auth).trim(),
      String(userAgent || '').slice(0, 300),
      detected.platform,
      detected.isIos,
      Boolean(isStandalone),
      label,
    ]
  );
  return rowToSubscription(res.rows[0]);
}

export function rowToSubscription(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    endpoint: row.endpoint,
    platform: row.platform || 'web',
    isIos: Boolean(row.is_ios),
    isStandalone: Boolean(row.is_standalone),
    deviceLabel: row.device_label || 'Browser',
    active: row.active !== false,
    lastError: row.last_error || '',
    lastSentAt: row.last_sent_at ? new Date(row.last_sent_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function listUserPushSubscriptions(pool, userId) {
  if (!pool || !userId) return [];
  try {
    const q = await pool.query(
      `SELECT id, user_id, endpoint, platform, is_ios, is_standalone, device_label, active, last_error, last_sent_at, created_at, updated_at
       FROM push_subscriptions
       WHERE user_id = $1 AND active = TRUE
       ORDER BY updated_at DESC`,
      [String(userId)]
    );
    return q.rows.map(rowToSubscription);
  } catch {
    return [];
  }
}

export async function removePushSubscription(pool, { userId, endpoint = '', id = '' } = {}) {
  if (!pool || !userId || (!endpoint && !id)) return { removed: 0 };
  if (id) {
    const del = await pool.query(
      `DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2 RETURNING id`,
      [String(id), String(userId)]
    );
    return { removed: del.rowCount || 0 };
  }
  const del = await pool.query(
    `DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2 RETURNING id`,
    [String(endpoint).trim(), String(userId)]
  );
  return { removed: del.rowCount || 0 };
}

/**
 * Send a Web Push payload to all active subscriptions owned by userId.
 * Automatically removes/deactivates expired 404/410 subscriptions.
 */
export async function sendWebPushToUser(
  pool,
  userId,
  payload,
  { webPushClient = webpush, vapidConfig = null } = {}
) {
  if (!pool || !userId || !payload) return { sent: 0, failed: 0, removed: 0, total: 0 };
  let subs = [];
  try {
    const q = await pool.query(
      `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1 AND active = TRUE`,
      [String(userId)]
    );
    subs = q.rows || [];
  } catch {
    return { sent: 0, failed: 0, removed: 0, total: 0 };
  }
  if (subs.length === 0) return { sent: 0, failed: 0, removed: 0, total: 0 };

  const cfg = vapidConfig || (await getVapidConfig(pool));
  if (!cfg?.publicKey || !cfg?.privateKey) {
    return { sent: 0, failed: 0, removed: 0, total: subs.length, error: 'VAPID not configured' };
  }

  const bodyString = JSON.stringify({
    title: payload.title,
    body: payload.body,
    icon: payload.icon || ICON_192,
    badge: payload.badge || BADGE_ICON,
    tag: payload.tag || 'iagent-alert',
    renotify: payload.renotify !== false,
    requireInteraction: Boolean(payload.requireInteraction),
    unreadCount: payload.unreadCount,
    url: payload.url || payload.deepLinkPath || '/',
    data: payload.data || {},
    timestamp: payload.timestamp || Date.now(),
  });

  const options = {
    TTL: 60 * 60 * 24, // 24h
    urgency: payload.urgency === 'high' ? 'high' : 'normal',
    vapidDetails: {
      subject: cfg.subject || 'mailto:support@iagentsystem.com',
      publicKey: cfg.publicKey,
      privateKey: cfg.privateKey,
    },
  };

  let sent = 0;
  let failed = 0;
  let removed = 0;
  const errors = [];

  for (const sub of subs) {
    const subscription = {
      endpoint: sub.endpoint,
      keys: {
        p256dh: sub.p256dh,
        auth: sub.auth,
      },
    };
    try {
      await webPushClient.sendNotification(subscription, bodyString, options);
      sent += 1;
      await pool
        .query(`UPDATE push_subscriptions SET last_sent_at = NOW(), last_error = '', updated_at = NOW() WHERE id = $1`, [
          sub.id,
        ])
        .catch(() => {});
    } catch (err) {
      const statusCode = Number(err?.statusCode) || 0;
      const msg = String(err?.body || err?.message || 'Push send failed').slice(0, 200);
      if (statusCode === 404 || statusCode === 410) {
        removed += 1;
        await pool.query(`DELETE FROM push_subscriptions WHERE id = $1`, [sub.id]).catch(() => {});
      } else {
        failed += 1;
        errors.push({ id: sub.id, statusCode, error: msg });
        await pool
          .query(`UPDATE push_subscriptions SET last_error = $1, updated_at = NOW() WHERE id = $2`, [msg, sub.id])
          .catch(() => {});
      }
    }
  }

  return { sent, failed, removed, total: subs.length, errors };
}
