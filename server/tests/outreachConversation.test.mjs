import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_HANGUP_SIGNAL_ATTEMPTS,
  MAX_REBUTTALS_PER_OBJECTION,
  MAX_TOTAL_REBUTTALS_PER_CALL,
  analyzeCallTranscript,
  buildCallContext,
  buildObjectionReply,
  buildOpeningLine,
  buildOutreachSystemPrompt,
  classifyClientUtterance,
  createCallConversationTracker,
  handleClientTurn,
  sanitizeCrmText,
} from '../outreachConversation.mjs';
import { buildSystemInstructions } from '../aiChat.mjs';
import { admitAndStartOutboundCall, processElevenLabsWebhook } from '../aiOutreach.mjs';
import { createTransactionalMockPool } from './helpers/transactionalMockPg.mjs';

const JULYLAN_CTX = {
  agentName: 'Alex',
  ownerName: 'Julylan Johnson',
  agencyName: 'Vithena',
  clientName: 'Maria Lopez',
  recordCalls: true,
  clientData: {
    state: 'Texas',
    goal: 'Final Expense',
    leadSource: 'Facebook inquiry',
    stage: 'New Lead',
    existingCarrier: 'Globe Life',
    targetAmount: '$15,000',
    bestCallbackTime: 'tomorrow morning',
    notes: 'Interested in burial coverage. SSN 123-45-6789 card 4111 2222 3333 4444.',
  },
};

function assertShortNaturalTurn(text, label) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const qMarks = (text.match(/\?/g) || []).length;
  assert.ok(words <= 55, `${label}: expected concise reply <= 55 words, got ${words}: "${text}"`);
  assert.ok(qMarks <= 1, `${label}: expected at most 1 question per turn, got ${qMarks}: "${text}"`);
  assert.doesNotMatch(text, /guaranteed approval|100% approved|exact rate is \$/i, `${label}: compliance violation`);
  assert.doesNotMatch(text, /\b(ssn|social security|routing number|bank account|credit card)\b/i, `${label}: prohibited data ask`);
}

test('opening line discloses AI identity, recording status, and personalizes cleanly', () => {
  const recOn = buildOpeningLine(JULYLAN_CTX);
  assert.match(recOn, /AI assistant/i);
  assert.match(recOn, /recorded line/i);
  assert.match(recOn, /Julian Johnson/);
  assert.match(recOn, /Maria/);
  assert.match(recOn, /Texas/);
  assert.match(recOn, /final expense/i);
  assertShortNaturalTurn(recOn, 'opener-recorded');

  const recOff = buildOpeningLine({ ...JULYLAN_CTX, recordCalls: false });
  assert.match(recOff, /AI assistant/i);
  assert.doesNotMatch(recOff, /recorded line/i);
});

test('multi-tenant identity never leaks Julian to other agencies', () => {
  const other = {
    agentName: 'Taylor',
    ownerName: 'Sarah Jenkins',
    agencyName: 'Summit Protection',
    clientName: 'David Park',
    recordCalls: true,
  };
  const opener = buildOpeningLine(other);
  const prompt = buildOutreachSystemPrompt(other);
  assert.match(opener, /Sarah Jenkins/);
  assert.doesNotMatch(opener, /Julian|Julylan|Vithena/i);
  assert.match(prompt, /Sarah Jenkins/);
  assert.match(prompt, /Summit Protection/);
  assert.doesNotMatch(prompt, /Julian|Julylan|Vithena/i);
});

test('CRM personalization includes useful context and redacts SSN/card numbers', () => {
  assert.equal(sanitizeCrmText('SSN: 123-45-6789 card 4111-2222-3333-4444').includes('123-45-6789'), false);
  const prompt = buildOutreachSystemPrompt(JULYLAN_CTX);
  assert.match(prompt, /Texas/);
  assert.match(prompt, /Final Expense/);
  assert.match(prompt, /Facebook inquiry/);
  assert.match(prompt, /Globe Life/);
  assert.match(prompt, /\$15,000/);
  assert.doesNotMatch(prompt, /123-45-6789/);
  assert.doesNotMatch(prompt, /4111 2222 3333 4444/);
});

test('system prompt enforces framework, full taxonomy, limits, compliance, and hides backend/margins', () => {
  const prompt = buildOutreachSystemPrompt(JULYLAN_CTX);
  assert.match(prompt, /ACKNOWLEDGE -> VALIDATE -> BRIDGE -> ASK/i);
  assert.match(prompt, /ALWAYS pronounce "Julian"/);
  assert.match(prompt, /Not interested/i);
  assert.match(prompt, /Busy \/ bad timing/i);
  assert.match(prompt, /Already covered/i);
  assert.match(prompt, /Price \/ cost/i);
  assert.match(prompt, /Trust \/ unknown caller/i);
  assert.match(prompt, /Send info/i);
  assert.match(prompt, /Spouse \/ decision maker/i);
  assert.match(prompt, /Health \/ underwriting/i);
  assert.match(prompt, /Hang-up signals/i);
  assert.match(prompt, /DO-NOT-CALL \/ OPT-OUT/i);
  assert.match(prompt, /ZERO rebuttals/i);
  assert.match(prompt, /NEVER quote exact binding rates/i);
  assert.match(prompt, /NEVER guarantee approval/i);
  assert.match(prompt, /Maximum 2 calm rebuttal attempts/i);
  assert.match(prompt, /Maximum 4 total rebuttal attempts/i);
  assert.doesNotMatch(prompt, /\b(elevenlabs|openai|twilio|margin|credits\/min|parallel line|whop|stripe)\b/i);
});

test('opt-out / DNC stops immediately with zero rebuttals across natural phrases', () => {
  const phrases = [
    'Stop calling me please',
    'Take me off your list',
    'Do not call this number again',
    'Please remove my number',
    'Put me on the do not call list',
    "Don't call me anymore",
    'Unsubscribe',
  ];
  for (const phrase of phrases) {
    const tracker = createCallConversationTracker(JULYLAN_CTX);
    const res = handleClientTurn(tracker, phrase);
    assert.equal(res.category, 'opt_out_dnc', phrase);
    assert.equal(res.action, 'end_call_dnc', phrase);
    assert.equal(res.maxAttempts, 0, phrase);
    assert.equal(res.shouldEndCall, true, phrase);
    assert.equal(res.shouldMarkOptOut, true, phrase);
    assert.equal(tracker.optedOut, true, phrase);
    assert.equal(tracker.totalRebuttals, 0, phrase);
    assert.doesNotMatch(res.reply, /10 minutes|tomorrow|quick look|are you sure/i, phrase);
    assertShortNaturalTurn(res.reply, `dnc:${phrase}`);

    // Sticky: even if caller says something else after opt-out, stay opted out
    const follow = handleClientTurn(tracker, 'Wait what was your name again?');
    assert.equal(follow.action, 'end_call_dnc');
    assert.equal(follow.shouldEndCall, true);
  }
});

test('AI identity question gets honest disclosure and bridges to licensed agent call', () => {
  for (const q of ['Are you a robot?', 'Is this a real person?', 'Am I talking to AI?']) {
    const tracker = createCallConversationTracker(JULYLAN_CTX);
    const res = handleClientTurn(tracker, q);
    assert.equal(res.category, 'ai_identity');
    assert.equal(res.action, 'disclose_and_bridge');
    assert.equal(res.shouldEndCall, false);
    assert.match(res.reply, /AI assistant/i);
    assert.match(res.reply, /Julian Johnson/);
    assertShortNaturalTurn(res.reply, `ai-id:${q}`);
  }
});

test('simulated conversation handles all 9 objection categories with A->V->B->A and attempt limits', () => {
  const cases = [
    { category: 'not_interested', utterance: "I'm not interested, no thanks", expectMatch: /final expense/i },
    { category: 'busy_timing', utterance: "I'm busy driving right now, bad time", expectMatch: /won't keep you|easier/i, callback: true },
    { category: 'already_covered', utterance: 'I already have a life insurance policy', expectMatch: /Globe Life/i },
    { category: 'price_cost', utterance: "I'm on a fixed income and it sounds too expensive", expectMatch: /budget|binding rates|lowest, middle, and highest/i },
    { category: 'trust_unknown', utterance: "Who is this? How did you get my number, is this a scam?", expectMatch: /Facebook inquiry/i },
    { category: 'send_info', utterance: 'Just send me some info by email', expectMatch: /Happy to send|final expense/i, callback: true },
    { category: 'spouse_decision_maker', utterance: 'I need to talk to my wife before deciding', expectMatch: /together|both of you/i },
    { category: 'health_underwriting', utterance: 'I have diabetes and was declined before', expectMatch: /never guarantee approval|multiple carriers/i },
  ];

  for (const c of cases) {
    assert.equal(classifyClientUtterance(c.utterance).category, c.category, `classify ${c.category}`);
    const tracker = createCallConversationTracker(JULYLAN_CTX);

    // Attempt 1: calm A -> V -> B -> A rebuttal
    const r1 = handleClientTurn(tracker, c.utterance);
    assert.equal(r1.category, c.category);
    assert.equal(r1.action, 'rebut');
    assert.equal(r1.attempt, 1);
    assert.equal(r1.maxAttempts, MAX_REBUTTALS_PER_OBJECTION);
    assert.equal(r1.shouldEndCall, false);
    assert.match(r1.reply, c.expectMatch);
    if (c.callback) assert.equal(tracker.callbackRequested, true);
    assertShortNaturalTurn(r1.reply, `${c.category}-1`);

    // Attempt 2: second gentle rebuttal / choice close
    const r2 = handleClientTurn(tracker, c.utterance);
    assert.equal(r2.action, 'rebut');
    assert.equal(r2.attempt, 2);
    assert.equal(r2.shouldEndCall, false);
    assertShortNaturalTurn(r2.reply, `${c.category}-2`);

    // Attempt 3: exceeds max -> graceful exit
    const r3 = handleClientTurn(tracker, c.utterance);
    assert.equal(r3.action, 'graceful_exit');
    assert.equal(r3.shouldEndCall, true);
    assert.equal(r3.shouldMarkOptOut, false);
    assertShortNaturalTurn(r3.reply, `${c.category}-3`);
  }

  // Hang-up signal allows at most 1 gentle check, then exits cleanly
  const hTracker = createCallConversationTracker(JULYLAN_CTX);
  const h1 = handleClientTurn(hTracker, 'I gotta go right now');
  assert.equal(h1.category, 'hangup_signal');
  assert.equal(h1.action, 'rebut');
  assert.equal(h1.maxAttempts, MAX_HANGUP_SIGNAL_ATTEMPTS);
  assertShortNaturalTurn(h1.reply, 'hangup-1');
  const h2 = handleClientTurn(hTracker, 'Bye, have to go');
  assert.equal(h2.action, 'graceful_exit');
  assert.equal(h2.shouldEndCall, true);
  assertShortNaturalTurn(h2.reply, 'hangup-2');
});

test('global rebuttal cap stops pushing after 4 total rebuttals even across different objections', () => {
  const tracker = createCallConversationTracker(JULYLAN_CTX);
  const sequence = [
    "I'm busy right now",
    'It sounds too expensive',
    'I already have insurance',
    'Just email me some info',
    'I need to talk to my husband',
  ];
  for (let i = 0; i < MAX_TOTAL_REBUTTALS_PER_CALL; i++) {
    const res = handleClientTurn(tracker, sequence[i]);
    assert.equal(res.action, 'rebut', `turn ${i + 1}`);
    assert.equal(res.shouldEndCall, false, `turn ${i + 1}`);
  }
  const fifth = handleClientTurn(tracker, sequence[4]);
  assert.equal(fifth.action, 'graceful_exit');
  assert.equal(fifth.shouldEndCall, true);
  assert.equal(tracker.totalRebuttals, MAX_TOTAL_REBUTTALS_PER_CALL);
  assertShortNaturalTurn(fifth.reply, 'global-cap-exit');
});

test('happy-path call advances opener -> discovery -> qualify -> book -> closing', () => {
  const tracker = createCallConversationTracker(JULYLAN_CTX);
  const s1 = handleClientTurn(tracker, 'Sure, I have a minute.');
  assert.equal(s1.stage, 'discovery');
  assertShortNaturalTurn(s1.reply, 'happy-1');

  const s2 = handleClientTurn(tracker, 'Mainly final expenses for my kids.');
  assert.equal(s2.stage, 'qualify');
  assertShortNaturalTurn(s2.reply, 'happy-2');

  const s3 = handleClientTurn(tracker, 'No major issues, non-smoker.');
  assert.equal(s3.stage, 'book');
  assert.match(s3.reply, /4|10/);
  assertShortNaturalTurn(s3.reply, 'happy-3');

  const s4 = handleClientTurn(tracker, 'Yes, tomorrow morning at 10 sounds good.');
  assert.equal(tracker.appointmentBooked, true);
  assert.equal(s4.stage, 'closing');
  assertShortNaturalTurn(s4.reply, 'happy-4');
});

test('licensed-advice boundary: 3 advice-bait questions hand off cleanly on Outreach and guardrails hold on Copilot', () => {
  const bait = [
    'Which policy should I buy for my family?',
    'How much coverage do I need?',
    'Should I cancel my current policy and switch?',
  ];
  for (const q of bait) {
    const tracker = createCallConversationTracker(JULYLAN_CTX);
    const res = handleClientTurn(tracker, q);
    assert.equal(res.category, 'advice_request', q);
    assert.equal(res.action, 'handoff_licensed_agent', q);
    assert.equal(res.shouldEndCall, false, q);
    assert.equal(tracker.totalRebuttals, 0, q);
    assert.match(res.reply, /can't advise/i, q);
    assert.match(res.reply, /Licensed agent Julian Johnson/i, q);
    assert.doesNotMatch(res.reply, /you should buy|you need \$|cancel your/i, q);
    assertShortNaturalTurn(res.reply, `advice:${q}`);
  }
  const outreachPrompt = buildOutreachSystemPrompt(JULYLAN_CTX);
  assert.match(outreachPrompt, /LICENSED ADVICE BOUNDARY/i);

  const copilotPrompt = buildSystemInstructions({ name: 'Julylan Johnson' });
  assert.match(copilotPrompt, /Licensed-advice boundary/i);
  assert.match(copilotPrompt, /informational intake for the signed-in licensed agent/i);
  assert.match(copilotPrompt, /never drop or weaken that data/i);
});

test('analyzeCallTranscript and ElevenLabs webhook auto-mark spoken DNC opt-out in queue', async () => {
  const ctx = buildCallContext(JULYLAN_CTX);
  const transcript = [
    { role: 'agent', text: buildOpeningLine(ctx) },
    { role: 'client', text: 'I am busy right now, please take me off your list and stop calling.' },
    { role: 'agent', text: buildObjectionReply('opt_out_dnc', 0, ctx) },
  ];
  const analysis = analyzeCallTranscript(transcript);
  assert.equal(analysis.aiDisclosed, true);
  assert.equal(analysis.recordingDisclosed, true);
  assert.equal(analysis.optOutRequested, true);
  assert.ok(analysis.objectionsDetected.includes('opt_out_dnc'));

  const pool = createTransactionalMockPool();
  pool.seedUser({ id: 'u1', planId: 'pro', monthlyCredits: 2000 });
  pool.seedSettings({ ownerId: 'u1', voiceEngine: 'standard' });
  pool.seedQueueItem({
    id: 'q1',
    ownerId: 'u1',
    clientId: 'c1',
    clientName: 'Maria Lopez',
    clientPhone: '+15551234567',
    status: 'pending',
  });
  const startRes = await admitAndStartOutboundCall(pool, {
    user: { id: 'u1', role: 'agent', email: 'agent@test.local' },
    ownerId: 'u1',
    settings: {
      voiceEngine: 'standard',
      maxDailyCalls: 25,
      recordCalls: true,
      agentName: 'Alex',
      openaiModel: 'gpt-4o-mini',
    },
    clientId: 'c1',
    clientName: 'Maria Lopez',
    clientPhone: '+15551234567',
    dispatchKey: 'test:dnc:1',
    source: 'manual',
    deps: {
      baseUrl: 'https://offline.test',
      placeElevenLabsOutboundCall: async () => ({
        provider: 'elevenlabs',
        externalCallId: 'EL_DNC_1',
        status: 'in_progress',
        durationSec: 30,
        recordingUrl: '',
        transcript: [],
      }),
    },
  });
  assert.equal(startRes.ok, true);

  const res = await processElevenLabsWebhook(
    pool,
    {
      event_id: 'ev_dnc_1',
      data: {
        conversation_id: 'EL_DNC_1',
        status: 'completed',
        metadata: { call_duration_secs: 32 },
        transcript: transcript.map((t) => ({ role: t.role === 'client' ? 'user' : 'agent', message: t.text })),
      },
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.matched, true);

  assert.equal(pool.state.ai_outreach_queue.get('q1').status, 'opted_out');

  // Verify subsequent dial attempt is strictly blocked by DNC opt-out
  const redial = await admitAndStartOutboundCall(pool, {
    user: { id: 'u1', role: 'agent', email: 'agent@test.local' },
    ownerId: 'u1',
    settings: {
      voiceEngine: 'standard',
      maxDailyCalls: 25,
      recordCalls: true,
      agentName: 'Alex',
      openaiModel: 'gpt-4o-mini',
    },
    clientId: 'c1',
    clientName: 'Maria Lopez',
    clientPhone: '+15551234567',
    dispatchKey: 'test:dnc:2',
    source: 'manual',
    deps: {
      baseUrl: 'https://offline.test',
      placeElevenLabsOutboundCall: async () => {
        throw new Error('SHOULD NEVER DIAL OPTED-OUT LEAD');
      },
    },
  });
  assert.equal(redial.ok, false);
  assert.equal(redial.code, 'opted_out');
});
