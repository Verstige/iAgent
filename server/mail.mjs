import { getAppUrl } from './appUrl.mjs';
import { randomBytes } from 'node:crypto';
import { emitNotificationSafely } from './notifications.mjs';
import { requireStarterAccess } from './billing.mjs';
import {
  COMPOSIO_TOOLKITS,
  completeComposioOAuthCallback,
  createComposioClient,
  disconnectComposioToolkit,
  getComposioConfig,
  getStoredComposioConnection,
  initiateComposioOAuth,
  publicConnectionSummary,
  sanitizeComposioError,
} from './composio.mjs';

const makeId = (prefix) => `${prefix}_${randomBytes(6).toString('hex')}`;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_CATEGORIES = new Set(['important', 'newsletters', 'other']);
const VALID_FOLDERS = new Set(['inbox', 'starred', 'snoozed', 'drafts', 'sent', 'archived', 'trash']);

function cleanEmails(list) {
  const arr = Array.isArray(list) ? list : typeof list === 'string' ? list.split(/[\s,;]+/) : [];
  const out = [];
  for (const raw of arr) {
    const email = String(raw || '').trim().toLowerCase();
    if (EMAIL_RE.test(email) && !out.includes(email)) out.push(email);
  }
  return out.slice(0, 50);
}

function cleanLabels(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    const lbl = String(raw || '').trim().slice(0, 32);
    if (lbl && !out.includes(lbl)) out.push(lbl);
  }
  return out.slice(0, 12);
}

function parseHeader(headers, name) {
  if (!Array.isArray(headers)) return '';
  const hit = headers.find((h) => String(h?.name || '').toLowerCase() === name.toLowerCase());
  return String(hit?.value || '');
}

function splitSender(raw) {
  const s = String(raw || '').trim();
  const m = /^(.*?)\s*<([^>]+)>$/.exec(s);
  if (m) return { name: m[1].replace(/^["']|["']$/g, '').trim(), email: m[2].trim() };
  return { name: '', email: s };
}

function normalizeGmailMessage(msg) {
  const payload = msg?.payload || {};
  const headers = payload?.headers || msg?.headers || [];
  const fromRaw = msg?.sender || msg?.from || parseHeader(headers, 'From');
  const toRaw = msg?.to || parseHeader(headers, 'To');
  const ccRaw = msg?.cc || parseHeader(headers, 'Cc');
  const from = splitSender(fromRaw);
  const subject = String(msg?.subject || parseHeader(headers, 'Subject') || '(No subject)');
  const snippet = String(msg?.snippet || msg?.preview?.body || msg?.messageText || '').slice(0, 260);
  const sentAt =
    msg?.messageTimestamp ||
    msg?.date ||
    (msg?.internalDate ? new Date(Number(msg.internalDate)).toISOString() : new Date().toISOString());
  const labelIds = Array.isArray(msg?.labelIds) ? msg.labelIds : [];
  const bodyText = String(msg?.messageText || msg?.text || snippet || '');
  const bodyHtml = msg?.htmlBody || msg?.html || null;
  const threadId = String(msg?.threadId || msg?.id || '');
  return {
    id: String(msg?.messageId || msg?.id || makeId('gm')),
    threadId,
    subject,
    fromName: from.name,
    fromAddr: from.email || fromRaw || 'Unknown sender',
    toAddrs: cleanEmails(toRaw),
    ccAddrs: cleanEmails(ccRaw),
    snippet,
    bodyText,
    bodyHtml: bodyHtml ? String(bodyHtml) : null,
    sentAt: new Date(sentAt).toString() === 'Invalid Date' ? new Date().toISOString() : new Date(sentAt).toISOString(),
    unread: labelIds.includes('UNREAD'),
    starred: labelIds.includes('STARRED'),
    labelIds,
    hasAttachments: Boolean(msg?.attachmentList?.length || msg?.hasAttachments),
    direction: labelIds.includes('SENT') ? 'out' : 'in',
  };
}

function inferGmailCategory(thread) {
  const labels = new Set((thread.labelIds || []).map((l) => String(l).toUpperCase()));
  const text = `${thread.fromAddr} ${thread.subject}`.toLowerCase();
  if (labels.has('IMPORTANT') || labels.has('CATEGORY_PRIMARY')) {
    return { category: 'important', reason: 'Marked primary or important by Gmail' };
  }
  if (
    labels.has('CATEGORY_PROMOTIONS') ||
    labels.has('CATEGORY_UPDATES') ||
    /unsubscribe|newsletter|digest|noreply|no-reply/.test(text)
  ) {
    return { category: 'newsletters', reason: 'Detected automated update or newsletter sender' };
  }
  return { category: 'other', reason: 'Standard inbox conversation' };
}

function extractGmailMessages(payload) {
  const candidates = [
    payload?.data?.messages,
    payload?.data?.response_data?.messages,
    payload?.messages,
    payload?.data?.threads,
    payload?.threads,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) return c;
  }
  return [];
}

export async function initMailSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mail_thread_state (
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_key TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'gmail',
      is_read BOOLEAN,
      is_starred BOOLEAN NOT NULL DEFAULT FALSE,
      is_archived BOOLEAN NOT NULL DEFAULT FALSE,
      is_trashed BOOLEAN NOT NULL DEFAULT FALSE,
      is_muted BOOLEAN NOT NULL DEFAULT FALSE,
      snoozed_until TIMESTAMPTZ,
      category TEXT NOT NULL DEFAULT 'important',
      labels JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (owner_id, thread_key)
    );

    CREATE TABLE IF NOT EXISTS gmail_notification_sync (
      owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      connected_account_id TEXT NOT NULL,
      initialized_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_sync_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS gmail_notified_messages (
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider_message_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (owner_id, provider_message_id)
    );

    CREATE TABLE IF NOT EXISTS mail_rules (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      match_type TEXT NOT NULL CHECK (match_type IN ('sender', 'domain')),
      match_value TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('block', 'archive', 'newsletters', 'important')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS mail_drafts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_addrs JSONB NOT NULL DEFAULT '[]'::jsonb,
      cc_addrs JSONB NOT NULL DEFAULT '[]'::jsonb,
      bcc_addrs JSONB NOT NULL DEFAULT '[]'::jsonb,
      subject TEXT NOT NULL DEFAULT '',
      body_text TEXT NOT NULL DEFAULT '',
      reply_to_thread_id TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS mail_sent_log (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      thread_key TEXT NOT NULL DEFAULT '',
      to_addrs JSONB NOT NULL DEFAULT '[]'::jsonb,
      cc_addrs JSONB NOT NULL DEFAULT '[]'::jsonb,
      subject TEXT NOT NULL DEFAULT '',
      body_text TEXT NOT NULL DEFAULT '',
      provider_message_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'sent',
      idempotency_key TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE mail_sent_log ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mail_sent_log_idempotency
      ON mail_sent_log(owner_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_mail_thread_state_owner ON mail_thread_state(owner_id);
    CREATE INDEX IF NOT EXISTS idx_mail_sent_log_owner ON mail_sent_log(owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS mail_campaign_test_sends (
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      connected_account_id TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      provider_message_id TEXT NOT NULL DEFAULT '',
      verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (owner_id, connected_account_id)
    );
  `);
}

// Poll Gmail away from Inbox requests. First observation/reconnect establishes a
// silent baseline; provider message IDs make later retries/redeploys idempotent.
export async function syncGmailNotifications(pool, composioClient) {
  if (!pool || !composioClient || !getComposioConfig('gmail').configured) return { scanned: 0, notified: 0 };
  const users = await pool.query(`SELECT user_id, connected_account_id FROM composio_connections
    WHERE toolkit_slug='gmail' AND UPPER(status)='ACTIVE'`);
  let scanned = 0, notified = 0;
  for (const conn of users.rows || []) {
    const ownerId = conn.user_id;
    try {
      const result = await composioClient.executeTool({ userId: ownerId, connectedAccountId: conn.connected_account_id,
        toolkitSlug: 'gmail', toolSlug: 'GMAIL_FETCH_EMAILS', args: { max_results: 40, query: 'in:anywhere -in:spam', include_spam_trash: false } });
      const messages = extractGmailMessages(result).map(normalizeGmailMessage).filter(m => m.unread && m.direction !== 'out' && m.id);
      scanned += messages.length;
      const baseline = await pool.query(`INSERT INTO gmail_notification_sync(owner_id,connected_account_id)
        VALUES($1,$2) ON CONFLICT(owner_id) DO NOTHING RETURNING owner_id`, [ownerId, conn.connected_account_id]);
      if (baseline.rowCount) {
        for (const m of messages) await pool.query(`INSERT INTO gmail_notified_messages(owner_id,provider_message_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [ownerId,m.id]);
        continue;
      }
      const prior = await pool.query(`SELECT connected_account_id FROM gmail_notification_sync WHERE owner_id=$1`, [ownerId]);
      if (prior.rows[0]?.connected_account_id !== conn.connected_account_id) {
        await pool.query(`UPDATE gmail_notification_sync SET connected_account_id=$2,last_sync_at=NOW() WHERE owner_id=$1`, [ownerId,conn.connected_account_id]);
        for (const m of messages) await pool.query(`INSERT INTO gmail_notified_messages(owner_id,provider_message_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [ownerId,m.id]);
        continue;
      }
      const fresh=[];
      for (const m of messages) {
        const inserted=await pool.query(`INSERT INTO gmail_notified_messages(owner_id,provider_message_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING provider_message_id`,[ownerId,m.id]);
        if (inserted.rowCount) fresh.push(m);
      }
      await pool.query(`UPDATE gmail_notification_sync SET last_sync_at=NOW() WHERE owner_id=$1`,[ownerId]);
      if (fresh.length) {
        await emitNotificationSafely(pool,{ userId:ownerId, category:'email', eventType:'email.received',
          title: fresh.length===1 ? `Email from ${fresh[0].fromName || fresh[0].fromAddr || 'Unknown sender'}` : `${fresh.length} new emails`,
          body: fresh.length===1 ? `${fresh[0].subject}${fresh[0].snippet ? ` — ${fresh[0].snippet.slice(0,120)}` : ''}` : `You have ${fresh.length} new messages in Gmail.`,
          deepLinkTab:'inbox',deepLinkEntityType:'thread',deepLinkEntityId:`gmail:${fresh[0].threadId || fresh[0].id}`,
          severity:'info',dedupeKey:`email:gmail:batch:${fresh.map(m=>m.id).sort().join(',')}`,
          meta:{subTab:'email',count:fresh.length,messageIds:fresh.slice(0,10).map(m=>m.id)} });
        notified++;
      }
    } catch(err) { console.warn('[mail/gmail/notification-sync]', sanitizeComposioError(err)); }
  }
  return { scanned, notified };
}

export function startGmailNotificationSync(pool, composioClient = createComposioClient()) {
  const run=()=>syncGmailNotifications(pool,composioClient).catch(err=>console.warn('[mail/gmail/notification-sync]',sanitizeComposioError(err)));
  void run();
  const timer=setInterval(run,60000); timer.unref?.(); return timer;
}

function getSafeMailboxEmail(row) {
  return String(row?.account_email || '').trim().toLowerCase();
}

/**
 * Server-side per-user Gmail/Composio readiness check for campaign email steps.
 * NEVER falls back to any platform-wide email provider.
 */
export async function getUserGmailReadiness(pool, userId) {
  const cfg = getComposioConfig('gmail');
  if (!cfg.configured) {
    return {
      ready: false,
      liveEligible: false,
      configured: false,
      connected: false,
      accountEmail: '',
      status: 'setup_required',
      code: 'COMPOSIO_NOT_CONFIGURED',
      missingEnv: cfg.missingEnv,
      testSendVerified: false,
      testSendVerifiedAt: null,
      testSendRecipient: '',
      testSendMessageId: '',
      reason: 'Google Mail integration is awaiting administrator setup.',
    };
  }
  if (!pool || !userId) {
    return {
      ready: false,
      liveEligible: false,
      configured: true,
      connected: false,
      accountEmail: '',
      status: 'setup_required',
      code: 'GMAIL_NOT_CONNECTED',
      missingEnv: [],
      testSendVerified: false,
      testSendVerifiedAt: null,
      testSendRecipient: '',
      testSendMessageId: '',
      reason: 'User database context is required to verify Gmail connection.',
    };
  }

  const conn = await getStoredComposioConnection(pool, userId, 'gmail').catch(() => null);
  const isConnected = Boolean(conn && String(conn.status || '').toUpperCase() === 'ACTIVE' && conn.connected_account_id);
  if (!isConnected) {
    return {
      ready: false,
      liveEligible: false,
      configured: true,
      connected: false,
      accountEmail: '',
      status: 'setup_required',
      code: 'GMAIL_NOT_CONNECTED',
      missingEnv: [],
      testSendVerified: false,
      testSendVerifiedAt: null,
      testSendRecipient: '',
      testSendMessageId: '',
      reason: 'Connect your personal Gmail account via Google before enabling campaign emails.',
    };
  }

  const testQ = await pool
    .query(
      `SELECT recipient_email, provider_message_id, verified_at
       FROM mail_campaign_test_sends
       WHERE owner_id = $1 AND connected_account_id = $2
       LIMIT 1`,
      [userId, conn.connected_account_id]
    )
    .catch(() => ({ rowCount: 0, rows: [] }));
  const testRow = testQ.rowCount ? testQ.rows[0] : null;
  const testSendVerified = Boolean(testRow);

  return {
    ready: true,
    liveEligible: testSendVerified,
    configured: true,
    connected: true,
    accountEmail: getSafeMailboxEmail(conn),
    status: testSendVerified ? 'ready' : 'test_send_required',
    code: testSendVerified ? 'READY' : 'TEST_SEND_REQUIRED',
    missingEnv: [],
    testSendVerified,
    testSendVerifiedAt: testRow?.verified_at ? new Date(testRow.verified_at).toISOString() : null,
    testSendRecipient: testRow?.recipient_email || '',
    testSendMessageId: testRow?.provider_message_id || '',
    reason: testSendVerified
      ? 'Gmail connected and verified via own-inbox test send.'
      : 'Send a test email to your own inbox before enabling live campaign email delivery.',
  };
}

/**
 * Server-side per-user Gmail send adapter for campaigns and inbox.
 * NEVER uses a platform-wide email fallback.
 * Enforces own-inbox test-send verification before live campaign sends.
 */
export async function sendUserGmailEmail(
  pool,
  {
    userId,
    to,
    cc = [],
    bcc = [],
    subject,
    bodyText = '',
    bodyHtml = '',
    threadId = '',
    isTestSend = false,
    requireTestSend = true,
  },
  { composioClient = createComposioClient() } = {}
) {
  const toList = cleanEmails(to);
  const ccList = cleanEmails(cc);
  const bccList = cleanEmails(bcc);
  const cleanSubject = String(subject || '').trim().slice(0, 240);
  const cleanBody = String(bodyText || '').trim();
  const cleanHtml = String(bodyHtml || '').trim();

  if (!toList.length) {
    return {
      ok: false,
      status: 'failed',
      code: 'INVALID_RECIPIENT',
      provider: 'composio_gmail',
      providerMessageId: '',
      error: 'A valid recipient email address is required.',
      missingEnv: [],
    };
  }
  if (!cleanSubject) {
    return {
      ok: false,
      status: 'failed',
      code: 'SUBJECT_REQUIRED',
      provider: 'composio_gmail',
      providerMessageId: '',
      error: 'Email subject is required.',
      missingEnv: [],
    };
  }
  if (!cleanBody && !cleanHtml) {
    return {
      ok: false,
      status: 'failed',
      code: 'BODY_REQUIRED',
      provider: 'composio_gmail',
      providerMessageId: '',
      error: 'Email body cannot be empty.',
      missingEnv: [],
    };
  }

  const readiness = await getUserGmailReadiness(pool, userId);
  if (!readiness.connected) {
    return {
      ok: false,
      status: 'setup_required',
      code: readiness.code,
      provider: 'composio_gmail',
      providerMessageId: '',
      error: readiness.reason,
      missingEnv: readiness.missingEnv,
    };
  }

  const conn = await getStoredComposioConnection(pool, userId, 'gmail');
  if (!conn || !conn.connected_account_id) {
    return {
      ok: false,
      status: 'setup_required',
      code: 'GMAIL_NOT_CONNECTED',
      provider: 'composio_gmail',
      providerMessageId: '',
      error: 'Connect your personal Gmail account via Google.',
      missingEnv: [],
    };
  }

  // Enforce own-inbox restriction on test sends (zero customer sends during testing!)
  if (isTestSend) {
    const userQ = await pool
      .query(`SELECT email FROM users WHERE id = $1 LIMIT 1`, [userId])
      .catch(() => ({ rowCount: 0, rows: [] }));
    const allowedOwn = new Set(
      [getSafeMailboxEmail(conn), String(userQ.rows[0]?.email || '').trim().toLowerCase()].filter((e) =>
        EMAIL_RE.test(e)
      )
    );
    if (toList.length !== 1 || ccList.length > 0 || bccList.length > 0 || !allowedOwn.has(toList[0])) {
      return {
        ok: false,
        status: 'failed',
        code: 'TEST_SEND_OWN_INBOX_ONLY',
        provider: 'composio_gmail',
        providerMessageId: '',
        error: 'Campaign test sends are restricted to your own connected Gmail or iAgent login email.',
        missingEnv: [],
      };
    }
  } else if (requireTestSend && !readiness.testSendVerified) {
    return {
      ok: false,
      status: 'setup_required',
      code: 'TEST_SEND_REQUIRED',
      provider: 'composio_gmail',
      providerMessageId: '',
      error: 'Complete an own-inbox test send before enabling live campaign emails.',
      missingEnv: [],
    };
  }

  const cleanThreadId = String(threadId || '').replace(/^gmail:/, '').trim();
  const isReply = Boolean(cleanThreadId && !cleanThreadId.startsWith('draft:') && !cleanThreadId.startsWith('sent:'));

  let result;
  try {
    result = await composioClient.executeTool({
      userId,
      connectedAccountId: conn.connected_account_id,
      toolkitSlug: 'gmail',
      toolSlug: isReply ? 'GMAIL_REPLY_TO_THREAD' : 'GMAIL_SEND_EMAIL',
      args: isReply
        ? {
            thread_id: cleanThreadId,
            recipient_email: toList[0],
            ...(ccList.length ? { cc: ccList.join(',') } : {}),
            message_body: cleanBody || cleanHtml,
          }
        : {
            recipient_email: toList[0],
            ...(toList.length > 1 || ccList.length ? { cc: [...toList.slice(1), ...ccList].join(',') } : {}),
            ...(bccList.length ? { bcc: bccList.join(',') } : {}),
            subject: cleanSubject,
            body: cleanHtml || cleanBody,
            is_html: Boolean(cleanHtml),
          },
    });
  } catch (err) {
    const code = err?.code || '';
    const statusCode = err?.statusCode || 0;
    const isSetup = statusCode === 401 || statusCode === 403 || code === 'COMPOSIO_NOT_CONFIGURED';
    const isUncertain = statusCode === 0 || statusCode === 408 || statusCode === 502 || statusCode === 504;
    return {
      ok: false,
      status: isSetup ? 'setup_required' : isUncertain ? 'uncertain' : 'failed',
      code: isSetup ? 'GMAIL_AUTH_EXPIRED' : isUncertain ? 'PROVIDER_OUTCOME_UNCERTAIN' : 'PROVIDER_SEND_FAILED',
      provider: 'composio_gmail',
      providerMessageId: '',
      accountEmail: getSafeMailboxEmail(conn),
      error: sanitizeComposioError(err),
      missingEnv: [],
    };
  }

  if (result?.successful === false || result?.data?.successful === false) {
    return {
      ok: false,
      status: 'failed',
      code: 'PROVIDER_SEND_REJECTED',
      provider: 'composio_gmail',
      providerMessageId: '',
      accountEmail: getSafeMailboxEmail(conn),
      error: sanitizeComposioError(result?.error || result?.data?.error || 'Gmail rejected the send request.'),
      missingEnv: [],
    };
  }

  const payload = result?.data?.response_data || result?.data || {};
  const providerMessageId = String(payload?.id || payload?.messageId || result?.id || '');
  if (!providerMessageId) {
    return {
      ok: false,
      status: 'uncertain',
      code: 'PROVIDER_MESSAGE_ID_MISSING',
      provider: 'composio_gmail',
      providerMessageId: '',
      accountEmail: getSafeMailboxEmail(conn),
      error: 'Composio did not return a provider message ID; verify your Sent folder before retrying.',
      missingEnv: [],
    };
  }

  const logId = makeId('sent');
  await pool
    .query(
      `INSERT INTO mail_sent_log (id, owner_id, thread_key, to_addrs, cc_addrs, subject, body_text, provider_message_id, status)
       VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9)`,
      [
        logId,
        userId,
        isReply ? `gmail:${cleanThreadId}` : `sent:${logId}`,
        JSON.stringify(toList),
        JSON.stringify(ccList),
        cleanSubject,
        cleanBody || cleanHtml,
        providerMessageId,
        isTestSend ? 'test_sent' : 'sent',
      ]
    )
    .catch(() => {});

  if (isTestSend) {
    await pool.query(
      `INSERT INTO mail_campaign_test_sends (owner_id, connected_account_id, recipient_email, provider_message_id, verified_at)
       VALUES ($1,$2,$3,$4,NOW())
       ON CONFLICT (owner_id, connected_account_id) DO UPDATE SET
         recipient_email = EXCLUDED.recipient_email,
         provider_message_id = EXCLUDED.provider_message_id,
         verified_at = NOW()`,
      [userId, conn.connected_account_id, toList[0], providerMessageId]
    );
  }

  return {
    ok: true,
    status: 'sent',
    code: isTestSend ? 'TEST_SEND_VERIFIED' : 'SENT',
    provider: 'composio_gmail',
    id: logId,
    providerMessageId,
    accountEmail: getSafeMailboxEmail(conn),
    recipient: toList[0],
    isTestSend: Boolean(isTestSend),
    missingEnv: [],
  };
}

export async function sendUserGmailTestEmail(
  pool,
  { userId, recipientEmail, subject, bodyText } = {},
  opts = {}
) {
  const conn = await getStoredComposioConnection(pool, userId, 'gmail').catch(() => null);
  let target = String(recipientEmail || '').trim().toLowerCase();
  if (!target) {
    target = getSafeMailboxEmail(conn);
  }
  if (!target) {
    const userQ = await pool
      .query(`SELECT email FROM users WHERE id = $1 LIMIT 1`, [userId])
      .catch(() => ({ rowCount: 0, rows: [] }));
    target = String(userQ.rows[0]?.email || '').trim().toLowerCase();
  }
  return sendUserGmailEmail(
    pool,
    {
      userId,
      to: target ? [target] : [],
      subject: subject || 'iAgent Campaign Email Test (Own-Inbox Verification)',
      bodyText:
        bodyText ||
        'This is a self-test email from your iAgent account confirming your Gmail/Composio connection is ready for live campaign steps. No customers were emailed.',
      isTestSend: true,
      requireTestSend: false,
    },
    opts
  );
}

/**
 * Exact campaign-delivery contract requested by dripDelivery integration.
 * Returns { ready, accountEmail, connectionId, ...metadata }.
 * `ready` is true ONLY when Composio is configured, Gmail is ACTIVE, AND a stored
 * own-inbox self-test matches this exact connectionId + accountEmail.
 * NEVER falls back to any platform-wide email provider.
 */
export async function getCampaignEmailReadiness(pool, ownerId) {
  const cfg = getComposioConfig('gmail');
  if (!cfg.configured) {
    return {
      ready: false,
      accountEmail: '',
      connectionId: '',
      configured: false,
      connected: false,
      status: 'setup_required',
      code: 'COMPOSIO_NOT_CONFIGURED',
      missingEnv: cfg.missingEnv,
      testSendVerified: false,
      testSendVerifiedAt: null,
      reason: 'Google Mail integration is awaiting administrator setup.',
    };
  }
  const conn = await getStoredComposioConnection(pool, ownerId, 'gmail').catch(() => null);
  const connectionId = String(conn?.connected_account_id || '');
  const accountEmail = getSafeMailboxEmail(conn);
  const isConnected = Boolean(
    conn && String(conn.status || '').toUpperCase() === 'ACTIVE' && connectionId
  );
  if (!isConnected) {
    return {
      ready: false,
      accountEmail: '',
      connectionId: '',
      configured: true,
      connected: false,
      status: 'setup_required',
      code: 'GMAIL_NOT_CONNECTED',
      missingEnv: [],
      testSendVerified: false,
      testSendVerifiedAt: null,
      reason: 'Connect your personal Gmail account via Google before enabling campaign emails.',
    };
  }

  const testQ = await pool
    .query(
      `SELECT recipient_email, provider_message_id, verified_at
       FROM mail_campaign_test_sends
       WHERE owner_id = $1 AND connected_account_id = $2
       LIMIT 1`,
      [ownerId, connectionId]
    )
    .catch(() => ({ rowCount: 0, rows: [] }));
  const testRow = testQ.rowCount ? testQ.rows[0] : null;
  const verifiedRecipient = String(testRow?.recipient_email || '').trim().toLowerCase();
  const testMatchesConnection = Boolean(
    testRow && accountEmail && verifiedRecipient === accountEmail
  );

  return {
    ready: testMatchesConnection,
    accountEmail,
    connectionId,
    configured: true,
    connected: true,
    status: testMatchesConnection ? 'ready' : 'setup_required',
    code: testMatchesConnection ? 'READY' : 'TEST_SEND_REQUIRED',
    missingEnv: [],
    testSendVerified: testMatchesConnection,
    testSendVerifiedAt: testMatchesConnection && testRow?.verified_at
      ? new Date(testRow.verified_at).toISOString()
      : null,
    testSendRecipient: testMatchesConnection ? verifiedRecipient : '',
    testSendMessageId: testMatchesConnection ? String(testRow?.provider_message_id || '') : '',
    reason: testMatchesConnection
      ? 'Gmail connected and verified via own-inbox self-test for this connection.'
      : 'Send a self-test email to your connected Gmail address before enabling live campaign delivery.',
  };
}

function makeCampaignEmailError(message, { code, statusCode = 409, outcome = 'setup_required', missingEnv = [] }) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = statusCode;
  err.outcome = outcome;
  err.provider = 'composio_gmail';
  err.missingEnv = missingEnv;
  return err;
}

/**
 * Exact campaign-delivery send adapter requested by dripDelivery integration.
 * Signature: sendCampaignEmail(pool, { ownerId, to, subject, body, idempotencyKey, testOnly }, opts)
 * Returns:   { id, status: 'sent' | 'queued', providerMessageId, connectionId, accountEmail, testOnly }
 * Guarantees:
 * - Zero platform-wide email fallback (Composio per-user Gmail ONLY).
 * - When testOnly=true: sends ONLY to the user's connected accountEmail; records self-test verification.
 * - When testOnly=false: requires stored self-test matching the exact active connectionId + accountEmail.
 * - Idempotent on (ownerId, idempotencyKey) so retries never double-send confirmed emails.
 * - Throws typed Error with { code, statusCode, outcome: 'setup_required'|'failed'|'uncertain' }.
 */
export async function sendCampaignEmail(
  pool,
  { ownerId, to, subject, body, idempotencyKey = '', testOnly = false } = {},
  { composioClient = createComposioClient() } = {}
) {
  const recipient = String(to || '').trim().toLowerCase();
  const cleanSubject = String(subject || '').trim().slice(0, 240);
  const cleanBody = String(body || '').trim();
  const cleanIdem = String(idempotencyKey || '').trim().slice(0, 160);

  if (!ownerId) {
    throw makeCampaignEmailError('Owner user ID is required.', {
      code: 'OWNER_REQUIRED',
      statusCode: 400,
      outcome: 'failed',
    });
  }
  if (!EMAIL_RE.test(recipient)) {
    throw makeCampaignEmailError('A valid recipient email address is required.', {
      code: 'INVALID_RECIPIENT',
      statusCode: 400,
      outcome: 'failed',
    });
  }
  if (!cleanSubject || !cleanBody) {
    throw makeCampaignEmailError('Email subject and body are required.', {
      code: 'CONTENT_REQUIRED',
      statusCode: 400,
      outcome: 'failed',
    });
  }

  // Idempotency check BEFORE calling provider
  if (cleanIdem) {
    const existingQ = await pool
      .query(
        `SELECT id, provider_message_id, status FROM mail_sent_log WHERE owner_id = $1 AND idempotency_key = $2 LIMIT 1`,
        [ownerId, cleanIdem]
      )
      .catch(() => ({ rowCount: 0, rows: [] }));
    if (existingQ.rowCount && existingQ.rows[0].provider_message_id) {
      const row = existingQ.rows[0];
      return {
        id: row.provider_message_id,
        logId: row.id,
        providerMessageId: row.provider_message_id,
        status: 'sent',
        deduplicated: true,
        provider: 'composio_gmail',
      };
    }
  }

  const readiness = await getCampaignEmailReadiness(pool, ownerId);
  if (!readiness.connected || !readiness.connectionId) {
    throw makeCampaignEmailError(readiness.reason, {
      code: readiness.code,
      statusCode: readiness.code === 'COMPOSIO_NOT_CONFIGURED' ? 503 : 409,
      outcome: 'setup_required',
      missingEnv: readiness.missingEnv,
    });
  }

  // Strict own-inbox check: testOnly MUST match the exact connected accountEmail!
  if (testOnly) {
    if (!readiness.accountEmail) {
      throw makeCampaignEmailError(
        'Connected Gmail address could not be verified. Reconnect Gmail via Composio before self-testing.',
        { code: 'ACCOUNT_EMAIL_UNVERIFIED', statusCode: 409, outcome: 'setup_required' }
      );
    }
    if (recipient !== readiness.accountEmail) {
      throw makeCampaignEmailError(
        `Self-test emails can only be sent to your connected Gmail address (${readiness.accountEmail}).`,
        { code: 'TEST_SEND_OWN_INBOX_ONLY', statusCode: 400, outcome: 'failed' }
      );
    }
  } else if (!readiness.ready) {
    throw makeCampaignEmailError(readiness.reason, {
      code: readiness.code || 'TEST_SEND_REQUIRED',
      statusCode: 409,
      outcome: 'setup_required',
    });
  }

  let result;
  try {
    result = await composioClient.executeTool({
      userId: ownerId,
      connectedAccountId: readiness.connectionId,
      toolkitSlug: 'gmail',
      toolSlug: 'GMAIL_SEND_EMAIL',
      args: {
        recipient_email: recipient,
        subject: cleanSubject,
        body: cleanBody,
        is_html: false,
      },
    });
  } catch (err) {
    const statusCode = err?.statusCode || 0;
    const isSetup = statusCode === 401 || statusCode === 403 || err?.code === 'COMPOSIO_NOT_CONFIGURED';
    const isUncertain = statusCode === 0 || statusCode === 408 || statusCode === 502 || statusCode === 504;
    throw makeCampaignEmailError(sanitizeComposioError(err), {
      code: isSetup ? 'GMAIL_AUTH_EXPIRED' : isUncertain ? 'PROVIDER_OUTCOME_UNCERTAIN' : 'PROVIDER_SEND_FAILED',
      statusCode: isSetup ? 409 : isUncertain ? 504 : 502,
      outcome: isSetup ? 'setup_required' : isUncertain ? 'uncertain' : 'failed',
    });
  }

  if (result?.successful === false || result?.data?.successful === false) {
    throw makeCampaignEmailError(
      sanitizeComposioError(result?.error || result?.data?.error || 'Gmail rejected the send request.'),
      { code: 'PROVIDER_SEND_REJECTED', statusCode: 502, outcome: 'failed' }
    );
  }

  const payload = result?.data?.response_data || result?.data || {};
  const providerMessageId = String(payload?.id || payload?.messageId || result?.id || '');
  if (!providerMessageId) {
    throw makeCampaignEmailError(
      'Composio did not return a provider message ID; verify Sent mail before retrying.',
      { code: 'PROVIDER_MESSAGE_ID_MISSING', statusCode: 502, outcome: 'uncertain' }
    );
  }

  const logId = makeId('sent');
  await pool
    .query(
      `INSERT INTO mail_sent_log (id, owner_id, thread_key, to_addrs, cc_addrs, subject, body_text, provider_message_id, status, idempotency_key)
       VALUES ($1,$2,$3,$4::jsonb,'[]'::jsonb,$5,$6,$7,$8,$9)
       ON CONFLICT (owner_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING`,
      [
        logId,
        ownerId,
        `sent:${logId}`,
        JSON.stringify([recipient]),
        cleanSubject,
        cleanBody,
        providerMessageId,
        testOnly ? 'test_sent' : 'sent',
        cleanIdem || null,
      ]
    )
    .catch(() => {});

  if (testOnly) {
    await pool.query(
      `INSERT INTO mail_campaign_test_sends (owner_id, connected_account_id, recipient_email, provider_message_id, verified_at)
       VALUES ($1,$2,$3,$4,NOW())
       ON CONFLICT (owner_id, connected_account_id) DO UPDATE SET
         recipient_email = EXCLUDED.recipient_email,
         provider_message_id = EXCLUDED.provider_message_id,
         verified_at = NOW()`,
      [ownerId, readiness.connectionId, recipient, providerMessageId]
    );
  }

  return {
    id: providerMessageId,
    logId,
    providerMessageId,
    status: 'sent',
    provider: 'composio_gmail',
    connectionId: readiness.connectionId,
    accountEmail: readiness.accountEmail,
    testOnly: Boolean(testOnly),
  };
}

export function buildGmailSetupGuide(_appOrigin) {
  return {
    id: 'gmail-composio-mcp',
    title: 'Connect Gmail via Google',
    subtitle: 'Secure sign-in with Google. Your password and access tokens are never exposed to the browser.',
    steps: [
      {
        title: '1. Enable Google Mail in your workspace',
        body: 'Ask your workspace administrator to activate Google Mail integration if it is not enabled yet.',
      },
      {
        title: '2. Click "Connect Gmail" to authorize your personal mailbox',
        body: 'Each agent authorizes their own Gmail account privately via Google’s secure sign-in screen. Access stays strictly scoped to your iAgent login.',
      },
      {
        title: '3. Read, triage, and send directly from Unified Inbox',
        body: 'Once connected, sync threads, apply labels, snooze, archive, compose, and reply inline alongside SMS & AI Calls. Disconnect & revoke anytime with one click.',
      },
    ],
    requestedScopes: COMPOSIO_TOOLKITS.gmail.requestedScopes,
  };
}

export function mountMail(app, pool, requireDb, requireAuth, { composioClient = createComposioClient() } = {}) {
  const guard = [requireDb, requireAuth];
  const starterGuard = [...guard, requireStarterAccess(pool, {
    code: 'gmail_upgrade_required',
    error: 'Gmail access and email sending require Starter ($49.99/month) or higher.',
  })];

  // --- Connection & Gmail Status ---
  app.get('/api/mail/status', ...starterGuard, async (req, res) => {
    try {
      const row = await getStoredComposioConnection(pool, req.user.id, 'gmail').catch(() => null);
      const summary = publicConnectionSummary(row, 'gmail');
      const origin = getAppUrl();
      return res.json({
        ...summary,
        provider: 'composio_mcp',
        twilioConfigured: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER),
        setupGuide: buildGmailSetupGuide(origin),
      });
    } catch (err) {
      console.error('[mail/status]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not load mail connection status.' });
    }
  });

  app.post('/api/mail/gmail/connect', ...starterGuard, async (req, res) =>
    initiateComposioOAuth(pool, req, res, {
      toolkitSlug: 'gmail',
      callbackPath: '/api/mail/gmail/callback',
      client: composioClient,
    })
  );

  app.get('/api/mail/gmail/callback', ...starterGuard, async (req, res) =>
    completeComposioOAuthCallback(pool, req, res, {
      toolkitSlug: 'gmail',
      redirectBase: '/?tab=inbox&gmail',
      client: composioClient,
    })
  );

  app.delete('/api/mail/gmail/connection', ...starterGuard, async (req, res) => {
    try {
      const out = await disconnectComposioToolkit(pool, req.user.id, 'gmail', { client: composioClient });
      return res.json(out);
    } catch (err) {
      console.error('[mail/gmail/disconnect]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not disconnect Gmail.' });
    }
  });

  // --- Campaign email readiness & own-inbox test-send endpoints ---
  app.get('/api/mail/gmail/readiness', ...starterGuard, async (req, res) => {
    try {
      const readiness = await getUserGmailReadiness(pool, req.user.id);
      return res.json(readiness);
    } catch (err) {
      console.error('[mail/gmail/readiness]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not check Gmail readiness.' });
    }
  });

  app.post('/api/mail/gmail/test-send', ...starterGuard, async (req, res) => {
    try {
      const b = req.body || {};
      const readiness = await getCampaignEmailReadiness(pool, req.user.id);
      if (!readiness.connected || !readiness.accountEmail) {
        return res.status(readiness.code === 'COMPOSIO_NOT_CONFIGURED' ? 503 : 409).json({
          ok: false,
          status: 'setup_required',
          code: readiness.code || 'GMAIL_NOT_CONNECTED',
          error: readiness.reason,
          missingEnv: readiness.missingEnv || [],
        });
      }
      const target = String(b.recipientEmail || b.to || readiness.accountEmail).trim().toLowerCase();
      const out = await sendCampaignEmail(
        pool,
        {
          ownerId: req.user.id,
          to: target,
          subject: b.subject || 'iAgent Campaign Email Self-Test',
          body:
            b.bodyText ||
            b.body ||
            'Self-test email from your iAgent account confirming your Gmail/Composio connection is verified for live campaign steps. No customers were emailed.',
          idempotencyKey: b.idempotencyKey || '',
          testOnly: true,
        },
        { composioClient }
      );
      return res.json({ ok: true, ...out });
    } catch (err) {
      const status = err?.statusCode || 502;
      console.error('[mail/gmail/test-send]', sanitizeComposioError(err));
      return res.status(status).json({
        ok: false,
        status: err?.outcome || 'failed',
        code: err?.code || 'TEST_SEND_FAILED',
        error: sanitizeComposioError(err),
        missingEnv: err?.missingEnv || [],
      });
    }
  });

  // --- Unified Inbox Thread List (Gmail + SMS + Calls + Sent + Drafts) ---
  app.get('/api/mail/threads', ...starterGuard, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const folder = VALID_FOLDERS.has(String(req.query.folder || 'inbox'))
        ? String(req.query.folder || 'inbox')
        : 'inbox';
      const channelFilter = String(req.query.channel || 'all').toLowerCase();
      const splitFilter = String(req.query.split || 'all').toLowerCase();
      const readFilter = String(req.query.readFilter || 'all').toLowerCase();
      const labelFilter = String(req.query.label || '').trim().toLowerCase();
      const searchQ = String(req.query.q || '').trim().toLowerCase();

      // Wake expired snoozes automatically
      await pool.query(
        `UPDATE mail_thread_state
         SET snoozed_until = NULL, is_archived = FALSE, updated_at = NOW()
         WHERE owner_id = $1 AND snoozed_until IS NOT NULL AND snoozed_until <= NOW()`,
        [req.user.id]
      );

      const [stateQ, rulesQ, gmailConn, smsQ, callsQ, sentQ, draftsQ] = await Promise.all([
        pool.query(`SELECT * FROM mail_thread_state WHERE owner_id = $1`, [req.user.id]),
        pool.query(`SELECT * FROM mail_rules WHERE owner_id = $1`, [req.user.id]),
        getStoredComposioConnection(pool, req.user.id, 'gmail').catch(() => null),
        pool
          .query(
            `SELECT id, client_name, client_phone, direction, body, ai_generated, status, created_at
             FROM ai_outreach_messages WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 150`,
            [req.user.id]
          )
          .catch(() => ({ rows: [] })),
        pool
          .query(
            `SELECT id, client_name, client_phone, status, duration_sec, summary, sentiment, created_at
             FROM ai_outreach_calls WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 80`,
            [req.user.id]
          )
          .catch(() => ({ rows: [] })),
        pool
          .query(`SELECT * FROM mail_sent_log WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 50`, [
            req.user.id,
          ])
          .catch(() => ({ rows: [] })),
        pool
          .query(`SELECT * FROM mail_drafts WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 50`, [
            req.user.id,
          ])
          .catch(() => ({ rows: [] })),
      ]);

      const stateMap = new Map(stateQ.rows.map((r) => [r.thread_key, r]));
      const rules = rulesQ.rows || [];
      const rawThreads = new Map();

      // 1) Live Gmail threads via Composio
      let gmailWarning = '';
      if (
        gmailConn &&
        String(gmailConn.status || '').toUpperCase() === 'ACTIVE' &&
        getComposioConfig('gmail').configured
      ) {
        try {
          const gmailRes = await composioClient.executeTool({
            userId: req.user.id,
            connectedAccountId: gmailConn.connected_account_id,
            toolkitSlug: 'gmail',
            toolSlug: 'GMAIL_FETCH_EMAILS',
            args: {
              max_results: 40,
              query: searchQ ? searchQ : 'in:anywhere -in:spam',
              include_spam_trash: false,
            },
          });
          const rawMessages = extractGmailMessages(gmailRes).map(normalizeGmailMessage);
          for (const m of rawMessages) {
            const tKey = `gmail:${m.threadId || m.id}`;
            if (!rawThreads.has(tKey)) {
              rawThreads.set(tKey, {
                id: tKey,
                externalId: m.threadId || m.id,
                channel: 'gmail',
                senderName: m.fromName,
                senderAddr: m.fromAddr,
                phone: '',
                mailboxAddress: gmailConn.account_email || 'Gmail',
                subject: m.subject,
                snippet: m.snippet,
                lastMessageAt: m.sentAt,
                unreadCount: m.unread ? 1 : 0,
                isStarred: m.starred,
                isArchived: false,
                isTrashed: false,
                isMuted: false,
                snoozedUntil: null,
                messageCount: 1,
                hasAttachments: m.hasAttachments,
                hasDraft: false,
                isSent: m.direction === 'out',
                labelIds: m.labelIds,
                labels: [],
              });
            } else {
              const t = rawThreads.get(tKey);
              t.messageCount += 1;
              if (m.unread) t.unreadCount += 1;
              if (m.starred) t.isStarred = true;
              if (m.hasAttachments) t.hasAttachments = true;
              if (Date.parse(m.sentAt) > Date.parse(t.lastMessageAt)) {
                t.lastMessageAt = m.sentAt;
                t.snippet = m.snippet;
              }
            }
          }
        } catch (err) {
          gmailWarning = sanitizeComposioError(err);
        }
      }

      // 2) SMS + AI Call threads merged by normalized phone
      const phoneBuckets = new Map();
      const ensurePhone = (phone, name, fallbackKey) => {
        const digits = String(phone || '').replace(/\D/g, '').slice(-10);
        const key = `phone:${digits || fallbackKey}`;
        if (!phoneBuckets.has(key)) {
          phoneBuckets.set(key, {
            id: key,
            externalId: digits || fallbackKey,
            channel: 'sms',
            senderName: name || phone || 'Lead',
            senderAddr: phone || name || 'Unknown',
            phone: phone || '',
            mailboxAddress: 'iAgent SMS / Voice',
            subject: name ? `${name}` : `SMS · ${phone}`,
            snippet: '',
            lastMessageAt: new Date(0).toISOString(),
            unreadCount: 0,
            isStarred: false,
            isArchived: false,
            isTrashed: false,
            isMuted: false,
            snoozedUntil: null,
            messageCount: 0,
            hasAttachments: false,
            hasDraft: false,
            isSent: false,
            labels: [],
          });
        }
        return phoneBuckets.get(key);
      };

      for (const m of smsQ.rows) {
        const b = ensurePhone(m.client_phone, m.client_name, m.id);
        b.messageCount += 1;
        b.channel = 'sms';
        const ts = new Date(m.created_at).toISOString();
        if (Date.parse(ts) > Date.parse(b.lastMessageAt)) {
          b.lastMessageAt = ts;
          b.snippet = String(m.body || '').slice(0, 220);
          b.isSent = m.direction === 'outbound';
          b.unreadCount = m.direction === 'inbound' ? 1 : 0;
        }
      }
      for (const c of callsQ.rows) {
        const b = ensurePhone(c.client_phone, c.client_name, c.id);
        b.messageCount += 1;
        const ts = new Date(c.created_at).toISOString();
        if (Date.parse(ts) > Date.parse(b.lastMessageAt)) {
          b.lastMessageAt = ts;
          b.channel = 'call';
          b.snippet = String(c.summary || `AI Call (${c.status} · ${c.duration_sec}s)`).slice(0, 220);
          b.subject = `AI Call · ${c.client_name || c.client_phone}`;
        }
      }
      for (const [k, b] of phoneBuckets.entries()) rawThreads.set(k, b);

      // 3) Sent emails logged locally
      for (const s of sentQ.rows) {
        const key = s.thread_key || `sent:${s.id}`;
        if (!rawThreads.has(key)) {
          const toList = Array.isArray(s.to_addrs) ? s.to_addrs : [];
          rawThreads.set(key, {
            id: key,
            externalId: s.provider_message_id || s.id,
            channel: 'gmail',
            senderName: toList[0] || 'Recipient',
            senderAddr: toList.join(', '),
            phone: '',
            mailboxAddress: gmailConn?.account_email || 'Gmail',
            subject: s.subject || '(No subject)',
            snippet: String(s.body_text || '').slice(0, 220),
            lastMessageAt: new Date(s.created_at).toISOString(),
            unreadCount: 0,
            isStarred: false,
            isArchived: false,
            isTrashed: false,
            isMuted: false,
            snoozedUntil: null,
            messageCount: 1,
            hasAttachments: false,
            hasDraft: false,
            isSent: true,
            labels: [],
          });
        }
      }

      // 4) Drafts
      for (const d of draftsQ.rows) {
        const toList = Array.isArray(d.to_addrs) ? d.to_addrs : [];
        rawThreads.set(`draft:${d.id}`, {
          id: `draft:${d.id}`,
          externalId: d.id,
          channel: 'gmail',
          senderName: toList[0] || 'Draft',
          senderAddr: toList.join(', ') || '(No recipient)',
          phone: '',
          mailboxAddress: gmailConn?.account_email || 'Draft',
          subject: d.subject || '(Untitled draft)',
          snippet: String(d.body_text || '').slice(0, 220),
          lastMessageAt: new Date(d.updated_at).toISOString(),
          unreadCount: 0,
          isStarred: false,
          isArchived: false,
          isTrashed: false,
          isMuted: false,
          snoozedUntil: null,
          messageCount: 1,
          hasAttachments: false,
          hasDraft: true,
          isSent: false,
          labels: [],
        });
      }

      // Merge per-user triage state & sender rules
      const allThreads = [];
      for (const t of rawThreads.values()) {
        const st = stateMap.get(t.id);
        let inferred =
          t.channel === 'gmail'
            ? inferGmailCategory(t)
            : { category: 'important', reason: t.channel === 'call' ? 'Client voice call' : 'Direct client SMS' };

        // Apply sender rules
        const senderLower = String(t.senderAddr || '').toLowerCase();
        const domain = senderLower.includes('@') ? senderLower.split('@')[1] : '';
        let blockedByRule = false;
        let archivedByRule = false;
        for (const r of rules) {
          const val = String(r.match_value || '').toLowerCase();
          const hit = r.match_type === 'domain' ? domain === val : senderLower === val;
          if (!hit) continue;
          if (r.action === 'block') blockedByRule = true;
          else if (r.action === 'archive') archivedByRule = true;
          else if (r.action === 'newsletters') inferred = { category: 'newsletters', reason: `Rule: ${val}` };
          else if (r.action === 'important') inferred = { category: 'important', reason: `Rule: ${val}` };
        }
        if (blockedByRule && !st) continue;

        const isRead = st?.is_read !== null && st?.is_read !== undefined ? Boolean(st.is_read) : t.unreadCount === 0;
        const snoozedUntil = st?.snoozed_until ? new Date(st.snoozed_until).toISOString() : null;
        const snoozedActive = Boolean(snoozedUntil && Date.parse(snoozedUntil) > Date.now());

        allThreads.push({
          ...t,
          unreadCount: isRead ? 0 : Math.max(1, t.unreadCount || 1),
          isStarred: st ? Boolean(st.is_starred) : t.isStarred,
          isArchived: st ? Boolean(st.is_archived) : archivedByRule,
          isTrashed: st ? Boolean(st.is_trashed) : false,
          isMuted: st ? Boolean(st.is_muted) : false,
          snoozedUntil: snoozedActive ? snoozedUntil : null,
          category: st?.category && VALID_CATEGORIES.has(st.category) ? st.category : inferred.category,
          categoryReason: st?.category ? 'Updated by you' : inferred.reason,
          labels: st && Array.isArray(st.labels) ? st.labels : t.labels || [],
        });
      }

      // Counts
      const counts = {
        inbox: 0,
        starred: 0,
        snoozed: 0,
        drafts: 0,
        sent: 0,
        archived: 0,
        trash: 0,
        unread: 0,
        important: 0,
        newsletters: 0,
        other: 0,
        gmail: 0,
        sms: 0,
        call: 0,
      };
      for (const t of allThreads) {
        if (t.isTrashed) {
          counts.trash += 1;
          continue;
        }
        if (t.hasDraft) counts.drafts += 1;
        if (t.isSent) counts.sent += 1;
        if (t.isStarred) counts.starred += 1;
        if (t.snoozedUntil) counts.snoozed += 1;
        if (t.isArchived) {
          counts.archived += 1;
          continue;
        }
        if (!t.hasDraft && !t.snoozedUntil) {
          counts.inbox += 1;
          if (t.unreadCount > 0) counts.unread += 1;
          counts[t.category] = (counts[t.category] || 0) + 1;
          counts[t.channel] = (counts[t.channel] || 0) + 1;
        }
      }

      // Filter
      const filtered = allThreads.filter((t) => {
        if (folder === 'trash') {
          if (!t.isTrashed) return false;
        } else {
          if (t.isTrashed) return false;
          if (folder === 'drafts' && !t.hasDraft) return false;
          if (folder === 'sent' && !t.isSent) return false;
          if (folder === 'starred' && !t.isStarred) return false;
          if (folder === 'snoozed' && !t.snoozedUntil) return false;
          if (folder === 'archived' && !t.isArchived) return false;
          if (folder === 'inbox' && (t.isArchived || t.hasDraft || t.snoozedUntil)) return false;
        }
        if (channelFilter !== 'all' && t.channel !== channelFilter) return false;
        if (folder === 'inbox' && splitFilter !== 'all' && t.category !== splitFilter) return false;
        if (readFilter === 'unread' && t.unreadCount === 0) return false;
        if (readFilter === 'read' && t.unreadCount > 0) return false;
        if (labelFilter && !(t.labels || []).some((l) => l.toLowerCase() === labelFilter)) return false;
        if (searchQ) {
          const hay = `${t.senderName} ${t.senderAddr} ${t.subject} ${t.snippet} ${(t.labels || []).join(' ')}`.toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));

      return res.json({
        threads: filtered,
        counts,
        gmailConnected: Boolean(gmailConn && String(gmailConn.status || '').toUpperCase() === 'ACTIVE'),
        gmailWarning,
      });
    } catch (err) {
      console.error('[mail/threads]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not load unified inbox.' });
    }
  });

  // --- Thread Detail ---
  app.get('/api/mail/threads/:threadKey', ...starterGuard, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const threadKey = decodeURIComponent(String(req.params.threadKey || ''));
      if (threadKey.startsWith('gmail:')) {
        const threadId = threadKey.slice('gmail:'.length);
        const conn = await getStoredComposioConnection(pool, req.user.id, 'gmail');
        if (!conn || String(conn.status || '').toUpperCase() !== 'ACTIVE') {
          return res.status(409).json({ error: 'Connect Gmail to view full email threads.' });
        }
        const data = await composioClient.executeTool({
          userId: req.user.id,
          connectedAccountId: conn.connected_account_id,
          toolkitSlug: 'gmail',
          toolSlug: 'GMAIL_FETCH_MESSAGE_BY_THREAD_ID',
          args: { thread_id: threadId },
        });
        const msgs = extractGmailMessages(data).map(normalizeGmailMessage);
        return res.json({ threadKey, channel: 'gmail', messages: msgs });
      }

      if (threadKey.startsWith('phone:')) {
        const digits = threadKey.slice('phone:'.length);
        const [smsQ, callsQ] = await Promise.all([
          pool.query(
            `SELECT id, client_name, client_phone, direction, body, ai_generated, status, created_at
             FROM ai_outreach_messages
             WHERE owner_id = $1 AND RIGHT(REGEXP_REPLACE(client_phone, '\\D', '', 'g'), 10) = $2
             ORDER BY created_at ASC`,
            [req.user.id, digits]
          ),
          pool.query(
            `SELECT id, client_name, client_phone, status, duration_sec, summary, sentiment, created_at
             FROM ai_outreach_calls
             WHERE owner_id = $1 AND RIGHT(REGEXP_REPLACE(client_phone, '\\D', '', 'g'), 10) = $2
             ORDER BY created_at ASC`,
            [req.user.id, digits]
          ),
        ]);
        const messages = [
          ...smsQ.rows.map((m) => ({
            id: m.id,
            channel: 'sms',
            direction: m.direction === 'outbound' ? 'out' : 'in',
            fromName: m.direction === 'outbound' ? 'You' : m.client_name || m.client_phone,
            fromAddr: m.client_phone,
            toAddrs: [],
            bodyText: m.body,
            bodyHtml: null,
            snippet: String(m.body || '').slice(0, 180),
            sentAt: new Date(m.created_at).toISOString(),
          })),
          ...callsQ.rows.map((c) => ({
            id: c.id,
            channel: 'call',
            direction: 'out',
            fromName: `AI Call (${c.status} · ${c.duration_sec}s)`,
            fromAddr: c.client_phone,
            toAddrs: [],
            bodyText: c.summary || 'Call completed.',
            bodyHtml: null,
            sentiment: c.sentiment || '',
            snippet: String(c.summary || '').slice(0, 180),
            sentAt: new Date(c.created_at).toISOString(),
          })),
        ].sort((a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt));
        return res.json({ threadKey, channel: 'sms', messages });
      }

      if (threadKey.startsWith('draft:')) {
        const draftId = threadKey.slice('draft:'.length);
        const q = await pool.query(`SELECT * FROM mail_drafts WHERE id = $1 AND owner_id = $2`, [
          draftId,
          req.user.id,
        ]);
        if (!q.rowCount) return res.status(404).json({ error: 'Draft not found.' });
        const d = q.rows[0];
        return res.json({
          threadKey,
          channel: 'gmail',
          draft: d,
          messages: [
            {
              id: d.id,
              channel: 'gmail',
              direction: 'out',
              fromName: req.user.name || 'Draft',
              fromAddr: req.user.email || '',
              toAddrs: d.to_addrs || [],
              bodyText: d.body_text || '',
              bodyHtml: null,
              snippet: String(d.body_text || '').slice(0, 180),
              isDraft: true,
              sentAt: new Date(d.updated_at).toISOString(),
            },
          ],
        });
      }

      return res.status(404).json({ error: 'Conversation not found.' });
    } catch (err) {
      console.error('[mail/threads/:key]', sanitizeComposioError(err));
      return res.status(502).json({ error: sanitizeComposioError(err) });
    }
  });

  // --- Update Triage State (Read/Unread, Star, Archive, Trash, Snooze, Category, Labels) ---
  app.patch('/api/mail/threads/:threadKey/state', ...starterGuard, async (req, res) => {
    try {
      const threadKey = decodeURIComponent(String(req.params.threadKey || '')).slice(0, 200);
      const b = req.body || {};
      const existing = await pool.query(
        `SELECT * FROM mail_thread_state WHERE owner_id = $1 AND thread_key = $2`,
        [req.user.id, threadKey]
      );
      const prev = existing.rows[0] || {};
      const next = {
        channel: String(b.channel || prev.channel || (threadKey.startsWith('phone:') ? 'sms' : 'gmail')),
        is_read: b.isRead !== undefined ? Boolean(b.isRead) : prev.is_read ?? null,
        is_starred: b.isStarred !== undefined ? Boolean(b.isStarred) : Boolean(prev.is_starred),
        is_archived: b.isArchived !== undefined ? Boolean(b.isArchived) : Boolean(prev.is_archived),
        is_trashed: b.isTrashed !== undefined ? Boolean(b.isTrashed) : Boolean(prev.is_trashed),
        is_muted: b.isMuted !== undefined ? Boolean(b.isMuted) : Boolean(prev.is_muted),
        snoozed_until:
          b.snoozedUntil === null
            ? null
            : b.snoozedUntil !== undefined
              ? new Date(b.snoozedUntil).toISOString()
              : prev.snoozed_until || null,
        category:
          b.category && VALID_CATEGORIES.has(String(b.category))
            ? String(b.category)
            : prev.category || 'important',
        labels: b.labels !== undefined ? cleanLabels(b.labels) : Array.isArray(prev.labels) ? prev.labels : [],
      };
      if (next.snoozed_until && Number.isNaN(Date.parse(next.snoozed_until))) {
        next.snoozed_until = null;
      }
      // Keep snooze, archive, and trash states mutually coherent
      if (b.isArchived === true || b.isTrashed === true) {
        next.snoozed_until = null;
      }
      if (b.snoozedUntil && next.snoozed_until) {
        next.is_archived = false;
      }

      await pool.query(
        `INSERT INTO mail_thread_state
           (owner_id, thread_key, channel, is_read, is_starred, is_archived, is_trashed, is_muted, snoozed_until, category, labels, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,NOW())
         ON CONFLICT (owner_id, thread_key) DO UPDATE SET
           is_read = EXCLUDED.is_read,
           is_starred = EXCLUDED.is_starred,
           is_archived = EXCLUDED.is_archived,
           is_trashed = EXCLUDED.is_trashed,
           is_muted = EXCLUDED.is_muted,
           snoozed_until = EXCLUDED.snoozed_until,
           category = EXCLUDED.category,
           labels = EXCLUDED.labels,
           updated_at = NOW()`,
        [
          req.user.id,
          threadKey,
          next.channel,
          next.is_read,
          next.is_starred,
          next.is_archived,
          next.is_trashed,
          next.is_muted,
          next.snoozed_until,
          next.category,
          JSON.stringify(next.labels),
        ]
      );

      // Sync Gmail label changes upstream when connected
      if (threadKey.startsWith('gmail:')) {
        const add = [];
        const remove = [];
        if (b.isArchived === true) remove.push('INBOX');
        if (b.isArchived === false) add.push('INBOX');
        if (b.isRead === true) remove.push('UNREAD');
        if (b.isRead === false) add.push('UNREAD');
        if (b.isStarred === true) add.push('STARRED');
        if (b.isStarred === false) remove.push('STARRED');
        if (add.length || remove.length) {
          const conn = await getStoredComposioConnection(pool, req.user.id, 'gmail').catch(() => null);
          if (conn && String(conn.status || '').toUpperCase() === 'ACTIVE' && getComposioConfig('gmail').configured) {
            composioClient
              .executeTool({
                userId: req.user.id,
                connectedAccountId: conn.connected_account_id,
                toolkitSlug: 'gmail',
                toolSlug: 'GMAIL_MODIFY_THREAD_LABELS',
                args: {
                  thread_id: threadKey.slice('gmail:'.length),
                  add_label_ids: add,
                  remove_label_ids: remove,
                },
              })
              .catch((err) => console.warn('[mail/gmail/labels]', sanitizeComposioError(err)));
          }
        }
      }

      return res.json({ ok: true, state: next });
    } catch (err) {
      console.error('[mail/state PATCH]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not update conversation state.' });
    }
  });

  // --- Send or Reply to Email via Composio Gmail (reuses strict per-user adapter) ---
  app.post('/api/mail/send', ...starterGuard, async (req, res) => {
    try {
      const b = req.body || {};
      const out = await sendUserGmailEmail(
        pool,
        {
          userId: req.user.id,
          to: b.to,
          cc: b.cc,
          bcc: b.bcc,
          subject: b.subject,
          bodyText: b.text || b.bodyText || '',
          bodyHtml: b.bodyHtml || '',
          threadId: b.threadId || '',
          isTestSend: false,
          requireTestSend: false, // direct manual inbox compose does not require campaign self-test
        },
        { composioClient }
      );
      if (!out.ok) {
        const httpStatus =
          out.status === 'setup_required'
            ? out.code === 'COMPOSIO_NOT_CONFIGURED'
              ? 503
              : 409
            : out.code === 'INVALID_RECIPIENT' || out.code === 'SUBJECT_REQUIRED' || out.code === 'BODY_REQUIRED'
              ? 400
              : 502;
        return res.status(httpStatus).json(out);
      }
      return res.json(out);
    } catch (err) {
      console.error('[mail/send]', sanitizeComposioError(err));
      return res.status(err?.statusCode || 502).json({ error: sanitizeComposioError(err) });
    }
  });

  // --- Drafts CRUD ---
  app.get('/api/mail/drafts', ...starterGuard, async (req, res) => {
    const q = await pool.query(`SELECT * FROM mail_drafts WHERE owner_id = $1 ORDER BY updated_at DESC`, [
      req.user.id,
    ]);
    return res.json({ drafts: q.rows });
  });

  app.post('/api/mail/drafts', ...starterGuard, async (req, res) => {
    const b = req.body || {};
    const id = String(b.id || makeId('draft'));
    const to = cleanEmails(b.to);
    const cc = cleanEmails(b.cc);
    const bcc = cleanEmails(b.bcc);
    const subject = String(b.subject || '').slice(0, 240);
    const text = String(b.text || '');
    const replyTo = String(b.replyToThreadId || '').slice(0, 128);
    await pool.query(
      `INSERT INTO mail_drafts (id, owner_id, to_addrs, cc_addrs, bcc_addrs, subject, body_text, reply_to_thread_id, updated_at)
       VALUES ($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6,$7,$8,NOW())
       ON CONFLICT (id) DO UPDATE SET
         to_addrs = EXCLUDED.to_addrs,
         cc_addrs = EXCLUDED.cc_addrs,
         bcc_addrs = EXCLUDED.bcc_addrs,
         subject = EXCLUDED.subject,
         body_text = EXCLUDED.body_text,
         updated_at = NOW()
       WHERE mail_drafts.owner_id = EXCLUDED.owner_id`,
      [id, req.user.id, JSON.stringify(to), JSON.stringify(cc), JSON.stringify(bcc), subject, text, replyTo]
    );
    return res.json({ ok: true, id });
  });

  app.delete('/api/mail/drafts/:id', ...starterGuard, async (req, res) => {
    await pool.query(`DELETE FROM mail_drafts WHERE id = $1 AND owner_id = $2`, [req.params.id, req.user.id]);
    return res.json({ ok: true });
  });

  // --- Rules CRUD ---
  app.get('/api/mail/rules', ...starterGuard, async (req, res) => {
    const q = await pool.query(`SELECT * FROM mail_rules WHERE owner_id = $1 ORDER BY created_at DESC`, [
      req.user.id,
    ]);
    return res.json({ rules: q.rows });
  });

  app.post('/api/mail/rules', ...starterGuard, async (req, res) => {
    const b = req.body || {};
    const matchType = b.matchType === 'domain' ? 'domain' : 'sender';
    const matchValue = String(b.matchValue || '').trim().toLowerCase().slice(0, 160);
    const allowedActions = new Set(['block', 'archive', 'newsletters', 'important']);
    const action = allowedActions.has(String(b.action)) ? String(b.action) : 'archive';
    if (!matchValue) return res.status(400).json({ error: 'Sender or domain value is required.' });
    const id = makeId('rule');
    await pool.query(
      `INSERT INTO mail_rules (id, owner_id, match_type, match_value, action) VALUES ($1,$2,$3,$4,$5)`,
      [id, req.user.id, matchType, matchValue, action]
    );
    return res.json({ ok: true, rule: { id, match_type: matchType, match_value: matchValue, action } });
  });

  app.delete('/api/mail/rules/:id', ...starterGuard, async (req, res) => {
    await pool.query(`DELETE FROM mail_rules WHERE id = $1 AND owner_id = $2`, [req.params.id, req.user.id]);
    return res.json({ ok: true });
  });
}
