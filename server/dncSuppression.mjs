/**
 * Unified Do-Not-Contact (DNC) suppression list shared across:
 * - AI Outreach voice calls (Standard + HD Realtime)
 * - SMS (manual send, auto-reply, missed-call follow-up, inbound STOP / revocation)
 * - Campaigns (automation send_sms, ai_voice_call, enroll_drip, add_tag, drip delivery)
 * - CRM client flags (dnc, doNotContact, doNotCall, optedOut, smsOptOut, dnc tags)
 *
 * FCC revocation guidance: revoking consent on a marketing call OR text revokes
 * ALL future marketing calls and texts and must be honored within 10 business days.
 * iAgent enforces revocations IMMEDIATELY across every channel.
 */

import crypto from 'node:crypto';

const makeSuppId = () => `dnc_${crypto.randomBytes(6).toString('hex')}`;

export const DNC_TAGS = ['dnc', 'opt-out', 'optout', 'opted-out', 'opted_out', 'unsubscribed', 'stop', 'do-not-call', 'do-not-contact'];

const EXACT_STOP_RE = /^\s*(stop|stopall|stop all|unsubscribe|cancel|end|quit|revoke|opt\s*out)\s*[.!]*\s*$/i;
const PHRASE_REVOKE_RE =
  /\b(stop calling|stop texting|stop messaging|stop contacting|do not call|do not text|do not contact|don'?t call( me)?|don'?t text( me)?|don'?t contact( me)?|take me off( your| the)? list|remove (me|my number)|put me on (the )?(dnc|do not call)|never call|never text|unsubscribe|revoke (my )?consent|no more (calls|texts|messages))\b/i;

export function normalizeDncPhone(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (digits.length >= 7) return `+${digits}`;
  return '';
}

export function normalizeDncEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function isOptOutMessage(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  return EXACT_STOP_RE.test(s) || PHRASE_REVOKE_RE.test(s);
}

export function hasClientDncFlag(data = {}) {
  if (!data || typeof data !== 'object') return false;
  const tags = (Array.isArray(data.tags) ? data.tags : []).map((t) => String(t).trim().toLowerCase());
  return (
    data.dnc === true ||
    data.doNotContact === true ||
    data.doNotCall === true ||
    data.optedOut === true ||
    data.smsOptOut === true ||
    tags.some((t) => DNC_TAGS.includes(t))
  );
}

export async function initDncSuppressionSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS dnc_suppression (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      phone_normalized TEXT NOT NULL DEFAULT '',
      client_id TEXT NOT NULL DEFAULT '',
      email_lower TEXT NOT NULL DEFAULT '',
      source_channel TEXT NOT NULL DEFAULT 'unknown',
      reason TEXT NOT NULL DEFAULT 'consent_revoked',
      revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_dnc_supp_owner_phone ON dnc_suppression(owner_id, phone_normalized) WHERE phone_normalized <> '';
    CREATE INDEX IF NOT EXISTS idx_dnc_supp_owner_client ON dnc_suppression(owner_id, client_id) WHERE client_id <> '';
    CREATE INDEX IF NOT EXISTS idx_dnc_supp_owner_email ON dnc_suppression(owner_id, email_lower) WHERE email_lower <> '';
  `);
}

async function safeQuery(pool, sql, params) {
  try {
    return await pool.query(sql, params);
  } catch {
    return { rowCount: 0, rows: [] };
  }
}

/**
 * Record an immediate cross-channel DNC revocation and propagate it to
 * ai_outreach_queue, campaign_enrollments, drip_deliveries, and clients.data.
 */
export async function recordDncSuppression(
  pool,
  {
    ownerId = '',
    clientId = '',
    phone = '',
    email = '',
    sourceChannel = 'unknown',
    reason = 'consent_revoked',
  } = {}
) {
  if (!pool || !ownerId) return { ok: false, reason: 'missing_owner' };
  const phoneNorm = normalizeDncPhone(phone);
  const rawPhone = String(phone || '').trim();
  const cid = String(clientId || '').trim();
  const emailLower = normalizeDncEmail(email);

  if (!phoneNorm && !cid && !emailLower) {
    return { ok: false, reason: 'missing_identifier' };
  }

  // Upsert / avoid duplicate row for same owner + identifier
  const existing = await safeQuery(
    pool,
    `SELECT id FROM dnc_suppression
     WHERE owner_id = $1
       AND (($2 <> '' AND phone_normalized = $2)
         OR ($3 <> '' AND client_id = $3)
         OR ($4 <> '' AND email_lower = $4))
     LIMIT 1`,
    [ownerId, phoneNorm, cid, emailLower]
  );

  let suppressionId = existing.rows?.[0]?.id || '';
  if (suppressionId) {
    await safeQuery(
      pool,
      `UPDATE dnc_suppression
       SET phone_normalized = COALESCE(NULLIF($1, ''), phone_normalized),
           client_id = COALESCE(NULLIF($2, ''), client_id),
           email_lower = COALESCE(NULLIF($3, ''), email_lower),
           source_channel = COALESCE(NULLIF($4, ''), source_channel),
           reason = COALESCE(NULLIF($5, ''), reason),
           updated_at = NOW()
       WHERE id = $6`,
      [phoneNorm, cid, emailLower, sourceChannel, reason, suppressionId]
    );
  } else {
    suppressionId = makeSuppId();
    await safeQuery(
      pool,
      `INSERT INTO dnc_suppression (id, owner_id, phone_normalized, client_id, email_lower, source_channel, reason, revoked_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())`,
      [suppressionId, ownerId, phoneNorm, cid, emailLower, sourceChannel, reason]
    );
  }

  // Propagate immediately to AI Outreach voice/SMS queue
  await safeQuery(
    pool,
    `UPDATE ai_outreach_queue
     SET status = 'opted_out', lease_token = '', lease_expires_at = NULL, updated_at = NOW()
     WHERE owner_id = $1
       AND (($2 <> '' AND client_id = $2)
         OR ($3 <> '' AND client_phone = $3)
         OR ($4 <> '' AND client_phone = $4))`,
    [ownerId, cid, phoneNorm, rawPhone]
  );

  // Propagate immediately to active campaign enrollments & pending drip deliveries
  await safeQuery(
    pool,
    `UPDATE campaign_enrollments
     SET status = 'opted_out'
     WHERE owner_id = $1
       AND status IN ('active', 'paused')
       AND (($2 <> '' AND client_id = $2)
         OR ($3 <> '' AND client_phone = $3)
         OR ($4 <> '' AND client_phone = $4))`,
    [ownerId, cid, phoneNorm, rawPhone]
  );

  await safeQuery(
    pool,
    `UPDATE drip_deliveries d
     SET status = 'cancelled', error = 'suppressed_dnc', updated_at = NOW()
     FROM campaign_enrollments e
     WHERE d.enrollment_id = e.id
       AND e.owner_id = $1
       AND d.status = 'pending'
       AND (($2 <> '' AND e.client_id = $2)
         OR ($3 <> '' AND e.client_phone = $3)
         OR ($4 <> '' AND e.client_phone = $4))`,
    [ownerId, cid, phoneNorm, rawPhone]
  );

  // Propagate immediately to CRM client record (matches by client_id or phone)
  const patch = JSON.stringify({
    dnc: true,
    doNotContact: true,
    doNotCall: true,
    smsOptOut: true,
    consentToContact: false,
    dncSourceChannel: sourceChannel,
    dncRevokedAt: new Date().toISOString(),
  });
  if (cid) {
    await safeQuery(
      pool,
      `UPDATE clients SET data = COALESCE(data, '{}'::jsonb) || $3::jsonb, updated_at = NOW()
       WHERE owner_id = $1 AND id = $2`,
      [ownerId, cid, patch]
    );
  }
  if (phoneNorm || rawPhone) {
    const digits10 = phoneNorm.replace(/\D/g, '').slice(-10);
    await safeQuery(
      pool,
      `UPDATE clients SET data = COALESCE(data, '{}'::jsonb) || $4::jsonb, updated_at = NOW()
       WHERE owner_id = $1
         AND (RIGHT(regexp_replace(COALESCE(data->>'phone',''), '[^0-9]', '', 'g'), 10) = $2
           OR COALESCE(data->>'phone','') = $3)`,
      [ownerId, digits10, rawPhone, patch]
    );
  }

  return {
    ok: true,
    suppressionId,
    phoneNormalized: phoneNorm,
    clientId: cid,
    sourceChannel,
  };
}

/**
 * Check whether a lead is suppressed across ANY channel (shared dnc_suppression table,
 * legacy ai_outreach_queue.status='opted_out', or legacy clients.data DNC flags/tags).
 */
export async function isSuppressed(
  pool,
  { ownerId = '', clientId = '', phone = '', email = '', clientData = null } = {}
) {
  if (!pool || !ownerId) return false;
  if (clientData && hasClientDncFlag(clientData)) return true;

  const phoneNorm = normalizeDncPhone(phone);
  const rawPhone = String(phone || '').trim();
  const cid = String(clientId || '').trim();
  const emailLower = normalizeDncEmail(email);

  if (!phoneNorm && !rawPhone && !cid && !emailLower) return false;

  // 1) Shared suppression table (single source of truth)
  const suppQ = await safeQuery(
    pool,
    `SELECT id FROM dnc_suppression
     WHERE owner_id = $1
       AND (($2 <> '' AND phone_normalized = $2)
         OR ($3 <> '' AND client_id = $3)
         OR ($4 <> '' AND email_lower = $4))
     LIMIT 1`,
    [ownerId, phoneNorm, cid, emailLower]
  );
  if (suppQ.rowCount > 0) return true;

  // 2) Legacy AI Outreach queue opt-out compatibility
  const qCheck = await safeQuery(
    pool,
    `SELECT id, status FROM ai_outreach_queue
     WHERE owner_id = $1 AND status = 'opted_out'
       AND (($2 <> '' AND client_id = $2)
         OR ($3 <> '' AND client_phone = $3)
         OR ($4 <> '' AND client_phone = $4))
     LIMIT 1`,
    [ownerId, cid, phoneNorm, rawPhone]
  );
  if (qCheck.rowCount > 0) return true;

  // 3) Legacy CRM client DNC flag compatibility (only fetch when not already passed)
  if (!clientData && (cid || phoneNorm || rawPhone)) {
    const digits10 = phoneNorm.replace(/\D/g, '').slice(-10);
    const cCheck = await safeQuery(
      pool,
      `SELECT data FROM clients
       WHERE owner_id = $1
         AND (($2 <> '' AND id = $2)
           OR ($3 <> '' AND RIGHT(regexp_replace(COALESCE(data->>'phone',''), '[^0-9]', '', 'g'), 10) = $3)
           OR ($4 <> '' AND COALESCE(data->>'phone','') = $4))
       LIMIT 5`,
      [ownerId, cid, digits10, rawPhone]
    );
    if ((cCheck.rows || []).some((r) => hasClientDncFlag(r.data))) return true;
  }

  return false;
}
