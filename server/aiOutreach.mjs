import { getAppUrl } from './appUrl.mjs';
import crypto from 'node:crypto';
import { CREDIT_COSTS, consumeCredits, refundCredits, userHasPaidSubscription, userHasProAccess } from './billing.mjs';
import { emitNotificationSafely } from './notifications.mjs';
import { placeOpenAIRealtimeOutboundCall } from './realtimeBridge.mjs';
import {
  analyzeCallTranscript,
  buildCallContext,
  buildOpeningLine,
  buildOutreachSystemPrompt,
} from './outreachConversation.mjs';
import { isOptOutMessage, isSuppressed, recordDncSuppression } from './dncSuppression.mjs';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

const DEFAULT_PERSONA =
  'You are a calm, confident, respectful AI scheduling assistant calling on behalf of our licensed independent insurance agency. ' +
  'Disclose you are an AI assistant upfront (and note when a line is recorded). Keep turns to 1-2 short sentences and ask one question at a time. ' +
  'Handle objections with Acknowledge -> Validate -> Bridge -> Ask, offer a 2-option choice close for a 10-minute review call, ' +
  'limit rebuttals to at most 2 per objection (4 total per call) before exiting gracefully, honor opt-out/do-not-call requests immediately with zero rebuttal, ' +
  'and never quote binding rates, guarantee approval, give licensed insurance advice (policy/amount/replacement recommendations go to the licensed agent), or ask for SSN/bank/card details.';

const DEFAULT_SMS_TEMPLATE =
  'Hi {{firstName}}, this is {{agentName}} following up on your insurance request. ' +
  'Do you have 5 minutes today or tomorrow to review your options? Reply STOP to opt out.';

export async function initAiOutreachSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_outreach_settings (
      owner_id TEXT PRIMARY KEY,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      auto_dial_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      auto_sms_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      trigger_stage TEXT NOT NULL DEFAULT 'new_lead',
      fallback_stage TEXT NOT NULL DEFAULT 'follow_up',
      openai_model TEXT NOT NULL DEFAULT 'gpt-4o-mini',
      elevenlabs_agent_id TEXT NOT NULL DEFAULT '',
      elevenlabs_phone_number_id TEXT NOT NULL DEFAULT '',
      elevenlabs_voice_id TEXT NOT NULL DEFAULT '',
      twilio_from_number TEXT NOT NULL DEFAULT '',
      agent_name TEXT NOT NULL DEFAULT 'Alex',
      agent_persona TEXT NOT NULL DEFAULT '',
      sms_template_first_touch TEXT NOT NULL DEFAULT '',
      calling_hours_start TEXT NOT NULL DEFAULT '09:00',
      calling_hours_end TEXT NOT NULL DEFAULT '19:00',
      timezone TEXT NOT NULL DEFAULT 'America/New_York',
      max_daily_calls INTEGER NOT NULL DEFAULT 25,
      max_attempts_per_lead INTEGER NOT NULL DEFAULT 3,
      record_calls BOOLEAN NOT NULL DEFAULT TRUE,
      voice_engine TEXT NOT NULL DEFAULT 'standard',
      hd_voice TEXT NOT NULL DEFAULT 'marin',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE ai_outreach_settings ADD COLUMN IF NOT EXISTS voice_engine TEXT NOT NULL DEFAULT 'standard';
    ALTER TABLE ai_outreach_settings ADD COLUMN IF NOT EXISTS hd_voice TEXT NOT NULL DEFAULT 'marin';
    ALTER TABLE ai_outreach_settings ADD COLUMN IF NOT EXISTS max_concurrent_calls INTEGER NOT NULL DEFAULT 1;

    CREATE TABLE IF NOT EXISTS ai_outreach_queue (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_phone TEXT NOT NULL DEFAULT '',
      client_email TEXT NOT NULL DEFAULT '',
      pipeline_stage TEXT NOT NULL DEFAULT 'new_lead',
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_attempt_at TIMESTAMPTZ,
      next_attempt_at TIMESTAMPTZ,
      last_error TEXT NOT NULL DEFAULT '',
      lease_token TEXT NOT NULL DEFAULT '',
      lease_expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_id, client_id)
    );

    ALTER TABLE ai_outreach_queue ADD COLUMN IF NOT EXISTS lease_token TEXT NOT NULL DEFAULT '';
    ALTER TABLE ai_outreach_queue ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ;

    CREATE TABLE IF NOT EXISTS ai_outreach_calls (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      client_id TEXT,
      client_name TEXT NOT NULL DEFAULT 'Unknown',
      client_phone TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT 'simulation',
      external_call_id TEXT NOT NULL DEFAULT '',
      dispatch_key TEXT,
      direction TEXT NOT NULL DEFAULT 'outbound',
      status TEXT NOT NULL DEFAULT 'queued',
      duration_sec INTEGER NOT NULL DEFAULT 0,
      recording_url TEXT NOT NULL DEFAULT '',
      transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
      summary TEXT NOT NULL DEFAULT '',
      sentiment TEXT NOT NULL DEFAULT 'neutral',
      next_action TEXT NOT NULL DEFAULT '',
      extracted_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      reserved_credits INTEGER NOT NULL DEFAULT 0,
      reserved_from_monthly INTEGER NOT NULL DEFAULT 0,
      reserved_from_addon INTEGER NOT NULL DEFAULT 0,
      billed_credits INTEGER NOT NULL DEFAULT 0,
      settlement_shortfall INTEGER NOT NULL DEFAULT 0,
      settlement_status TEXT NOT NULL DEFAULT 'pending',
      billing_settled_at TIMESTAMPTZ,
      lease_token TEXT NOT NULL DEFAULT '',
      lease_expires_at TIMESTAMPTZ,
      reconcile_reason TEXT NOT NULL DEFAULT '',
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS dispatch_key TEXT;
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS reserved_credits INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS reserved_from_monthly INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS reserved_from_addon INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS billed_credits INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS settlement_shortfall INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS settlement_status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS billing_settled_at TIMESTAMPTZ;
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS lease_token TEXT NOT NULL DEFAULT '';
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ;
    ALTER TABLE ai_outreach_calls ADD COLUMN IF NOT EXISTS reconcile_reason TEXT NOT NULL DEFAULT '';

    CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_outreach_calls_dispatch_key
      ON ai_outreach_calls(dispatch_key)
      WHERE dispatch_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_ai_outreach_calls_owner_status
      ON ai_outreach_calls(owner_id, status);
    CREATE INDEX IF NOT EXISTS idx_ai_outreach_calls_external_id
      ON ai_outreach_calls(external_call_id)
      WHERE external_call_id <> '';

    CREATE TABLE IF NOT EXISTS ai_outreach_admission_control (
      id TEXT PRIMARY KEY,
      global_max_concurrent INTEGER NOT NULL DEFAULT 10,
      cps_limit NUMERIC(6, 2) NOT NULL DEFAULT 1,
      next_dispatch_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    INSERT INTO ai_outreach_admission_control (id, global_max_concurrent, cps_limit)
    VALUES ('global', 10, 1)
    ON CONFLICT (id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS ai_outreach_webhook_events (
      provider TEXT NOT NULL,
      event_key TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'processing',
      call_id TEXT,
      owner_id TEXT,
      summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ,
      PRIMARY KEY (provider, event_key)
    );

    CREATE TABLE IF NOT EXISTS ai_outreach_messages (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      client_id TEXT,
      client_name TEXT NOT NULL DEFAULT '',
      client_phone TEXT NOT NULL,
      direction TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'sms',
      body TEXT NOT NULL,
      ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'queued',
      external_message_id TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS ai_daily_briefings (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      briefing_date TEXT NOT NULL,
      summary TEXT NOT NULL,
      highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
      suggested_tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS phone_number_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      user_email TEXT NOT NULL DEFAULT '',
      business_name TEXT NOT NULL DEFAULT '',
      preferred_area_code TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      use_case_notes TEXT NOT NULL DEFAULT '',
      assigned_number TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function getProviderStatus() {
  return {
    openai: Boolean(process.env.OPENAI_API_KEY),
    elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
    twilio: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_FROM_NUMBER
    ),
    webhookSecret: Boolean(process.env.AI_OUTREACH_WEBHOOK_SECRET),
  };
}

function mapSettings(row) {
  if (!row) {
    return {
      enabled: false,
      autoDialEnabled: false,
      autoSmsEnabled: true,
      triggerStage: 'new_lead',
      fallbackStage: 'follow_up',
      openaiModel: 'gpt-4o-mini',
      elevenlabsAgentId: process.env.ELEVENLABS_AGENT_ID || '',
      elevenlabsPhoneNumberId: process.env.ELEVENLABS_PHONE_NUMBER_ID || '',
      elevenlabsVoiceId: process.env.ELEVENLABS_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL',
      twilioFromNumber: process.env.TWILIO_FROM_NUMBER || '',
      agentName: 'Alex',
      agentPersona: DEFAULT_PERSONA,
      smsTemplateFirstTouch: DEFAULT_SMS_TEMPLATE,
      callingHoursStart: '09:00',
      callingHoursEnd: '19:00',
      timezone: 'America/New_York',
      maxDailyCalls: 25,
      maxAttemptsPerLead: 3,
      maxConcurrentCalls: 1,
      recordCalls: true,
      voiceEngine: 'standard',
      hdVoice: 'marin',
    };
  }
  return {
    enabled: row.enabled,
    autoDialEnabled: row.auto_dial_enabled,
    autoSmsEnabled: row.auto_sms_enabled,
    triggerStage: row.trigger_stage,
    fallbackStage: row.fallback_stage,
    openaiModel: row.openai_model,
    elevenlabsAgentId: row.elevenlabs_agent_id,
    elevenlabsPhoneNumberId: row.elevenlabs_phone_number_id,
    elevenlabsVoiceId: row.elevenlabs_voice_id,
    twilioFromNumber: row.twilio_from_number || process.env.TWILIO_FROM_NUMBER || '',
    agentName: row.agent_name || 'Alex',
    agentPersona: row.agent_persona || DEFAULT_PERSONA,
    smsTemplateFirstTouch: row.sms_template_first_touch || DEFAULT_SMS_TEMPLATE,
    callingHoursStart: row.calling_hours_start,
    callingHoursEnd: row.calling_hours_end,
    timezone: row.timezone,
    maxDailyCalls: row.max_daily_calls,
    maxAttemptsPerLead: row.max_attempts_per_lead,
    maxConcurrentCalls: 1, // Parallel calling remains unavailable pending provider and database qualification.
    recordCalls: row.record_calls,
    voiceEngine: row.voice_engine || 'standard',
    hdVoice: row.hd_voice || 'marin',
    updatedAt: row.updated_at,
  };
}

function renderTemplate(template, vars) {
  return String(template || '').replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}

async function callOpenAI(model, messages, jsonMode = false) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const body = {
    model: model || 'gpt-4o-mini',
    messages,
    temperature: 0.4,
  };
  if (jsonMode) body.response_format = { type: 'json_object' };

  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`OpenAI API error (${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  return data.choices?.[0]?.message?.content || '';
}

async function summarizeTranscript({ model, clientName, transcript }) {
  const analysis = analyzeCallTranscript(transcript);
  const formatted = (Array.isArray(transcript) ? transcript : [])
    .map((t) => `${t.role === 'agent' ? 'Agent' : 'Client'}: ${t.text}`)
    .join('\n');

  if (!formatted.trim()) {
    return {
      summary: 'No transcript captured yet.',
      sentiment: 'neutral',
      nextAction: 'Follow up with a short SMS.',
      extractedData: analysis,
    };
  }

  if (process.env.OPENAI_API_KEY) {
    const raw = await callOpenAI(
      model,
      [
        {
          role: 'system',
          content:
            'Summarize this life insurance outreach call. Return strict JSON with keys: ' +
            '"summary" (2-3 crisp sentences), "sentiment" ("positive"|"neutral"|"hesitant"|"negative"), ' +
            '"nextAction" (one clear follow-up step), and "extractedData" (object with optional coverageGoal, bestCallbackTime, budgetMentioned, objections, appointmentBooked, optOutRequested).',
        },
        { role: 'user', content: `Client: ${clientName}\n\nTranscript:\n${formatted}` },
      ],
      true
    );
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const parsedExtracted = parsed.extractedData && typeof parsed.extractedData === 'object' ? parsed.extractedData : {};
        return {
          summary: String(parsed.summary || '').trim(),
          sentiment: ['positive', 'neutral', 'hesitant', 'negative'].includes(parsed.sentiment)
            ? parsed.sentiment
            : 'neutral',
          nextAction: analysis.optOutRequested
            ? 'Do not contact again. Lead marked opted out (DNC).'
            : String(parsed.nextAction || '').trim(),
          extractedData: {
            ...analysis,
            ...parsedExtracted,
            optOutRequested: Boolean(analysis.optOutRequested || parsedExtracted.optOutRequested),
            appointmentBooked: Boolean(analysis.appointmentBooked || parsedExtracted.appointmentBooked),
            objectionsDetected: Array.from(
              new Set([
                ...(Array.isArray(analysis.objectionsDetected) ? analysis.objectionsDetected : []),
                ...(Array.isArray(parsedExtracted.objections) ? parsedExtracted.objections : []),
              ])
            ),
          },
        };
      } catch {
        // Fall through to structured fallback
      }
    }
  }

  // Smart local summary when OPENAI_API_KEY is not configured yet
  const clientTurns = (Array.isArray(transcript) ? transcript : []).filter((t) => t.role === 'client');
  const firstClientLine = clientTurns[0]?.text ? ` Client opened with: "${clientTurns[0].text.slice(0, 90)}".` : '';
  const lastClientLine =
    clientTurns.length > 1 && clientTurns[clientTurns.length - 1]?.text
      ? ` Final response: "${clientTurns[clientTurns.length - 1].text.slice(0, 90)}".`
      : '';
  const sentiment = analysis.optOutRequested
    ? 'negative'
    : analysis.appointmentBooked
      ? 'positive'
      : analysis.objectionsDetected.length > 0
        ? 'hesitant'
        : 'neutral';
  const nextAction = analysis.optOutRequested
    ? 'Do not contact again. Lead marked opted out (DNC).'
    : analysis.appointmentBooked
      ? 'Confirm the scheduled 10-minute review call and send a reminder text.'
      : analysis.callbackRequested
        ? 'Send a short follow-up text with two callback time options.'
        : 'Review the recording & transcript, then follow up to confirm the best callback time.';
  return {
    summary: `Call completed with ${clientName} (${transcript.length} turns).${firstClientLine}${lastClientLine}`.trim(),
    sentiment,
    nextAction,
    extractedData: { ...analysis, mode: 'local_summary' },
  };
}

async function generateSmsDraft({ model, settings, clientName, history, inboundText }) {
  const firstName = String(clientName || 'there').split(/\s+/)[0];
  if (process.env.OPENAI_API_KEY) {
    const convo = (history || [])
      .slice(-8)
      .map((m) => `${m.direction === 'inbound' ? 'Client' : 'Agent'}: ${m.body}`)
      .join('\n');
    const content = await callOpenAI(model, [
      {
        role: 'system',
        content:
          `${settings.agentPersona}\n` +
          `Write a single natural, warm SMS reply (max 280 chars). Never ask for SSN or bank details, and never give licensed insurance advice (do not recommend a specific policy, coverage amount, or cancelling existing coverage — hand those to the licensed agent). ` +
          `Sign off casually as ${settings.agentName} only when introducing yourself.`,
      },
      {
        role: 'user',
        content:
          `Client name: ${clientName}\nRecent SMS thread:\n${convo || '(none)'}\n` +
          (inboundText ? `Latest client message: "${inboundText}"\n` : 'Write the next helpful follow-up text.'),
      },
    ]);
    if (content) return content.trim().slice(0, 320);
  }

  if (inboundText) {
    return `Thanks for getting back to me, ${firstName}! Happy to walk through a few quick options whenever works best for you — would later today or tomorrow morning be easier?`;
  }
  return renderTemplate(settings.smsTemplateFirstTouch || DEFAULT_SMS_TEMPLATE, {
    firstName,
    agentName: settings.agentName || 'Alex',
  });
}

async function placeElevenLabsOutboundCall({
  settings,
  toNumber,
  clientName,
  clientId,
  clientData = null,
  ownerName = '',
  agencyName = '',
}) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const callContext = buildCallContext({
    agentName: settings.agentName || 'Alex',
    ownerName,
    agencyName,
    clientName,
    clientData,
    recordCalls: settings.recordCalls,
    customPersona: settings.agentPersona,
  });
  const openingLine = buildOpeningLine(callContext);
  const systemPlaybook = buildOutreachSystemPrompt(callContext);

  if (!apiKey || !settings.elevenlabsAgentId || !settings.elevenlabsPhoneNumberId) {
    return {
      provider: 'simulation',
      externalCallId: makeId('simcall'),
      status: 'completed',
      durationSec: 47,
      recordingUrl: '',
      transcript: [
        {
          role: 'agent',
          text: openingLine,
          ts: new Date().toISOString(),
        },
        {
          role: 'client',
          text: 'Hey, I am just stepping into a meeting—can you text me the times you are free tomorrow?',
          ts: new Date().toISOString(),
        },
        {
          role: 'agent',
          text: `Of course, ${callContext.firstName} — I won't keep you. I'll text two easy times for a quick 10-minute call with ${callContext.spokenOwnerName}: later today at 4 or tomorrow morning at 10.`,
          ts: new Date().toISOString(),
        },
      ],
    };
  }

  const resp = await fetch('https://api.elevenlabs.io/v1/convai/twilio/outbound-call', {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      agent_id: settings.elevenlabsAgentId,
      agent_phone_number_id: settings.elevenlabsPhoneNumberId,
      to_number: toNumber,
      conversation_initiation_client_data: {
        dynamic_variables: {
          client_name: callContext.clientName,
          client_first_name: callContext.firstName,
          client_id: clientId || '',
          agent_name: callContext.agentName,
          owner_name: callContext.spokenOwnerName,
          agency_name: callContext.agencyName,
          client_state: callContext.state,
          coverage_goal: callContext.coverageGoal,
          lead_source: callContext.leadSource,
          record_calls: callContext.recordCalls ? 'true' : 'false',
          opening_line: openingLine,
          system_playbook: systemPlaybook,
        },
      },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`ElevenLabs outbound call failed (${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  return {
    provider: 'elevenlabs',
    externalCallId: data.conversation_id || data.callSid || makeId('el'),
    status: 'ringing',
    durationSec: 0,
    recordingUrl: '',
    transcript: [],
  };
}

async function sendTwilioSms({ fromNumber, toNumber, body }) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = fromNumber || process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    return { status: 'sent', externalMessageId: makeId('simsms'), simulated: true };
  }

  const params = new URLSearchParams({ From: from, To: toNumber, Body: body });
  const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Twilio SMS failed (${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  return { status: data.status || 'queued', externalMessageId: data.sid || makeId('sms'), simulated: false };
}

function isOwnerUser(user) {
  return (
    String(user?.email || '').toLowerCase() === 'julylan.johnson@gmail.com'
  );
}

function requireProAccess(pool) {
  return async (req, res, next) => {
    if (isOwnerUser(req.user)) return next();
    const allowed = await userHasProAccess(pool, req.user);
    if (!allowed) {
      return res.status(403).json({
        error: 'AI Outreach requires Growth ($99/month) or higher. Upgrade in Billing.',
      });
    }
    next();
  };
}

export function normalizePhone(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const digits = s.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return `+${digits}`;
}

export const TERMINAL_CALL_STATUSES = new Set(['completed', 'voicemail', 'no_answer', 'failed']);
export const ACTIVE_CALL_STATUSES = ['queued', 'ringing', 'in_progress', 'unknown'];
export const CALL_STATUS_RANK = {
  queued: 0,
  unknown: 1,
  ringing: 1,
  in_progress: 2,
  completed: 3,
  voicemail: 3,
  no_answer: 3,
  failed: 3,
};

export function canTransitionCallStatus(currentStatus, nextStatus, { answeredBy = '' } = {}) {
  const cur = String(currentStatus || 'queued').toLowerCase();
  const nxt = String(nextStatus || '').toLowerCase();
  if (!(nxt in CALL_STATUS_RANK)) return false;
  if (cur === nxt) return true;
  if (TERMINAL_CALL_STATUSES.has(cur)) {
    // Allow completing call metadata as voicemail if machine detection arrives after generic completed
    if (cur === 'completed' && nxt === 'voicemail' && /^(machine|fax)/i.test(String(answeredBy || ''))) {
      return true;
    }
    return false;
  }
  const curRank = CALL_STATUS_RANK[cur] ?? 0;
  const nxtRank = CALL_STATUS_RANK[nxt] ?? 0;
  // Never regress from in_progress back to ringing/queued, or ringing back to queued
  return nxtRank >= curRank;
}

export function verifySharedWebhookSecret(headerVal, secret) {
  const expected = String(secret || '').trim();
  if (!expected) return true;
  const actual = String(headerVal || '').trim();
  if (!actual) return false;
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyTwilioSignature(url, params, authToken, signatureHeader) {
  const token = String(authToken || '').trim();
  const sig = String(signatureHeader || '').trim();
  if (!token || !sig || !url) return false;
  const keys = Object.keys(params || {}).sort();
  let data = String(url);
  for (const k of keys) {
    const val = params[k];
    if (val !== undefined && val !== null) data += k + String(val);
  }
  const expected = crypto.createHmac('sha1', token).update(data, 'utf8').digest('base64');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function isAmbiguousProviderError(err) {
  if (!err) return false;
  if (err.ambiguous === true) return true;
  if (err.safeToRetry === true || err.safeToRefund === true) return false;
  const status = Number(err.status ?? err.statusCode ?? 0);
  if (status >= 400 && status < 500) return false; // 400/401/403/404/422/429 rejected before call start
  if (status === 503) return false;
  if (status === 502 || status === 504 || status === 408) return true;
  const msg = `${err.name || ''} ${err.code || ''} ${err.message || ''}`;
  return /abort|timeout|etimedout|econnreset|socket hang up|network|und_err/i.test(msg);
}

export function isWithinCallingHours(settings, now = new Date()) {
  try {
    const tz = settings.timezone || 'America/New_York';
    const hhmm = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
    const start = String(settings.callingHoursStart || '09:00');
    const end = String(settings.callingHoursEnd || '19:00');
    return hhmm >= start && hhmm <= end;
  } catch {
    return true;
  }
}

export function calculateBillableCallCredits(durationSec, perMinRate = CREDIT_COSTS.ai_call_per_min, finalStatus = 'completed') {
  const secs = Math.max(0, Number(durationSec) || 0);
  const st = String(finalStatus || 'completed').toLowerCase();
  const rate = Math.max(1, Number(perMinRate) || CREDIT_COSTS.ai_call_per_min);
  if (secs <= 0 && (st === 'failed' || st === 'no_answer' || st === 'canceled')) {
    return 0;
  }
  const mins = Math.max(1, Math.ceil(secs / 60));
  return mins * rate;
}

export function calculateExtraCallCredits(durationSec, reservedCredits = CREDIT_COSTS.ai_call_per_min, perMinRate = CREDIT_COSTS.ai_call_per_min) {
  const total = calculateBillableCallCredits(durationSec, perMinRate, 'completed');
  return Math.max(0, total - Math.max(0, Number(reservedCredits) || 0));
}

function getCallPerMinRate(providerOrEngine) {
  return providerOrEngine === 'iagent_voice_hd' || providerOrEngine === 'hd'
    ? CREDIT_COSTS.ai_call_hd_per_min
    : CREDIT_COSTS.ai_call_per_min;
}

async function claimOutreachWebhookEvent(pool, { provider, eventKey, eventType = '' }) {
  if (!pool || !provider || !eventKey) return { claimed: true };
  const r = await pool.query(
    `
    INSERT INTO ai_outreach_webhook_events (provider, event_key, event_type, status)
    VALUES ($1, $2, $3, 'processing')
    ON CONFLICT (provider, event_key) DO NOTHING
    RETURNING event_key
    `,
    [String(provider), String(eventKey), String(eventType)]
  );
  if (r.rowCount > 0) return { claimed: true };
  const existing = await pool.query(
    `SELECT status FROM ai_outreach_webhook_events WHERE provider = $1 AND event_key = $2 LIMIT 1`,
    [String(provider), String(eventKey)]
  );
  const st = existing.rows[0]?.status || 'processed';
  if (st === 'failed') {
    const retry = await pool.query(
      `UPDATE ai_outreach_webhook_events SET status = 'processing'
       WHERE provider = $1 AND event_key = $2 AND status = 'failed'
       RETURNING event_key`,
      [String(provider), String(eventKey)]
    );
    if (retry.rowCount > 0) return { claimed: true, retried: true };
  }
  return { claimed: false, existingStatus: st };
}

async function finishOutreachWebhookEvent(pool, { provider, eventKey, status = 'processed', callId = null, ownerId = null, summary = {} }) {
  if (!pool || !provider || !eventKey) return;
  await pool.query(
    `
    UPDATE ai_outreach_webhook_events
    SET status = $1,
        call_id = COALESCE($2, call_id),
        owner_id = COALESCE($3, owner_id),
        summary = $4::jsonb,
        processed_at = NOW()
    WHERE provider = $5 AND event_key = $6
    `,
    [String(status), callId || null, ownerId || null, JSON.stringify(summary || {}), String(provider), String(eventKey)]
  );
}

/**
 * Idempotently settles credits for a finished call against its actual duration and voice engine rate.
 * - Non-connected failed/no_answer calls (durationSec === 0) refund the reservation.
 * - Longer calls charge only the delta above reserved_credits, never going negative (shortfall recorded).
 * - Duplicate/out-of-order invocations are no-ops once settled.
 */
export async function settleCallCredits(pool, callRef, { durationSec = 0, finalStatus = 'completed', user = null } = {}) {
  const callId = typeof callRef === 'string' ? callRef : callRef?.id;
  if (!pool || !callId) return { settled: false, reason: 'missing_call_id' };

  const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
  const releaseClient = client !== pool && typeof client?.release === 'function';
  let lockedRow = null;
  let settlePlan = null;

  try {
    if (releaseClient) await client.query('BEGIN');
    const q = await client.query(`SELECT * FROM ai_outreach_calls WHERE id = $1 FOR UPDATE`, [callId]);
    if (!q.rowCount) {
      if (releaseClient) await client.query('ROLLBACK');
      return { settled: false, reason: 'not_found' };
    }
    lockedRow = q.rows[0];
    if (lockedRow.billing_settled_at) {
      if (releaseClient) await client.query('COMMIT');
      return {
        settled: false,
        duplicate: true,
        settlementStatus: lockedRow.settlement_status,
        billedCredits: Number(lockedRow.billed_credits) || 0,
        shortfall: Number(lockedRow.settlement_shortfall) || 0,
      };
    }

    const effectiveDuration = Math.max(0, Math.round(Math.max(Number(durationSec) || 0, Number(lockedRow.duration_sec) || 0)));
    const effectiveStatus = String(finalStatus || lockedRow.status || 'completed').toLowerCase();
    const rate = getCallPerMinRate(lockedRow.provider);
    const reserved = Math.max(0, Number(lockedRow.reserved_credits) || 0);
    const billable = calculateBillableCallCredits(effectiveDuration, rate, effectiveStatus);
    const delta = billable - reserved;

    // Mark settling state atomically inside the lock before releasing so concurrent webhooks cannot double-settle.
    await client.query(
      `UPDATE ai_outreach_calls
       SET billing_settled_at = NOW(),
           billed_credits = $1,
           settlement_status = $2,
           settlement_shortfall = 0
       WHERE id = $3`,
      [billable, delta === 0 ? 'settled_exact' : delta > 0 ? 'settling_charge' : 'settling_refund', callId]
    );
    if (releaseClient) await client.query('COMMIT');

    settlePlan = {
      callId,
      ownerId: lockedRow.owner_id,
      provider: lockedRow.provider,
      durationSec: effectiveDuration,
      finalStatus: effectiveStatus,
      reserved,
      reservedFromMonthly: Number(lockedRow.reserved_from_monthly) || 0,
      reservedFromAddon: Number(lockedRow.reserved_from_addon) || 0,
      billable,
      delta,
    };
  } catch (err) {
    if (releaseClient) await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    if (releaseClient) client.release();
  }

  let billingUser = user;
  if (!billingUser?.id) {
    const uq = await pool.query(`SELECT id, role, email FROM users WHERE id = $1 LIMIT 1`, [settlePlan.ownerId]);
    billingUser = uq.rows[0] || { id: settlePlan.ownerId, role: 'agent', email: '' };
  }

  let billedCredits = settlePlan.billable;
  let shortfall = 0;
  let settlementStatus = 'settled_exact';

  if (settlePlan.delta > 0) {
    const chargeRes = await consumeCredits(pool, billingUser, {
      action: settlePlan.provider === 'iagent_voice_hd' ? 'ai_call_hd_settlement' : 'ai_call_settlement',
      amount: settlePlan.delta,
      allowPartialShortfall: true,
      idempotencyKey: `call_settle:${settlePlan.callId}`,
      meta: {
        callId: settlePlan.callId,
        durationSec: settlePlan.durationSec,
        reservedCredits: settlePlan.reserved,
        billableCredits: settlePlan.billable,
      },
    });
    shortfall = Number(chargeRes.shortfall) || 0;
    billedCredits = settlePlan.reserved + (Number(chargeRes.deducted) || 0);
    settlementStatus = shortfall > 0 ? 'settled_shortfall' : 'settled_charged';
  } else if (settlePlan.delta < 0) {
    const refundAmt = Math.abs(settlePlan.delta);
    await refundCredits(pool, billingUser, {
      action: settlePlan.billable === 0 ? 'ai_call_refund' : 'ai_call_settlement_refund',
      amount: refundAmt,
      idempotencyKey: `call_refund:${settlePlan.callId}`,
      preferMonthly: settlePlan.reservedFromMonthly,
      preferAddon: settlePlan.reservedFromAddon,
      meta: {
        callId: settlePlan.callId,
        durationSec: settlePlan.durationSec,
        finalStatus: settlePlan.finalStatus,
        reservedCredits: settlePlan.reserved,
      },
    });
    billedCredits = settlePlan.billable;
    settlementStatus = settlePlan.billable === 0 ? 'refunded' : 'settled_refunded';
  }

  await pool.query(
    `UPDATE ai_outreach_calls
     SET billed_credits = $1,
         settlement_shortfall = $2,
         settlement_status = $3
     WHERE id = $4`,
    [billedCredits, shortfall, settlementStatus, settlePlan.callId]
  );

  return {
    settled: true,
    callId: settlePlan.callId,
    reservedCredits: settlePlan.reserved,
    billableCredits: settlePlan.billable,
    billedCredits,
    delta: settlePlan.delta,
    shortfall,
    settlementStatus,
  };
}

/**
 * Atomically claims the next eligible pending lead using FOR UPDATE SKIP LOCKED + lease.
 * Prevents duplicate selection by concurrent run-next requests, scheduler ticks, or replicas.
 */
export async function claimNextQueueLead(pool, { ownerId, maxAttempts = 3, leaseMs = 120_000, now = new Date() }) {
  const leaseToken = makeId('lease');
  const leaseExpiresAt = new Date(now.getTime() + leaseMs).toISOString();
  const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
  const releaseClient = client !== pool && typeof client?.release === 'function';

  try {
    if (releaseClient) await client.query('BEGIN');
    const q = await client.query(
      `
      SELECT * FROM ai_outreach_queue q
      WHERE q.owner_id = $1
        AND q.status = 'pending'
        AND q.attempts < $2
        AND (q.next_attempt_at IS NULL OR q.next_attempt_at <= $3::timestamptz)
        AND NOT EXISTS (
          SELECT 1 FROM ai_outreach_calls c
          WHERE c.owner_id = q.owner_id
            AND c.status IN ('queued','ringing','in_progress','unknown')
            AND (
              (q.client_id <> '' AND c.client_id = q.client_id)
              OR (q.client_phone <> '' AND c.client_phone = q.client_phone)
            )
        )
      ORDER BY q.created_at ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
      `,
      [ownerId, Math.max(1, Number(maxAttempts) || 3), now.toISOString()]
    );
    if (!q.rowCount) {
      if (releaseClient) await client.query('COMMIT');
      return null;
    }
    const item = q.rows[0];
    const upd = await client.query(
      `
      UPDATE ai_outreach_queue
      SET status = 'calling',
          attempts = attempts + 1,
          lease_token = $1,
          lease_expires_at = $2::timestamptz,
          last_attempt_at = $3::timestamptz,
          updated_at = $3::timestamptz
      WHERE id = $4 AND status = 'pending'
      RETURNING *
      `,
      [leaseToken, leaseExpiresAt, now.toISOString(), item.id]
    );
    if (releaseClient) await client.query('COMMIT');
    return upd.rows[0] || null;
  } catch (err) {
    if (releaseClient) await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    if (releaseClient) client.release();
  }
}

async function releaseQueueLease(pool, queueItemId, leaseToken, { status = 'pending', error = '', retryAfterMs = 0, decrementAttempt = false, now = new Date() } = {}) {
  if (!queueItemId) return;
  const nextAttemptAt = retryAfterMs > 0 ? new Date(now.getTime() + retryAfterMs).toISOString() : null;
  await pool.query(
    `
    UPDATE ai_outreach_queue
    SET status = $1,
        lease_token = '',
        lease_expires_at = NULL,
        last_error = $2,
        next_attempt_at = $3::timestamptz,
        attempts = CASE WHEN $4 THEN GREATEST(0, attempts - 1) ELSE attempts END,
        updated_at = $5::timestamptz
    WHERE id = $6 AND ($7 = '' OR lease_token = $7)
    `,
    [status, String(error || '').slice(0, 300), nextAttemptAt, Boolean(decrementAttempt), now.toISOString(), queueItemId, leaseToken || '']
  );
}

/**
 * Unified admission + credit reservation + dispatch pipeline for manual, run-next, and scheduler calls.
 * Supports dependency injection via `deps` for deterministic offline testing with zero network access.
 */
export async function admitAndStartOutboundCall(pool, {
  user,
  ownerId,
  settings,
  clientId = null,
  clientName = 'Lead',
  clientPhone = '',
  queueItemId = null,
  leaseToken = '',
  dispatchKey = null,
  source = 'manual',
  deps = {},
  now = new Date(),
}) {
  const normalizedPhone = normalizePhone(clientPhone);
  if (!normalizedPhone) {
    if (queueItemId) {
      await releaseQueueLease(pool, queueItemId, leaseToken, {
        status: 'failed',
        error: 'Missing phone number',
        now,
      });
    }
    return { ok: false, status: 400, code: 'missing_phone', error: 'Client phone number is required to place an AI call.' };
  }

  const effectiveOwnerId = ownerId || user?.id;
  const billingUser = user?.id ? user : { id: effectiveOwnerId, role: 'agent', email: '' };
  const isHd = settings.voiceEngine === 'hd';
  const reserveRate = isHd ? CREDIT_COSTS.ai_call_hd_per_min : CREDIT_COSTS.ai_call_per_min;
  const initialProvider = isHd ? 'iagent_voice_hd' : (process.env.ELEVENLABS_API_KEY ? 'elevenlabs' : 'simulation');
  const maxConcurrentForOwner = Math.max(1, Math.min(10, Number(deps.ownerMaxConcurrent ?? 1) || 1));
  const globalMaxOverride = deps.globalMaxConcurrent ?? (process.env.AI_OUTREACH_GLOBAL_MAX_CONCURRENT ? Number(process.env.AI_OUTREACH_GLOBAL_MAX_CONCURRENT) : null);
  const cpsOverride = deps.cpsLimit ?? (process.env.AI_OUTREACH_CPS_LIMIT ? Number(process.env.AI_OUTREACH_CPS_LIMIT) : null);
  const callId = makeId('call');
  const finalDispatchKey = dispatchKey || `${source}:${effectiveOwnerId}:${queueItemId || normalizedPhone}:${makeId('dk')}`;
  const callLeaseToken = leaseToken || makeId('cl');
  const leaseExpiresAt = new Date(now.getTime() + (deps.leaseMs || 300_000)).toISOString();

  // Re-check unified cross-channel DNC suppression immediately before slot admission (covers voice/SMS/campaign/CRM opt-outs).
  const suppressed = await isSuppressed(pool, {
    ownerId: effectiveOwnerId,
    clientId: clientId || '',
    phone: normalizedPhone || String(clientPhone).trim(),
  });
  if (suppressed) {
    if (queueItemId) {
      await releaseQueueLease(pool, queueItemId, leaseToken, { status: 'opted_out', error: 'Recipient opted out', decrementAttempt: true, now });
    }
    return { ok: false, status: 409, code: 'opted_out', error: 'Recipient has opted out and cannot be dialed.' };
  }

  // Atomic admission control transaction (locks global row + owner settings row).
  const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
  const releaseClient = client !== pool && typeof client?.release === 'function';
  let slotAdmitted = false;

  try {
    if (releaseClient) await client.query('BEGIN');

    // Lock global admission control row
    await client.query(
      `INSERT INTO ai_outreach_admission_control (id, global_max_concurrent, cps_limit, next_dispatch_at)
       VALUES ('global', 10, 1, $1::timestamptz)
       ON CONFLICT (id) DO NOTHING`,
      [now.toISOString()]
    );
    const ctrlQ = await client.query(
      `SELECT * FROM ai_outreach_admission_control WHERE id = 'global' FOR UPDATE`
    );
    const ctrl = ctrlQ.rows[0] || { global_max_concurrent: 10, cps_limit: 1, next_dispatch_at: now };
    const globalMax = Math.max(1, Number(globalMaxOverride ?? ctrl.global_max_concurrent) || 10);
    const cpsLimit = Math.max(0.1, Number(cpsOverride ?? ctrl.cps_limit) || 1);

    // Lock owner row to serialize per-tenant concurrency & daily cap checks
    await client.query(
      `INSERT INTO ai_outreach_settings (owner_id, updated_at) VALUES ($1, NOW()) ON CONFLICT (owner_id) DO NOTHING`,
      [effectiveOwnerId]
    );
    await client.query(`SELECT owner_id FROM ai_outreach_settings WHERE owner_id = $1 FOR UPDATE`, [effectiveOwnerId]);

    // Check duplicate active call for same recipient under this owner
    const dupRecipientQ = await client.query(
      `SELECT id FROM ai_outreach_calls
       WHERE owner_id = $1 AND status IN ('queued','ringing','in_progress','unknown')
         AND (client_phone = $2 OR ($3 <> '' AND client_id = $3))
       LIMIT 1`,
      [effectiveOwnerId, normalizedPhone, clientId || '']
    );
    if (dupRecipientQ.rowCount > 0) {
      if (releaseClient) await client.query('ROLLBACK');
      if (queueItemId) {
        await releaseQueueLease(pool, queueItemId, leaseToken, { status: 'pending', error: 'Recipient already has active call', decrementAttempt: true, retryAfterMs: 30_000, now });
      }
      return { ok: false, status: 409, code: 'recipient_busy', error: 'Recipient already has an active call in progress.' };
    }

    // Check per-tenant concurrency cap
    const ownerActiveQ = await client.query(
      `SELECT COUNT(*)::int AS count FROM ai_outreach_calls
       WHERE owner_id = $1 AND status IN ('queued','ringing','in_progress','unknown')`,
      [effectiveOwnerId]
    );
    const ownerActive = Number(ownerActiveQ.rows[0]?.count) || 0;
    if (ownerActive >= maxConcurrentForOwner) {
      if (releaseClient) await client.query('ROLLBACK');
      if (queueItemId) {
        await releaseQueueLease(pool, queueItemId, leaseToken, { status: 'pending', error: 'Tenant concurrency cap reached', decrementAttempt: true, retryAfterMs: 10_000, now });
      }
      return { ok: false, status: 429, code: 'tenant_concurrency_cap', error: `Concurrent call limit reached (${ownerActive}/${maxConcurrentForOwner}).`, retryAfterMs: 10_000 };
    }

    // Check global concurrency cap
    const globalActiveQ = await client.query(
      `SELECT COUNT(*)::int AS count FROM ai_outreach_calls
       WHERE status IN ('queued','ringing','in_progress','unknown')`
    );
    const globalActive = Number(globalActiveQ.rows[0]?.count) || 0;
    if (globalActive >= globalMax) {
      if (releaseClient) await client.query('ROLLBACK');
      if (queueItemId) {
        await releaseQueueLease(pool, queueItemId, leaseToken, { status: 'pending', error: 'Global capacity cap reached', decrementAttempt: true, retryAfterMs: 10_000, now });
      }
      return { ok: false, status: 429, code: 'global_concurrency_cap', error: `Platform call capacity reached (${globalActive}/${globalMax}).`, retryAfterMs: 10_000 };
    }

    // Check per-owner daily cap
    const dailyQ = await client.query(
      `SELECT COUNT(*)::int AS count FROM ai_outreach_calls
       WHERE owner_id = $1 AND created_at >= $2::timestamptz - INTERVAL '24 hours' AND status <> 'failed'`,
      [effectiveOwnerId, now.toISOString()]
    );
    const dailyCount = Number(dailyQ.rows[0]?.count) || 0;
    if (dailyCount >= settings.maxDailyCalls) {
      if (releaseClient) await client.query('ROLLBACK');
      if (queueItemId) {
        await releaseQueueLease(pool, queueItemId, leaseToken, { status: 'pending', error: 'Daily call limit reached', decrementAttempt: true, retryAfterMs: 300_000, now });
      }
      return { ok: false, status: 429, code: 'daily_cap', error: `Daily call limit reached (${dailyCount}/${settings.maxDailyCalls}).` };
    }

    // Check global CPS spacing
    const nextDispatchMs = new Date(ctrl.next_dispatch_at || now).getTime();
    const nowMs = now.getTime();
    if (nextDispatchMs > nowMs) {
      const waitMs = nextDispatchMs - nowMs;
      if (releaseClient) await client.query('ROLLBACK');
      if (queueItemId) {
        await releaseQueueLease(pool, queueItemId, leaseToken, { status: 'pending', error: 'CPS pacing', decrementAttempt: true, retryAfterMs: waitMs, now });
      }
      return { ok: false, status: 429, code: 'cps_limited', error: `Call initiation rate limited; retry in ${waitMs}ms.`, retryAfterMs: waitMs };
    }

    const stepMs = Math.ceil(1000 / cpsLimit);
    await client.query(
      `UPDATE ai_outreach_admission_control SET next_dispatch_at = $1::timestamptz, updated_at = $2::timestamptz WHERE id = 'global'`,
      [new Date(nowMs + stepMs).toISOString(), now.toISOString()]
    );

    // Insert call slot row in 'queued' state with UNIQUE dispatch_key before calling external provider
    await client.query(
      `
      INSERT INTO ai_outreach_calls (
        id, owner_id, client_id, client_name, client_phone, provider, external_call_id,
        dispatch_key, direction, status, duration_sec, recording_url, transcript, summary,
        sentiment, next_action, extracted_data, reserved_credits, settlement_status,
        lease_token, lease_expires_at, started_at, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,'',$7,'outbound','queued',0,'','[]'::jsonb,'','neutral','','{}'::jsonb,0,'reserving',$8,$9::timestamptz,$10::timestamptz,$10::timestamptz)
      `,
      [
        callId,
        effectiveOwnerId,
        clientId || null,
        clientName,
        normalizedPhone,
        initialProvider,
        finalDispatchKey,
        callLeaseToken,
        leaseExpiresAt,
        now.toISOString(),
      ]
    );
    if (releaseClient) await client.query('COMMIT');
    slotAdmitted = true;
  } catch (err) {
    if (releaseClient) await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      if (queueItemId) {
        await releaseQueueLease(pool, queueItemId, leaseToken, { status: 'pending', error: 'Duplicate dispatch prevented', decrementAttempt: true, now });
      }
      return { ok: false, status: 409, code: 'duplicate_dispatch', error: 'Duplicate call dispatch prevented.' };
    }
    throw err;
  } finally {
    if (releaseClient) client.release();
  }

  // Reserve credits atomically after admission slot is secured (idempotent per callId).
  const creditCheck = await consumeCredits(pool, billingUser, {
    action: isHd ? (source === 'queue' || source === 'scheduler' ? 'ai_call_queue_hd' : 'ai_call_outbound_hd') : (source === 'queue' || source === 'scheduler' ? 'ai_call_queue' : 'ai_call_outbound'),
    amount: reserveRate,
    idempotencyKey: `call_reserve:${callId}`,
    meta: { callId, clientName, clientPhone: normalizedPhone, voiceEngine: settings.voiceEngine, source },
  });

  if (!creditCheck.allowed) {
    // Release slot immediately so concurrency isn't held by credit failures.
    await pool.query(`DELETE FROM ai_outreach_calls WHERE id = $1`, [callId]);
    if (queueItemId) {
      await releaseQueueLease(pool, queueItemId, leaseToken, {
        status: 'pending',
        error: creditCheck.error || 'Insufficient credits',
        decrementAttempt: true,
        retryAfterMs: 60_000,
        now,
      });
    }
    return { ok: false, status: 402, code: 'insufficient_credits', error: creditCheck.error, billing: creditCheck.billing };
  }

  const reservedFromMonthly = Number(creditCheck.fromMonthly) || 0;
  const reservedFromAddon = Number(creditCheck.fromAddon) || 0;
  await pool.query(
    `UPDATE ai_outreach_calls
     SET reserved_credits = $1,
         reserved_from_monthly = $2,
         reserved_from_addon = $3,
         settlement_status = 'reserved'
     WHERE id = $4`,
    [reserveRate, reservedFromMonthly, reservedFromAddon, callId]
  );

  // Invoke provider (dependency-injected in tests; never leaks network calls when injected)
  const hdFn = deps.placeOpenAIRealtimeOutboundCall || placeOpenAIRealtimeOutboundCall;
  const standardFn = deps.placeElevenLabsOutboundCall || placeElevenLabsOutboundCall;
  const summarizeFn = deps.summarizeTranscript || summarizeTranscript;
  const baseUrl = deps.baseUrl || getAppUrl();

  // Load non-sensitive CRM personalization context + tenant owner identity (fail-soft for mock pools)
  let clientData = null;
  let ownerName = user?.name || '';
  let agencyName = user?.agencyName || user?.agency_name || '';
  try {
    if (clientId) {
      const cQ = await pool.query(`SELECT data FROM clients WHERE id = $1 AND owner_id = $2 LIMIT 1`, [clientId, effectiveOwnerId]);
      if (cQ.rows[0]?.data && typeof cQ.rows[0].data === 'object') clientData = cQ.rows[0].data;
    }
    if (!ownerName || !agencyName) {
      const uQ = await pool.query(`SELECT name, agency_name FROM users WHERE id = $1 LIMIT 1`, [effectiveOwnerId]);
      if (!ownerName && uQ.rows[0]?.name) ownerName = uQ.rows[0].name;
      if (!agencyName && uQ.rows[0]?.agency_name) agencyName = uQ.rows[0].agency_name;
    }
  } catch {
    // Non-fatal: continue with defaults when CRM or user profile lookup is unavailable
  }

  let result;
  try {
    const useHdProvider =
      isHd &&
      (Boolean(deps.placeOpenAIRealtimeOutboundCall) ||
        Boolean(process.env.OPENAI_API_KEY && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN));
    result = useHdProvider
      ? await hdFn({
          callId,
          toNumber: normalizedPhone,
          fromNumber: settings.twilioFromNumber,
          baseUrl,
          recordCalls: settings.recordCalls,
          settings,
          clientName,
          clientId,
          clientData,
          ownerName,
          agencyName,
        })
      : await standardFn({
          callId,
          settings,
          toNumber: normalizedPhone,
          clientName,
          clientId,
          clientData,
          ownerName,
          agencyName,
        });
  } catch (err) {
    const ambiguous = isAmbiguousProviderError(err);
    if (ambiguous) {
      // Timeout/network ambiguity after dispatch: DO NOT refund or retry blindly; hold for reconciliation.
      await pool.query(
        `UPDATE ai_outreach_calls
         SET status = 'unknown',
             settlement_status = 'pending_reconciliation',
             reconcile_reason = $1
         WHERE id = $2`,
        [String(err?.message || 'Ambiguous provider timeout').slice(0, 300), callId]
      );
      if (queueItemId) {
        await releaseQueueLease(pool, queueItemId, leaseToken, {
          status: 'unknown',
          error: `Needs reconciliation: ${err?.message || 'timeout'}`,
          now,
        });
      }
      return {
        ok: false,
        status: 504,
        code: 'ambiguous_provider_timeout',
        callId,
        error: err?.message || 'Provider call timed out; held for reconciliation before retry.',
      };
    }

    // Explicit pre-acceptance rejection (400/401/429/503): fail call, refund reservation idempotently, release queue item.
    await pool.query(
      `UPDATE ai_outreach_calls SET status = 'failed', ended_at = $1::timestamptz, reconcile_reason = $2 WHERE id = $3`,
      [now.toISOString(), String(err?.message || 'Provider rejected').slice(0, 300), callId]
    );
    await settleCallCredits(pool, callId, { durationSec: 0, finalStatus: 'failed', user: billingUser });
    if (queueItemId) {
      const retryAfterMs = Number(err?.retryAfterMs) || (Number(err?.status) === 429 ? 30_000 : 15_000);
      await releaseQueueLease(pool, queueItemId, leaseToken, {
        status: 'pending',
        error: err?.message || 'Provider rejected call',
        retryAfterMs,
        now,
      });
    }
    return {
      ok: false,
      status: Number(err?.status) === 429 ? 429 : 502,
      code: Number(err?.status) === 429 ? 'provider_rate_limited' : 'provider_rejected',
      callId,
      error: err?.message || 'Could not initiate outbound AI call.',
    };
  }

  const finalTranscript = Array.isArray(result.transcript) ? result.transcript : [];
  const summaryData =
    finalTranscript.length > 0
      ? await summarizeFn({
          model: settings.openaiModel,
          clientName,
          transcript: finalTranscript,
        })
      : { summary: '', sentiment: 'neutral', nextAction: '', extractedData: {} };
  const isDone = TERMINAL_CALL_STATUSES.has(String(result.status || '').toLowerCase());

  await pool.query(
    `
    UPDATE ai_outreach_calls
    SET provider = $1,
        external_call_id = $2,
        status = $3,
        duration_sec = $4,
        recording_url = $5,
        transcript = $6::jsonb,
        summary = $7,
        sentiment = $8,
        next_action = $9,
        extracted_data = $10::jsonb,
        ended_at = $11::timestamptz
    WHERE id = $12
    `,
    [
      result.provider || initialProvider,
      String(result.externalCallId || ''),
      result.status || 'ringing',
      Math.max(0, Math.round(Number(result.durationSec) || 0)),
      String(result.recordingUrl || ''),
      JSON.stringify(finalTranscript),
      summaryData.summary || '',
      summaryData.sentiment || 'neutral',
      summaryData.nextAction || '',
      JSON.stringify(summaryData.extractedData || {}),
      isDone ? now.toISOString() : null,
      callId,
    ]
  );

  if (queueItemId) {
    await releaseQueueLease(pool, queueItemId, leaseToken, {
      status: isDone ? (result.status === 'failed' ? 'failed' : 'completed') : 'calling',
      error: '',
      now,
    });
  } else if (clientId) {
    await pool.query(
      `
      UPDATE ai_outreach_queue
      SET status = $1, attempts = attempts + 1, last_attempt_at = $2::timestamptz, last_error = '', updated_at = $2::timestamptz
      WHERE owner_id = $3 AND client_id = $4 AND status <> 'opted_out'
      `,
      [isDone ? 'completed' : 'calling', now.toISOString(), effectiveOwnerId, clientId]
    );
  }

  let settlement = null;
  if (isDone) {
    settlement = await settleCallCredits(pool, callId, {
      durationSec: Number(result.durationSec) || 0,
      finalStatus: result.status,
      user: billingUser,
    });
  }

  return {
    ok: true,
    admitted: slotAdmitted,
    call: { id: callId, dispatchKey: finalDispatchKey, ...result, ...summaryData, reservedCredits: reserveRate, settlement },
  };
}

/**
 * Core Twilio status webhook processor (exported for deterministic offline integration tests).
 * Matches STRICTLY by external_call_id (never OR client_phone), deduplicates deliveries,
 * enforces monotonic status progression, and idempotently settles call credits.
 */
export async function processTwilioStatusWebhook(pool, body = {}, deps = {}) {
  const callSid = String(body.CallSid || '').trim();
  const rawStatus = String(body.CallStatus || '').toLowerCase().trim();
  const answeredBy = String(body.AnsweredBy || '').toLowerCase().trim();
  const hasDurationField = body.CallDuration !== undefined && body.CallDuration !== null && String(body.CallDuration).trim() !== '';
  const durationSec = Math.max(0, Math.round(Number(body.CallDuration || 0) || 0));
  if (!callSid) return { ok: true, skipped: 'no_sid', matched: false };

  const statusMap = {
    queued: 'queued',
    initiated: 'ringing',
    ringing: 'ringing',
    'in-progress': 'in_progress',
    answered: 'in_progress',
    completed: 'completed',
    busy: 'no_answer',
    'no-answer': 'no_answer',
    failed: 'failed',
    canceled: 'failed',
  };
  const isVoicemail = answeredBy.startsWith('machine') || answeredBy === 'fax';
  const nextStatus = isVoicemail && rawStatus === 'completed' ? 'voicemail' : statusMap[rawStatus] || 'ringing';
  const isDone = TERMINAL_CALL_STATUSES.has(nextStatus);
  const eventKey = `${callSid}:${rawStatus}:${answeredBy}:${hasDurationField ? durationSec : 'na'}`;

  const claim = await claimOutreachWebhookEvent(pool, { provider: 'twilio_status', eventKey, eventType: rawStatus });
  if (!claim.claimed) {
    return { ok: true, duplicate: true, matched: false, status: nextStatus, answeredBy: answeredBy || null };
  }

  try {
    const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
    const releaseClient = client !== pool && typeof client?.release === 'function';
    let callRow = null;
    let transitioned = false;
    let previousStatus = '';

    try {
      if (releaseClient) await client.query('BEGIN');
      // STRICT match on external_call_id ONLY — prevents cross-tenant & historical call corruption.
      const q = await client.query(
        `SELECT * FROM ai_outreach_calls WHERE external_call_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [callSid]
      );
      if (!q.rowCount) {
        if (releaseClient) await client.query('COMMIT');
        await finishOutreachWebhookEvent(pool, { provider: 'twilio_status', eventKey, status: 'unmatched', summary: { callSid, rawStatus } });
        return { ok: true, matched: false, status: nextStatus, answeredBy: answeredBy || null };
      }
      callRow = q.rows[0];
      previousStatus = String(callRow.status || 'queued').toLowerCase();

      if (!canTransitionCallStatus(previousStatus, nextStatus, { answeredBy })) {
        if (releaseClient) await client.query('COMMIT');
        await finishOutreachWebhookEvent(pool, {
          provider: 'twilio_status',
          eventKey,
          status: 'ignored_out_of_order',
          callId: callRow.id,
          ownerId: callRow.owner_id,
          summary: { previousStatus, nextStatus, durationSec },
        });
        return { ok: true, matched: true, ignoredOutOfOrder: true, status: previousStatus, answeredBy: answeredBy || null };
      }

      transitioned = previousStatus !== nextStatus;
      const upd = await client.query(
        `
        UPDATE ai_outreach_calls
        SET status = $1,
            duration_sec = GREATEST(duration_sec, $2),
            extracted_data = jsonb_set(COALESCE(extracted_data, '{}'::jsonb), '{answeredBy}', to_jsonb($3::text), true),
            ended_at = CASE WHEN $4 THEN COALESCE(ended_at, NOW()) ELSE ended_at END
        WHERE id = $5
        RETURNING *
        `,
        [nextStatus, durationSec, answeredBy || 'unknown', isDone, callRow.id]
      );
      callRow = upd.rows[0] || callRow;
      if (releaseClient) await client.query('COMMIT');
    } catch (err) {
      if (releaseClient) await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      if (releaseClient) client.release();
    }

    let settlement = null;
    if (isDone && (nextStatus !== 'completed' || durationSec > 0 || hasDurationField)) {
      settlement = await settleCallCredits(pool, callRow.id, {
        durationSec: Math.max(durationSec, Number(callRow.duration_sec) || 0),
        finalStatus: nextStatus,
      });
    }

    if (transitioned && isDone) {
      emitNotificationSafely(pool, {
        userId: callRow.owner_id,
        category: 'inbox',
        eventType: `inbox.call_${nextStatus}`,
        title: `AI call ${nextStatus.replace(/_/g, ' ')}: ${callRow.client_name || callRow.client_phone || 'Lead'}`,
        body: callRow.duration_sec > 0 ? `Duration: ${Math.round(callRow.duration_sec)}s` : 'Open AI Outreach for details.',
        deepLinkTab: 'ai_outreach',
        deepLinkEntityType: 'call',
        deepLinkEntityId: callRow.id,
        severity: nextStatus === 'completed' ? 'success' : nextStatus === 'failed' ? 'warning' : 'info',
      });
    }

    // Missed-Call Text-Back: ONLY on first transition into no_answer/voicemail, and NEVER if recipient opted out.
    let missedCallSmsSent = false;
    if (transitioned && (nextStatus === 'no_answer' || nextStatus === 'voicemail')) {
      const blocked = await isSuppressed(pool, {
        ownerId: callRow.owner_id,
        clientId: callRow.client_id || '',
        phone: callRow.client_phone || '',
      });
      if (!blocked) {
        const stQ = await pool.query(`SELECT * FROM ai_outreach_settings WHERE owner_id = $1 LIMIT 1`, [callRow.owner_id]);
        if (stQ.rowCount > 0 && stQ.rows[0].auto_sms_enabled && callRow.client_phone) {
          const settings = mapSettings(stQ.rows[0]);
          const first = String(callRow.client_name || 'there').split(/\s+/)[0];
          const textBody = `Hi ${first}, sorry I just missed you! This is ${settings.agentName} following up on your coverage request. Is later today or tomorrow easier for a quick 5-minute chat? Reply STOP to opt out.`;
          const smsFn = deps.sendTwilioSms || sendTwilioSms;
          try {
            const sent = await smsFn({
              fromNumber: settings.twilioFromNumber,
              toNumber: callRow.client_phone,
              body: textBody,
            });
            await pool.query(
              `INSERT INTO ai_outreach_messages (id, owner_id, client_id, client_name, client_phone, direction, body, ai_generated, status, external_message_id) VALUES ($1,$2,$3,$4,$5,'outbound',$6,TRUE,$7,$8)`,
              [makeId('msg'), callRow.owner_id, callRow.client_id, callRow.client_name, callRow.client_phone, textBody, sent.status, sent.externalMessageId]
            );
            missedCallSmsSent = true;
          } catch {
            // Do not fail Twilio status webhook on SMS error
          }
        }
      }
    }

    await finishOutreachWebhookEvent(pool, {
      provider: 'twilio_status',
      eventKey,
      status: 'processed',
      callId: callRow.id,
      ownerId: callRow.owner_id,
      summary: { previousStatus, nextStatus, transitioned, durationSec: callRow.duration_sec, settlement, missedCallSmsSent },
    });

    return { ok: true, matched: true, transitioned, status: nextStatus, answeredBy: answeredBy || null, settlement, missedCallSmsSent };
  } catch (err) {
    await finishOutreachWebhookEvent(pool, { provider: 'twilio_status', eventKey, status: 'failed', summary: { error: err?.message } });
    throw err;
  }
}

/**
 * Core inbound Twilio SMS webhook processor (exported for offline tests).
 * Routes strictly by destination number (`To`) — never falls back to "most recently updated owner".
 */
export async function processTwilioSmsWebhook(pool, body = {}, deps = {}) {
  const from = normalizePhone(body.From);
  const to = normalizePhone(body.To);
  const text = String(body.Body || '').trim();
  const messageSid = String(body.MessageSid || '').trim();
  if (!from || !text) return { ok: true, skipped: 'missing_from_or_body' };
  if (!to) return { ok: true, skipped: 'missing_destination_number', matched: false };

  if (messageSid) {
    const claim = await claimOutreachWebhookEvent(pool, { provider: 'twilio_sms', eventKey: messageSid, eventType: 'inbound_sms' });
    if (!claim.claimed) return { ok: true, duplicate: true, matched: false };
  }

  try {
    // Route strictly by destination number (match normalized or raw).
    const allEnabled = await pool.query(
      `SELECT * FROM ai_outreach_settings WHERE enabled = TRUE AND twilio_from_number <> ''`
    );
    const matches = allEnabled.rows.filter((r) => normalizePhone(r.twilio_from_number) === to);
    if (matches.length !== 1) {
      if (messageSid) {
        await finishOutreachWebhookEvent(pool, {
          provider: 'twilio_sms',
          eventKey: messageSid,
          status: matches.length === 0 ? 'unmatched_number' : 'ambiguous_number',
          summary: { to, from, matchCount: matches.length },
        });
      }
      return { ok: true, matched: false, reason: matches.length === 0 ? 'unmatched_destination' : 'ambiguous_destination' };
    }

    const ownerRow = matches[0];
    const settings = mapSettings(ownerRow);
    const ownerId = ownerRow.owner_id;

    const leadQ = await pool.query(
      `SELECT client_id, client_name, client_phone FROM ai_outreach_queue WHERE owner_id = $1 AND (client_phone = $2 OR client_phone = $3) LIMIT 1`,
      [ownerId, from, String(body.From || '').trim()]
    );
    const clientId = leadQ.rows[0]?.client_id || null;
    const clientName = leadQ.rows[0]?.client_name || from;

    await pool.query(
      `
      INSERT INTO ai_outreach_messages (id, owner_id, client_id, client_name, client_phone, direction, body, ai_generated, status, external_message_id)
      VALUES ($1,$2,$3,$4,$5,'inbound',$6,FALSE,'received',$7)
      `,
      [makeId('msg'), ownerId, clientId, clientName, from, text, messageSid]
    );

    emitNotificationSafely(pool, {
      userId: ownerId,
      category: 'inbox',
      eventType: 'inbox.sms_inbound',
      title: `New SMS from ${clientName}`,
      body: text.slice(0, 180),
      deepLinkTab: 'funnels',
      deepLinkEntityType: 'thread',
      deepLinkEntityId: from,
      severity: 'info',
      meta: { subTab: 'inbox' },
    });

    if (isOptOutMessage(text)) {
      await recordDncSuppression(pool, {
        ownerId,
        clientId: clientId || '',
        phone: from || String(body.From || '').trim(),
        sourceChannel: 'sms_stop',
        reason: text.slice(0, 120),
      });
      if (messageSid) {
        await finishOutreachWebhookEvent(pool, { provider: 'twilio_sms', eventKey: messageSid, status: 'processed', ownerId, summary: { optedOut: true } });
      }
      return { ok: true, matched: true, ownerId, optedOut: true };
    }

    let autoReplied = false;
    if (settings.autoSmsEnabled) {
      const blocked = await isSuppressed(pool, {
        ownerId,
        clientId: clientId || '',
        phone: from || String(body.From || '').trim(),
      });
      if (!blocked) {
        const histQ = await pool.query(
          `SELECT direction, body FROM ai_outreach_messages WHERE owner_id = $1 AND client_phone = $2 ORDER BY created_at ASC LIMIT 20`,
          [ownerId, from]
        );
        const draftFn = deps.generateSmsDraft || generateSmsDraft;
        const smsFn = deps.sendTwilioSms || sendTwilioSms;
        const reply = await draftFn({
          model: settings.openaiModel,
          settings,
          clientName,
          history: histQ.rows,
          inboundText: text,
        });
        const sent = await smsFn({
          fromNumber: settings.twilioFromNumber,
          toNumber: from,
          body: reply,
        });
        await pool.query(
          `
          INSERT INTO ai_outreach_messages (id, owner_id, client_id, client_name, client_phone, direction, body, ai_generated, status, external_message_id)
          VALUES ($1,$2,$3,$4,$5,'outbound',$6,TRUE,$7,$8)
          `,
          [makeId('msg'), ownerId, clientId, clientName, from, reply, sent.status, sent.externalMessageId]
        );
        autoReplied = true;
      }
    }

    if (messageSid) {
      await finishOutreachWebhookEvent(pool, { provider: 'twilio_sms', eventKey: messageSid, status: 'processed', ownerId, summary: { autoReplied } });
    }
    return { ok: true, matched: true, ownerId, autoReplied };
  } catch (err) {
    if (messageSid) {
      await finishOutreachWebhookEvent(pool, { provider: 'twilio_sms', eventKey: messageSid, status: 'failed', summary: { error: err?.message } });
    }
    throw err;
  }
}

/**
 * Core ElevenLabs post-call webhook processor (exported for offline tests).
 */
export async function processElevenLabsWebhook(pool, body = {}, deps = {}) {
  const payload = body?.data || body || {};
  const externalId = String(payload.conversation_id || payload.call_id || '').trim();
  if (!externalId) return { ok: false, status: 400, error: 'Missing conversation_id.' };

  const durationSec = Math.max(0, Math.round(Number(payload.metadata?.call_duration_secs || payload.duration_sec || 0) || 0));
  const eventKey = String(body?.event_id || `${externalId}:${payload.status || 'completed'}:${durationSec}`);
  const claim = await claimOutreachWebhookEvent(pool, { provider: 'elevenlabs', eventKey, eventType: String(payload.status || 'completed') });
  if (!claim.claimed) return { ok: true, matched: false, duplicate: true };

  try {
    const existing = await pool.query(
      `SELECT * FROM ai_outreach_calls WHERE external_call_id = $1 LIMIT 1`,
      [externalId]
    );
    if (!existing.rowCount) {
      await finishOutreachWebhookEvent(pool, { provider: 'elevenlabs', eventKey, status: 'unmatched', summary: { externalId } });
      return { ok: true, matched: false };
    }

    const row = existing.rows[0];
    const stQ = await pool.query('SELECT * FROM ai_outreach_settings WHERE owner_id = $1', [row.owner_id]);
    const settings = mapSettings(stQ.rows[0]);
    const transcript = Array.isArray(payload.transcript)
      ? payload.transcript.map((t) => ({
          role: t.role === 'user' || t.role === 'client' ? 'client' : 'agent',
          text: String(t.message || t.text || ''),
          ts: t.time_in_call_secs ? `+${t.time_in_call_secs}s` : new Date().toISOString(),
        }))
      : row.transcript || [];
    const finalDuration = Math.max(Number(row.duration_sec) || 0, durationSec);
    const recordingUrl = String(payload.recording_url || row.recording_url || '');
    const summarizeFn = deps.summarizeTranscript || summarizeTranscript;
    const summaryData = await summarizeFn({
      model: settings.openaiModel,
      clientName: row.client_name,
      transcript,
    });
    const nextStatus = String(payload.status || 'completed').toLowerCase() === 'failed' ? 'failed' : 'completed';
    const transitioned = !TERMINAL_CALL_STATUSES.has(String(row.status || '').toLowerCase());

    await pool.query(
      `
      UPDATE ai_outreach_calls
      SET status = CASE WHEN status IN ('voicemail') THEN status ELSE $1 END,
          duration_sec = GREATEST(duration_sec, $2),
          recording_url = $3,
          transcript = $4::jsonb,
          summary = $5,
          sentiment = $6,
          next_action = $7,
          extracted_data = $8::jsonb,
          ended_at = COALESCE(ended_at, NOW())
      WHERE id = $9
      `,
      [
        nextStatus,
        finalDuration,
        recordingUrl,
        JSON.stringify(transcript),
        summaryData.summary,
        summaryData.sentiment,
        summaryData.nextAction,
        JSON.stringify(summaryData.extractedData),
        row.id,
      ]
    );

    const settlement = await settleCallCredits(pool, row.id, {
      durationSec: finalDuration,
      finalStatus: nextStatus,
    });

    // Honor spoken opt-out / DNC detected in post-call transcript across ALL channels
    const transcriptAnalysis = analyzeCallTranscript(transcript);
    if (transcriptAnalysis.optOutRequested || summaryData.extractedData?.optOutRequested) {
      await recordDncSuppression(pool, {
        ownerId: row.owner_id,
        clientId: row.client_id || '',
        phone: row.client_phone || '',
        sourceChannel: 'voice_standard',
        reason: 'spoken_opt_out',
      });
    }

    if (transitioned) {
      emitNotificationSafely(pool, {
        userId: row.owner_id,
        category: 'inbox',
        eventType: 'inbox.call_completed',
        title: `AI call completed: ${row.client_name || row.client_phone || 'Lead'}`,
        body: summaryData.summary ? String(summaryData.summary).slice(0, 180) : `Duration: ${finalDuration}s`,
        deepLinkTab: 'ai_outreach',
        deepLinkEntityType: 'call',
        deepLinkEntityId: row.id,
        severity: 'success',
      });
    }

    await finishOutreachWebhookEvent(pool, {
      provider: 'elevenlabs',
      eventKey,
      status: 'processed',
      callId: row.id,
      ownerId: row.owner_id,
      summary: { durationSec: finalDuration, settlement },
    });

    return { ok: true, matched: true, settlement };
  } catch (err) {
    await finishOutreachWebhookEvent(pool, { provider: 'elevenlabs', eventKey, status: 'failed', summary: { error: err?.message } });
    throw err;
  }
}

const aiHits = new Map();
function aiRateLimit(req, res, next) {
  const key = req.user?.id || req.ip || 'anon';
  const now = Date.now();
  const bucket = (aiHits.get(key) || []).filter((ts) => now - ts < 60_000);
  if (bucket.length >= 20) {
    return res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment and try again.' });
  }
  bucket.push(now);
  aiHits.set(key, bucket);
  next();
}

export function mountAiOutreach(app, pool, requireDb, requireAuth, deps = {}) {
  const guard = [requireDb, requireAuth, requireProAccess(pool)];

  async function loadSettings(ownerId) {
    const q = await pool.query('SELECT * FROM ai_outreach_settings WHERE owner_id = $1', [ownerId]);
    return mapSettings(q.rows[0]);
  }

  app.get('/api/ai-outreach/status', ...guard, async (req, res) => {
    try {
      const [settings, queueQ, callsQ, smsQ] = await Promise.all([
        loadSettings(req.user.id),
        pool.query(
          `SELECT status, COUNT(*)::int AS count FROM ai_outreach_queue WHERE owner_id = $1 GROUP BY status`,
          [req.user.id]
        ),
        pool.query(`SELECT COUNT(*)::int AS count FROM ai_outreach_calls WHERE owner_id = $1`, [req.user.id]),
        pool.query(`SELECT COUNT(*)::int AS count FROM ai_outreach_messages WHERE owner_id = $1`, [req.user.id]),
      ]);
      const queueCounts = {};
      for (const r of queueQ.rows) queueCounts[r.status] = r.count;
      return res.json({
        providers: getProviderStatus(),
        settings,
        counts: {
          queue: queueCounts,
          calls: callsQ.rows[0]?.count || 0,
          messages: smsQ.rows[0]?.count || 0,
        },
      });
    } catch (err) {
      console.error('[ai-outreach/status]', err);
      return res.status(500).json({ error: 'Could not load AI Outreach status.' });
    }
  });

  app.get('/api/ai-outreach/settings', ...guard, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      return res.json({ settings, providers: getProviderStatus() });
    } catch (err) {
      console.error('[ai-outreach/settings GET]', err);
      return res.status(500).json({ error: 'Could not load settings.' });
    }
  });

  app.put('/api/ai-outreach/settings', ...guard, async (req, res) => {
    try {
      const b = req.body || {};
      const requestedHdVoice = b.voiceEngine === 'hd';
      if (requestedHdVoice && !(await userHasPaidSubscription(pool, req.user))) {
        return res.status(403).json({
          code: 'hd_voice_paid_required',
          error: 'HD voice requires an active paid subscription. Tier overrides unlock features without per-use costs.',
        });
      }
      await pool.query(
        `
        INSERT INTO ai_outreach_settings (
          owner_id, enabled, auto_dial_enabled, auto_sms_enabled,
          trigger_stage, fallback_stage, openai_model,
          elevenlabs_agent_id, elevenlabs_phone_number_id, elevenlabs_voice_id,
          twilio_from_number, agent_name, agent_persona, sms_template_first_touch,
          calling_hours_start, calling_hours_end, timezone,
          max_daily_calls, max_attempts_per_lead, max_concurrent_calls, record_calls, voice_engine, hd_voice, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,NOW())
        ON CONFLICT (owner_id) DO UPDATE SET
          enabled = EXCLUDED.enabled,
          auto_dial_enabled = EXCLUDED.auto_dial_enabled,
          auto_sms_enabled = EXCLUDED.auto_sms_enabled,
          trigger_stage = EXCLUDED.trigger_stage,
          fallback_stage = EXCLUDED.fallback_stage,
          openai_model = EXCLUDED.openai_model,
          elevenlabs_agent_id = EXCLUDED.elevenlabs_agent_id,
          elevenlabs_phone_number_id = EXCLUDED.elevenlabs_phone_number_id,
          elevenlabs_voice_id = EXCLUDED.elevenlabs_voice_id,
          twilio_from_number = EXCLUDED.twilio_from_number,
          agent_name = EXCLUDED.agent_name,
          agent_persona = EXCLUDED.agent_persona,
          sms_template_first_touch = EXCLUDED.sms_template_first_touch,
          calling_hours_start = EXCLUDED.calling_hours_start,
          calling_hours_end = EXCLUDED.calling_hours_end,
          timezone = EXCLUDED.timezone,
          max_daily_calls = EXCLUDED.max_daily_calls,
          max_attempts_per_lead = EXCLUDED.max_attempts_per_lead,
          max_concurrent_calls = EXCLUDED.max_concurrent_calls,
          record_calls = EXCLUDED.record_calls,
          voice_engine = EXCLUDED.voice_engine,
          hd_voice = EXCLUDED.hd_voice,
          updated_at = NOW()
        `,
        [
          req.user.id,
          Boolean(b.enabled),
          Boolean(b.autoDialEnabled),
          b.autoSmsEnabled !== false,
          String(b.triggerStage || 'new_lead'),
          String(b.fallbackStage || 'follow_up'),
          String(b.openaiModel || 'gpt-4o-mini'),
          String(b.elevenlabsAgentId || '').trim(),
          String(b.elevenlabsPhoneNumberId || '').trim(),
          String(b.elevenlabsVoiceId || '').trim(),
          String(b.twilioFromNumber || '').trim(),
          String(b.agentName || 'Alex').trim(),
          String(b.agentPersona || DEFAULT_PERSONA).trim(),
          String(b.smsTemplateFirstTouch || DEFAULT_SMS_TEMPLATE).trim(),
          String(b.callingHoursStart || '09:00'),
          String(b.callingHoursEnd || '19:00'),
          String(b.timezone || 'America/New_York'),
          Math.max(1, Math.min(500, Number(b.maxDailyCalls) || 25)),
          Math.max(1, Math.min(10, Number(b.maxAttemptsPerLead) || 3)),
          1, // Do not enable unqualified parallel capacity through a settings request.
          b.recordCalls !== false,
          b.voiceEngine === 'hd' ? 'hd' : 'standard',
          String(b.hdVoice || 'marin').trim(),
        ]
      );
      const settings = await loadSettings(req.user.id);
      return res.json({ settings });
    } catch (err) {
      console.error('[ai-outreach/settings PUT]', err);
      return res.status(500).json({ error: 'Could not save settings.' });
    }
  });

  app.get('/api/ai-outreach/queue', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT * FROM ai_outreach_queue WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 200`,
        [req.user.id]
      );
      return res.json({
        items: q.rows.map((r) => ({
          id: r.id,
          clientId: r.client_id,
          clientName: r.client_name,
          clientPhone: r.client_phone,
          clientEmail: r.client_email,
          pipelineStage: r.pipeline_stage,
          status: r.status,
          attempts: r.attempts,
          lastAttemptAt: r.last_attempt_at,
          lastError: r.last_error,
          updatedAt: r.updated_at,
        })),
      });
    } catch (err) {
      console.error('[ai-outreach/queue GET]', err);
      return res.status(500).json({ error: 'Could not load outreach queue.' });
    }
  });

  app.post('/api/ai-outreach/queue/sync', ...guard, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const triggerStage = String(req.body?.triggerStage || settings.triggerStage || 'new_lead');
      const leads = Array.isArray(req.body?.leads) ? req.body.leads : [];
      let added = 0;

      for (const lead of leads) {
        if (!lead?.id || !lead?.name) continue;
        if (lead.stage !== triggerStage) continue;
        const r = await pool.query(
          `
          INSERT INTO ai_outreach_queue (id, owner_id, client_id, client_name, client_phone, client_email, pipeline_stage, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
          ON CONFLICT (owner_id, client_id) DO UPDATE SET
            client_name = EXCLUDED.client_name,
            client_phone = EXCLUDED.client_phone,
            client_email = EXCLUDED.client_email,
            pipeline_stage = EXCLUDED.pipeline_stage,
            updated_at = NOW()
          WHERE ai_outreach_queue.status NOT IN ('opted_out', 'completed')
          RETURNING (xmax = 0) AS inserted
          `,
          [
            makeId('q'),
            req.user.id,
            String(lead.id),
            String(lead.name),
            String(lead.phone || ''),
            String(lead.email || ''),
            triggerStage,
          ]
        );
        if (r.rows[0]?.inserted) added += 1;
      }

      return res.json({ ok: true, triggerStage, added });
    } catch (err) {
      console.error('[ai-outreach/queue/sync]', err);
      return res.status(500).json({ error: 'Could not sync pipeline column.' });
    }
  });

  app.patch('/api/ai-outreach/queue/:id', ...guard, async (req, res) => {
    try {
      const allowed = ['pending', 'paused', 'completed', 'opted_out'];
      const status = String(req.body?.status || '');
      if (!allowed.includes(status)) {
        return res.status(400).json({ error: 'Invalid queue status.' });
      }
      const qRes = await pool.query(
        `UPDATE ai_outreach_queue SET status = $1, updated_at = NOW() WHERE id = $2 AND owner_id = $3 RETURNING client_id, client_phone, client_email`,
        [status, req.params.id, req.user.id]
      );
      if (status === 'opted_out' && qRes.rowCount > 0) {
        const row = qRes.rows[0];
        await recordDncSuppression(pool, {
          ownerId: req.user.id,
          clientId: row.client_id || '',
          phone: row.client_phone || '',
          email: row.client_email || '',
          sourceChannel: 'manual',
          reason: 'queue_marked_opted_out',
        });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[ai-outreach/queue PATCH]', err);
      return res.status(500).json({ error: 'Could not update queue item.' });
    }
  });

  app.delete('/api/ai-outreach/queue/:id', ...guard, async (req, res) => {
    try {
      await pool.query(`DELETE FROM ai_outreach_queue WHERE id = $1 AND owner_id = $2`, [
        req.params.id,
        req.user.id,
      ]);
      return res.json({ ok: true });
    } catch (err) {
      console.error('[ai-outreach/queue DELETE]', err);
      return res.status(500).json({ error: 'Could not remove queue item.' });
    }
  });

  app.post('/api/ai-outreach/calls/outbound', ...guard, aiRateLimit, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const clientId = req.body?.clientId ? String(req.body.clientId) : null;
      const clientName = String(req.body?.clientName || 'Lead').trim();
      const clientPhone = String(req.body?.clientPhone || '').trim();
      const outcome = await admitAndStartOutboundCall(pool, {
        user: req.user,
        ownerId: req.user.id,
        settings,
        clientId,
        clientName,
        clientPhone,
        source: 'manual',
        dispatchKey: req.headers['idempotency-key'] ? `manual:${req.user.id}:${String(req.headers['idempotency-key']).trim()}` : null,
        deps,
      });
      if (!outcome.ok) {
        return res.status(outcome.status || 400).json({
          error: outcome.error,
          code: outcome.code,
          ...(outcome.billing ? { billing: outcome.billing } : {}),
          ...(outcome.retryAfterMs ? { retryAfterMs: outcome.retryAfterMs } : {}),
        });
      }
      return res.json({ call: outcome.call });
    } catch (err) {
      console.error('[ai-outreach/calls/outbound]', err);
      return res.status(502).json({ error: err.message || 'Could not initiate outbound AI call.' });
    }
  });

  app.post('/api/ai-outreach/queue/run-next', ...guard, aiRateLimit, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const item = await claimNextQueueLead(pool, {
        ownerId: req.user.id,
        maxAttempts: settings.maxAttemptsPerLead,
      });
      if (!item) {
        return res.json({ ok: true, message: 'No eligible pending leads in the queue.', call: null });
      }
      const outcome = await admitAndStartOutboundCall(pool, {
        user: req.user,
        ownerId: req.user.id,
        settings,
        clientId: item.client_id,
        clientName: item.client_name,
        clientPhone: item.client_phone,
        queueItemId: item.id,
        leaseToken: item.lease_token,
        dispatchKey: `queue:${item.id}:att:${item.attempts}`,
        source: 'queue',
        deps,
      });
      if (!outcome.ok) {
        return res.status(outcome.status || 400).json({
          ok: false,
          error: outcome.error,
          code: outcome.code,
          ...(outcome.billing ? { billing: outcome.billing } : {}),
          ...(outcome.retryAfterMs ? { retryAfterMs: outcome.retryAfterMs } : {}),
        });
      }
      return res.json({ ok: true, call: outcome.call });
    } catch (err) {
      console.error('[ai-outreach/queue/run-next]', err);
      return res.status(502).json({ error: err.message || 'Failed to run next queue item.' });
    }
  });

  async function syncActiveElevenLabsCall(row, settings) {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey || row.provider !== 'elevenlabs' || !row.external_call_id) return row;
    if (row.status === 'completed' && Array.isArray(row.transcript) && row.transcript.length > 0 && row.summary) {
      return row;
    }
    try {
      const resp = await fetch(
        `https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(row.external_call_id)}`,
        { headers: { 'xi-api-key': apiKey } }
      );
      if (!resp.ok) return row;
      const data = await resp.json();
      const elStatus = String(data.status || '').toLowerCase();
      const isDone = elStatus === 'done' || elStatus === 'completed' || elStatus === 'failed';
      const nextStatus = isDone ? (elStatus === 'failed' ? 'failed' : 'completed') : elStatus === 'in-progress' ? 'in_progress' : row.status;
      const transcript = Array.isArray(data.transcript)
        ? data.transcript
            .filter((t) => t && (t.message || t.text))
            .map((t) => ({
              role: t.role === 'user' || t.role === 'client' ? 'client' : 'agent',
              text: String(t.message || t.text || '').trim(),
              ts: t.time_in_call_secs != null ? `+${Math.round(t.time_in_call_secs)}s` : '',
            }))
        : Array.isArray(row.transcript)
        ? row.transcript
        : [];
      const durationSec = Number(data.metadata?.call_duration_secs ?? row.duration_sec ?? 0);
      const summaryText =
        data.analysis?.transcript_summary ||
        row.summary ||
        '';

      let summaryData = {
        summary: summaryText,
        sentiment: row.sentiment || 'neutral',
        nextAction: row.next_action || '',
        extractedData: row.extracted_data || {},
      };
      if (isDone && transcript.length > 0 && !row.summary) {
        const computed = await summarizeTranscript({
          model: settings.openaiModel,
          clientName: row.client_name,
          transcript,
        });
        summaryData = {
          ...computed,
          summary: summaryText || computed.summary,
        };
      }

      const updated = await pool.query(
        `
        UPDATE ai_outreach_calls
        SET status = $1,
            duration_sec = GREATEST(duration_sec, $2),
            transcript = $3::jsonb,
            summary = $4,
            sentiment = $5,
            next_action = $6,
            extracted_data = $7::jsonb,
            ended_at = CASE WHEN $8 THEN COALESCE(ended_at, NOW()) ELSE ended_at END
        WHERE id = $9
        RETURNING *
        `,
        [
          canTransitionCallStatus(row.status, nextStatus) ? nextStatus : row.status,
          Math.max(0, Math.round(durationSec)),
          JSON.stringify(transcript),
          summaryData.summary,
          summaryData.sentiment,
          summaryData.nextAction,
          JSON.stringify(summaryData.extractedData),
          isDone,
          row.id,
        ]
      );
      const saved = updated.rows[0] || row;
      if (isDone) {
        await settleCallCredits(pool, saved.id, {
          durationSec: Number(saved.duration_sec) || Math.max(0, Math.round(durationSec)),
          finalStatus: saved.status,
        });
      }
      return saved;
    } catch (err) {
      console.error('[ai-outreach/sync]', err.message);
      return row;
    }
  }

  app.get('/api/ai-outreach/calls', ...guard, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const q = await pool.query(
        `SELECT * FROM ai_outreach_calls WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [req.user.id]
      );
      const rows = await Promise.all(
        q.rows.map((r) =>
          r.provider === 'elevenlabs' && (r.status !== 'completed' || !r.summary)
            ? syncActiveElevenLabsCall(r, settings)
            : r
        )
      );
      return res.json({
        calls: rows.map((r) => ({
          id: r.id,
          clientId: r.client_id,
          clientName: r.client_name,
          clientPhone: r.client_phone,
          provider: r.provider,
          externalCallId: r.external_call_id,
          direction: r.direction,
          status: r.status,
          durationSec: r.duration_sec,
          recordingUrl: r.recording_url,
          transcript: Array.isArray(r.transcript) ? r.transcript : [],
          summary: r.summary,
          sentiment: r.sentiment,
          nextAction: r.next_action,
          extractedData: r.extracted_data || {},
          createdAt: r.created_at,
          endedAt: r.ended_at,
        })),
      });
    } catch (err) {
      console.error('[ai-outreach/calls GET]', err);
      return res.status(500).json({ error: 'Could not load calls.' });
    }
  });

  app.get('/api/ai-outreach/twilio-balance', ...guard, async (_req, res) => {
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const token = process.env.TWILIO_AUTH_TOKEN;
      if (!sid || !token) return res.json({ configured: false, balance: null, currency: 'USD' });
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Balance.json`, {
        headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      });
      if (!r.ok) return res.json({ configured: true, balance: null, currency: 'USD' });
      const d = await r.json();
      return res.json({
        configured: true,
        balance: Number(d.balance ?? 0),
        currency: d.currency || 'USD',
      });
    } catch (err) {
      console.error('[ai-outreach/twilio-balance]', err.message);
      return res.json({ configured: true, balance: null, currency: 'USD' });
    }
  });

  // Live HD voice preview (OpenAI audio/mpeg stream, zero vendor names exposed to UI)
  app.get('/api/ai-outreach/hd-voice/preview', ...guard, async (req, res) => {
    try {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) return res.status(503).json({ error: 'HD voice preview unavailable.' });
      const requested = String(req.query.voice || 'marin').trim().toLowerCase();
      const allowed = ['marin', 'cedar', 'coral', 'shimmer', 'sage', 'ash', 'alloy', 'verse', 'ballad'];
      const voice = allowed.includes(requested) ? requested : 'marin';
      const r = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'tts-1',
          voice,
          input: 'Hi there! This is your iAgent Voice HD concierge calling about the coverage information you requested. Do you have a quick minute?',
          response_format: 'mp3',
        }),
      });
      if (!r.ok) {
        // Fallback to universally supported voice if preview voice name isn't in tts-1
        const fb = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'tts-1',
            voice: 'nova',
            input: 'Hi there! This is your iAgent Voice HD concierge calling about the coverage information you requested. Do you have a quick minute?',
            response_format: 'mp3',
          }),
        });
        if (!fb.ok) return res.status(502).json({ error: 'Could not generate HD voice preview.' });
        const buf = Buffer.from(await fb.arrayBuffer());
        res.setHeader('Content-Type', 'audio/mpeg');
        return res.send(buf);
      }
      const buf = Buffer.from(await r.arrayBuffer());
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'private, no-store');
      if (req.query.download === '1') res.setHeader('Content-Disposition', 'attachment; filename="call-recording.mp3"');
      return res.send(buf);
    } catch (err) {
      console.error('[ai-outreach/hd-voice/preview]', err.message);
      return res.status(500).json({ error: 'HD preview failed.' });
    }
  });

  app.get('/api/ai-outreach/voices', ...guard, async (_req, res) => {
    try {
      const apiKey = process.env.ELEVENLABS_API_KEY;
      if (!apiKey) return res.json({ voices: [] });
      const r = await fetch('https://api.elevenlabs.io/v1/voices', {
        headers: { 'xi-api-key': apiKey },
      });
      if (!r.ok) return res.json({ voices: [] });
      const d = await r.json();
      return res.json({
        voices: (d.voices || []).map((v) => ({
          id: v.voice_id,
          name: v.name,
          gender: v.labels?.gender || '',
          accent: v.labels?.accent || '',
          description: v.labels?.description || '',
          previewUrl: v.preview_url || '',
        })),
      });
    } catch (err) {
      console.error('[ai-outreach/voices]', err.message);
      return res.json({ voices: [] });
    }
  });

  app.post('/api/ai-outreach/agent/voice', ...guard, async (req, res) => {
    try {
      const apiKey = process.env.ELEVENLABS_API_KEY;
      const settings = await loadSettings(req.user.id);
      const agentId = String(req.body?.agentId || settings.elevenlabsAgentId || process.env.ELEVENLABS_AGENT_ID || '').trim();
      const voiceId = String(req.body?.voiceId || '').trim();
      const speed = Math.max(0.7, Math.min(1.2, Number(req.body?.speed) || 0.94));
      const stability = Math.max(0.2, Math.min(0.9, Number(req.body?.stability) || 0.42));
      if (!apiKey || !agentId || !voiceId) {
        return res.status(400).json({ error: 'Voice integration configuration is incomplete. Contact your administrator.' });
      }
      const r = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${encodeURIComponent(agentId)}`, {
        method: 'PATCH',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_config: {
            tts: {
              voice_id: voiceId,
              stability,
              similarity_boost: 0.78,
              speed,
            },
          },
        }),
      });
      if (!r.ok) {
        const txt = await r.text().catch(() => '');
        return res.status(502).json({ error: `ElevenLabs update failed (${r.status}): ${txt.slice(0, 160)}` });
      }
      await pool.query(
        `UPDATE ai_outreach_settings SET elevenlabs_voice_id = $1, updated_at = NOW() WHERE owner_id = $2`,
        [voiceId, req.user.id]
      );
      return res.json({ ok: true, voiceId, speed, stability });
    } catch (err) {
      console.error('[ai-outreach/agent/voice]', err.message);
      return res.status(500).json({ error: 'Could not update ElevenLabs voice.' });
    }
  });

  app.get('/api/ai-outreach/calls/:id/audio', ...guard, async (req, res) => {
    try {
      const apiKey = process.env.ELEVENLABS_API_KEY;
      const q = await pool.query(
        `SELECT external_call_id, provider FROM ai_outreach_calls WHERE id = $1 AND owner_id = $2 LIMIT 1`,
        [req.params.id, req.user.id]
      );
      if (!q.rowCount || !q.rows[0].external_call_id) {
        return res.status(404).json({ error: 'Recording not available.' });
      }
      const row = q.rows[0];
      let r;
      if (row.provider === 'iagent_voice_hd') {
        const sid = process.env.TWILIO_ACCOUNT_SID;
        const token = process.env.TWILIO_AUTH_TOKEN;
        if (!sid || !token) return res.status(404).json({ error: 'Recording unavailable.' });
        const headers = { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` };
        const base = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}`;
        const listing = await fetch(`${base}/Calls/${encodeURIComponent(row.external_call_id)}/Recordings.json`, { headers });
        if (!listing.ok) return res.status(404).json({ error: 'Recording not ready yet.' });
        const data = await listing.json();
        const recording = data.recordings?.find((item) => item.status === 'completed');
        if (!recording) return res.status(404).json({ error: 'Recording not ready yet.' });
        r = await fetch(`${base}/Recordings/${encodeURIComponent(recording.sid)}.mp3`, { headers });
      } else if (row.provider === 'elevenlabs' && apiKey) {
        r = await fetch(`https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(row.external_call_id)}/audio`, { headers: { 'xi-api-key': apiKey } });
      } else return res.status(404).json({ error: 'Recording unavailable.' });
      if (!r.ok) return res.status(404).json({ error: 'Recording not ready yet.' });
      const contentType = r.headers.get('content-type') || 'audio/mpeg';
      const buf = Buffer.from(await r.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.send(buf);
    } catch (err) {
      console.error('[ai-outreach/calls/audio]', err.message);
      return res.status(500).json({ error: 'Could not stream recording.' });
    }
  });

  app.get('/api/ai-outreach/analytics', ...guard, async (req, res) => {
    try {
      const [callsQ, msgQ, queueQ] = await Promise.all([
        pool.query(
          `SELECT status, sentiment, duration_sec FROM ai_outreach_calls WHERE owner_id = $1`,
          [req.user.id]
        ),
        pool.query(
          `SELECT direction FROM ai_outreach_messages WHERE owner_id = $1`,
          [req.user.id]
        ),
        pool.query(
          `SELECT status, COUNT(*)::int AS count FROM ai_outreach_queue WHERE owner_id = $1 GROUP BY status`,
          [req.user.id]
        ),
      ]);
      const calls = callsQ.rows;
      const completed = calls.filter((c) => c.status === 'completed');
      const totalSec = calls.reduce((s, c) => s + (Number(c.duration_sec) || 0), 0);
      const positive = completed.filter((c) => c.sentiment === 'positive').length;
      const hesitant = completed.filter((c) => c.sentiment === 'hesitant').length;
      const outboundSms = msgQ.rows.filter((m) => m.direction === 'outbound').length;
      const inboundSms = msgQ.rows.filter((m) => m.direction === 'inbound').length;
      const queueByStatus = Object.fromEntries(queueQ.rows.map((r) => [r.status, r.count]));
      return res.json({
        totalCalls: calls.length,
        completedCalls: completed.length,
        totalMinutes: Number((totalSec / 60).toFixed(1)),
        avgDurationSec: completed.length ? Math.round(totalSec / completed.length) : 0,
        positiveRate: completed.length ? Math.round((positive / completed.length) * 100) : 0,
        positiveCount: positive,
        hesitantCount: hesitant,
        outboundSms,
        inboundSms,
        replyRate: outboundSms ? Math.round((inboundSms / outboundSms) * 100) : 0,
        queueByStatus,
      });
    } catch (err) {
      console.error('[ai-outreach/analytics]', err.message);
      return res.status(500).json({ error: 'Could not load analytics.' });
    }
  });

  app.get('/api/ai-outreach/briefing/latest', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT * FROM ai_daily_briefings WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [req.user.id]
      );
      if (!q.rowCount) return res.json({ briefing: null });
      const r = q.rows[0];
      return res.json({
        briefing: {
          id: r.id,
          briefingDate: r.briefing_date,
          summary: r.summary,
          highlights: r.highlights || [],
          suggestedTasks: r.suggested_tasks || [],
          createdAt: r.created_at,
        },
      });
    } catch (err) {
      console.error('[ai-outreach/briefing/latest]', err.message);
      return res.status(500).json({ error: 'Could not load morning briefing.' });
    }
  });

  app.post('/api/ai-outreach/briefing/run', ...guard, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const [callsQ, queueQ, smsQ] = await Promise.all([
        pool.query(`SELECT client_name, status, sentiment, duration_sec, next_action FROM ai_outreach_calls WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 30`, [req.user.id]),
        pool.query(`SELECT client_name, status, pipeline_stage FROM ai_outreach_queue WHERE owner_id = $1 LIMIT 50`, [req.user.id]),
        pool.query(`SELECT direction FROM ai_outreach_messages WHERE owner_id = $1 LIMIT 50`, [req.user.id]),
      ]);
      const pendingLeads = queueQ.rows.filter((r) => r.status === 'pending');
      const hotCalls = callsQ.rows.filter((r) => r.sentiment === 'positive');
      const totalMins = (callsQ.rows.reduce((s, r) => s + (Number(r.duration_sec) || 0), 0) / 60).toFixed(1);
      const inboundCount = smsQ.rows.filter((m) => m.direction === 'inbound').length;

      const today = new Date().toISOString().slice(0, 10);
      const highlights = [
        `${callsQ.rows.length} recent AI calls (${totalMins} mins total talk time)`,
        `${hotCalls.length} positive-sentiment lead(s) ready for licensed agent follow-up`,
        `${pendingLeads.length} pending lead(s) waiting in your automated call queue`,
        `${inboundCount} inbound SMS message(s) received`,
      ];
      const suggestedTasks = [
        ...hotCalls.slice(0, 3).map((c) => ({
          title: `Follow up with ${c.client_name} (positive AI call)`,
          priority: 'high',
          notes: c.next_action || 'Review call recording & book final policy review.',
        })),
        ...(pendingLeads.length > 0
          ? [{
              title: `Run AI call queue (${pendingLeads.length} pending leads)`,
              priority: 'medium',
              notes: `Trigger column: ${settings.triggerStage}. Work hours: ${settings.callingHoursStart}–${settings.callingHoursEnd}.`,
            }]
          : []),
      ];
      if (suggestedTasks.length === 0) {
        suggestedTasks.push({
          title: 'Sync new CRM leads into AI Outreach queue',
          priority: 'low',
          notes: 'Pull fresh leads from your pipeline column before your scheduled calling window.',
        });
      }

      let summary = `Good morning! Your AI Call Center logged ${callsQ.rows.length} recent call(s) (${totalMins} min), ${hotCalls.length} warm lead(s), and ${pendingLeads.length} pending lead(s) in queue. Work hours are set to ${settings.callingHoursStart}–${settings.callingHoursEnd} (${settings.timezone}).`;
      if (process.env.OPENAI_API_KEY) {
        try {
          const aiText = await callOpenAI(settings.openaiModel, [
            { role: 'system', content: 'Write a crisp, encouraging 3-sentence 8:00 AM executive morning briefing for an insurance agency owner.' },
            { role: 'user', content: highlights.join('\n') },
          ]);
          if (aiText) summary = aiText.trim();
        } catch {
          // Keep deterministic summary fallback
        }
      }

      const id = makeId('brf');
      await pool.query(
        `INSERT INTO ai_daily_briefings (id, owner_id, briefing_date, summary, highlights, suggested_tasks) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb)`,
        [id, req.user.id, today, summary, JSON.stringify(highlights), JSON.stringify(suggestedTasks)]
      );
      return res.json({
        briefing: { id, briefingDate: today, summary, highlights, suggestedTasks, createdAt: new Date().toISOString() },
      });
    } catch (err) {
      console.error('[ai-outreach/briefing/run]', err.message);
      return res.status(500).json({ error: 'Could not generate morning briefing.' });
    }
  });

  app.post('/api/ai-outreach/calls/:id/summarize', ...guard, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const q = await pool.query(
        `SELECT * FROM ai_outreach_calls WHERE id = $1 AND owner_id = $2`,
        [req.params.id, req.user.id]
      );
      if (!q.rowCount) return res.status(404).json({ error: 'Call not found.' });
      const row = q.rows[0];
      const creditCheck = await consumeCredits(pool, req.user, {
        action: 'ai_call_summary',
        amount: CREDIT_COSTS.ai_call_summary,
        meta: { callId: row.id },
      });
      if (!creditCheck.allowed) {
        return res.status(402).json({ error: creditCheck.error, billing: creditCheck.billing });
      }
      const summaryData = await summarizeTranscript({
        model: settings.openaiModel,
        clientName: row.client_name,
        transcript: Array.isArray(row.transcript) ? row.transcript : [],
      });
      await pool.query(
        `UPDATE ai_outreach_calls SET summary = $1, sentiment = $2, next_action = $3, extracted_data = $4::jsonb WHERE id = $5`,
        [
          summaryData.summary,
          summaryData.sentiment,
          summaryData.nextAction,
          JSON.stringify(summaryData.extractedData),
          row.id,
        ]
      );
      return res.json(summaryData);
    } catch (err) {
      console.error('[ai-outreach/calls/summarize]', err);
      return res.status(500).json({ error: 'Could not summarize call.' });
    }
  });

  app.get('/api/ai-outreach/messages', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT * FROM ai_outreach_messages WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 200`,
        [req.user.id]
      );
      return res.json({
        messages: q.rows.map((r) => ({
          id: r.id,
          clientId: r.client_id,
          clientName: r.client_name,
          clientPhone: r.client_phone,
          direction: r.direction,
          body: r.body,
          aiGenerated: r.ai_generated,
          status: r.status,
          createdAt: r.created_at,
        })),
      });
    } catch (err) {
      console.error('[ai-outreach/messages GET]', err);
      return res.status(500).json({ error: 'Could not load SMS messages.' });
    }
  });

  app.post('/api/ai-outreach/messages/draft', ...guard, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const clientPhone = String(req.body?.clientPhone || '').trim();
      const clientName = String(req.body?.clientName || 'there').trim();
      const inboundText = String(req.body?.inboundText || '').trim();
      const creditCheck = await consumeCredits(pool, req.user, {
        action: 'ai_sms_draft',
        amount: CREDIT_COSTS.ai_sms_draft,
        meta: { clientPhone },
      });
      if (!creditCheck.allowed) {
        return res.status(402).json({ error: creditCheck.error, billing: creditCheck.billing });
      }
      const histQ = clientPhone
        ? await pool.query(
            `SELECT direction, body FROM ai_outreach_messages WHERE owner_id = $1 AND client_phone = $2 ORDER BY created_at ASC LIMIT 20`,
            [req.user.id, clientPhone]
          )
        : { rows: [] };
      const draft = await generateSmsDraft({
        model: settings.openaiModel,
        settings,
        clientName,
        history: histQ.rows,
        inboundText,
      });
      return res.json({ draft });
    } catch (err) {
      console.error('[ai-outreach/messages/draft]', err);
      return res.status(500).json({ error: 'Could not generate SMS draft.' });
    }
  });

  app.post('/api/ai-outreach/messages/send', ...guard, aiRateLimit, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const clientId = req.body?.clientId ? String(req.body.clientId) : null;
      const clientName = String(req.body?.clientName || '').trim();
      const clientPhone = String(req.body?.clientPhone || '').trim();
      const body = String(req.body?.body || '').trim();
      const aiGenerated = Boolean(req.body?.aiGenerated);
      if (!clientPhone || !body) {
        return res.status(400).json({ error: 'Phone number and message body are required.' });
      }
      if (await isSuppressed(pool, { ownerId: req.user.id, clientId: clientId || '', phone: clientPhone })) {
        return res.status(409).json({
          code: 'opted_out',
          error: 'This contact is on the do-not-contact list and cannot receive outbound texts.',
        });
      }
      const creditCheck = await consumeCredits(pool, req.user, {
        action: 'ai_sms_send',
        amount: CREDIT_COSTS.ai_sms_send,
        meta: { clientPhone },
      });
      if (!creditCheck.allowed) {
        return res.status(402).json({ error: creditCheck.error, billing: creditCheck.billing });
      }
      const sent = await sendTwilioSms({
        fromNumber: settings.twilioFromNumber,
        toNumber: clientPhone,
        body,
      });
      const id = makeId('msg');
      await pool.query(
        `
        INSERT INTO ai_outreach_messages (
          id, owner_id, client_id, client_name, client_phone, direction, body, ai_generated, status, external_message_id
        ) VALUES ($1,$2,$3,$4,$5,'outbound',$6,$7,$8,$9)
        `,
        [id, req.user.id, clientId, clientName, clientPhone, body, aiGenerated, sent.status, sent.externalMessageId]
      );
      return res.json({
        message: {
          id,
          clientId,
          clientName,
          clientPhone,
          direction: 'outbound',
          body,
          aiGenerated,
          status: sent.status,
          simulated: sent.simulated,
          createdAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[ai-outreach/messages/send]', err);
      return res.status(502).json({ error: err.message || 'Could not send SMS.' });
    }
  });

  // Real-time webhook for ElevenLabs Conversational AI post-call transcripts & recordings
  app.post('/api/ai-outreach/webhooks/elevenlabs', requireDb, async (req, res) => {
    try {
      const secret = process.env.AI_OUTREACH_WEBHOOK_SECRET;
      if (secret && !verifySharedWebhookSecret(req.headers['x-webhook-secret'], secret)) {
        return res.status(401).json({ error: 'Invalid webhook secret.' });
      }
      const result = await processElevenLabsWebhook(pool, req.body || {}, deps);
      if (result.status === 400) return res.status(400).json({ error: result.error });
      return res.json(result);
    } catch (err) {
      console.error('[ai-outreach/webhooks/elevenlabs]', err);
      return res.status(500).json({ error: 'Webhook processing failed.' });
    }
  });

  // Live search available US Local Voice+SMS phone numbers by 3-digit area code (owner/admin only)
  app.get('/api/ai-outreach/phone-numbers/search', ...guard, async (req, res) => {
    if (!isOwnerUser(req.user) && !req.user?.isAdmin) {
      return res.status(403).json({ code: 'owner_only', error: 'Owner or admin access required to search phone inventory.' });
    }
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const token = process.env.TWILIO_AUTH_TOKEN;
      if (!sid || !token) return res.status(503).json({ error: 'Voice line search is not configured yet.' });
      const areaCode = String(req.query.areaCode || '').replace(/\D/g, '').slice(0, 3);
      if (areaCode.length !== 3) {
        return res.status(400).json({ error: 'Enter a valid 3-digit area code.' });
      }
      const auth = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;
      const r = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${sid}/AvailablePhoneNumbers/US/Local.json?AreaCode=${areaCode}&VoiceEnabled=true&SmsEnabled=true&PageSize=12`,
        { headers: { Authorization: auth } }
      );
      if (!r.ok) return res.status(502).json({ error: 'Could not search available numbers right now.' });
      const d = await r.json();
      return res.json({
        numbers: (d.available_phone_numbers || []).map((n) => ({
          phoneNumber: n.phone_number,
          friendlyName: n.friendly_name,
          locality: n.locality || '',
          region: n.region || '',
        })),
      });
    } catch (err) {
      console.error('[ai-outreach/phone-numbers/search]', err.message);
      return res.status(500).json({ error: 'Could not search available numbers.' });
    }
  });

  // One-click provision & attach dedicated calling line (owner-only until paid Whop auto-provisioning opens)
  app.post('/api/ai-outreach/phone-numbers/provision', ...guard, async (req, res) => {
    if (!isOwnerUser(req.user) && !req.user?.isAdmin) {
      return res.status(403).json({ code: 'phone_provisioning_paid_required', error: 'Dedicated line provisioning is restricted until paid provisioning is enabled.' });
    }
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const token = process.env.TWILIO_AUTH_TOKEN;
      const elKey = process.env.ELEVENLABS_API_KEY;
      const phoneNumber = String(req.body?.phoneNumber || '').trim();
      const targetUserId = String(req.body?.userId || req.user.id).trim();
      if (!sid || !token || !phoneNumber) {
        return res.status(400).json({ error: 'Phone number and line credentials are required.' });
      }
      const auth = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;
      const baseUrl = getAppUrl();
      const params = new URLSearchParams({
        PhoneNumber: phoneNumber,
        FriendlyName: `iAgent Line - ${targetUserId}`,
        StatusCallback: `${baseUrl}/api/ai-outreach/webhooks/twilio-status`,
        StatusCallbackMethod: 'POST',
        SmsUrl: `${baseUrl}/api/ai-outreach/webhooks/twilio-sms`,
        SmsMethod: 'POST',
      });
      const buyR = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json`,
        {
          method: 'POST',
          headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: params,
        }
      );
      const buyData = await buyR.json().catch(() => ({}));
      if (!buyR.ok) {
        return res.status(502).json({ error: buyData.message || 'Could not provision calling line.' });
      }

      // Register inside iAgent Voice Engine automatically when key is present
      let voiceLineId = '';
      if (elKey) {
        try {
          const elR = await fetch('https://api.elevenlabs.io/v1/convai/phone-numbers/create', {
            method: 'POST',
            headers: { 'xi-api-key': elKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phone_number: phoneNumber,
              label: `iAgent Line (${targetUserId})`,
              sid,
              token,
              provider: 'twilio',
            }),
          });
          const elData = await elR.json().catch(() => ({}));
          if (elR.ok && elData.phone_number_id) voiceLineId = elData.phone_number_id;
        } catch {
          // Leave blank if voice engine import needs retry
        }
      }

      await pool.query(
        `
        INSERT INTO ai_outreach_settings (owner_id, twilio_from_number, elevenlabs_phone_number_id, updated_at)
        VALUES ($1, $2, $3, NOW())
        ON CONFLICT (owner_id) DO UPDATE SET
          twilio_from_number = EXCLUDED.twilio_from_number,
          elevenlabs_phone_number_id = CASE WHEN EXCLUDED.elevenlabs_phone_number_id <> '' THEN EXCLUDED.elevenlabs_phone_number_id ELSE ai_outreach_settings.elevenlabs_phone_number_id END,
          updated_at = NOW()
        `,
        [targetUserId, phoneNumber, voiceLineId]
      );

      return res.json({ ok: true, phoneNumber, assignedLineId: voiceLineId });
    } catch (err) {
      console.error('[ai-outreach/phone-numbers/provision]', err.message);
      return res.status(500).json({ error: 'Line provisioning failed.' });
    }
  });

  // Customer-facing: request a dedicated white-labeled calling number (paid subscription required — never override-only)
  app.post('/api/ai-outreach/phone-request', requireDb, requireAuth, async (req, res) => {
    if (!(await userHasPaidSubscription(pool, req.user))) {
      return res.status(403).json({
        code: 'paid_subscription_required',
        error: 'Dedicated phone number provisioning requires an active paid subscription.',
      });
    }
    try {
      const b = req.body || {};
      const areaCode = String(b.preferredAreaCode || '').replace(/\D/g, '').slice(0, 3);
      if (areaCode.length !== 3) {
        return res.status(400).json({ error: 'Please enter a valid 3-digit area code.' });
      }
      const id = makeId('phreq');
      await pool.query(
        `
        INSERT INTO phone_number_requests (id, user_id, user_name, user_email, business_name, preferred_area_code, display_name, use_case_notes, status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending')
        `,
        [
          id,
          req.user.id,
          String(req.user.name || ''),
          String(req.user.email || ''),
          String(b.businessName || req.user.agencyName || '').trim(),
          areaCode,
          String(b.displayName || req.user.name || '').trim(),
          String(b.useCaseNotes || '').trim().slice(0, 500),
        ]
      );
      return res.json({ ok: true, id });
    } catch (err) {
      console.error('[ai-outreach/phone-request]', err.message);
      return res.status(500).json({ error: 'Could not submit phone number request.' });
    }
  });

  // Owner-only: list all customer phone number provisioning requests
  app.get('/api/ai-outreach/admin/phone-requests', ...guard, async (req, res) => {
    if (!isOwnerUser(req.user) && !req.user?.isAdmin) {
      return res.status(403).json({ code: 'owner_only', error: 'Owner or admin access required.' });
    }
    try {
      const q = await pool.query(`SELECT * FROM phone_number_requests ORDER BY created_at DESC LIMIT 100`);
      return res.json({ requests: q.rows });
    } catch (err) {
      console.error('[ai-outreach/admin/phone-requests]', err.message);
      return res.status(500).json({ error: 'Could not load phone number requests.' });
    }
  });

  // Owner-only: assign a provisioned line directly to a customer's profile
  app.post('/api/ai-outreach/admin/assign-phone', ...guard, async (req, res) => {
    if (!isOwnerUser(req.user) && !req.user?.isAdmin) {
      return res.status(403).json({ code: 'owner_only', error: 'Owner or admin access required.' });
    }
    try {
      const requestId = String(req.body?.requestId || '').trim();
      const userId = String(req.body?.userId || '').trim();
      const phoneNumber = String(req.body?.phoneNumber || '').trim();
      if (!userId || !phoneNumber) {
        return res.status(400).json({ error: 'userId and phoneNumber are required.' });
      }
      await pool.query(
        `
        INSERT INTO ai_outreach_settings (owner_id, twilio_from_number, updated_at)
        VALUES ($1, $2, NOW())
        ON CONFLICT (owner_id) DO UPDATE SET twilio_from_number = EXCLUDED.twilio_from_number, updated_at = NOW()
        `,
        [userId, phoneNumber]
      );
      if (requestId) {
        await pool.query(
          `UPDATE phone_number_requests SET assigned_number = $1, status = 'provisioned', updated_at = NOW() WHERE id = $2`,
          [phoneNumber, requestId]
        );
      }
      return res.json({ ok: true, userId, phoneNumber });
    } catch (err) {
      console.error('[ai-outreach/admin/assign-phone]', err.message);
      return res.status(500).json({ error: 'Could not assign phone number.' });
    }
  });

  // TwiML webhook connecting Twilio Media Streams directly to our gpt-realtime-2.1 bridge
  app.post('/api/ai-outreach/twiml/realtime/:callId', (req, res) => {
    const callId = String(req.params.callId || '').trim();
    const host = new URL(getAppUrl()).host;
    const wsUrl = `wss://${host}/api/ai-outreach/ws/realtime/${encodeURIComponent(callId)}`;
    return res
      .type('text/xml')
      .send(`<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${wsUrl}" /></Connect></Response>`);
  });

  // Real-time webhook for Twilio call status events (ringing, answered, completed, no-answer, busy, voicemail)
  app.post('/api/ai-outreach/webhooks/twilio-status', requireDb, async (req, res) => {
    try {
      const authToken = deps.twilioAuthToken ?? process.env.TWILIO_AUTH_TOKEN;
      if (authToken && process.env.ALLOW_UNSIGNED_WEBHOOKS !== 'true') {
        const sig = req.headers['x-twilio-signature'];
        const fullUrl = deps.twilioWebhookUrl || `${getAppUrl()}${req.originalUrl || '/api/ai-outreach/webhooks/twilio-status'}`;
        if (!verifyTwilioSignature(fullUrl, req.body || {}, authToken, sig)) {
          return res.status(401).json({ error: 'Invalid Twilio webhook signature.' });
        }
      }
      const result = await processTwilioStatusWebhook(pool, req.body || {}, deps);
      return res.status(200).json(result);
    } catch (err) {
      console.error('[ai-outreach/webhooks/twilio-status]', err.message);
      return res.status(200).json({ ok: false });
    }
  });

  // Real-time inbound SMS webhook (Twilio) routed strictly by destination number (`To`)
  app.post('/api/ai-outreach/webhooks/twilio-sms', requireDb, async (req, res) => {
    try {
      const authToken = deps.twilioAuthToken ?? process.env.TWILIO_AUTH_TOKEN;
      if (authToken && process.env.ALLOW_UNSIGNED_WEBHOOKS !== 'true') {
        const sig = req.headers['x-twilio-signature'];
        const fullUrl = deps.twilioSmsWebhookUrl || `${getAppUrl()}${req.originalUrl || '/api/ai-outreach/webhooks/twilio-sms'}`;
        if (!verifyTwilioSignature(fullUrl, req.body || {}, authToken, sig)) {
          return res.status(401).type('text/xml').send('<Response></Response>');
        }
      }
      await processTwilioSmsWebhook(pool, req.body || {}, deps);
      return res.status(200).type('text/xml').send('<Response></Response>');
    } catch (err) {
      console.error('[ai-outreach/webhooks/twilio-sms]', err);
      return res.status(200).type('text/xml').send('<Response></Response>');
    }
  });
}

let schedulerTimer = null;
let schedulerRunning = false;

/**
 * Single round-robin scheduler tick (exported for deterministic offline concurrency testing).
 * - Processes enabled owners with round-robin fairness up to each owner's maxConcurrentCalls and global limits.
 * - Routes both standard and HD engines through admitAndStartOutboundCall (credits + atomic claims + opt-out re-check).
 */
export async function runSchedulerTick(pool, { now = new Date(), deps = {} } = {}) {
  const stats = {
    tickStartedAt: now.toISOString(),
    ownersChecked: 0,
    briefingsCreated: 0,
    attempted: 0,
    admitted: 0,
    cpsLimited: 0,
    capReached: 0,
    creditsBlocked: 0,
    optedOutBlocked: 0,
    failed: 0,
    unknown: 0,
    admissionLatenciesMs: [],
  };
  if (!pool) return stats;

  const q = await pool.query(`SELECT * FROM ai_outreach_settings WHERE enabled = TRUE ORDER BY owner_id ASC`);
  const eligible = [];

  for (const row of q.rows) {
    stats.ownersChecked += 1;
    const settings = mapSettings(row);
    const ownerId = row.owner_id;
    const tz = settings.timezone || 'America/New_York';
    const localDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const localHour = Number(
      new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(now)
    );

    // 1. Auto 8:00 AM daily briefing (skip when skipBriefings=true in pure dialer tests)
    if (!deps.skipBriefings && localHour >= 8) {
      const exists = await pool.query(
        `SELECT 1 FROM ai_daily_briefings WHERE owner_id = $1 AND briefing_date = $2 LIMIT 1`,
        [ownerId, localDate]
      );
      if (!exists.rowCount) {
        const [callsQ, queueQ, smsQ] = await Promise.all([
          pool.query(`SELECT status, sentiment, duration_sec FROM ai_outreach_calls WHERE owner_id = $1 LIMIT 50`, [ownerId]),
          pool.query(`SELECT status FROM ai_outreach_queue WHERE owner_id = $1 LIMIT 100`, [ownerId]),
          pool.query(`SELECT direction FROM ai_outreach_messages WHERE owner_id = $1 LIMIT 100`, [ownerId]),
        ]);
        const pendingCount = queueQ.rows.filter((r) => r.status === 'pending').length;
        const hotCount = callsQ.rows.filter((r) => r.sentiment === 'positive').length;
        const totalMins = (callsQ.rows.reduce((s, r) => s + (Number(r.duration_sec) || 0), 0) / 60).toFixed(1);
        const inboundCount = smsQ.rows.filter((m) => m.direction === 'inbound').length;
        const highlights = [
          `${callsQ.rows.length} recent AI calls (${totalMins} mins total)`,
          `${hotCount} positive-sentiment lead(s) ready for follow-up`,
          `${pendingCount} pending lead(s) waiting in your queue`,
          `${inboundCount} inbound SMS message(s) received`,
        ];
        const summary = `Good morning (${localDate})! Your AI Call Center has ${pendingCount} pending lead(s), ${hotCount} warm lead(s), and ${totalMins} mins logged. Scheduled work hours: ${settings.callingHoursStart}–${settings.callingHoursEnd} (${tz}).`;
        await pool.query(
          `INSERT INTO ai_daily_briefings (id, owner_id, briefing_date, summary, highlights, suggested_tasks) VALUES ($1,$2,$3,$4,$5::jsonb,'[]'::jsonb)`,
          [makeId('brf'), ownerId, localDate, summary, JSON.stringify(highlights)]
        );
        stats.briefingsCreated += 1;
      }
    }

    // 2. Collect auto-dial-eligible owners for fair round-robin dispatch
    if (settings.autoDialEnabled && isWithinCallingHours(settings, now)) {
      eligible.push({ ownerId, settings, remainingSlots: settings.maxConcurrentCalls });
    }
  }

  // Round-robin dispatch across owners so one tenant cannot starve others
  let progress = true;
  const maxPerTick = Math.max(1, Number(deps.maxDispatchesPerTick) || 100);
  while (progress && stats.admitted < maxPerTick) {
    progress = false;
    for (const entry of eligible) {
      if (entry.remainingSlots <= 0 || stats.admitted >= maxPerTick) continue;
      const item = await claimNextQueueLead(pool, {
        ownerId: entry.ownerId,
        maxAttempts: entry.settings.maxAttemptsPerLead,
        now: deps.nowFn ? deps.nowFn() : new Date(),
      });
      if (!item) {
        entry.remainingSlots = 0;
        continue;
      }
      stats.attempted += 1;
      const uq = await pool.query(`SELECT id, role, email FROM users WHERE id = $1 LIMIT 1`, [entry.ownerId]);
      const user = uq.rows[0] || { id: entry.ownerId, role: 'agent', email: '' };
      const t0 = performance.now();
      const outcome = await admitAndStartOutboundCall(pool, {
        user,
        ownerId: entry.ownerId,
        settings: entry.settings,
        clientId: item.client_id,
        clientName: item.client_name,
        clientPhone: item.client_phone,
        queueItemId: item.id,
        leaseToken: item.lease_token,
        dispatchKey: `sched:${item.id}:att:${item.attempts}`,
        source: 'scheduler',
        deps,
        now: deps.nowFn ? deps.nowFn() : new Date(),
      });
      stats.admissionLatenciesMs.push(Number((performance.now() - t0).toFixed(3)));

      if (outcome.ok) {
        stats.admitted += 1;
        entry.remainingSlots -= 1;
        progress = true;
      } else if (outcome.code === 'cps_limited') {
        stats.cpsLimited += 1;
        // Stop further dispatches this tick when global CPS token is exhausted
        return stats;
      } else if (outcome.code === 'global_concurrency_cap') {
        stats.capReached += 1;
        return stats;
      } else if (outcome.code === 'tenant_concurrency_cap' || outcome.code === 'daily_cap') {
        stats.capReached += 1;
        entry.remainingSlots = 0;
      } else if (outcome.code === 'insufficient_credits') {
        stats.creditsBlocked += 1;
        entry.remainingSlots = 0;
      } else if (outcome.code === 'opted_out') {
        stats.optedOutBlocked += 1;
        progress = true;
      } else if (outcome.code === 'ambiguous_provider_timeout') {
        stats.unknown += 1;
        entry.remainingSlots -= 1;
      } else {
        stats.failed += 1;
      }
    }
  }

  return stats;
}

/**
 * Background worker (runs every 60s) with overlap guard and shared DB-backed locking.
 */
export function startAiOutreachScheduler(pool, deps = {}) {
  if (!pool || schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      await runSchedulerTick(pool, { deps });
    } catch (err) {
      console.error('[ai-outreach/scheduler]', err.message);
    } finally {
      schedulerRunning = false;
    }
  }, Number(deps.intervalMs) || 60_000);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}
