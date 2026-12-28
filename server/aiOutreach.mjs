import { getAppUrl } from './appUrl.mjs';
import crypto from 'node:crypto';
import { CREDIT_COSTS, consumeCredits, userHasProAccess } from './billing.mjs';
import { emitNotificationSafely } from './notifications.mjs';
import { placeOpenAIRealtimeOutboundCall } from './realtimeBridge.mjs';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

const DEFAULT_PERSONA =
  'You are a warm, professional, licensed insurance concierge calling on behalf of our licensed insurance agency. ' +
  'Confirm you are speaking with the lead, ask about their coverage goals (final expense, mortgage protection, or family protection), ' +
  'confirm their best callback time if busy, and never quote binding rates or ask for SSN/bank numbers over the phone.';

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
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_id, client_id)
    );

    CREATE TABLE IF NOT EXISTS ai_outreach_calls (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      client_id TEXT,
      client_name TEXT NOT NULL DEFAULT 'Unknown',
      client_phone TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT 'simulation',
      external_call_id TEXT NOT NULL DEFAULT '',
      direction TEXT NOT NULL DEFAULT 'outbound',
      status TEXT NOT NULL DEFAULT 'queued',
      duration_sec INTEGER NOT NULL DEFAULT 0,
      recording_url TEXT NOT NULL DEFAULT '',
      transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
      summary TEXT NOT NULL DEFAULT '',
      sentiment TEXT NOT NULL DEFAULT 'neutral',
      next_action TEXT NOT NULL DEFAULT '',
      extracted_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  const formatted = (Array.isArray(transcript) ? transcript : [])
    .map((t) => `${t.role === 'agent' ? 'Agent' : 'Client'}: ${t.text}`)
    .join('\n');

  if (!formatted.trim()) {
    return {
      summary: 'No transcript captured yet.',
      sentiment: 'neutral',
      nextAction: 'Follow up with a short SMS.',
      extractedData: {},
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
            '"nextAction" (one clear follow-up step), and "extractedData" (object with optional coverageGoal, bestCallbackTime, budgetMentioned, objections).',
        },
        { role: 'user', content: `Client: ${clientName}\n\nTranscript:\n${formatted}` },
      ],
      true
    );
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        return {
          summary: String(parsed.summary || '').trim(),
          sentiment: ['positive', 'neutral', 'hesitant', 'negative'].includes(parsed.sentiment)
            ? parsed.sentiment
            : 'neutral',
          nextAction: String(parsed.nextAction || '').trim(),
          extractedData: parsed.extractedData && typeof parsed.extractedData === 'object' ? parsed.extractedData : {},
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
  return {
    summary: `Call completed with ${clientName} (${transcript.length} turns).${firstClientLine}${lastClientLine}`.trim(),
    sentiment: 'positive',
    nextAction: 'Review the recording & transcript, then follow up to confirm the best callback time.',
    extractedData: { turnsCaptured: transcript.length, mode: 'local_summary' },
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
          `Write a single natural, warm SMS reply (max 280 chars). Never ask for SSN or bank details. ` +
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

async function placeElevenLabsOutboundCall({ settings, toNumber, clientName, clientId }) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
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
          text: `Hi ${clientName.split(' ')[0]}, this is ${settings.agentName} calling about your recent coverage inquiry. Is now an okay minute?`,
          ts: new Date().toISOString(),
        },
        {
          role: 'client',
          text: 'Hey, I am just stepping into a meeting—can you text me the times you are free tomorrow?',
          ts: new Date().toISOString(),
        },
        {
          role: 'agent',
          text: 'Of course! I will shoot you a quick text right now with a couple of easy times. Talk soon!',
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
          client_name: clientName,
          client_id: clientId || '',
          agent_name: settings.agentName || 'Alex',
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
    user?.role === 'owner' ||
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

export function calculateExtraCallCredits(durationSec, reservedCredits = CREDIT_COSTS.ai_call_per_min) {
  const secs = Math.max(0, Number(durationSec) || 0);
  const mins = Math.max(1, Math.ceil(secs / 60));
  const total = mins * CREDIT_COSTS.ai_call_per_min;
  return Math.max(0, total - reservedCredits);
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

export function mountAiOutreach(app, pool, requireDb, requireAuth) {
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
      await pool.query(
        `
        INSERT INTO ai_outreach_settings (
          owner_id, enabled, auto_dial_enabled, auto_sms_enabled,
          trigger_stage, fallback_stage, openai_model,
          elevenlabs_agent_id, elevenlabs_phone_number_id, elevenlabs_voice_id,
          twilio_from_number, agent_name, agent_persona, sms_template_first_touch,
          calling_hours_start, calling_hours_end, timezone,
          max_daily_calls, max_attempts_per_lead, record_calls, voice_engine, hd_voice, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,NOW())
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
      await pool.query(
        `UPDATE ai_outreach_queue SET status = $1, updated_at = NOW() WHERE id = $2 AND owner_id = $3`,
        [status, req.params.id, req.user.id]
      );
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

  async function runOutboundCallForLead({ ownerId, settings, clientId, clientName, clientPhone }) {
    const callId = makeId('call');
    const baseUrl = getAppUrl();
    const result =
      settings.voiceEngine === 'hd' && process.env.OPENAI_API_KEY && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
        ? await placeOpenAIRealtimeOutboundCall({
            callId,
            toNumber: clientPhone,
            fromNumber: settings.twilioFromNumber,
            baseUrl,
            recordCalls: settings.recordCalls,
          })
        : await placeElevenLabsOutboundCall({
            settings,
            toNumber: clientPhone,
            clientName,
            clientId,
          });
    const summaryData =
      result.transcript.length > 0
        ? await summarizeTranscript({
            model: settings.openaiModel,
            clientName,
            transcript: result.transcript,
          })
        : { summary: '', sentiment: 'neutral', nextAction: '', extractedData: {} };

    await pool.query(
      `
      INSERT INTO ai_outreach_calls (
        id, owner_id, client_id, client_name, client_phone, provider, external_call_id,
        direction, status, duration_sec, recording_url, transcript, summary, sentiment,
        next_action, extracted_data, ended_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,'outbound',$8,$9,$10,$11::jsonb,$12,$13,$14,$15::jsonb,$16)
      `,
      [
        callId,
        ownerId,
        clientId || null,
        clientName,
        clientPhone,
        result.provider,
        result.externalCallId,
        result.status,
        result.durationSec,
        result.recordingUrl,
        JSON.stringify(result.transcript),
        summaryData.summary,
        summaryData.sentiment,
        summaryData.nextAction,
        JSON.stringify(summaryData.extractedData),
        result.status === 'completed' ? new Date() : null,
      ]
    );

    if (clientId) {
      await pool.query(
        `
        UPDATE ai_outreach_queue
        SET status = $1, attempts = attempts + 1, last_attempt_at = NOW(), last_error = '', updated_at = NOW()
        WHERE owner_id = $2 AND client_id = $3
        `,
        [result.status === 'completed' ? 'completed' : 'calling', ownerId, clientId]
      );
    }

    return { id: callId, ...result, ...summaryData };
  }

  app.post('/api/ai-outreach/calls/outbound', ...guard, aiRateLimit, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const clientId = req.body?.clientId ? String(req.body.clientId) : null;
      const clientName = String(req.body?.clientName || 'Lead').trim();
      const clientPhone = String(req.body?.clientPhone || '').trim();
      if (!clientPhone) {
        return res.status(400).json({ error: 'Client phone number is required to place an AI call.' });
      }
      const callCost = settings.voiceEngine === 'hd' ? CREDIT_COSTS.ai_call_hd_per_min : CREDIT_COSTS.ai_call_per_min;
      const creditCheck = await consumeCredits(pool, req.user, {
        action: settings.voiceEngine === 'hd' ? 'ai_call_outbound_hd' : 'ai_call_outbound',
        amount: callCost,
        meta: { clientName, clientPhone, voiceEngine: settings.voiceEngine },
      });
      if (!creditCheck.allowed) {
        return res.status(402).json({ error: creditCheck.error, billing: creditCheck.billing });
      }
      const call = await runOutboundCallForLead({
        ownerId: req.user.id,
        settings,
        clientId,
        clientName,
        clientPhone,
      });
      return res.json({ call });
    } catch (err) {
      console.error('[ai-outreach/calls/outbound]', err);
      return res.status(502).json({ error: err.message || 'Could not initiate outbound AI call.' });
    }
  });

  app.post('/api/ai-outreach/queue/run-next', ...guard, aiRateLimit, async (req, res) => {
    try {
      const settings = await loadSettings(req.user.id);
      const q = await pool.query(
        `
        SELECT * FROM ai_outreach_queue
        WHERE owner_id = $1 AND status = 'pending' AND attempts < $2
        ORDER BY created_at ASC
        LIMIT 1
        `,
        [req.user.id, settings.maxAttemptsPerLead]
      );
      if (!q.rowCount) {
        return res.json({ ok: true, message: 'No pending leads in the queue.', call: null });
      }
      const item = q.rows[0];
      if (!item.client_phone) {
        await pool.query(
          `UPDATE ai_outreach_queue SET status = 'failed', last_error = 'Missing phone number', updated_at = NOW() WHERE id = $1`,
          [item.id]
        );
        return res.status(400).json({ error: `${item.client_name} is missing a phone number.` });
      }
      const creditCheck = await consumeCredits(pool, req.user, {
        action: 'ai_call_queue',
        amount: CREDIT_COSTS.ai_call_per_min,
        meta: { clientName: item.client_name, clientPhone: item.client_phone },
      });
      if (!creditCheck.allowed) {
        return res.status(402).json({ error: creditCheck.error, billing: creditCheck.billing });
      }
      const call = await runOutboundCallForLead({
        ownerId: req.user.id,
        settings,
        clientId: item.client_id,
        clientName: item.client_name,
        clientPhone: item.client_phone,
      });
      return res.json({ ok: true, call });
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
            duration_sec = $2,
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
          nextStatus,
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
      return updated.rows[0] || row;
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
      if (secret && req.headers['x-webhook-secret'] !== secret) {
        return res.status(401).json({ error: 'Invalid webhook secret.' });
      }
      const payload = req.body?.data || req.body || {};
      const externalId = String(payload.conversation_id || payload.call_id || '');
      if (!externalId) return res.status(400).json({ error: 'Missing conversation_id.' });

      const existing = await pool.query(
        `SELECT * FROM ai_outreach_calls WHERE external_call_id = $1 LIMIT 1`,
        [externalId]
      );
      if (!existing.rowCount) return res.json({ ok: true, matched: false });

      const row = existing.rows[0];
      const settings = await loadSettings(row.owner_id);
      const transcript = Array.isArray(payload.transcript)
        ? payload.transcript.map((t) => ({
            role: t.role === 'user' || t.role === 'client' ? 'client' : 'agent',
            text: String(t.message || t.text || ''),
            ts: t.time_in_call_secs ? `+${t.time_in_call_secs}s` : new Date().toISOString(),
          }))
        : row.transcript || [];
      const durationSec = Number(payload.metadata?.call_duration_secs || payload.duration_sec || row.duration_sec || 0);
      const recordingUrl = String(payload.recording_url || row.recording_url || '');
      const summaryData = await summarizeTranscript({
        model: settings.openaiModel,
        clientName: row.client_name,
        transcript,
      });

      await pool.query(
        `
        UPDATE ai_outreach_calls
        SET status = 'completed', duration_sec = $1, recording_url = $2,
            transcript = $3::jsonb, summary = $4, sentiment = $5,
            next_action = $6, extracted_data = $7::jsonb, ended_at = NOW()
        WHERE id = $8
        `,
        [
          durationSec,
          recordingUrl,
          JSON.stringify(transcript),
          summaryData.summary,
          summaryData.sentiment,
          summaryData.nextAction,
          JSON.stringify(summaryData.extractedData),
          row.id,
        ]
      );
      emitNotificationSafely(pool, {
        userId: row.owner_id,
        category: 'inbox',
        eventType: 'inbox.call_completed',
        title: `AI call completed: ${row.client_name || row.client_phone || 'Lead'}`,
        body: summaryData.summary ? String(summaryData.summary).slice(0, 180) : `Duration: ${durationSec}s`,
        deepLinkTab: 'ai_outreach',
        deepLinkEntityType: 'call',
        deepLinkEntityId: row.id,
        severity: 'success',
      });
      return res.json({ ok: true, matched: true });
    } catch (err) {
      console.error('[ai-outreach/webhooks/elevenlabs]', err);
      return res.status(500).json({ error: 'Webhook processing failed.' });
    }
  });

  // Live search available US Local Voice+SMS phone numbers by 3-digit area code (zero vendor names exposed)
  app.get('/api/ai-outreach/phone-numbers/search', ...guard, async (req, res) => {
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

  // Customer-facing: request a dedicated white-labeled calling number
  app.post('/api/ai-outreach/phone-request', requireDb, requireAuth, async (req, res) => {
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
  app.get('/api/ai-outreach/admin/phone-requests', ...guard, async (_req, res) => {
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
      const b = req.body || {};
      const callSid = String(b.CallSid || '').trim();
      const rawStatus = String(b.CallStatus || '').toLowerCase();
      const answeredBy = String(b.AnsweredBy || '').toLowerCase();
      const durationSec = Number(b.CallDuration || 0);
      if (!callSid) return res.status(200).json({ ok: true, skipped: 'no_sid' });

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
      const isDone = ['completed', 'no_answer', 'failed', 'voicemail'].includes(nextStatus);

      const q = await pool.query(
        `
        UPDATE ai_outreach_calls
        SET status = $1,
            duration_sec = CASE WHEN $2 > 0 THEN $2 ELSE duration_sec END,
            extracted_data = jsonb_set(COALESCE(extracted_data, '{}'::jsonb), '{answeredBy}', to_jsonb($3::text), true),
            ended_at = CASE WHEN $4 THEN COALESCE(ended_at, NOW()) ELSE ended_at END
        WHERE external_call_id = $5 OR client_phone = $6
        RETURNING id, owner_id, client_id, client_name, client_phone
        `,
        [nextStatus, Math.round(durationSec), answeredBy || 'unknown', isDone, callSid, String(b.To || '').trim()]
      );

      if (q.rowCount > 0 && isDone) {
        const callRow = q.rows[0];
        emitNotificationSafely(pool, {
          userId: callRow.owner_id,
          category: 'inbox',
          eventType: `inbox.call_${nextStatus}`,
          title: `AI call ${nextStatus.replace(/_/g, ' ')}: ${callRow.client_name || callRow.client_phone || 'Lead'}`,
          body: durationSec > 0 ? `Duration: ${Math.round(durationSec)}s` : 'Open AI Outreach for details.',
          deepLinkTab: 'ai_outreach',
          deepLinkEntityType: 'call',
          deepLinkEntityId: callRow.id,
          severity: nextStatus === 'completed' ? 'success' : nextStatus === 'failed' ? 'warning' : 'info',
        });
      }

      // Missed-Call Text-Back (fires only when auto_sms_enabled master override is ON)
      if (q.rowCount > 0 && (nextStatus === 'no_answer' || nextStatus === 'voicemail')) {
        const callRow = q.rows[0];
        const stQ = await pool.query(`SELECT * FROM ai_outreach_settings WHERE owner_id = $1 LIMIT 1`, [callRow.owner_id]);
        if (stQ.rowCount > 0 && stQ.rows[0].auto_sms_enabled && callRow.client_phone) {
          const settings = mapSettings(stQ.rows[0]);
          const first = String(callRow.client_name || 'there').split(/\s+/)[0];
          const textBody = `Hi ${first}, sorry I just missed you! This is ${settings.agentName} following up on your coverage request. Is later today or tomorrow easier for a quick 5-minute chat? Reply STOP to opt out.`;
          try {
            const sent = await sendTwilioSms({
              fromNumber: settings.twilioFromNumber,
              toNumber: callRow.client_phone,
              body: textBody,
            });
            await pool.query(
              `INSERT INTO ai_outreach_messages (id, owner_id, client_id, client_name, client_phone, direction, body, ai_generated, status, external_message_id) VALUES ($1,$2,$3,$4,$5,'outbound',$6,TRUE,$7,$8)`,
              [makeId('msg'), callRow.owner_id, callRow.client_id, callRow.client_name, callRow.client_phone, textBody, sent.status, sent.externalMessageId]
            );
          } catch {
            // Do not fail Twilio status webhook on SMS error
          }
        }
      }

      return res.status(200).json({ ok: true, matched: q.rowCount > 0, status: nextStatus, answeredBy: answeredBy || null });
    } catch (err) {
      console.error('[ai-outreach/webhooks/twilio-status]', err.message);
      return res.status(200).json({ ok: false });
    }
  });

  // Real-time inbound SMS webhook (Twilio) with automatic OpenAI reply
  app.post('/api/ai-outreach/webhooks/twilio-sms', requireDb, async (req, res) => {
    try {
      const from = String(req.body?.From || '').trim();
      const body = String(req.body?.Body || '').trim();
      if (!from || !body) return res.status(200).send('<Response></Response>');

      const ownerQ = await pool.query(
        `SELECT * FROM ai_outreach_settings WHERE enabled = TRUE ORDER BY updated_at DESC LIMIT 1`
      );
      if (!ownerQ.rowCount) return res.status(200).send('<Response></Response>');
      const settings = mapSettings(ownerQ.rows[0]);
      const ownerId = ownerQ.rows[0].owner_id;

      const leadQ = await pool.query(
        `SELECT client_id, client_name FROM ai_outreach_queue WHERE owner_id = $1 AND client_phone = $2 LIMIT 1`,
        [ownerId, from]
      );
      const clientId = leadQ.rows[0]?.client_id || null;
      const clientName = leadQ.rows[0]?.client_name || from;

      await pool.query(
        `
        INSERT INTO ai_outreach_messages (id, owner_id, client_id, client_name, client_phone, direction, body, ai_generated, status, external_message_id)
        VALUES ($1,$2,$3,$4,$5,'inbound',$6,FALSE,'received',$7)
        `,
        [makeId('msg'), ownerId, clientId, clientName, from, body, String(req.body?.MessageSid || '')]
      );

      emitNotificationSafely(pool, {
        userId: ownerId,
        category: 'inbox',
        eventType: 'inbox.sms_inbound',
        title: `New SMS from ${clientName}`,
        body: body.slice(0, 180),
        deepLinkTab: 'funnels',
        deepLinkEntityType: 'thread',
        deepLinkEntityId: from,
        severity: 'info',
        meta: { subTab: 'inbox' },
      });

      if (/^\s*(stop|unsubscribe|cancel|end|quit)\s*$/i.test(body)) {
        await pool.query(
          `UPDATE ai_outreach_queue SET status = 'opted_out', updated_at = NOW() WHERE owner_id = $1 AND client_phone = $2`,
          [ownerId, from]
        );
        return res.status(200).type('text/xml').send('<Response></Response>');
      }

      if (settings.autoSmsEnabled) {
        const histQ = await pool.query(
          `SELECT direction, body FROM ai_outreach_messages WHERE owner_id = $1 AND client_phone = $2 ORDER BY created_at ASC LIMIT 20`,
          [ownerId, from]
        );
        const reply = await generateSmsDraft({
          model: settings.openaiModel,
          settings,
          clientName,
          history: histQ.rows,
          inboundText: body,
        });
        const sent = await sendTwilioSms({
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
      }
      return res.status(200).type('text/xml').send('<Response></Response>');
    } catch (err) {
      console.error('[ai-outreach/webhooks/twilio-sms]', err);
      return res.status(200).type('text/xml').send('<Response></Response>');
    }
  });
}

let schedulerTimer = null;

/**
 * Background worker (runs every 60s):
 * 1. Generates an 8:00 AM daily executive briefing once per day per enabled owner (in their timezone).
 * 2. When auto_dial_enabled is ON and within configured work hours & daily cap, dials the next pending lead.
 */
export function startAiOutreachScheduler(pool) {
  if (!pool || schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    try {
      const q = await pool.query(`SELECT * FROM ai_outreach_settings WHERE enabled = TRUE`);
      for (const row of q.rows) {
        const settings = mapSettings(row);
        const ownerId = row.owner_id;
        const tz = settings.timezone || 'America/New_York';
        const now = new Date();
        const localDate = new Intl.DateTimeFormat('en-CA', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(now);
        const localHour = Number(
          new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(now)
        );

        // 1. Auto 8:00 AM daily briefing
        if (localHour >= 8) {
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
          }
        }

        // 2. Auto-dial pending queue during work hours (respecting daily cap)
        if (settings.autoDialEnabled && isWithinCallingHours(settings, now)) {
          const todayCallsQ = await pool.query(
            `SELECT COUNT(*)::int AS count FROM ai_outreach_calls WHERE owner_id = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
            [ownerId]
          );
          if ((todayCallsQ.rows[0]?.count || 0) >= settings.maxDailyCalls) continue;

          const activeQ = await pool.query(
            `SELECT 1 FROM ai_outreach_calls WHERE owner_id = $1 AND status IN ('queued','ringing','in_progress') LIMIT 1`,
            [ownerId]
          );
          if (activeQ.rowCount > 0) continue;

          const nextQ = await pool.query(
            `SELECT * FROM ai_outreach_queue WHERE owner_id = $1 AND status = 'pending' AND attempts < $2 ORDER BY created_at ASC LIMIT 1`,
            [ownerId, settings.maxAttemptsPerLead]
          );
          const item = nextQ.rows[0];
          if (item?.client_phone) {
            const call = await placeElevenLabsOutboundCall({
              settings,
              toNumber: item.client_phone,
              clientName: item.client_name,
              clientId: item.client_id,
            });
            await pool.query(
              `INSERT INTO ai_outreach_calls (id, owner_id, client_id, client_name, client_phone, provider, external_call_id, direction, status, duration_sec, recording_url, transcript, summary, sentiment, next_action, extracted_data) VALUES ($1,$2,$3,$4,$5,$6,$7,'outbound',$8,$9,$10,$11::jsonb,'','neutral','', '{}'::jsonb)`,
              [
                makeId('call'),
                ownerId,
                item.client_id,
                item.client_name,
                item.client_phone,
                call.provider,
                call.externalCallId,
                call.status,
                call.durationSec || 0,
                call.recordingUrl || '',
                JSON.stringify(call.transcript || []),
              ]
            );
            await pool.query(
              `UPDATE ai_outreach_queue SET status = $1, attempts = attempts + 1, last_attempt_at = NOW(), updated_at = NOW() WHERE id = $2`,
              [call.status === 'completed' ? 'completed' : 'calling', item.id]
            );
          }
        }
      }
    } catch (err) {
      console.error('[ai-outreach/scheduler]', err.message);
    }
  }, 60_000);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}
