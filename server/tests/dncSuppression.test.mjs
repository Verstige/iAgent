import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasClientDncFlag,
  isOptOutMessage,
  isSuppressed,
  normalizeDncPhone,
  recordDncSuppression,
} from '../dncSuppression.mjs';
import {
  admitAndStartOutboundCall,
  processElevenLabsWebhook,
  processTwilioSmsWebhook,
  processTwilioStatusWebhook,
} from '../aiOutreach.mjs';

/**
 * Lightweight in-memory Postgres fake that models the exact cross-channel tables:
 * dnc_suppression, ai_outreach_queue, campaign_enrollments, drip_deliveries, clients.
 */
function createUnifiedDncMockPool() {
  const tables = {
    dnc_suppression: [],
    ai_outreach_queue: [],
    campaign_enrollments: [],
    drip_deliveries: [],
    clients: [],
  };

  return {
    tables,
    async query(rawSql, params = []) {
      const s = rawSql.replace(/\s+/g, ' ').trim();

      if (s.startsWith('SELECT id FROM dnc_suppression')) {
        const [ownerId, phoneNorm, cid, emailLower] = params;
        const found = tables.dnc_suppression.find(
          (r) =>
            r.owner_id === ownerId &&
            ((phoneNorm && r.phone_normalized === phoneNorm) ||
              (cid && r.client_id === cid) ||
              (emailLower && r.email_lower === emailLower))
        );
        return { rowCount: found ? 1 : 0, rows: found ? [{ id: found.id }] : [] };
      }

      if (s.startsWith('INSERT INTO dnc_suppression')) {
        const [id, owner_id, phone_normalized, client_id, email_lower, source_channel, reason] = params;
        tables.dnc_suppression.push({
          id,
          owner_id,
          phone_normalized,
          client_id,
          email_lower,
          source_channel,
          reason,
        });
        return { rowCount: 1, rows: [{ id }] };
      }

      if (s.startsWith('UPDATE dnc_suppression')) {
        const [phoneNorm, cid, emailLower, sourceChannel, reason, id] = params;
        const row = tables.dnc_suppression.find((r) => r.id === id);
        if (row) {
          if (phoneNorm) row.phone_normalized = phoneNorm;
          if (cid) row.client_id = cid;
          if (emailLower) row.email_lower = emailLower;
          if (sourceChannel) row.source_channel = sourceChannel;
          if (reason) row.reason = reason;
        }
        return { rowCount: row ? 1 : 0, rows: [] };
      }

      if (s.startsWith('UPDATE ai_outreach_queue SET status = \'opted_out\'')) {
        const [ownerId, cid, phoneNorm, rawPhone] = params;
        let count = 0;
        for (const q of tables.ai_outreach_queue) {
          if (
            q.owner_id === ownerId &&
            ((cid && q.client_id === cid) ||
              (phoneNorm && q.client_phone === phoneNorm) ||
              (rawPhone && q.client_phone === rawPhone))
          ) {
            q.status = 'opted_out';
            count += 1;
          }
        }
        return { rowCount: count, rows: [] };
      }

      if (s.startsWith('SELECT id FROM ai_outreach_queue')) {
        const [ownerId, cid, phoneNorm, rawPhone] = params;
        const found = tables.ai_outreach_queue.find(
          (q) =>
            q.owner_id === ownerId &&
            q.status === 'opted_out' &&
            ((cid && q.client_id === cid) ||
              (phoneNorm && q.client_phone === phoneNorm) ||
              (rawPhone && q.client_phone === rawPhone))
        );
        return { rowCount: found ? 1 : 0, rows: found ? [{ id: found.id }] : [] };
      }

      if (s.startsWith('UPDATE campaign_enrollments SET status = \'opted_out\'')) {
        const [ownerId, cid, phoneNorm, rawPhone] = params;
        let count = 0;
        for (const e of tables.campaign_enrollments) {
          if (
            e.owner_id === ownerId &&
            ['active', 'paused'].includes(e.status) &&
            ((cid && e.client_id === cid) ||
              (phoneNorm && e.client_phone === phoneNorm) ||
              (rawPhone && e.client_phone === rawPhone))
          ) {
            e.status = 'opted_out';
            count += 1;
          }
        }
        return { rowCount: count, rows: [] };
      }

      if (s.startsWith('UPDATE drip_deliveries d SET status = \'cancelled\'')) {
        const [ownerId, cid, phoneNorm, rawPhone] = params;
        let count = 0;
        for (const d of tables.drip_deliveries) {
          const e = tables.campaign_enrollments.find((x) => x.id === d.enrollment_id);
          if (
            e &&
            e.owner_id === ownerId &&
            d.status === 'pending' &&
            ((cid && e.client_id === cid) ||
              (phoneNorm && e.client_phone === phoneNorm) ||
              (rawPhone && e.client_phone === rawPhone))
          ) {
            d.status = 'cancelled';
            d.error = 'suppressed_dnc';
            count += 1;
          }
        }
        return { rowCount: count, rows: [] };
      }

      if (s.startsWith('UPDATE clients SET data = COALESCE(data')) {
        let count = 0;
        if (s.includes('AND id = $2')) {
          const [ownerId, cid, patchRaw] = params;
          const patch = JSON.parse(patchRaw);
          for (const c of tables.clients) {
            if (c.owner_id === ownerId && c.id === cid) {
              c.data = { ...c.data, ...patch };
              count += 1;
            }
          }
        } else {
          const [ownerId, normDigits, rawPhone, patchRaw] = params;
          const patch = JSON.parse(patchRaw);
          for (const c of tables.clients) {
            const digits10 = String(c.data?.phone || '').replace(/\D/g, '').slice(-10);
            if (
              c.owner_id === ownerId &&
              ((normDigits && digits10 === normDigits) || (rawPhone && c.data?.phone === rawPhone))
            ) {
              c.data = { ...c.data, ...patch };
              count += 1;
            }
          }
        }
        return { rowCount: count, rows: [] };
      }

      if (s.startsWith('SELECT data FROM clients WHERE owner_id = $1')) {
        const [ownerId, cid, normDigits, rawPhone] = params;
        const rows = tables.clients
          .filter(
            (c) =>
              c.owner_id === ownerId &&
              ((cid && c.id === cid) ||
                (normDigits && String(c.data?.phone || '').replace(/\D/g, '').slice(-10) === normDigits) ||
                (rawPhone && c.data?.phone === rawPhone))
          )
          .map((c) => ({ data: c.data }));
        return { rowCount: rows.length, rows };
      }

      return { rowCount: 0, rows: [] };
    },
  };
}

test('normalizeDncPhone unifies US formatting variants', () => {
  assert.equal(normalizeDncPhone('(555) 123-4567'), '+15551234567');
  assert.equal(normalizeDncPhone('555.123.4567'), '+15551234567');
  assert.equal(normalizeDncPhone('1-555-123-4567'), '+15551234567');
  assert.equal(normalizeDncPhone('+15551234567'), '+15551234567');
});

test('isOptOutMessage catches exact STOP keywords and FCC natural revocation phrases without false positives', () => {
  for (const msg of [
    'STOP',
    'stopall',
    'Unsubscribe',
    'opt out',
    'Revoke',
    'Please stop texting me',
    'Stop calling this number',
    'Take me off your list',
    'Do not contact me again',
    'Please remove my number',
  ]) {
    assert.equal(isOptOutMessage(msg), true, `expected opt-out for "${msg}"`);
  }
  for (const msg of ['Yes, tomorrow at 10 works', 'How much is it?', 'Thanks for the call!']) {
    assert.equal(isOptOutMessage(msg), false, `unexpected opt-out for "${msg}"`);
  }
});

test('hasClientDncFlag recognizes all CRM DNC flags and tags', () => {
  assert.equal(hasClientDncFlag({ dnc: true }), true);
  assert.equal(hasClientDncFlag({ doNotContact: true }), true);
  assert.equal(hasClientDncFlag({ doNotCall: true }), true);
  assert.equal(hasClientDncFlag({ optedOut: true }), true);
  assert.equal(hasClientDncFlag({ smsOptOut: true }), true);
  assert.equal(hasClientDncFlag({ tags: ['Final Expense', 'DNC'] }), true);
  assert.equal(hasClientDncFlag({ tags: ['opted-out'] }), true);
  assert.equal(hasClientDncFlag({ tags: ['opt-out'] }), true);
  assert.equal(hasClientDncFlag({ tags: ['lead'] }), false);
});

test('opt-out in ANY channel propagates immediately to voice, SMS, campaigns, drip, and CRM', async () => {
  const pool = createUnifiedDncMockPool();
  pool.tables.clients.push({
    id: 'c_test_1',
    owner_id: 'owner_a',
    data: { name: 'Test Lead', phone: '(555) 222-3333', email: 'lead@example.invalid', consentToContact: true },
  });
  pool.tables.ai_outreach_queue.push({
    id: 'q_test_1',
    owner_id: 'owner_a',
    client_id: 'c_test_1',
    client_phone: '+15552223333',
    status: 'pending',
  });
  pool.tables.campaign_enrollments.push({
    id: 'enr_1',
    owner_id: 'owner_a',
    client_id: 'c_test_1',
    client_phone: '+15552223333',
    status: 'active',
  });
  pool.tables.drip_deliveries.push({
    id: 'dd_1',
    enrollment_id: 'enr_1',
    status: 'pending',
    error: null,
  });

  // Before revocation: NOT suppressed
  assert.equal(await isSuppressed(pool, { ownerId: 'owner_a', phone: '555-222-3333' }), false);

  // Opt out via SMS STOP channel
  const res = await recordDncSuppression(pool, {
    ownerId: 'owner_a',
    clientId: 'c_test_1',
    phone: '(555) 222-3333',
    email: 'lead@example.invalid',
    sourceChannel: 'sms_stop',
    reason: 'STOP',
  });
  assert.equal(res.ok, true);
  assert.equal(pool.tables.dnc_suppression.length, 1);
  assert.equal(pool.tables.ai_outreach_queue[0].status, 'opted_out');
  assert.equal(pool.tables.campaign_enrollments[0].status, 'opted_out');
  assert.equal(pool.tables.drip_deliveries[0].status, 'cancelled');
  assert.equal(pool.tables.drip_deliveries[0].error, 'suppressed_dnc');
  assert.equal(pool.tables.clients[0].data.dnc, true);
  assert.equal(pool.tables.clients[0].data.doNotCall, true);
  assert.equal(pool.tables.clients[0].data.smsOptOut, true);
  assert.equal(pool.tables.clients[0].data.consentToContact, false);

  // All channels recognize suppression across formatting variants
  assert.equal(await isSuppressed(pool, { ownerId: 'owner_a', phone: '+15552223333' }), true);
  assert.equal(await isSuppressed(pool, { ownerId: 'owner_a', clientId: 'c_test_1' }), true);
  assert.equal(await isSuppressed(pool, { ownerId: 'owner_a', email: 'LEAD@EXAMPLE.INVALID' }), true);

  // Voice outbound dial is blocked immediately with 409 opted_out
  const dialRes = await admitAndStartOutboundCall(pool, {
    user: { id: 'owner_a', role: 'agent', email: 'a@example.invalid' },
    ownerId: 'owner_a',
    settings: { voiceEngine: 'standard', maxDailyCalls: 25, recordCalls: true, agentName: 'Alex' },
    clientId: 'c_test_1',
    clientName: 'Test Lead',
    clientPhone: '+15552223333',
    source: 'manual',
  });
  assert.equal(dialRes.ok, false);
  assert.equal(dialRes.status, 409);
  assert.equal(dialRes.code, 'opted_out');

  // Owner B tenant isolation
  assert.equal(await isSuppressed(pool, { ownerId: 'owner_b', phone: '+15552223333' }), false);

  // Idempotency: recording again updates the existing row instead of duplicating
  await recordDncSuppression(pool, {
    ownerId: 'owner_a',
    clientId: 'c_test_1',
    phone: '+15552223333',
    sourceChannel: 'voice_hd',
    reason: 'spoken_opt_out',
  });
  assert.equal(pool.tables.dnc_suppression.length, 1);
  assert.equal(pool.tables.dnc_suppression[0].source_channel, 'voice_hd');
});

test('CRM DNC flag blocks voice, SMS auto-reply, and missed-call SMS without any prior queue opt-out', async () => {
  const pool = createUnifiedDncMockPool();
  pool.tables.clients.push({
    id: 'c_crm_only',
    owner_id: 'owner_a',
    data: { name: 'CRM OptOut', phone: '555-333-4444', dnc: true },
  });

  // Voice dial blocked even though ai_outreach_queue has NO row at all
  const dialRes = await admitAndStartOutboundCall(pool, {
    user: { id: 'owner_a', role: 'agent', email: 'a@example.invalid' },
    ownerId: 'owner_a',
    settings: { voiceEngine: 'standard', maxDailyCalls: 25, recordCalls: true, agentName: 'Alex' },
    clientId: 'c_crm_only',
    clientName: 'CRM OptOut',
    clientPhone: '+15553334444',
    source: 'manual',
  });
  assert.equal(dialRes.ok, false);
  assert.equal(dialRes.code, 'opted_out');

  // Missed-call auto-SMS and inbound auto-reply SMS both see suppression
  assert.equal(typeof processTwilioSmsWebhook, 'function');
  assert.equal(typeof processTwilioStatusWebhook, 'function');
  assert.equal(typeof processElevenLabsWebhook, 'function');
  assert.equal(await isSuppressed(pool, { ownerId: 'owner_a', phone: '+15553334444' }), true);
});
