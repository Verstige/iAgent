import crypto from 'node:crypto';
import { getAppUrl } from './appUrl.mjs';
import { buildDeepLinkUrl } from './push.mjs';

function makeId(prefix = 'emq') {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getUnsubSecret() {
  return (
    process.env.NOTIFICATION_UNSUBSCRIBE_SECRET ||
    process.env.CAMPAIGN_CREDENTIAL_KEY ||
    process.env.VAPID_PRIVATE_KEY ||
    'iagent-local-unsubscribe-secret'
  );
}

function maskEmail(email = '') {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return '***';
  return `${s[0]}***${s.slice(at)}`;
}

export function getMissingEmailEnvVars() {
  const missing = [];
  if (!String(process.env.RESEND_API_KEY || '').trim()) missing.push('RESEND_API_KEY');
  if (!String(process.env.RESEND_FROM_EMAIL || '').trim()) missing.push('RESEND_FROM_EMAIL');
  return missing;
}

export function isEmailProviderConfigured() {
  return getMissingEmailEnvVars().length === 0;
}

export function buildUnsubscribeToken(userId, category = 'all', secret = getUnsubSecret()) {
  const payload = Buffer.from(
    JSON.stringify({ u: String(userId), c: String(category || 'all') }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyUnsubscribeToken(token, secret = getUnsubSecret()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed?.u) return null;
    return { userId: String(parsed.u), category: String(parsed.c || 'all') };
  } catch {
    return null;
  }
}

export function buildUnsubscribeUrl(userId, category = 'all', appUrl = getAppUrl()) {
  const token = buildUnsubscribeToken(userId, category);
  const base = String(appUrl || '').replace(/\/+$/, '');
  return `${base}/api/notifications/email/unsubscribe?token=${encodeURIComponent(token)}`;
}

const SEVERITY_ACCENT = {
  success: '#10b981',
  warning: '#f59e0b',
  danger: '#ef4444',
  info: '#3b82f6',
};

const CATEGORY_TITLES = {
  crm: 'CRM & Policies',
  tasks: 'Tasks & Reminders',
  appointments: 'Appointments',
  inbox: 'Inbox & AI Calls',
  email: 'Email',
  chat: 'Agency Chat & DMs',
  workflows: 'Workflows & Campaigns',
  affiliates: 'Affiliates',
  billing: 'Billing & Credits',
  agency: 'Agency & Downline',
};

export function renderInstantEmail(notification, { appUrl = getAppUrl(), unsubscribeUrl = '', userName = '' } = {}) {
  const n = notification || {};
  const title = String(n.title || 'iAgent Notification').trim();
  const body = String(n.body || 'Open iAgent to view details.').trim();
  const url = buildDeepLinkUrl(n, appUrl);
  const accent = SEVERITY_ACCENT[n.severity] || SEVERITY_ACCENT.info;
  const catLabel = CATEGORY_TITLES[n.category] || 'Notification';
  const greeting = userName ? `Hi ${escapeHtml(String(userName).split(' ')[0])},` : 'Hi there,';
  const unsub = unsubscribeUrl || buildUnsubscribeUrl(n.userId || '', n.category || 'all', appUrl);

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#0a0a0c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f5f5f7;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0c;padding:28px 16px;">
      <tr><td align="center">
        <table width="100%" style="max-width:540px;background:#16161a;border:1px solid #27272e;border-radius:18px;overflow:hidden;">
          <tr><td style="height:4px;background:${accent};"></td></tr>
          <tr><td style="padding:24px 26px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${accent};margin-bottom:8px;">iAgent · ${escapeHtml(catLabel)}</div>
            <p style="margin:0 0 12px;font-size:13px;color:#a1a1aa;">${greeting}</p>
            <h1 style="margin:0 0 10px;font-size:20px;line-height:1.3;color:#ffffff;font-weight:600;">${escapeHtml(title)}</h1>
            <p style="margin:0 0 22px;font-size:14px;line-height:1.55;color:#d4d4d8;">${escapeHtml(body)}</p>
            <a href="${escapeHtml(url)}" style="display:inline-block;padding:11px 20px;background:#ffffff;color:#0a0a0c;text-decoration:none;border-radius:999px;font-size:13px;font-weight:600;">Open in iAgent</a>
          </td></tr>
          <tr><td style="padding:14px 26px;border-top:1px solid #27272e;font-size:11px;color:#71717a;">
            You're receiving instant email alerts for ${escapeHtml(catLabel)}.
            <a href="${escapeHtml(unsub)}" style="color:#a1a1aa;text-decoration:underline;">Unsubscribe</a>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  const text = `${title}\n\n${body}\n\nOpen in iAgent: ${url}\n\nUnsubscribe: ${unsub}`;
  return { subject: title, html, text };
}

export function renderDigestEmail(
  items = [],
  { mode = 'daily', appUrl = getAppUrl(), unsubscribeUrl = '', userName = '' } = {}
) {
  const list = Array.isArray(items) ? items : [];
  const count = list.length;
  const label = mode === 'hourly' ? 'Hourly' : 'Daily';
  const subject = `iAgent ${label} Digest: ${count} update${count === 1 ? '' : 's'}`;
  const greeting = userName ? `Hi ${escapeHtml(String(userName).split(' ')[0])},` : 'Hi there,';
  const unsub = unsubscribeUrl || `${String(appUrl || '').replace(/\/+$/, '')}/?ntfTab=home`;

  const groups = new Map();
  for (const item of list) {
    const cat = String(item.category || 'agency');
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(item);
  }

  let sectionsHtml = '';
  const textParts = [`${subject}\n`];

  for (const [cat, catItems] of groups.entries()) {
    const catTitle = CATEGORY_TITLES[cat] || cat;
    textParts.push(`\n[${catTitle}]`);
    const rowsHtml = catItems
      .slice(0, 12)
      .map((item) => {
        const deepUrl = item.deep_link_url || buildDeepLinkUrl(item, appUrl);
        textParts.push(`- ${item.title}${item.body ? `: ${item.body}` : ''} (${deepUrl})`);
        return `<div style="padding:10px 0;border-bottom:1px solid #27272e;">
          <a href="${escapeHtml(deepUrl)}" style="font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">${escapeHtml(item.title)}</a>
          ${item.body ? `<div style="font-size:12.5px;color:#a1a1aa;margin-top:3px;line-height:1.45;">${escapeHtml(String(item.body).slice(0, 180))}</div>` : ''}
        </div>`;
      })
      .join('');
    sectionsHtml += `<div style="margin-bottom:20px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#a1a1aa;margin-bottom:6px;">${escapeHtml(catTitle)} (${catItems.length})</div>
      ${rowsHtml}
    </div>`;
  }

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#0a0a0c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f5f5f7;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0c;padding:28px 16px;">
      <tr><td align="center">
        <table width="100%" style="max-width:560px;background:#16161a;border:1px solid #27272e;border-radius:18px;overflow:hidden;">
          <tr><td style="padding:24px 26px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#3b82f6;margin-bottom:6px;">iAgent · ${escapeHtml(label)} Summary</div>
            <p style="margin:0 0 8px;font-size:13px;color:#a1a1aa;">${greeting}</p>
            <h1 style="margin:0 0 20px;font-size:21px;color:#ffffff;font-weight:600;">${count} new notification${count === 1 ? '' : 's'}</h1>
            ${sectionsHtml}
            <a href="${escapeHtml(String(appUrl || '').replace(/\/+$/, '') || '/')}" style="display:inline-block;padding:11px 20px;background:#ffffff;color:#0a0a0c;text-decoration:none;border-radius:999px;font-size:13px;font-weight:600;">Open iAgent</a>
          </td></tr>
          <tr><td style="padding:14px 26px;border-top:1px solid #27272e;font-size:11px;color:#71717a;">
            Receiving ${escapeHtml(label.toLowerCase())} email digests from iAgent.
            <a href="${escapeHtml(unsub)}" style="color:#a1a1aa;text-decoration:underline;">Turn off email digests</a>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  textParts.push(`\nTurn off email digests: ${unsub}`);
  return { subject, html, text: textParts.join('\n') };
}

export async function sendEmailAlert({ to, subject, html, text, fetchImpl = fetch } = {}) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.RESEND_FROM_EMAIL || '').trim();
  const recipient = String(to || '').trim();

  if (!recipient || !recipient.includes('@')) {
    return { sent: false, skipped: true, reason: 'invalid_recipient' };
  }
  if (!apiKey || !from) {
    const missing = getMissingEmailEnvVars();
    console.warn('[emailAlerts] send skipped (email_provider_not_configured):', {
      missing,
      to: maskEmail(recipient),
      subject: String(subject || '').slice(0, 80),
    });
    return { sent: false, skipped: true, reason: 'email_provider_not_configured' };
  }

  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [recipient],
        subject: String(subject || 'iAgent Notification').slice(0, 180),
        html,
        text,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const error = errText.slice(0, 200) || `HTTP ${res.status}`;
      console.error('[emailAlerts] send failed:', {
        status: res.status,
        to: maskEmail(recipient),
        from,
        error,
      });
      return { sent: false, skipped: false, status: res.status, error };
    }
    const data = await res.json().catch(() => ({}));
    return { sent: true, id: data?.id || '' };
  } catch (err) {
    const error = String(err?.message || 'Send failed').slice(0, 200);
    console.error('[emailAlerts] send exception:', {
      to: maskEmail(recipient),
      from,
      error,
    });
    return { sent: false, skipped: false, error };
  }
}

export async function initEmailAlertSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS email_notification_queue (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notification_id TEXT,
      category TEXT NOT NULL,
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      deep_link_url TEXT NOT NULL DEFAULT '',
      severity TEXT NOT NULL DEFAULT 'info',
      digest_batch_id TEXT,
      sent_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_email_queue_pending
      ON email_notification_queue(user_id, sent_at, created_at);

    CREATE TABLE IF NOT EXISTS email_digest_log (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL,
      item_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'sent',
      error TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export async function queueNotificationEmail(pool, notification, { appUrl = getAppUrl() } = {}) {
  if (!pool || !notification?.userId || !notification?.title) return { queued: false };
  const id = makeId('emq');
  const url = buildDeepLinkUrl(notification, appUrl);
  try {
    await pool.query(
      `INSERT INTO email_notification_queue (
         id, user_id, notification_id, category, event_type, title, body, deep_link_url, severity
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        String(notification.userId),
        notification.id || null,
        String(notification.category || 'agency'),
        String(notification.eventType || 'system.info'),
        String(notification.title).slice(0, 180),
        String(notification.body || '').slice(0, 500),
        url,
        String(notification.severity || 'info'),
      ]
    );
    return { queued: true, id };
  } catch {
    return { queued: false };
  }
}

export async function processDigestForUser(
  pool,
  { userId, email, name = '', mode = 'daily', appUrl = getAppUrl(), fetchImpl = fetch } = {}
) {
  if (!pool || !userId) return { sent: false, itemCount: 0 };
  const pendingQ = await pool.query(
    `SELECT * FROM email_notification_queue
     WHERE user_id = $1 AND sent_at IS NULL
     ORDER BY created_at ASC
     LIMIT 60`,
    [String(userId)]
  );
  if (pendingQ.rowCount === 0) return { sent: false, itemCount: 0, reason: 'empty' };

  const items = pendingQ.rows;
  const unsubUrl = buildUnsubscribeUrl(userId, 'all', appUrl);
  const rendered = renderDigestEmail(items, { mode, appUrl, unsubscribeUrl: unsubUrl, userName: name });
  const delivery = await sendEmailAlert({
    to: email,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    fetchImpl,
  });

  const batchId = makeId('edg');
  if (delivery.sent) {
    const ids = items.map((i) => i.id);
    await pool.query(
      `UPDATE email_notification_queue
       SET sent_at = NOW(), digest_batch_id = $1
       WHERE id = ANY($2::text[])`,
      [batchId, ids]
    );
  }
  await pool
    .query(
      `INSERT INTO email_digest_log (id, user_id, mode, item_count, status, error)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        batchId,
        String(userId),
        String(mode),
        items.length,
        delivery.sent ? 'sent' : delivery.skipped ? 'skipped' : 'failed',
        String(delivery.error || delivery.reason || '').slice(0, 200),
      ]
    )
    .catch(() => {});

  return {
    sent: delivery.sent,
    skipped: delivery.skipped,
    reason: delivery.reason,
    error: delivery.error,
    itemCount: items.length,
    batchId,
  };
}

export async function processPendingEmailDigests(pool, { now = new Date(), appUrl = getAppUrl(), fetchImpl = fetch } = {}) {
  if (!pool || !isEmailProviderConfigured()) return { processed: 0, skipped: true };
  try {
    const usersQ = await pool.query(
      `SELECT DISTINCT u.id, u.email, u.name, p.email_mode,
              (SELECT MAX(created_at) FROM email_digest_log l WHERE l.user_id = u.id AND l.status = 'sent') AS last_digest_at
       FROM email_notification_queue q
       JOIN users u ON u.id = q.user_id
       LEFT JOIN notification_preferences p ON p.user_id = u.id
       WHERE q.sent_at IS NULL AND u.active = TRUE AND COALESCE(p.email_mode, 'daily') IN ('hourly', 'daily')`
    );
    let processed = 0;
    const nowMs = now.getTime();
    for (const row of usersQ.rows) {
      const mode = row.email_mode || 'daily';
      const minIntervalMs = mode === 'hourly' ? 55 * 60_000 : 23 * 3600_000;
      const lastMs = row.last_digest_at ? new Date(row.last_digest_at).getTime() : 0;
      if (lastMs && nowMs - lastMs < minIntervalMs) continue;
      const res = await processDigestForUser(pool, {
        userId: row.id,
        email: row.email,
        name: row.name,
        mode,
        appUrl,
        fetchImpl,
      });
      if (res.sent) processed += 1;
    }
    return { processed, skipped: false };
  } catch (err) {
    console.warn('[emailAlerts] digest run failed:', err.message);
    return { processed: 0, error: err.message };
  }
}

let digestInterval = null;
export function startNotificationDigestScheduler(pool) {
  if (!pool || digestInterval) return;
  digestInterval = setInterval(() => {
    processPendingEmailDigests(pool).catch((err) => {
      console.warn('[emailAlerts] scheduler error:', err.message);
    });
  }, 5 * 60_000);
  if (typeof digestInterval.unref === 'function') digestInterval.unref();
}
