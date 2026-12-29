import crypto from 'node:crypto';
import { getAppUrl } from './appUrl.mjs';
import { FREE_CRM_CONTACT_LIMIT } from './freeTier.mjs';

const RATE_LIMIT_PER_HOUR = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

function maskEmail(email = '') {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return '***';
  return `${s[0]}***${s.slice(at)}`;
}

export function getMissingResendEnvVars() {
  const missing = [];
  if (!String(process.env.RESEND_API_KEY || '').trim()) missing.push('RESEND_API_KEY');
  if (!String(process.env.RESEND_FROM_EMAIL || '').trim()) missing.push('RESEND_FROM_EMAIL');
  return missing;
}

export function isResendConfigured() {
  return getMissingResendEnvVars().length === 0;
}

function getUnsubSecret() {
  return (
    String(process.env.EMAIL_UNSUBSCRIBE_SECRET || '').trim() ||
    String(process.env.SESSION_SECRET || '').trim() ||
    'iagent-local-email-unsub-secret'
  );
}

export function createEmailUnsubscribeToken(userId, scope = 'marketing') {
  const payload = Buffer.from(
    JSON.stringify({ uid: String(userId || ''), scope: String(scope || 'marketing') }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getUnsubSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyEmailUnsubscribeToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getUnsubSecret())
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed?.uid) return null;
    return { userId: String(parsed.uid), scope: String(parsed.scope || 'marketing') };
  } catch {
    return null;
  }
}

export function buildEmailUnsubscribeUrl(userId, scope = 'marketing', appUrl = getAppUrl()) {
  const base = String(appUrl || 'https://iagentsystem.com').replace(/\/+$/, '');
  const token = createEmailUnsubscribeToken(userId, scope);
  return `${base}/api/email/unsubscribe?token=${encodeURIComponent(token)}`;
}

export const ONBOARDING_SEQUENCE = Object.freeze([
  { key: 'day0_welcome', dayOffset: 0, isUpgradeNudge: false, category: 'onboarding' },
  { key: 'day1_recruit', dayOffset: 1, isUpgradeNudge: false, category: 'onboarding' },
  { key: 'day3_crm', dayOffset: 3, isUpgradeNudge: false, category: 'onboarding' },
  { key: 'day5_chat_tasks', dayOffset: 5, isUpgradeNudge: false, category: 'onboarding' },
  { key: 'day7_upgrade', dayOffset: 7, isUpgradeNudge: true, category: 'onboarding' },
]);

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapEmail({ title, preheader, paragraphs, ctaLabel, ctaUrl, unsubUrl, transactional = false }) {
  const safeUrl = esc(ctaUrl || getAppUrl());
  const htmlBody = paragraphs.map((p) => `<p style="margin:0 0 14px;line-height:1.6;color:#d6e0dc;font-size:15px;">${p}</p>`).join('');
  const footerHtml = transactional
    ? `<p style="margin:24px 0 0;font-size:12px;color:#7f968d;">This is a required account or billing message from iAgent.</p>`
    : `<p style="margin:24px 0 0;font-size:12px;color:#7f968d;">Manage email preferences in iAgent Settings or <a href="${esc(unsubUrl)}" style="color:#6ee7b7;">unsubscribe in one click</a>.</p>`;

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${esc(title)}</title></head>
<body style="margin:0;padding:32px 16px;background:#050d0a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f2f7f5;">
  <div style="display:none;max-height:0;overflow:hidden;">${esc(preheader || title)}</div>
  <div style="max-width:560px;margin:0 auto;background:#0b1713;border:1px solid rgba(52,211,153,0.18);border-radius:20px;padding:32px;">
    <div style="font-size:18px;font-weight:700;margin-bottom:20px;color:#ffffff;"><span style="color:#34d399;">i</span>Agent</div>
    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#ffffff;">${esc(title)}</h1>
    ${htmlBody}
    ${ctaLabel ? `<div style="margin:24px 0 8px;"><a href="${safeUrl}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#10b981;color:#022c22;text-decoration:none;font-weight:700;font-size:14px;">${esc(ctaLabel)}</a></div>` : ''}
    ${footerHtml}
  </div>
</body>
</html>`;

  const plainParagraphs = paragraphs.map((p) => p.replace(/<[^>]+>/g, ''));
  const textLines = [
    title,
    '',
    ...plainParagraphs,
    '',
    ctaLabel ? `${ctaLabel}: ${ctaUrl || getAppUrl()}` : '',
    '',
    transactional
      ? 'This is a required account or billing message from iAgent.'
      : `Unsubscribe in one click: ${unsubUrl}`,
  ];
  return { html, text: textLines.filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n').trim() };
}

export function renderOnboardingEmail(key, { name = '', appUrl = getAppUrl(), unsubUrl = '' } = {}) {
  const first = String(name || 'there').trim().split(/\s+/)[0] || 'there';
  const base = String(appUrl || 'https://iagentsystem.com').replace(/\/+$/, '');

  const templates = {
    day0_welcome: {
      subject: 'Welcome to iAgent — your workspace is ready',
      title: `Welcome aboard, ${first}`,
      preheader: 'Your free iAgent workspace is live and ready to set up.',
      paragraphs: [
        'Your iAgent account is live — no card required to get started.',
        `Your Free workspace includes CRM &amp; Kanban for up to <strong>${FREE_CRM_CONTACT_LIMIT} contacts</strong>, agency chat, tasks, your profile, and your personal affiliate link.`,
        'Take two minutes to add your agency name, complete your profile, and import your first leads.',
      ],
      ctaLabel: 'Open your workspace',
      ctaUrl: `${base}/`,
    },
    day1_recruit: {
      subject: 'Invite your team to iAgent in 30 seconds',
      title: 'Grow your agency workspace',
      preheader: 'Share your invite link so new agents plug straight into your system.',
      paragraphs: [
        `Hi ${esc(first)}, the fastest way to get value from iAgent is having your team working in one place.`,
        'Share your personal invite link from <strong>Downline</strong> or copy your referral link from <strong>Affiliates</strong> in Core — partners can earn 20% recurring on eligible Whop subscriptions.',
      ],
      ctaLabel: 'View invite & referral links',
      ctaUrl: `${base}/?tab=affiliates`,
    },
    day3_crm: {
      subject: `Organize up to ${FREE_CRM_CONTACT_LIMIT} leads free in CRM & Kanban`,
      title: 'Keep every lead moving',
      preheader: `Use CRM & Kanban for up to ${FREE_CRM_CONTACT_LIMIT} contacts on Free.`,
      paragraphs: [
        `Hi ${esc(first)}, your Free CRM and Kanban board support up to <strong>${FREE_CRM_CONTACT_LIMIT} contacts</strong> so you can track every conversation from first dial to issued policy.`,
        'Drop leads into your pipeline stages, log follow-up notes, and keep callbacks scheduled right on your dashboard.',
      ],
      ctaLabel: 'Open CRM pipeline',
      ctaUrl: `${base}/?tab=crm`,
    },
    day5_chat_tasks: {
      subject: 'Stay aligned with Agency Chat & daily Tasks',
      title: 'Run your daily cadence in one tab',
      preheader: 'Keep reminders, callbacks, and team updates together.',
      paragraphs: [
        `Hi ${esc(first)}, check <strong>Today&rsquo;s reminders</strong> on your dashboard each morning to clear high-priority callbacks first.`,
        'Pair daily Tasks with <strong>Agency Chat</strong> so your team never misses a policy win, underwriting tip, or huddle.',
      ],
      ctaLabel: 'Check today’s tasks',
      ctaUrl: `${base}/?tab=tasks`,
    },
    day7_upgrade: {
      subject: 'When you’re ready to grow: Free vs Starter vs Growth',
      title: 'Pick the pace that fits your agency',
      preheader: 'Compare Free ($0), Starter ($49.99/mo), and Growth ($99/mo).',
      paragraphs: [
        `Hi ${esc(first)}, your Free workspace stays yours with up to <strong>${FREE_CRM_CONTACT_LIMIT} CRM &amp; Kanban contacts</strong>, agency chat, tasks, profile, and your personal affiliate link.`,
        '<strong>Starter ($49.99/mo):</strong> Adds Gmail + Google Calendar booking, unlimited CRM &amp; Kanban contacts, branding controls, and basic Copilot.',
        '<strong>Growth ($99/mo):</strong> Adds full Copilot with write actions, Live Coach, AI Outreach (900 credits/mo), and Campaigns.',
        'Upgrade only when you need more automation — cancel anytime.',
      ],
      ctaLabel: 'Compare plans',
      ctaUrl: `${base}/?tab=billing`,
    },
  };

  const t = templates[key];
  if (!t) return null;
  const { html, text } = wrapEmail({ ...t, unsubUrl, transactional: false });
  return { subject: t.subject, html, text };
}

export function renderTransactionalEmail(kind, payload = {}) {
  const base = String(payload.appUrl || getAppUrl()).replace(/\/+$/, '');
  if (kind === 'invite') {
    const inviter = esc(payload.inviterName || 'An agency leader');
    const agency = esc(payload.agencyName || 'iAgent');
    const url = payload.inviteUrl || `${base}/`;
    const body = wrapEmail({
      title: `You’re invited to join ${agency}`,
      preheader: `${inviter} invited you to iAgent.`,
      paragraphs: [
        `${inviter} invited you to join <strong>${agency}</strong> on iAgent.`,
        'Create your free account to access CRM, tasks, agency chat, and onboarding tools.',
      ],
      ctaLabel: 'Accept invitation',
      ctaUrl: url,
      transactional: true,
    });
    return { subject: `Join ${payload.agencyName || 'iAgent'} on iAgent`, ...body };
  }
  if (kind === 'password_reset') {
    const url = payload.resetUrl || `${base}/`;
    const body = wrapEmail({
      title: 'Reset your iAgent password',
      preheader: 'Use this secure link to choose a new password.',
      paragraphs: [
        'We received a request to reset your password.',
        'If you did not request this, you can safely ignore this email.',
      ],
      ctaLabel: 'Reset password',
      ctaUrl: url,
      transactional: true,
    });
    return { subject: 'Reset your iAgent password', ...body };
  }
  if (kind === 'billing') {
    const title = String(payload.title || 'Billing update');
    const message = esc(payload.message || 'Your iAgent billing status was updated.');
    const body = wrapEmail({
      title,
      preheader: title,
      paragraphs: [message],
      ctaLabel: 'View billing',
      ctaUrl: `${base}/?tab=billing`,
      transactional: true,
    });
    return { subject: `iAgent: ${title}`, ...body };
  }
  return null;
}

export async function sendResendEmail({
  to,
  subject,
  html,
  text,
  unsubscribeUrl = '',
  transactional = false,
  fetchImpl = fetch,
} = {}) {
  const recipient = String(to || '').trim();
  if (!recipient || !recipient.includes('@')) {
    return { sent: false, skipped: true, reason: 'invalid_recipient' };
  }
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.RESEND_FROM_EMAIL || '').trim();
  if (!apiKey || !from) {
    const missing = getMissingResendEnvVars();
    console.warn('[onboarding-email] skipped (email_provider_not_configured):', {
      missing,
      to: maskEmail(recipient),
      subject: String(subject || '').slice(0, 80),
    });
    return { sent: false, skipped: true, reason: 'email_provider_not_configured' };
  }

  const headers = {};
  if (!transactional && unsubscribeUrl) {
    headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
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
        subject: String(subject || 'iAgent').slice(0, 180),
        html,
        text,
        ...(Object.keys(headers).length ? { headers } : {}),
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const error = errText.slice(0, 200) || `HTTP ${res.status}`;
      console.error('[onboarding-email] send failed:', {
        status: res.status,
        to: maskEmail(recipient),
        from,
        transactional,
        error,
      });
      return { sent: false, skipped: false, status: res.status, error };
    }
    const data = await res.json().catch(() => ({}));
    return { sent: true, id: data?.id || '' };
  } catch (err) {
    const error = String(err?.message || 'Send failed').slice(0, 200);
    console.error('[onboarding-email] send exception:', {
      to: maskEmail(recipient),
      from,
      transactional,
      error,
    });
    return { sent: false, skipped: false, error };
  }
}

export async function initOnboardingEmailSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_email_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      onboarding_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      product_tips_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      unsubscribed_all BOOLEAN NOT NULL DEFAULT FALSE,
      suppressed BOOLEAN NOT NULL DEFAULT FALSE,
      suppression_reason TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS email_onboarding_sends (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      template_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      provider_id TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, template_key)
    );
    CREATE INDEX IF NOT EXISTS idx_onboarding_sends_rate ON email_onboarding_sends(user_id, created_at);
  `);
}

export async function getUserEmailPreferences(pool, userId) {
  const q = await pool.query(
    `SELECT onboarding_enabled, product_tips_enabled, unsubscribed_all, suppressed, suppression_reason, updated_at
     FROM user_email_preferences WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  const r = q.rows[0];
  return {
    onboardingEnabled: r ? Boolean(r.onboarding_enabled) : true,
    productTipsEnabled: r ? Boolean(r.product_tips_enabled) : true,
    unsubscribedAll: r ? Boolean(r.unsubscribed_all) : false,
    suppressed: r ? Boolean(r.suppressed) : false,
    billingSecurityLocked: true,
    updatedAt: r?.updated_at || null,
  };
}

export async function userIsPaidForEmails(pool, userId) {
  const q = await pool.query(
    `SELECT status, stripe_subscription_id, whop_membership_id FROM user_billing WHERE user_id = $1 LIMIT 1`,
    [userId]
  );
  const r = q.rows[0];
  if (!r) return false;
  return (
    r.status === 'active' &&
    (String(r.stripe_subscription_id || '').trim().length > 0 ||
      String(r.whop_membership_id || '').trim().length > 0)
  );
}

/**
 * Idempotently sends a single onboarding email if eligible.
 * Honors opt-out/suppression, stops upgrade nudges once paid, enforces per-user rate limit.
 */
export async function sendOnboardingStep(pool, user, templateKey, { fetchImpl = fetch, appUrl = getAppUrl() } = {}) {
  if (!pool || !user?.id || !user?.email) {
    return { sent: false, skipped: true, reason: 'missing_user' };
  }
  const step = ONBOARDING_SEQUENCE.find((s) => s.key === templateKey);
  if (!step) return { sent: false, skipped: true, reason: 'unknown_template' };

  const prefs = await getUserEmailPreferences(pool, user.id);
  if (prefs.suppressed || prefs.unsubscribedAll || !prefs.onboardingEnabled) {
    return { sent: false, skipped: true, reason: 'unsubscribed_or_suppressed' };
  }

  if (step.isUpgradeNudge) {
    const isPaid = await userIsPaidForEmails(pool, user.id);
    if (isPaid) {
      return { sent: false, skipped: true, reason: 'already_paid' };
    }
  }

  // Idempotency check
  const existing = await pool.query(
    `SELECT status FROM email_onboarding_sends WHERE user_id = $1 AND template_key = $2 LIMIT 1`,
    [user.id, templateKey]
  );
  if (existing.rowCount > 0) {
    return { sent: false, skipped: true, reason: 'already_sent' };
  }

  // Per-user hourly rate limit
  const rateQ = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM email_onboarding_sends
     WHERE user_id = $1 AND status = 'sent' AND created_at > NOW() - INTERVAL '1 hour'`,
    [user.id]
  );
  if ((rateQ.rows[0]?.cnt || 0) >= RATE_LIMIT_PER_HOUR) {
    return { sent: false, skipped: true, reason: 'rate_limited' };
  }

  const unsubUrl = buildEmailUnsubscribeUrl(user.id, 'marketing', appUrl);
  const rendered = renderOnboardingEmail(templateKey, { name: user.name, appUrl, unsubUrl });
  if (!rendered) return { sent: false, skipped: true, reason: 'render_failed' };

  const result = await sendResendEmail({
    to: user.email,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    unsubscribeUrl: unsubUrl,
    transactional: false,
    fetchImpl,
  });

  if (result.sent) {
    await pool.query(
      `INSERT INTO email_onboarding_sends (user_id, template_key, status, provider_id)
       VALUES ($1, $2, 'sent', $3) ON CONFLICT (user_id, template_key) DO NOTHING`,
      [user.id, templateKey, String(result.id || '')]
    );
  }
  return result;
}

export async function runDueOnboardingEmails(pool, { now = new Date(), fetchImpl = fetch, appUrl = getAppUrl() } = {}) {
  if (!pool) return { checked: 0, sent: 0, skipped: 0 };
  if (!isResendConfigured()) {
    return { checked: 0, sent: 0, skipped: 0, reason: 'email_provider_not_configured' };
  }
  const usersQ = await pool.query(
    `SELECT id, name, email, created_at FROM users WHERE active = TRUE ORDER BY created_at DESC LIMIT 500`
  );
  let sent = 0;
  let skipped = 0;
  for (const u of usersQ.rows || []) {
    const ageDays = (now.getTime() - new Date(u.created_at).getTime()) / DAY_MS;
    for (const step of ONBOARDING_SEQUENCE) {
      if (ageDays < step.dayOffset) continue;
      const r = await sendOnboardingStep(pool, u, step.key, { fetchImpl, appUrl });
      if (r.sent) sent += 1;
      else skipped += 1;
      if (r.sent) break; // at most one step per sweep per user
    }
  }
  return { checked: usersQ.rows.length, sent, skipped };
}

export async function sendTransactionalEmailSafely(kind, to, payload = {}, { fetchImpl = fetch } = {}) {
  const rendered = renderTransactionalEmail(kind, payload);
  if (!rendered) return { sent: false, skipped: true, reason: 'unknown_kind' };
  return sendResendEmail({
    to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    transactional: true,
    fetchImpl,
  });
}

export function startOnboardingEmailScheduler(pool) {
  const missing = getMissingResendEnvVars();
  if (missing.length > 0) {
    console.warn(`[onboarding-email] Scheduler idle: missing/empty env vars [${missing.join(', ')}] (fail-soft).`);
    return null;
  }
  const tick = () =>
    runDueOnboardingEmails(pool).catch((err) => console.warn('[onboarding-email]', err.message));
  const timer = setInterval(tick, 60 * 60 * 1000);
  timer.unref?.();
  return timer;
}

export function mountOnboardingEmails(app, pool, requireDb, requireAuth) {
  app.get('/api/email-preferences', requireDb, requireAuth, async (req, res) => {
    try {
      const prefs = await getUserEmailPreferences(pool, req.user.id);
      return res.json({
        preferences: prefs,
        providerConfigured: isResendConfigured(),
      });
    } catch (err) {
      console.error('[email-preferences get]', err);
      return res.status(500).json({ error: 'Could not load email preferences.' });
    }
  });

  app.put('/api/email-preferences', requireDb, requireAuth, async (req, res) => {
    try {
      const onboardingEnabled =
        req.body?.onboardingEnabled !== undefined ? Boolean(req.body.onboardingEnabled) : true;
      const productTipsEnabled =
        req.body?.productTipsEnabled !== undefined ? Boolean(req.body.productTipsEnabled) : true;
      const unsubscribedAll =
        req.body?.unsubscribedAll !== undefined ? Boolean(req.body.unsubscribedAll) : false;

      await pool.query(
        `INSERT INTO user_email_preferences (user_id, onboarding_enabled, product_tips_enabled, unsubscribed_all, suppressed, suppression_reason, updated_at)
         VALUES ($1, $2, $3, $4, $4, CASE WHEN $4 THEN 'user_opt_out' ELSE '' END, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           onboarding_enabled = EXCLUDED.onboarding_enabled,
           product_tips_enabled = EXCLUDED.product_tips_enabled,
           unsubscribed_all = EXCLUDED.unsubscribed_all,
           suppressed = EXCLUDED.suppressed,
           suppression_reason = EXCLUDED.suppression_reason,
           updated_at = NOW()`,
        [req.user.id, onboardingEnabled, productTipsEnabled, unsubscribedAll]
      );
      const prefs = await getUserEmailPreferences(pool, req.user.id);
      return res.json({ ok: true, preferences: prefs, providerConfigured: isResendConfigured() });
    } catch (err) {
      console.error('[email-preferences put]', err);
      return res.status(500).json({ error: 'Could not update email preferences.' });
    }
  });

  // Public HMAC one-click unsubscribe (GET for browser click, POST for RFC 8058 mail clients)
  const handleUnsub = async (req, res) => {
    try {
      const verified = verifyEmailUnsubscribeToken(req.query?.token || req.body?.token);
      if (!verified) {
        return res
          .status(400)
          .type('html')
          .send('<!doctype html><html><body style="font-family:sans-serif;background:#050d0a;color:#fff;padding:48px;text-align:center;"><h2>Invalid unsubscribe link</h2></body></html>');
      }
      await pool.query(
        `INSERT INTO user_email_preferences (user_id, onboarding_enabled, product_tips_enabled, unsubscribed_all, suppressed, suppression_reason, updated_at)
         VALUES ($1, FALSE, FALSE, TRUE, TRUE, 'one_click_unsubscribe', NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           onboarding_enabled = FALSE,
           product_tips_enabled = FALSE,
           unsubscribed_all = TRUE,
           suppressed = TRUE,
           suppression_reason = 'one_click_unsubscribe',
           updated_at = NOW()`,
        [verified.userId]
      );
      if (req.method === 'POST') return res.json({ ok: true, unsubscribed: true });
      return res
        .status(200)
        .type('html')
        .send('<!doctype html><html><body style="font-family:sans-serif;background:#050d0a;color:#f2f7f5;padding:48px;text-align:center;"><h2>You’ve been unsubscribed</h2><p style="color:#9cb3aa;">You will no longer receive onboarding or tips emails. Required billing &amp; security emails remain active.</p></body></html>');
    } catch (err) {
      console.error('[email unsubscribe]', err);
      return res.status(500).type('html').send('Could not process unsubscribe.');
    }
  };

  app.get('/api/email/unsubscribe', requireDb, handleUnsub);
  app.post('/api/email/unsubscribe', requireDb, handleUnsub);
}
