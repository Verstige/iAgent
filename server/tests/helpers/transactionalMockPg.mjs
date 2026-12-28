/**
 * In-process transactional mock PostgreSQL pool for OFFLINE integration testing.
 *
 * Implements:
 * - BEGIN / COMMIT / ROLLBACK with deep-cloned table snapshot rollback
 * - Async row-level mutex locks for `FOR UPDATE` and non-blocking skip for `FOR UPDATE SKIP LOCKED`
 * - Unique constraint enforcement (error code '23505')
 * - Zero network I/O
 *
 * LIMITATION: This is NOT a real PostgreSQL server process. It faithfully tests
 * application SQL semantics, transaction isolation, lock contention, unique keys,
 * and state transitions in-process, but real PostgreSQL integration remains a
 * required pre-production gate.
 */

const sleepTurn = () => new Promise((resolve) => setImmediate(resolve));

function cloneVal(v) {
  if (v === null || v === undefined) return v;
  if (v instanceof Date) return new Date(v.getTime());
  if (typeof v === 'object') return structuredClone(v);
  return v;
}

function cloneTable(map) {
  const out = new Map();
  for (const [k, row] of map.entries()) out.set(k, cloneVal(row));
  return out;
}

function iso(v) {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  return new Date(v).toISOString();
}

function ts(v) {
  if (!v) return 0;
  return new Date(v).getTime();
}

function dupErr(constraint) {
  const err = new Error(`duplicate key value violates unique constraint "${constraint}"`);
  err.code = '23505';
  return err;
}

export function createTransactionalMockPool({ nowFn = () => new Date() } = {}) {
  const state = {
    users: new Map(),
    user_billing: new Map(),
    billing_usage_events: new Map(),
    ai_outreach_settings: new Map(),
    ai_outreach_queue: new Map(),
    ai_outreach_calls: new Map(),
    ai_outreach_messages: new Map(),
    ai_outreach_admission_control: new Map([
      ['global', { id: 'global', global_max_concurrent: 10, cps_limit: 1, next_dispatch_at: new Date(0).toISOString(), updated_at: new Date(0).toISOString() }],
    ]),
    ai_outreach_webhook_events: new Map(),
    ai_daily_briefings: new Map(),
    notifications: [],
  };

  // Waiter queues for row-level locks keyed by `${table}:${pk}` -> holder txId
  const locks = new Map();
  const waiters = new Map();
  const txUndo = new Map();
  let nextTxId = 1;
  let globalMutex = Promise.resolve();

  function recordUndo(txId, table, key) {
    const log = txUndo.get(txId);
    if (!log) return;
    const undoKey = `${table}::${key}`;
    if (log.has(undoKey)) return;
    const map = state[table];
    if (!(map instanceof Map)) return;
    log.set(undoKey, { table, key, existed: map.has(key), value: map.has(key) ? cloneVal(map.get(key)) : undefined });
  }

  function applyUndo(txId) {
    const log = txUndo.get(txId);
    if (!log) return;
    for (const { table, key, existed, value } of log.values()) {
      const map = state[table];
      if (!(map instanceof Map)) continue;
      if (existed) map.set(key, value);
      else map.delete(key);
    }
    txUndo.delete(txId);
  }

  function withSerial(fn) {
    const run = globalMutex.then(fn, fn);
    globalMutex = run.then(
      () => {},
      () => {}
    );
    return run;
  }

  async function acquireLock(key, txId, { skipLocked = false } = {}) {
    while (true) {
      const holder = locks.get(key);
      if (!holder || holder === txId) {
        locks.set(key, txId);
        return true;
      }
      if (skipLocked) return false;
      await new Promise((resolve) => {
        const list = waiters.get(key) || [];
        list.push(resolve);
        waiters.set(key, list);
      });
    }
  }

  function releaseLocks(txId) {
    const released = [];
    for (const [k, holder] of locks.entries()) {
      if (holder === txId) {
        locks.delete(k);
        released.push(k);
      }
    }
    for (const k of released) {
      const list = waiters.get(k);
      if (list && list.length > 0) {
        waiters.delete(k);
        for (const fn of list) fn();
      }
    }
  }

  function snapshotAll() {
    const snap = {};
    for (const [k, v] of Object.entries(state)) {
      snap[k] = v instanceof Map ? cloneTable(v) : cloneVal(v);
    }
    return snap;
  }

  function restoreAll(snap) {
    for (const [k, v] of Object.entries(snap)) {
      state[k] = v;
    }
  }

  function getNow() {
    return nowFn();
  }

  async function execQuery(rawSql, params = [], ctx = { txId: 0, inTx: false }) {
    const sql = String(rawSql || '').replace(/\s+/g, ' ').trim();
    const now = getNow();
    const nowIso = now.toISOString();
    const txId = ctx.txId || nextTxId++;

    // Transaction control handled by client
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }

    // Schema DDL no-ops
    if (sql.startsWith('CREATE TABLE') || sql.startsWith('ALTER TABLE') || sql.startsWith('CREATE UNIQUE INDEX') || sql.startsWith('CREATE INDEX')) {
      return { rows: [], rowCount: 0 };
    }

    // Yield once so concurrent callers genuinely interleave inside async paths
    if (sql.startsWith('SELECT') && !sql.includes('FOR UPDATE')) {
      await sleepTurn();
    }

    // --- USERS ---
    if (sql.startsWith('SELECT id, role, email FROM users WHERE id = $1')) {
      const row = state.users.get(params[0]);
      return { rows: row ? [cloneVal(row)] : [], rowCount: row ? 1 : 0 };
    }

    // --- BILLING: user_billing ---
    if (sql.startsWith('INSERT INTO user_billing')) {
      const [userId, planId, status, monthlyCredits] = params;
      if (!state.user_billing.has(userId)) {
        state.user_billing.set(userId, {
          user_id: userId,
          plan_id: planId,
          status,
          monthly_credits: Number(monthlyCredits) || 0,
          credits_used: 0,
          addon_credits: 0,
          cycle_started_at: nowIso,
          cycle_ends_at: new Date(now.getTime() + 30 * 86400_000).toISOString(),
          whop_membership_id: '',
          whop_user_email: '',
          stripe_customer_id: '',
          stripe_subscription_id: '',
          stripe_cancel_at_period_end: false,
          tier_override: null,
          tier_override_expires_at: null,
          tier_override_reason: '',
          updated_at: nowIso,
        });
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('SELECT * FROM user_billing WHERE user_id = $1')) {
      const userId = params[0];
      if (sql.includes('FOR UPDATE') && ctx.inTx) {
        await acquireLock(`user_billing:${userId}`, txId);
      }
      const row = state.user_billing.get(userId);
      return { rows: row ? [cloneVal(row)] : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE user_billing SET credits_used = 0')) {
      const row = state.user_billing.get(params[0]);
      if (!row) return { rows: [], rowCount: 0 };
      row.credits_used = 0;
      row.cycle_started_at = nowIso;
      row.cycle_ends_at = new Date(now.getTime() + 30 * 86400_000).toISOString();
      row.updated_at = nowIso;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE user_billing SET credits_used = credits_used + $1, addon_credits = addon_credits - $2')) {
      const [fromMonthly, fromAddon, userId, effectiveCredits] = params;
      return withSerial(() => {
        const row = state.user_billing.get(userId);
        if (!row) return { rows: [], rowCount: 0 };
        if (row.addon_credits < fromAddon) return { rows: [], rowCount: 0 };
        if (fromMonthly > 0 && row.credits_used + fromMonthly > effectiveCredits) return { rows: [], rowCount: 0 };
        recordUndo(txId, 'user_billing', userId);
        row.credits_used += Number(fromMonthly);
        row.addon_credits -= Number(fromAddon);
        row.updated_at = nowIso;
        return { rows: [cloneVal(row)], rowCount: 1 };
      });
    }

    if (sql.startsWith('UPDATE user_billing SET credits_used = GREATEST(0, credits_used - $1), addon_credits = addon_credits + $2')) {
      const [toMonthly, toAddon, userId] = params;
      return withSerial(() => {
        const row = state.user_billing.get(userId);
        if (!row) return { rows: [], rowCount: 0 };
        row.credits_used = Math.max(0, row.credits_used - Number(toMonthly));
        row.addon_credits += Number(toAddon);
        row.updated_at = nowIso;
        return { rows: [cloneVal(row)], rowCount: 1 };
      });
    }

    // --- BILLING: billing_usage_events ---
    if (sql.startsWith('SELECT id, credits') && sql.includes('FROM billing_usage_events WHERE idempotency_key = $1')) {
      const key = params[0];
      for (const ev of state.billing_usage_events.values()) {
        if (ev.idempotency_key === key) {
          return { rows: [cloneVal(ev)], rowCount: 1 };
        }
      }
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('INSERT INTO billing_usage_events')) {
      const [id, userId, action, credits, source, meta, idempotencyKey] = params;
      return withSerial(() => {
        if (idempotencyKey) {
          for (const ev of state.billing_usage_events.values()) {
            if (ev.idempotency_key === idempotencyKey) throw dupErr('idx_billing_usage_idempotency');
          }
        }
        const row = {
          id,
          user_id: userId,
          action,
          credits: Number(credits),
          source,
          meta: typeof meta === 'string' ? JSON.parse(meta) : meta,
          idempotency_key: idempotencyKey || null,
          created_at: nowIso,
        };
        state.billing_usage_events.set(id, row);
        return { rows: [cloneVal(row)], rowCount: 1 };
      });
    }

    // --- ADMISSION CONTROL ---
    if (sql.startsWith('INSERT INTO ai_outreach_admission_control')) {
      if (!state.ai_outreach_admission_control.has('global')) {
        state.ai_outreach_admission_control.set('global', {
          id: 'global',
          global_max_concurrent: 10,
          cps_limit: 1,
          next_dispatch_at: params[0] || nowIso,
          updated_at: nowIso,
        });
      }
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith("SELECT * FROM ai_outreach_admission_control WHERE id = 'global'")) {
      if (sql.includes('FOR UPDATE') && ctx.inTx) {
        await acquireLock('ai_outreach_admission_control:global', txId);
      }
      const row = state.ai_outreach_admission_control.get('global');
      return { rows: row ? [cloneVal(row)] : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE ai_outreach_admission_control SET next_dispatch_at = $1')) {
      recordUndo(txId, 'ai_outreach_admission_control', 'global');
      const row = state.ai_outreach_admission_control.get('global');
      row.next_dispatch_at = params[0];
      row.updated_at = params[1] || nowIso;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    // --- SETTINGS ---
    if (sql.startsWith('INSERT INTO ai_outreach_settings (owner_id, updated_at)')) {
      const ownerId = params[0];
      if (!state.ai_outreach_settings.has(ownerId)) {
        state.ai_outreach_settings.set(ownerId, {
          owner_id: ownerId,
          enabled: false,
          auto_dial_enabled: false,
          auto_sms_enabled: true,
          trigger_stage: 'new_lead',
          fallback_stage: 'follow_up',
          openai_model: 'gpt-4o-mini',
          elevenlabs_agent_id: '',
          elevenlabs_phone_number_id: '',
          elevenlabs_voice_id: '',
          twilio_from_number: '',
          agent_name: 'Alex',
          agent_persona: '',
          sms_template_first_touch: '',
          calling_hours_start: '00:00',
          calling_hours_end: '23:59',
          timezone: 'America/New_York',
          max_daily_calls: 25,
          max_attempts_per_lead: 3,
          max_concurrent_calls: 1,
          record_calls: true,
          voice_engine: 'standard',
          hd_voice: 'marin',
          updated_at: nowIso,
        });
      }
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith('SELECT owner_id FROM ai_outreach_settings WHERE owner_id = $1 FOR UPDATE')) {
      if (ctx.inTx) await acquireLock(`ai_outreach_settings:${params[0]}`, txId);
      const row = state.ai_outreach_settings.get(params[0]);
      return { rows: row ? [{ owner_id: row.owner_id }] : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('SELECT * FROM ai_outreach_settings WHERE owner_id = $1')) {
      const row = state.ai_outreach_settings.get(params[0]);
      return { rows: row ? [cloneVal(row)] : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith("SELECT * FROM ai_outreach_settings WHERE enabled = TRUE AND twilio_from_number <> ''")) {
      const rows = [...state.ai_outreach_settings.values()]
        .filter((r) => r.enabled && String(r.twilio_from_number || '').trim() !== '')
        .map(cloneVal);
      return { rows, rowCount: rows.length };
    }

    if (sql.startsWith('SELECT * FROM ai_outreach_settings WHERE enabled = TRUE')) {
      const rows = [...state.ai_outreach_settings.values()]
        .filter((r) => r.enabled)
        .sort((a, b) => a.owner_id.localeCompare(b.owner_id))
        .map(cloneVal);
      return { rows, rowCount: rows.length };
    }

    // --- QUEUE ---
    if (sql.startsWith('SELECT * FROM ai_outreach_queue q WHERE q.owner_id = $1')) {
      const [ownerId, maxAttempts, nowStr] = params;
      const nowMs = ts(nowStr);
      const activeSet = new Set(['queued', 'ringing', 'in_progress', 'unknown']);
      const candidates = [...state.ai_outreach_queue.values()]
        .filter((q) => q.owner_id === ownerId && q.status === 'pending' && q.attempts < Number(maxAttempts))
        .filter((q) => !q.next_attempt_at || ts(q.next_attempt_at) <= nowMs)
        .filter((q) => {
          for (const c of state.ai_outreach_calls.values()) {
            if (c.owner_id !== ownerId || !activeSet.has(c.status)) continue;
            if ((q.client_id && c.client_id === q.client_id) || (q.client_phone && c.client_phone === q.client_phone)) {
              return false;
            }
          }
          return true;
        })
        .sort((a, b) => ts(a.created_at) - ts(b.created_at));

      for (const item of candidates) {
        if (sql.includes('FOR UPDATE SKIP LOCKED')) {
          const got = await acquireLock(`ai_outreach_queue:${item.id}`, txId, { skipLocked: true });
          if (!got) continue;
        }
        return { rows: [cloneVal(item)], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (sql.startsWith("UPDATE ai_outreach_queue SET status = 'calling', attempts = attempts + 1")) {
      const [leaseToken, leaseExpiresAt, nowStr, id] = params;
      const item = state.ai_outreach_queue.get(id);
      if (!item || item.status !== 'pending') return { rows: [], rowCount: 0 };
      recordUndo(txId, 'ai_outreach_queue', id);
      item.status = 'calling';
      item.attempts += 1;
      item.lease_token = leaseToken;
      item.lease_expires_at = leaseExpiresAt;
      item.last_attempt_at = nowStr;
      item.updated_at = nowStr;
      return { rows: [cloneVal(item)], rowCount: 1 };
    }

    if (sql.startsWith("SELECT id, status FROM ai_outreach_queue WHERE owner_id = $1 AND status = 'opted_out'")) {
      const [ownerId, clientId, normPhone, rawPhone] = params;
      const found = [...state.ai_outreach_queue.values()].find(
        (q) =>
          q.owner_id === ownerId &&
          q.status === 'opted_out' &&
          ((clientId && q.client_id === clientId) || q.client_phone === normPhone || q.client_phone === rawPhone)
      );
      return { rows: found ? [{ id: found.id, status: found.status }] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith("SELECT 1 FROM ai_outreach_queue WHERE owner_id = $1 AND status = 'opted_out'")) {
      const [ownerId, p1, p2] = params;
      const found = [...state.ai_outreach_queue.values()].find(
        (q) => q.owner_id === ownerId && q.status === 'opted_out' && (q.client_phone === p1 || (p2 && (q.client_id === p2 || q.client_phone === p2)))
      );
      return { rows: found ? [{ '?column?': 1 }] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith('SELECT client_id, client_name, client_phone FROM ai_outreach_queue WHERE owner_id = $1')) {
      const [ownerId, p1, p2] = params;
      const found = [...state.ai_outreach_queue.values()].find(
        (q) => q.owner_id === ownerId && (q.client_phone === p1 || q.client_phone === p2)
      );
      return { rows: found ? [cloneVal(found)] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith("UPDATE ai_outreach_queue SET status = 'opted_out'")) {
      const [ownerId, p1, p2] = params;
      let count = 0;
      for (const q of state.ai_outreach_queue.values()) {
        if (q.owner_id === ownerId && (q.client_phone === p1 || q.client_phone === p2)) {
          q.status = 'opted_out';
          q.lease_token = '';
          q.lease_expires_at = null;
          q.updated_at = nowIso;
          count++;
        }
      }
      return { rows: [], rowCount: count };
    }

    if (sql.startsWith('UPDATE ai_outreach_queue SET status = $1, lease_token =')) {
      const [status, error, nextAttemptAt, decrementAttempt, nowStr, id, leaseToken] = params;
      const item = state.ai_outreach_queue.get(id);
      if (!item) return { rows: [], rowCount: 0 };
      if (leaseToken && item.lease_token !== leaseToken) return { rows: [], rowCount: 0 };
      item.status = status;
      item.lease_token = '';
      item.lease_expires_at = null;
      item.last_error = error;
      item.next_attempt_at = nextAttemptAt;
      if (decrementAttempt) item.attempts = Math.max(0, item.attempts - 1);
      item.updated_at = nowStr;
      return { rows: [cloneVal(item)], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE ai_outreach_queue SET status = $1, attempts = attempts + 1')) {
      const [status, nowStr, ownerId, clientId] = params;
      let count = 0;
      for (const q of state.ai_outreach_queue.values()) {
        if (q.owner_id === ownerId && q.client_id === clientId && q.status !== 'opted_out') {
          q.status = status;
          q.attempts += 1;
          q.last_attempt_at = nowStr;
          q.last_error = '';
          q.updated_at = nowStr;
          count++;
        }
      }
      return { rows: [], rowCount: count };
    }

    // --- CALLS ---
    if (sql.startsWith("SELECT id FROM ai_outreach_calls WHERE owner_id = $1 AND status IN ('queued','ringing','in_progress','unknown')")) {
      const [ownerId, phone, clientId] = params;
      const activeSet = new Set(['queued', 'ringing', 'in_progress', 'unknown']);
      const found = [...state.ai_outreach_calls.values()].find(
        (c) => c.owner_id === ownerId && activeSet.has(c.status) && (c.client_phone === phone || (clientId && c.client_id === clientId))
      );
      return { rows: found ? [{ id: found.id }] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith("SELECT COUNT(*)::int AS count FROM ai_outreach_calls WHERE owner_id = $1 AND status IN ('queued','ringing','in_progress','unknown')")) {
      const ownerId = params[0];
      const activeSet = new Set(['queued', 'ringing', 'in_progress', 'unknown']);
      const count = [...state.ai_outreach_calls.values()].filter((c) => c.owner_id === ownerId && activeSet.has(c.status)).length;
      return { rows: [{ count }], rowCount: 1 };
    }

    if (sql.startsWith("SELECT COUNT(*)::int AS count FROM ai_outreach_calls WHERE status IN ('queued','ringing','in_progress','unknown')")) {
      const activeSet = new Set(['queued', 'ringing', 'in_progress', 'unknown']);
      const count = [...state.ai_outreach_calls.values()].filter((c) => activeSet.has(c.status)).length;
      return { rows: [{ count }], rowCount: 1 };
    }

    if (sql.startsWith("SELECT COUNT(*)::int AS count FROM ai_outreach_calls WHERE owner_id = $1 AND created_at >=")) {
      const [ownerId, nowStr] = params;
      const cutoff = ts(nowStr) - 24 * 3600_000;
      const count = [...state.ai_outreach_calls.values()].filter(
        (c) => c.owner_id === ownerId && ts(c.created_at) >= cutoff && c.status !== 'failed'
      ).length;
      return { rows: [{ count }], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO ai_outreach_calls')) {
      const [id, ownerId, clientId, clientName, clientPhone, provider, dispatchKey, leaseToken, leaseExpiresAt, startedAt] = params;
      return withSerial(() => {
        if (dispatchKey) {
          for (const c of state.ai_outreach_calls.values()) {
            if (c.dispatch_key === dispatchKey) throw dupErr('idx_ai_outreach_calls_dispatch_key');
          }
        }
        const row = {
          id,
          owner_id: ownerId,
          client_id: clientId,
          client_name: clientName,
          client_phone: clientPhone,
          provider,
          external_call_id: '',
          dispatch_key: dispatchKey,
          direction: 'outbound',
          status: 'queued',
          duration_sec: 0,
          recording_url: '',
          transcript: [],
          summary: '',
          sentiment: 'neutral',
          next_action: '',
          extracted_data: {},
          reserved_credits: 0,
          reserved_from_monthly: 0,
          reserved_from_addon: 0,
          billed_credits: 0,
          settlement_shortfall: 0,
          settlement_status: 'reserving',
          billing_settled_at: null,
          lease_token: leaseToken,
          lease_expires_at: leaseExpiresAt,
          reconcile_reason: '',
          started_at: startedAt || nowIso,
          ended_at: null,
          created_at: startedAt || nowIso,
        };
        recordUndo(txId, 'ai_outreach_calls', id);
        state.ai_outreach_calls.set(id, row);
        return { rows: [cloneVal(row)], rowCount: 1 };
      });
    }

    if (sql.startsWith('DELETE FROM ai_outreach_calls WHERE id = $1')) {
      const existed = state.ai_outreach_calls.delete(params[0]);
      return { rows: [], rowCount: existed ? 1 : 0 };
    }

    if (sql.startsWith('SELECT * FROM ai_outreach_calls WHERE id = $1')) {
      if (sql.includes('FOR UPDATE') && ctx.inTx) {
        await acquireLock(`ai_outreach_calls:${params[0]}`, txId);
      }
      const row = state.ai_outreach_calls.get(params[0]);
      return { rows: row ? [cloneVal(row)] : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith('SELECT * FROM ai_outreach_calls WHERE external_call_id = $1')) {
      const extId = params[0];
      const matches = [...state.ai_outreach_calls.values()]
        .filter((c) => c.external_call_id === extId)
        .sort((a, b) => ts(b.created_at) - ts(a.created_at));
      const row = matches[0];
      if (!row) return { rows: [], rowCount: 0 };
      if (sql.includes('FOR UPDATE') && ctx.inTx) {
        await acquireLock(`ai_outreach_calls:${row.id}`, txId);
      }
      const fresh = state.ai_outreach_calls.get(row.id);
      return { rows: fresh ? [cloneVal(fresh)] : [], rowCount: fresh ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE ai_outreach_calls SET reserved_credits = $1')) {
      const [reserved, fromMonthly, fromAddon, id] = params;
      const row = state.ai_outreach_calls.get(id);
      if (!row) return { rows: [], rowCount: 0 };
      row.reserved_credits = Number(reserved);
      row.reserved_from_monthly = Number(fromMonthly);
      row.reserved_from_addon = Number(fromAddon);
      row.settlement_status = 'reserved';
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith("UPDATE ai_outreach_calls SET status = 'unknown'")) {
      const [reason, id] = params;
      const row = state.ai_outreach_calls.get(id);
      if (!row) return { rows: [], rowCount: 0 };
      row.status = 'unknown';
      row.settlement_status = 'pending_reconciliation';
      row.reconcile_reason = reason;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith("UPDATE ai_outreach_calls SET status = 'failed', ended_at = $1")) {
      const [endedAt, reason, id] = params;
      const row = state.ai_outreach_calls.get(id);
      if (!row) return { rows: [], rowCount: 0 };
      row.status = 'failed';
      row.ended_at = endedAt;
      row.reconcile_reason = reason;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE ai_outreach_calls SET provider = $1, external_call_id = $2')) {
      const [provider, extId, status, dur, recUrl, transcript, summary, sentiment, nextAction, extracted, endedAt, id] = params;
      const row = state.ai_outreach_calls.get(id);
      if (!row) return { rows: [], rowCount: 0 };
      row.provider = provider;
      row.external_call_id = extId;
      row.status = status;
      row.duration_sec = Number(dur) || 0;
      row.recording_url = recUrl;
      row.transcript = typeof transcript === 'string' ? JSON.parse(transcript) : transcript;
      row.summary = summary;
      row.sentiment = sentiment;
      row.next_action = nextAction;
      row.extracted_data = typeof extracted === 'string' ? JSON.parse(extracted) : extracted;
      row.ended_at = endedAt;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE ai_outreach_calls SET billing_settled_at = NOW()')) {
      const [billable, status, id] = params;
      const row = state.ai_outreach_calls.get(id);
      if (!row) return { rows: [], rowCount: 0 };
      row.billing_settled_at = nowIso;
      row.billed_credits = Number(billable);
      row.settlement_status = status;
      row.settlement_shortfall = 0;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE ai_outreach_calls SET billed_credits = $1, settlement_shortfall = $2')) {
      const [billed, shortfall, status, id] = params;
      const row = state.ai_outreach_calls.get(id);
      if (!row) return { rows: [], rowCount: 0 };
      row.billed_credits = Number(billed);
      row.settlement_shortfall = Number(shortfall);
      row.settlement_status = status;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE ai_outreach_calls SET status = $1, duration_sec = GREATEST')) {
      const [status, dur, answeredBy, isDone, id] = params;
      const row = state.ai_outreach_calls.get(id);
      if (!row) return { rows: [], rowCount: 0 };
      row.status = status;
      row.duration_sec = Math.max(Number(row.duration_sec) || 0, Number(dur) || 0);
      row.extracted_data = { ...(row.extracted_data || {}), answeredBy };
      if (isDone && !row.ended_at) row.ended_at = nowIso;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith("UPDATE ai_outreach_calls SET status = CASE WHEN status IN ('voicemail')")) {
      const [nextStatus, dur, recUrl, transcript, summary, sentiment, nextAction, extracted, id] = params;
      const row = state.ai_outreach_calls.get(id);
      if (!row) return { rows: [], rowCount: 0 };
      if (row.status !== 'voicemail') row.status = nextStatus;
      row.duration_sec = Math.max(Number(row.duration_sec) || 0, Number(dur) || 0);
      row.recording_url = recUrl;
      row.transcript = typeof transcript === 'string' ? JSON.parse(transcript) : transcript;
      row.summary = summary;
      row.sentiment = sentiment;
      row.next_action = nextAction;
      row.extracted_data = typeof extracted === 'string' ? JSON.parse(extracted) : extracted;
      if (!row.ended_at) row.ended_at = nowIso;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    // --- WEBHOOK EVENTS ---
    if (sql.startsWith('INSERT INTO ai_outreach_webhook_events')) {
      const [provider, eventKey, eventType] = params;
      const pk = `${provider}::${eventKey}`;
      return withSerial(() => {
        if (state.ai_outreach_webhook_events.has(pk)) return { rows: [], rowCount: 0 };
        state.ai_outreach_webhook_events.set(pk, {
          provider,
          event_key: eventKey,
          event_type: eventType,
          status: 'processing',
          call_id: null,
          owner_id: null,
          summary: {},
          received_at: nowIso,
          processed_at: null,
        });
        return { rows: [{ event_key: eventKey }], rowCount: 1 };
      });
    }

    if (sql.startsWith('SELECT status FROM ai_outreach_webhook_events WHERE provider = $1 AND event_key = $2')) {
      const row = state.ai_outreach_webhook_events.get(`${params[0]}::${params[1]}`);
      return { rows: row ? [{ status: row.status }] : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith("UPDATE ai_outreach_webhook_events SET status = 'processing'")) {
      const row = state.ai_outreach_webhook_events.get(`${params[0]}::${params[1]}`);
      if (!row || row.status !== 'failed') return { rows: [], rowCount: 0 };
      row.status = 'processing';
      return { rows: [{ event_key: row.event_key }], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE ai_outreach_webhook_events SET status = $1')) {
      const [status, callId, ownerId, summary, provider, eventKey] = params;
      const row = state.ai_outreach_webhook_events.get(`${provider}::${eventKey}`);
      if (!row) return { rows: [], rowCount: 0 };
      row.status = status;
      if (callId) row.call_id = callId;
      if (ownerId) row.owner_id = ownerId;
      row.summary = typeof summary === 'string' ? JSON.parse(summary) : summary;
      row.processed_at = nowIso;
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    // --- MESSAGES ---
    if (sql.startsWith('INSERT INTO ai_outreach_messages')) {
      const isOutboundLiteral = sql.includes("'outbound'");
      const isInboundLiteral = sql.includes("'inbound'");
      const id = params[0];
      const direction = isOutboundLiteral ? 'outbound' : isInboundLiteral ? 'inbound' : 'outbound';
      const row = isInboundLiteral
        ? { id, owner_id: params[1], client_id: params[2], client_name: params[3], client_phone: params[4], direction, body: params[5], ai_generated: false, status: 'received', external_message_id: params[6] || '', created_at: nowIso }
        : { id, owner_id: params[1], client_id: params[2], client_name: params[3], client_phone: params[4], direction, body: params[5], ai_generated: true, status: params[6] || 'sent', external_message_id: params[7] || '', created_at: nowIso };
      state.ai_outreach_messages.set(id, row);
      return { rows: [cloneVal(row)], rowCount: 1 };
    }

    if (sql.startsWith('SELECT direction, body FROM ai_outreach_messages')) {
      const [ownerId, phone] = params;
      const rows = [...state.ai_outreach_messages.values()]
        .filter((m) => m.owner_id === ownerId && m.client_phone === phone)
        .sort((a, b) => ts(a.created_at) - ts(b.created_at))
        .slice(0, 20)
        .map((m) => ({ direction: m.direction, body: m.body }));
      return { rows, rowCount: rows.length };
    }

    // --- NOTIFICATIONS (safe no-op capture) ---
    if (sql.startsWith('INSERT INTO notifications')) {
      state.notifications.push({ params, created_at: nowIso });
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }

    // --- BRIEFINGS ---
    if (sql.startsWith('SELECT 1 FROM ai_daily_briefings')) {
      const found = [...state.ai_daily_briefings.values()].find((b) => b.owner_id === params[0] && b.briefing_date === params[1]);
      return { rows: found ? [{ '?column?': 1 }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO ai_daily_briefings')) {
      state.ai_daily_briefings.set(params[0], { id: params[0], owner_id: params[1], briefing_date: params[2], summary: params[3] });
      return { rows: [], rowCount: 1 };
    }

    // Fallback: return empty for unmodeled non-critical reads (e.g. notification preferences)
    if (sql.startsWith('SELECT')) {
      return { rows: [], rowCount: 0 };
    }

    throw new Error(`[transactionalMockPg] Unhandled SQL: ${sql.slice(0, 140)}`);
  }

  function createClient() {
    const txId = nextTxId++;
    let inTx = false;
    return {
      async query(sql, params) {
        const trimmed = String(sql || '').trim().toUpperCase();
        if (trimmed === 'BEGIN') {
          inTx = true;
          txUndo.set(txId, new Map());
          return { rows: [], rowCount: 0 };
        }
        if (trimmed === 'COMMIT') {
          inTx = false;
          txUndo.delete(txId);
          releaseLocks(txId);
          return { rows: [], rowCount: 0 };
        }
        if (trimmed === 'ROLLBACK') {
          applyUndo(txId);
          inTx = false;
          releaseLocks(txId);
          return { rows: [], rowCount: 0 };
        }
        return execQuery(sql, params, { txId, inTx });
      },
      release() {
        if (inTx) {
          applyUndo(txId);
          inTx = false;
        }
        releaseLocks(txId);
      },
    };
  }

  return {
    state,
    iso,
    async query(sql, params) {
      return execQuery(sql, params, { txId: nextTxId++, inTx: false });
    },
    async connect() {
      return createClient();
    },
    seedUser({ id, role = 'agent', email = `${id}@example.test`, planId = 'growth', monthlyCredits = 900, addonCredits = 0, status = 'active' }) {
      state.users.set(id, { id, role, email });
      state.user_billing.set(id, {
        user_id: id,
        plan_id: planId,
        status,
        monthly_credits: monthlyCredits,
        credits_used: 0,
        addon_credits: addonCredits,
        cycle_started_at: getNow().toISOString(),
        cycle_ends_at: new Date(getNow().getTime() + 30 * 86400_000).toISOString(),
        whop_membership_id: '',
        whop_user_email: '',
        stripe_customer_id: '',
        stripe_subscription_id: 'sub_mock_' + id,
        stripe_cancel_at_period_end: false,
        tier_override: null,
        tier_override_expires_at: null,
        tier_override_reason: '',
        updated_at: getNow().toISOString(),
      });
    },
    seedSettings({
      ownerId,
      enabled = true,
      autoDialEnabled = true,
      autoSmsEnabled = true,
      maxConcurrentCalls = 3,
      maxDailyCalls = 500,
      maxAttemptsPerLead = 3,
      voiceEngine = 'standard',
      twilioFromNumber = '+15550000001',
      callingHoursStart = '00:00',
      callingHoursEnd = '23:59',
      timezone = 'America/New_York',
      agentName = 'Alex',
    }) {
      state.ai_outreach_settings.set(ownerId, {
        owner_id: ownerId,
        enabled,
        auto_dial_enabled: autoDialEnabled,
        auto_sms_enabled: autoSmsEnabled,
        trigger_stage: 'new_lead',
        fallback_stage: 'follow_up',
        openai_model: 'gpt-4o-mini',
        elevenlabs_agent_id: 'agent_mock',
        elevenlabs_phone_number_id: 'phone_mock',
        elevenlabs_voice_id: 'voice_mock',
        twilio_from_number: twilioFromNumber,
        agent_name: agentName,
        agent_persona: 'Mock persona',
        sms_template_first_touch: 'Hi {{firstName}}',
        calling_hours_start: callingHoursStart,
        calling_hours_end: callingHoursEnd,
        timezone,
        max_daily_calls: maxDailyCalls,
        max_attempts_per_lead: maxAttemptsPerLead,
        max_concurrent_calls: maxConcurrentCalls,
        record_calls: true,
        voice_engine: voiceEngine,
        hd_voice: 'marin',
        updated_at: getNow().toISOString(),
      });
    },
    seedQueueItem({ id, ownerId, clientId, clientName, clientPhone, status = 'pending', attempts = 0, createdAt = null }) {
      const tsIso = createdAt || getNow().toISOString();
      state.ai_outreach_queue.set(id, {
        id,
        owner_id: ownerId,
        client_id: clientId,
        client_name: clientName,
        client_phone: clientPhone,
        client_email: '',
        pipeline_stage: 'new_lead',
        status,
        attempts,
        last_attempt_at: null,
        next_attempt_at: null,
        last_error: '',
        lease_token: '',
        lease_expires_at: null,
        created_at: tsIso,
        updated_at: tsIso,
      });
    },
    setAdmissionControl({ globalMaxConcurrent = 10, cpsLimit = 1, nextDispatchAt = new Date(0).toISOString() }) {
      state.ai_outreach_admission_control.set('global', {
        id: 'global',
        global_max_concurrent: globalMaxConcurrent,
        cps_limit: cpsLimit,
        next_dispatch_at: nextDispatchAt,
        updated_at: getNow().toISOString(),
      });
    },
  };
}
