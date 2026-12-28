/**
 * Offline integration tests against the ACTUAL iAgent outreach & billing implementation.
 *
 * Uses an in-process transactional mock PG pool (FOR UPDATE, SKIP LOCKED, UNIQUE constraints)
 * and dependency-injected offline provider mocks. globalThis.fetch is poisoned to throw so
 * zero live customer calls or provider network calls can ever occur.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  admitAndStartOutboundCall,
  calculateBillableCallCredits,
  calculateExtraCallCredits,
  canTransitionCallStatus,
  claimNextQueueLead,
  isAmbiguousProviderError,
  normalizePhone,
  processElevenLabsWebhook,
  processTwilioSmsWebhook,
  processTwilioStatusWebhook,
  runSchedulerTick,
  settleCallCredits,
  verifySharedWebhookSecret,
  verifyTwilioSignature,
} from '../aiOutreach.mjs';
import { consumeCredits, refundCredits } from '../billing.mjs';
import { createTransactionalMockPool } from './helpers/transactionalMockPg.mjs';

// Hard guarantee: no test in this file may perform network I/O.
const originalFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = async (url) => {
    throw new Error(`NETWORK CALL FORBIDDEN in offline integration test: ${String(url)}`);
  };
});
test.after(() => {
  globalThis.fetch = originalFetch;
});

function makeMockProviders({
  onStandardCall = null,
  onHdCall = null,
  onSms = null,
  onSummarize = null,
} = {}) {
  let seq = 0;
  const calls = [];
  const smsSent = [];
  return {
    calls,
    smsSent,
    deps: {
      skipBriefings: true,
      baseUrl: 'https://offline.test',
      placeElevenLabsOutboundCall: async (input) => {
        seq += 1;
        calls.push({ engine: 'standard', ...input });
        if (onStandardCall) return onStandardCall(input, seq);
        return {
          provider: 'elevenlabs',
          externalCallId: `EL_${seq}`,
          status: 'ringing',
          durationSec: 0,
          recordingUrl: '',
          transcript: [],
        };
      },
      placeOpenAIRealtimeOutboundCall: async (input) => {
        seq += 1;
        calls.push({ engine: 'hd', ...input });
        if (onHdCall) return onHdCall(input, seq);
        return {
          provider: 'iagent_voice_hd',
          externalCallId: `CA_${seq}`,
          status: 'ringing',
          durationSec: 0,
          recordingUrl: '',
          transcript: [],
        };
      },
      sendTwilioSms: async (input) => {
        smsSent.push(input);
        if (onSms) return onSms(input);
        return { status: 'queued', externalMessageId: `SM_${smsSent.length}`, simulated: true };
      },
      generateSmsDraft: async ({ clientName }) => `Hi ${clientName}, thanks for replying!`,
      summarizeTranscript: async ({ clientName, transcript }) => {
        if (onSummarize) return onSummarize({ clientName, transcript });
        return {
          summary: `Mock summary for ${clientName}`,
          sentiment: 'positive',
          nextAction: 'Follow up',
          extractedData: { mock: true },
        };
      },
    },
  };
}

function signTwilio(url, params, authToken) {
  const keys = Object.keys(params).sort();
  let data = url;
  for (const k of keys) data += k + String(params[k]);
  return crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

// ---------------------------------------------------------------------------
// 1. Queue claim race prevention (3 / 5 / 10 concurrent workers)
// ---------------------------------------------------------------------------
for (const workers of [3, 5, 10]) {
  test(`queue claim race: ${workers} concurrent workers on 1 pending lead claim exactly once`, async () => {
    const pool = createTransactionalMockPool();
    pool.seedUser({ id: 't1', planId: 'pro', monthlyCredits: 2000 });
    pool.seedSettings({ ownerId: 't1', maxConcurrentCalls: workers });
    pool.seedQueueItem({
      id: 'q_single',
      ownerId: 't1',
      clientId: 'c1',
      clientName: 'Single Lead',
      clientPhone: '+15551000001',
    });

    const results = await Promise.all(
      Array.from({ length: workers }, () =>
        claimNextQueueLead(pool, { ownerId: 't1', maxAttempts: 3 })
      )
    );
    const winners = results.filter(Boolean);
    assert.equal(winners.length, 1, `expected exactly 1 winner out of ${workers} workers`);
    assert.equal(winners[0].id, 'q_single');
    assert.equal(winners[0].attempts, 1);
    assert.equal(pool.state.ai_outreach_queue.get('q_single').status, 'calling');
  });
}

test('queue claim race: 10 concurrent workers on 10 distinct leads claim all 10 with zero duplicates', async () => {
  const pool = createTransactionalMockPool();
  pool.seedUser({ id: 't1', planId: 'agency', monthlyCredits: 4500 });
  pool.seedSettings({ ownerId: 't1', maxConcurrentCalls: 10 });
  for (let i = 0; i < 10; i++) {
    pool.seedQueueItem({
      id: `q_${i}`,
      ownerId: 't1',
      clientId: `c_${i}`,
      clientName: `Lead ${i}`,
      clientPhone: `+155510000${String(i).padStart(2, '0')}`,
      createdAt: new Date(Date.UTC(2026, 11, 28, 12, 0, i)).toISOString(),
    });
  }

  const results = await Promise.all(
    Array.from({ length: 10 }, () => claimNextQueueLead(pool, { ownerId: 't1', maxAttempts: 3 }))
  );
  const claimedIds = results.filter(Boolean).map((r) => r.id);
  assert.equal(claimedIds.length, 10);
  assert.equal(new Set(claimedIds).size, 10);
});

// ---------------------------------------------------------------------------
// 2. Concurrent credit spending accuracy (zero overspend, zero negative balance)
// ---------------------------------------------------------------------------
for (const concurrency of [3, 5, 10]) {
  test(`credit race: ${concurrency} concurrent spends of 5 credits against balance 5 allow exactly 1`, async () => {
    const pool = createTransactionalMockPool();
    pool.seedUser({ id: 'u1', planId: 'growth', monthlyCredits: 5, addonCredits: 0 });
    const user = { id: 'u1', role: 'agent', email: 'u1@example.test' };

    const outcomes = await Promise.all(
      Array.from({ length: concurrency }, (_, i) =>
        consumeCredits(pool, user, { action: 'ai_call_outbound', amount: 5, meta: { attempt: i } })
      )
    );
    const allowed = outcomes.filter((o) => o.allowed);
    const denied = outcomes.filter((o) => !o.allowed);
    assert.equal(allowed.length, 1);
    assert.equal(denied.length, concurrency - 1);

    const row = pool.state.user_billing.get('u1');
    assert.equal(row.credits_used, 5);
    assert.equal(row.addon_credits, 0);
    assert.equal(allowed[0].billing.totalRemaining, 0);
  });
}

test('credit idempotency: repeated consumeCredits and refundCredits with same key apply once', async () => {
  const pool = createTransactionalMockPool();
  pool.seedUser({ id: 'u1', planId: 'growth', monthlyCredits: 20, addonCredits: 10 });
  const user = { id: 'u1', role: 'agent', email: 'u1@example.test' };

  const r1 = await consumeCredits(pool, user, { action: 'ai_call_outbound', amount: 15, idempotencyKey: 'k_spend_1' });
  const r2 = await consumeCredits(pool, user, { action: 'ai_call_outbound', amount: 15, idempotencyKey: 'k_spend_1' });
  assert.equal(r1.allowed, true);
  assert.equal(r2.duplicate, true);
  assert.equal(pool.state.user_billing.get('u1').credits_used, 15);
  assert.equal(pool.state.user_billing.get('u1').addon_credits, 10);

  const f1 = await refundCredits(pool, user, { action: 'ai_call_refund', amount: 5, idempotencyKey: 'k_ref_1' });
  const f2 = await refundCredits(pool, user, { action: 'ai_call_refund', amount: 5, idempotencyKey: 'k_ref_1' });
  assert.equal(f1.refunded, 5);
  assert.equal(f2.duplicate, true);
  assert.equal(pool.state.user_billing.get('u1').credits_used, 10);
});

// ---------------------------------------------------------------------------
// 3. Duration settlement (Standard 5/min, HD 10/min, refund, shortfall, dedup)
// ---------------------------------------------------------------------------
test('settlement: exact Standard vs HD billing, non-connected refund, shortfall safety, and concurrent dedup', async () => {
  assert.equal(calculateBillableCallCredits(0, 5, 'failed'), 0);
  assert.equal(calculateBillableCallCredits(0, 10, 'no_answer'), 0);
  assert.equal(calculateBillableCallCredits(47, 5, 'completed'), 5);
  assert.equal(calculateBillableCallCredits(180, 5, 'completed'), 15);
  assert.equal(calculateBillableCallCredits(180, 10, 'completed'), 30);
  assert.equal(calculateExtraCallCredits(180, 10, 10), 20);

  const now = new Date('2026-12-28T15:00:00Z');
  const pool = createTransactionalMockPool({ nowFn: () => now });
  pool.seedUser({ id: 'std', planId: 'growth', monthlyCredits: 100 });
  pool.seedSettings({ ownerId: 'std', voiceEngine: 'standard', maxConcurrentCalls: 3 });
  pool.seedUser({ id: 'hd', planId: 'pro', monthlyCredits: 100 });
  pool.seedSettings({ ownerId: 'hd', voiceEngine: 'hd', maxConcurrentCalls: 3 });
  pool.seedUser({ id: 'low', planId: 'growth', monthlyCredits: 8 });
  pool.seedSettings({ ownerId: 'low', voiceEngine: 'standard', maxConcurrentCalls: 3 });
  pool.setAdmissionControl({ globalMaxConcurrent: 10, cpsLimit: 10 });

  const mock = makeMockProviders();

  // Standard 180s call: reserves 5, settles +10 extra = 15 total
  const sCall = await admitAndStartOutboundCall(pool, {
    user: { id: 'std', role: 'agent' },
    ownerId: 'std',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientPhone: '+15552000001',
    clientName: 'Std Lead',
    deps: mock.deps,
    now,
  });
  assert.equal(sCall.ok, true);
  assert.equal(pool.state.user_billing.get('std').credits_used, 5);

  const settleOutcomes = await Promise.all([
    settleCallCredits(pool, sCall.call.id, { durationSec: 180, finalStatus: 'completed' }),
    settleCallCredits(pool, sCall.call.id, { durationSec: 180, finalStatus: 'completed' }),
    settleCallCredits(pool, sCall.call.id, { durationSec: 180, finalStatus: 'completed' }),
  ]);
  assert.equal(settleOutcomes.filter((s) => s.settled).length, 1);
  assert.equal(settleOutcomes.filter((s) => s.duplicate).length, 2);
  assert.equal(pool.state.user_billing.get('std').credits_used, 15);

  // HD 180s call: reserves 10, settles +20 extra = 30 total
  const hCall = await admitAndStartOutboundCall(pool, {
    user: { id: 'hd', role: 'agent' },
    ownerId: 'hd',
    settings: { voiceEngine: 'hd', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientPhone: '+15552000002',
    clientName: 'HD Lead',
    deps: mock.deps,
    now: new Date(now.getTime() + 1000),
  });
  assert.equal(hCall.ok, true);
  assert.equal(pool.state.user_billing.get('hd').credits_used, 10);
  const hSettle = await settleCallCredits(pool, hCall.call.id, { durationSec: 180, finalStatus: 'completed' });
  assert.equal(hSettle.billedCredits, 30);
  assert.equal(pool.state.user_billing.get('hd').credits_used, 30);

  // Shortfall safety: tenant has 8 credits, reserves 5, call lasts 180s (needs 15 -> 10 extra, only 3 left)
  const lCall = await admitAndStartOutboundCall(pool, {
    user: { id: 'low', role: 'agent' },
    ownerId: 'low',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientPhone: '+15552000003',
    clientName: 'Low Lead',
    deps: mock.deps,
    now: new Date(now.getTime() + 2000),
  });
  assert.equal(lCall.ok, true);
  const lSettle = await settleCallCredits(pool, lCall.call.id, { durationSec: 180, finalStatus: 'completed' });
  assert.equal(lSettle.settlementStatus, 'settled_shortfall');
  assert.equal(lSettle.shortfall, 7);
  assert.equal(lSettle.billedCredits, 8);
  assert.equal(pool.state.user_billing.get('low').credits_used, 8);
  assert.equal(pool.state.user_billing.get('low').addon_credits, 0);
});

// ---------------------------------------------------------------------------
// 4. Provider 429 rejection vs ambiguous timeout reconciliation
// ---------------------------------------------------------------------------
test('provider errors: 429 refunds and requeues; timeout holds unknown state without retry/refund', async () => {
  const now = new Date('2026-12-28T15:00:00Z');
  const pool = createTransactionalMockPool({ nowFn: () => now });
  pool.seedUser({ id: 'u1', planId: 'growth', monthlyCredits: 50 });
  pool.seedSettings({ ownerId: 'u1', maxConcurrentCalls: 3 });
  pool.setAdmissionControl({ globalMaxConcurrent: 10, cpsLimit: 10 });

  assert.equal(isAmbiguousProviderError(Object.assign(new Error('Rate limited'), { status: 429 })), false);
  assert.equal(isAmbiguousProviderError(Object.assign(new Error('Request timeout'), { name: 'AbortError' })), true);
  assert.equal(isAmbiguousProviderError(Object.assign(new Error('Gateway Timeout'), { status: 504 })), true);

  // Case A: explicit 429 rejection
  pool.seedQueueItem({ id: 'q_429', ownerId: 'u1', clientId: 'c1', clientName: 'Lead 429', clientPhone: '+15553000001' });
  const claimA = await claimNextQueueLead(pool, { ownerId: 'u1', maxAttempts: 3, now });
  const mock429 = makeMockProviders({
    onStandardCall: async () => {
      throw Object.assign(new Error('429 Too Many Requests'), { status: 429, retryAfterMs: 30_000 });
    },
  });
  const resA = await admitAndStartOutboundCall(pool, {
    user: { id: 'u1', role: 'agent' },
    ownerId: 'u1',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientId: claimA.client_id,
    clientName: claimA.client_name,
    clientPhone: claimA.client_phone,
    queueItemId: claimA.id,
    leaseToken: claimA.lease_token,
    source: 'queue',
    deps: mock429.deps,
    now,
  });
  assert.equal(resA.ok, false);
  assert.equal(resA.code, 'provider_rate_limited');
  assert.equal(pool.state.user_billing.get('u1').credits_used, 0, '429 reservation must be refunded');
  assert.equal(pool.state.ai_outreach_queue.get('q_429').status, 'pending');
  assert.ok(pool.state.ai_outreach_queue.get('q_429').next_attempt_at);

  // Case B: ambiguous timeout after request sent
  pool.seedQueueItem({ id: 'q_to', ownerId: 'u1', clientId: 'c2', clientName: 'Lead TO', clientPhone: '+15553000002' });
  const claimB = await claimNextQueueLead(pool, { ownerId: 'u1', maxAttempts: 3, now });
  const mockTo = makeMockProviders({
    onStandardCall: async () => {
      throw Object.assign(new Error('ETIMEDOUT waiting for provider response'), { code: 'ETIMEDOUT' });
    },
  });
  const resB = await admitAndStartOutboundCall(pool, {
    user: { id: 'u1', role: 'agent' },
    ownerId: 'u1',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientId: claimB.client_id,
    clientName: claimB.client_name,
    clientPhone: claimB.client_phone,
    queueItemId: claimB.id,
    leaseToken: claimB.lease_token,
    source: 'queue',
    deps: mockTo.deps,
    now: new Date(now.getTime() + 1000),
  });
  assert.equal(resB.ok, false);
  assert.equal(resB.code, 'ambiguous_provider_timeout');
  assert.equal(pool.state.user_billing.get('u1').credits_used, 5, 'ambiguous timeout must hold reservation');
  assert.equal(pool.state.ai_outreach_calls.get(resB.callId).status, 'unknown');
  assert.equal(pool.state.ai_outreach_queue.get('q_to').status, 'unknown');

  // Re-attempting same phone must be blocked while call is 'unknown'
  const dupAttempt = await admitAndStartOutboundCall(pool, {
    user: { id: 'u1', role: 'agent' },
    ownerId: 'u1',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientId: 'c2',
    clientName: 'Lead TO',
    clientPhone: '+15553000002',
    deps: mockTo.deps,
    now: new Date(now.getTime() + 2000),
  });
  assert.equal(dupAttempt.ok, false);
  assert.equal(dupAttempt.code, 'recipient_busy');
});

// ---------------------------------------------------------------------------
// 5. Admission control: 3/5/10 tier caps, global cap, CPS pacing, duplicate recipient
// ---------------------------------------------------------------------------
for (const tier of [3, 5, 10]) {
  test(`admission control: tier ${tier} admits exactly ${tier} concurrent calls under ${tier * 2}x burst`, async () => {
    let now = new Date('2026-12-28T15:00:00Z');
    const pool = createTransactionalMockPool({ nowFn: () => now });
    pool.seedUser({ id: 't1', planId: 'agency', monthlyCredits: 1000 });
    pool.seedSettings({ ownerId: 't1', maxConcurrentCalls: tier });
    pool.setAdmissionControl({ globalMaxConcurrent: 100, cpsLimit: 1000 });
    const mock = makeMockProviders();

    const outcomes = [];
    for (let i = 0; i < tier * 2; i++) {
      outcomes.push(await admitAndStartOutboundCall(pool, {
          user: { id: 't1', role: 'agent' },
          ownerId: 't1',
          settings: { voiceEngine: 'standard', maxConcurrentCalls: tier, maxDailyCalls: 500 },
          clientId: `c_${i}`,
          clientName: `Lead ${i}`,
          clientPhone: `+1555400${String(i).padStart(4, '0')}`,
          deps: { ...mock.deps, ownerMaxConcurrent: tier },
          now,
        }));
      now = new Date(now.getTime() + 1); // Respect 1000 CPS while calls remain active.
    }
    const okCount = outcomes.filter((o) => o.ok).length;
    const capCount = outcomes.filter((o) => o.code === 'tenant_concurrency_cap').length;
    assert.equal(okCount, tier);
    assert.equal(capCount, tier);
    assert.equal(mock.calls.length, tier);
  });
}

test('admission control: global cap and CPS pacing enforce strict shared bounds', async () => {
  let clock = Date.parse('2026-12-28T15:00:00Z');
  const pool = createTransactionalMockPool({ nowFn: () => new Date(clock) });
  pool.setAdmissionControl({ globalMaxConcurrent: 2, cpsLimit: 1 });
  const mock = makeMockProviders();

  for (let i = 1; i <= 3; i++) {
    pool.seedUser({ id: `t${i}`, planId: 'pro', monthlyCredits: 100 });
    pool.seedSettings({ ownerId: `t${i}`, maxConcurrentCalls: 5 });
  }

  // First call admitted at t=0
  const r1 = await admitAndStartOutboundCall(pool, {
    user: { id: 't1', role: 'agent' },
    ownerId: 't1',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 5, maxDailyCalls: 100 },
    clientPhone: '+15555000001',
    deps: mock.deps,
    now: new Date(clock),
  });
  assert.equal(r1.ok, true);

  // Second call at t=100ms blocked by CPS pacing (1 CPS = 1000ms spacing)
  clock += 100;
  const rCps = await admitAndStartOutboundCall(pool, {
    user: { id: 't2', role: 'agent' },
    ownerId: 't2',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 5, maxDailyCalls: 100 },
    clientPhone: '+15555000002',
    deps: mock.deps,
    now: new Date(clock),
  });
  assert.equal(rCps.ok, false);
  assert.equal(rCps.code, 'cps_limited');

  // At t=1000ms second call admitted (global active = 2/2)
  clock += 900;
  const r2 = await admitAndStartOutboundCall(pool, {
    user: { id: 't2', role: 'agent' },
    ownerId: 't2',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 5, maxDailyCalls: 100 },
    clientPhone: '+15555000002',
    deps: mock.deps,
    now: new Date(clock),
  });
  assert.equal(r2.ok, true);

  // At t=2000ms third call blocked by global cap (2/2 active)
  clock += 1000;
  const rGlobal = await admitAndStartOutboundCall(pool, {
    user: { id: 't3', role: 'agent' },
    ownerId: 't3',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 5, maxDailyCalls: 100 },
    clientPhone: '+15555000003',
    deps: mock.deps,
    now: new Date(clock),
  });
  assert.equal(rGlobal.ok, false);
  assert.equal(rGlobal.code, 'global_concurrency_cap');
});

// ---------------------------------------------------------------------------
// 6. Scheduler: HD routing, credit reservation, and round-robin fairness
// ---------------------------------------------------------------------------
test('scheduler routes HD owners to HD provider at 10 credits/min and dispatches round-robin', async () => {
  const now = new Date('2026-12-28T15:00:00Z');
  const pool = createTransactionalMockPool({ nowFn: () => now });
  pool.setAdmissionControl({ globalMaxConcurrent: 10, cpsLimit: 100 });

  pool.seedUser({ id: 'owner_a', planId: 'growth', monthlyCredits: 100 });
  pool.seedSettings({ ownerId: 'owner_a', voiceEngine: 'standard', maxConcurrentCalls: 3, twilioFromNumber: '+15559990001' });
  pool.seedUser({ id: 'owner_b', planId: 'pro', monthlyCredits: 100 });
  pool.seedSettings({ ownerId: 'owner_b', voiceEngine: 'hd', maxConcurrentCalls: 3, twilioFromNumber: '+15559990002' });

  for (let i = 0; i < 2; i++) {
    pool.seedQueueItem({ id: `qa_${i}`, ownerId: 'owner_a', clientId: `ca_${i}`, clientName: `A${i}`, clientPhone: `+1555600000${i}` });
    pool.seedQueueItem({ id: `qb_${i}`, ownerId: 'owner_b', clientId: `cb_${i}`, clientName: `B${i}`, clientPhone: `+1555600010${i}` });
  }

  const mock = makeMockProviders();
  let dispatchClock = now.getTime();
  const stats = await runSchedulerTick(pool, { now, deps: { ...mock.deps, nowFn: () => new Date(dispatchClock += 10) } });
  assert.equal(stats.admitted, 2);
  assert.deepEqual(
    mock.calls.map((c) => `${c.engine}:${c.clientName}`),
    ['standard:A0', 'hd:B0']
  );
  assert.equal(pool.state.user_billing.get('owner_a').credits_used, 5); // one qualified single-line call
  assert.equal(pool.state.user_billing.get('owner_b').credits_used, 10); // one qualified single-line call
});

// ---------------------------------------------------------------------------
// 7. Webhook isolation, dedup, monotonicity, SMS routing, opt-out & signatures
// ---------------------------------------------------------------------------
test('webhooks: strict external_call_id scoping, monotonicity, dedup, missed-call SMS once, and DNC opt-out', async () => {
  const now = new Date('2026-12-28T15:00:00Z');
  const pool = createTransactionalMockPool({ nowFn: () => now });
  pool.setAdmissionControl({ globalMaxConcurrent: 10, cpsLimit: 100 });

  pool.seedUser({ id: 't1', planId: 'growth', monthlyCredits: 100 });
  pool.seedSettings({ ownerId: 't1', maxConcurrentCalls: 3, autoSmsEnabled: true, twilioFromNumber: '+15558000001' });
  pool.seedUser({ id: 't2', planId: 'growth', monthlyCredits: 100 });
  pool.seedSettings({ ownerId: 't2', maxConcurrentCalls: 3, autoSmsEnabled: true, twilioFromNumber: '+15558000002' });

  const mock = makeMockProviders();
  const sharedPhone = '+15557778888';

  // Seed historical completed call for t1 and active call for t2 sharing the SAME phone number.
  const c1 = await admitAndStartOutboundCall(pool, {
    user: { id: 't1', role: 'agent' },
    ownerId: 't1',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientId: 'lead_shared',
    clientName: 'Shared Phone',
    clientPhone: sharedPhone,
    deps: mock.deps,
    now,
  });
  const c2 = await admitAndStartOutboundCall(pool, {
    user: { id: 't2', role: 'agent' },
    ownerId: 't2',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientId: 'lead_shared_t2',
    clientName: 'Shared Phone T2',
    clientPhone: sharedPhone,
    deps: mock.deps,
    now: new Date(now.getTime() + 100),
  });
  assert.equal(c1.ok, true);
  assert.equal(c2.ok, true);

  // Twilio status callback for c2 completed (180s) must NOT mutate c1!
  const st1 = await processTwilioStatusWebhook(
    pool,
    { CallSid: c2.call.externalCallId, CallStatus: 'completed', CallDuration: '180', To: sharedPhone },
    mock.deps
  );
  assert.equal(st1.matched, true);
  assert.equal(st1.transitioned, true);
  assert.equal(pool.state.ai_outreach_calls.get(c2.call.id).status, 'completed');
  assert.equal(pool.state.ai_outreach_calls.get(c2.call.id).duration_sec, 180);
  assert.equal(pool.state.user_billing.get('t2').credits_used, 15);
  assert.equal(pool.state.ai_outreach_calls.get(c1.call.id).status, 'ringing', 'cross-tenant call c1 must be untouched');
  assert.equal(pool.state.user_billing.get('t1').credits_used, 5);

  // Out-of-order 'ringing' callback arriving after 'completed' must be ignored.
  const ooo = await processTwilioStatusWebhook(
    pool,
    { CallSid: c2.call.externalCallId, CallStatus: 'ringing', CallDuration: '0', To: sharedPhone },
    mock.deps
  );
  assert.equal(ooo.ignoredOutOfOrder, true);
  assert.equal(pool.state.ai_outreach_calls.get(c2.call.id).status, 'completed');
  assert.equal(pool.state.ai_outreach_calls.get(c2.call.id).duration_sec, 180);

  // Duplicate 'no-answer' webhook for c1 fires missed-call SMS EXACTLY once and refunds 5 credits.
  const na1 = await processTwilioStatusWebhook(
    pool,
    { CallSid: c1.call.externalCallId, CallStatus: 'no-answer', CallDuration: '0', To: sharedPhone },
    mock.deps
  );
  const na2 = await processTwilioStatusWebhook(
    pool,
    { CallSid: c1.call.externalCallId, CallStatus: 'no-answer', CallDuration: '0', To: sharedPhone },
    mock.deps
  );
  assert.equal(na1.missedCallSmsSent, true);
  assert.equal(na2.duplicate, true);
  assert.equal(mock.smsSent.length, 1);
  assert.equal(pool.state.user_billing.get('t1').credits_used, 0, 'unconnected no-answer refunded');

  // Inbound SMS routed STRICTLY by destination number `To`.
  pool.seedQueueItem({ id: 'q_t1', ownerId: 't1', clientId: 'lead_shared', clientName: 'Shared Phone', clientPhone: sharedPhone });
  pool.seedQueueItem({ id: 'q_t2', ownerId: 't2', clientId: 'lead_shared_t2', clientName: 'Shared Phone T2', clientPhone: sharedPhone });

  const unknownTo = await processTwilioSmsWebhook(pool, { From: sharedPhone, To: '+15550009999', Body: 'Hello', MessageSid: 'SM_unk' }, mock.deps);
  assert.equal(unknownTo.matched, false);

  const stopT1 = await processTwilioSmsWebhook(pool, { From: sharedPhone, To: '+15558000001', Body: 'STOP', MessageSid: 'SM_stop1' }, mock.deps);
  assert.equal(stopT1.matched, true);
  assert.equal(stopT1.ownerId, 't1');
  assert.equal(stopT1.optedOut, true);
  assert.equal(pool.state.ai_outreach_queue.get('q_t1').status, 'opted_out');
  assert.equal(pool.state.ai_outreach_queue.get('q_t2').status, 'pending', 'STOP to t1 must not opt out t2');

  // Duplicate MessageSid ignored.
  const stopDup = await processTwilioSmsWebhook(pool, { From: sharedPhone, To: '+15558000001', Body: 'STOP', MessageSid: 'SM_stop1' }, mock.deps);
  assert.equal(stopDup.duplicate, true);

  // Mid-queue DNC revocation blocks outbound call to t1's lead.
  const blocked = await admitAndStartOutboundCall(pool, {
    user: { id: 't1', role: 'agent' },
    ownerId: 't1',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientId: 'lead_shared',
    clientName: 'Shared Phone',
    clientPhone: sharedPhone,
    deps: mock.deps,
    now: new Date(now.getTime() + 5000),
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'opted_out');

  // ElevenLabs webhook deduplication + duration settlement + voicemail preservation.
  const elCall = await admitAndStartOutboundCall(pool, {
    user: { id: 't1', role: 'agent' },
    ownerId: 't1',
    settings: { voiceEngine: 'standard', maxConcurrentCalls: 3, maxDailyCalls: 100 },
    clientId: 'lead_el',
    clientName: 'EL Lead',
    clientPhone: '+15557779999',
    deps: mock.deps,
    now: new Date(now.getTime() + 6000),
  });
  assert.equal(elCall.ok, true);
  const elPayload = {
    event_id: 'el_evt_1',
    data: {
      conversation_id: elCall.call.externalCallId,
      status: 'completed',
      metadata: { call_duration_secs: 121 },
      transcript: [{ role: 'agent', message: 'Hi there', time_in_call_secs: 1 }],
    },
  };
  const el1 = await processElevenLabsWebhook(pool, elPayload, mock.deps);
  const el2 = await processElevenLabsWebhook(pool, elPayload, mock.deps);
  assert.equal(el1.matched, true);
  assert.equal(el2.duplicate, true);
  assert.equal(pool.state.user_billing.get('t1').credits_used, 15); // 121s => 3 min => 15 credits

  // Signature verification helpers
  const url = 'https://offline.test/api/ai-outreach/webhooks/twilio-status';
  const body = { CallSid: 'CA_123', CallStatus: 'completed', CallDuration: '60' };
  const sig = signTwilio(url, body, 'tok_test');
  assert.equal(verifyTwilioSignature(url, body, 'tok_test', sig), true);
  assert.equal(verifyTwilioSignature(url, { ...body, CallDuration: '0' }, 'tok_test', sig), false);
  assert.equal(verifyTwilioSignature(url, body, 'wrong_tok', sig), false);
  assert.equal(verifySharedWebhookSecret('secret123', 'secret123'), true);
  assert.equal(verifySharedWebhookSecret('secret124', 'secret123'), false);

  // Pure helpers sanity
  assert.equal(normalizePhone('(555) 123-4567'), '+15551234567');
  assert.equal(canTransitionCallStatus('completed', 'ringing'), false);
  assert.equal(canTransitionCallStatus('completed', 'voicemail', { answeredBy: 'machine_start' }), true);
  assert.equal(canTransitionCallStatus('in_progress', 'ringing'), false);
  assert.equal(canTransitionCallStatus('ringing', 'completed'), true);
});

test('agency owner role does not bypass paid credit checks', async () => {
  const pool = createTransactionalMockPool();
  pool.seedUser({ id: 'unpaid_owner', planId: 'pro', monthlyCredits: 0 });
  const result = await consumeCredits(pool, { id: 'unpaid_owner', role: 'owner', email: 'owner@example.invalid' }, { action: 'ai_call', amount: 5 });
  assert.equal(result.allowed, false);
  assert.equal(pool.state.billing_usage_events.size, 0);
});

test('unqualified parallel settings cannot activate more than one production line', async () => {
  let now = new Date('2026-12-28T15:00:00Z');
  const pool = createTransactionalMockPool({ nowFn: () => now });
  pool.seedUser({ id: 'single', planId: 'agency', monthlyCredits: 1000 });
  pool.seedSettings({ ownerId: 'single', maxConcurrentCalls: 10 });
  pool.setAdmissionControl({ globalMaxConcurrent: 100, cpsLimit: 1000 });
  const mock = makeMockProviders();
  const results = [];
  for (let i = 0; i < 2; i++) {
    results.push(await admitAndStartOutboundCall(pool, { user: { id: 'single', role: 'agent' }, ownerId: 'single', settings: { voiceEngine: 'standard', maxConcurrentCalls: 10, maxDailyCalls: 500 }, clientId: `cap_${i}`, clientPhone: `+1555444000${i}`, deps: mock.deps, now }));
    now = new Date(now.getTime() + 10);
  }
  assert.equal(results[0].ok, true);
  assert.equal(results[1].code, 'tenant_concurrency_cap');
  assert.equal(mock.calls.length, 1);
});

test('concurrent same-key credit reservations and refunds apply exactly once', async () => {
  const pool = createTransactionalMockPool();
  pool.seedUser({ id: 'samekey', planId: 'pro', monthlyCredits: 100 });
  const user = { id: 'samekey', role: 'agent' };
  const charges = await Promise.all(Array.from({ length: 10 }, () => consumeCredits(pool, user, { action: 'ai_call', amount: 5, idempotencyKey: 'same_charge' })));
  assert.equal(charges.filter(x => x.duplicate).length, 9);
  assert.equal(pool.state.user_billing.get(user.id).credits_used, 5);
  const refunds = await Promise.all(Array.from({ length: 10 }, () => refundCredits(pool, user, { amount: 5, idempotencyKey: 'same_refund' })));
  assert.equal(refunds.filter(x => x.duplicate).length, 9);
  assert.equal(pool.state.user_billing.get(user.id).credits_used, 0);
  assert.equal(pool.state.user_billing.get(user.id).addon_credits, 0);
});

test('agency override unlocks tier but never mints monthly call credits', async () => {
  const pool = createTransactionalMockPool();
  pool.seedUser({ id: 'override_only', planId: 'starter', monthlyCredits: 0 });
  Object.assign(pool.state.user_billing.get('override_only'), { status: 'inactive', tier_override: 'agency', tier_override_expires_at: null });
  const user = { id: 'override_only', role: 'owner' };
  assert.equal((await consumeCredits(pool, user, { action: 'ai_call', amount: 5 })).allowed, false);
  pool.state.user_billing.get('override_only').addon_credits = 5;
  const paidPack = await consumeCredits(pool, user, { action: 'ai_call', amount: 5 });
  assert.equal(paidPack.allowed, true);
  assert.equal(paidPack.fromMonthly, 0);
  assert.equal(paidPack.fromAddon, 5);
});
