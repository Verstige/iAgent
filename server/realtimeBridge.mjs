import WebSocket, { WebSocketServer } from 'ws';
import {
  analyzeCallTranscript,
  buildCallContext,
  buildOpeningLine,
  buildOutreachSystemPrompt,
  createCallConversationTracker,
  handleClientTurn,
} from './outreachConversation.mjs';

const DEFAULT_HD_MODEL = process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1';

export { buildOutreachSystemPrompt, buildOpeningLine };

export async function placeOpenAIRealtimeOutboundCall({
  callId,
  toNumber,
  fromNumber,
  baseUrl,
  recordCalls = true,
}) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = fromNumber || process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    throw new Error('Twilio credentials are required for Flagship HD calling.');
  }
  const auth = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;
  const params = new URLSearchParams({
    To: toNumber,
    From: from,
    Url: `${baseUrl}/api/ai-outreach/twiml/realtime/${encodeURIComponent(callId)}`,
    Method: 'POST',
    StatusCallback: `${baseUrl}/api/ai-outreach/webhooks/twilio-status`,
    StatusCallbackMethod: 'POST',
    StatusCallbackEvent: 'initiated',
  });
  if (recordCalls) {
    params.set('Record', 'true');
    params.set('RecordingChannels', 'dual');
  }
  params.append('StatusCallbackEvent', 'ringing');
  params.append('StatusCallbackEvent', 'answered');
  params.append('StatusCallbackEvent', 'completed');

  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw new Error(d.message || `Twilio HD dial failed (${r.status})`);
  }
  return {
    provider: 'iagent_voice_hd',
    externalCallId: d.sid,
    status: 'ringing',
    durationSec: 0,
    recordingUrl: '',
    transcript: [],
  };
}

export function attachRealtimeBridge(httpServer, pool) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const urlPath = (req.url || '').split('?')[0];
    const match = urlPath.match(/^\/api\/ai-outreach\/ws\/realtime\/([^/]+)$/);
    if (!match) return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      const callId = decodeURIComponent(match[1]);
      handleTwilioStream(ws, callId, pool);
    });
  });

  console.log(`[iAgent] Flagship HD Realtime bridge attached (model: ${DEFAULT_HD_MODEL})`);
}

async function handleTwilioStream(twilioWs, callId, pool) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('[realtime] Missing OPENAI_API_KEY');
    twilioWs.close();
    return;
  }

  let streamSid = null;
  let sessionReady = false;
  let greetingSent = false;
  let activeResponseId = null;
  let closingAfterResponse = false;
  let closeTimer = null;
  let startedAt = Date.now();
  let callRow = null;
  let voice = 'marin';
  let agentName = 'Alex';
  let customPersona = '';
  let recordCalls = true;
  let ownerName = '';
  let agencyName = '';
  let clientData = null;
  const transcript = [];

  try {
    const q = await pool.query(`SELECT * FROM ai_outreach_calls WHERE id = $1 LIMIT 1`, [callId]);
    callRow = q.rows[0] || null;
    if (callRow?.owner_id) {
      const [stQ, userQ, clientQ] = await Promise.all([
        pool.query(
          `SELECT hd_voice, agent_name, agent_persona, record_calls FROM ai_outreach_settings WHERE owner_id = $1 LIMIT 1`,
          [callRow.owner_id]
        ).catch(() => ({ rows: [] })),
        pool.query(
          `SELECT name, agency_name FROM users WHERE id = $1 LIMIT 1`,
          [callRow.owner_id]
        ).catch(() => ({ rows: [] })),
        callRow.client_id
          ? pool.query(
              `SELECT data FROM clients WHERE id = $1 AND owner_id = $2 LIMIT 1`,
              [callRow.client_id, callRow.owner_id]
            ).catch(() => ({ rows: [] }))
          : Promise.resolve({ rows: [] }),
      ]);
      if (stQ.rows[0]?.hd_voice) voice = stQ.rows[0].hd_voice;
      if (stQ.rows[0]?.agent_name) agentName = stQ.rows[0].agent_name;
      if (stQ.rows[0]?.agent_persona) customPersona = stQ.rows[0].agent_persona;
      if (typeof stQ.rows[0]?.record_calls === 'boolean') recordCalls = stQ.rows[0].record_calls;
      if (userQ.rows[0]?.name) ownerName = userQ.rows[0].name;
      if (userQ.rows[0]?.agency_name) agencyName = userQ.rows[0].agency_name;
      if (clientQ.rows[0]?.data && typeof clientQ.rows[0].data === 'object') clientData = clientQ.rows[0].data;
    }
  } catch (err) {
    console.error('[realtime/load]', err.message);
  }

  const callContext = buildCallContext({
    agentName,
    ownerName,
    agencyName,
    clientName: callRow?.client_name || '',
    clientData,
    recordCalls,
    customPersona,
  });
  const tracker = createCallConversationTracker(callContext);
  const systemInstructions = buildOutreachSystemPrompt(callContext);
  const openingLine = buildOpeningLine(callContext);

  const openaiWs = new WebSocket(
    `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(DEFAULT_HD_MODEL)}`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    }
  );

  const markOptOutInDb = async () => {
    if (!callRow?.owner_id) return;
    try {
      await pool.query(
        `UPDATE ai_outreach_queue
         SET status = 'opted_out', lease_token = '', lease_expires_at = NULL, updated_at = NOW()
         WHERE owner_id = $1 AND ((client_id = $2 AND $2 <> '') OR client_phone = $3)`,
        [callRow.owner_id, callRow.client_id || '', callRow.client_phone || '']
      );
    } catch (err) {
      console.error('[realtime/opt-out]', err.message);
    }
  };

  const persistTranscript = async (status) => {
    try {
      const durationSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
      const analysis = analyzeCallTranscript(transcript);
      const extracted = {
        ...analysis,
        optOutRequested: analysis.optOutRequested || tracker.optedOut,
        objectionsDetected: Array.from(new Set([...analysis.objectionsDetected, ...tracker.objectionsSeen])),
        totalRebuttals: tracker.totalRebuttals,
        appointmentBooked: analysis.appointmentBooked || tracker.appointmentBooked,
        callbackRequested: analysis.callbackRequested || tracker.callbackRequested,
        finalStage: tracker.stage,
      };
      await pool.query(
        `UPDATE ai_outreach_calls
         SET status = $1,
             duration_sec = $2,
             transcript = $3::jsonb,
             extracted_data = COALESCE(extracted_data, '{}'::jsonb) || $4::jsonb,
             ended_at = CASE WHEN $5 THEN NOW() ELSE ended_at END
         WHERE id = $6`,
        [status, durationSec, JSON.stringify(transcript), JSON.stringify(extracted), status === 'completed', callId]
      );
    } catch {
      // non-fatal
    }
  };

  const scheduleClose = (delayMs = 1800) => {
    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      cleanup();
    }, delayMs);
  };

  // Trigger opening greeting ONCE both Twilio streamSid and OpenAI session.updated are ready
  const maybeSendGreeting = () => {
    if (greetingSent || !sessionReady || !streamSid || openaiWs.readyState !== WebSocket.OPEN) return;
    greetingSent = true;
    console.log(`[realtime] Sending opening greeting for call ${callId} (voice: ${voice})`);
    openaiWs.send(
      JSON.stringify({
        type: 'response.create',
        response: {
          output_modalities: ['audio'],
          instructions: `Say exactly one calm, warm opening turn: "${openingLine}" Then STOP and wait patiently for their answer.`,
        },
      })
    );
  };

  openaiWs.on('open', () => {
    console.log(`[realtime] OpenAI WS open for call ${callId}`);
    openaiWs.send(
      JSON.stringify({
        type: 'session.update',
        session: {
          type: 'realtime',
          output_modalities: ['audio'],
          instructions: systemInstructions,
          audio: {
            input: {
              format: { type: 'audio/pcmu' },
              transcription: { model: 'whisper-1' },
              turn_detection: {
                type: 'server_vad',
                threshold: 0.5,
                prefix_padding_ms: 300,
                silence_duration_ms: 650,
                create_response: true,
                interrupt_response: true,
              },
            },
            output: {
              format: { type: 'audio/pcmu' },
              voice,
            },
          },
        },
      })
    );
  });

  openaiWs.on('message', (raw) => {
    try {
      const evt = JSON.parse(raw.toString());
      if (evt.type === 'session.updated') {
        sessionReady = true;
        console.log(`[realtime] session.updated for call ${callId}`);
        maybeSendGreeting();
      } else if (evt.type === 'response.created') {
        activeResponseId = evt.response?.id || 'active';
      } else if (evt.type === 'response.done') {
        activeResponseId = null;
        if (closingAfterResponse) {
          scheduleClose(900);
        }
      } else if (evt.type === 'error') {
        console.error('[realtime/openai error]', JSON.stringify(evt.error || evt));
      } else if (evt.type === 'input_audio_buffer.speech_started') {
        // Natural barge-in: clear queued Twilio playback AND cancel active OpenAI generation
        if (streamSid && twilioWs.readyState === WebSocket.OPEN) {
          twilioWs.send(JSON.stringify({ event: 'clear', streamSid }));
        }
        if (activeResponseId && openaiWs.readyState === WebSocket.OPEN && !closingAfterResponse) {
          openaiWs.send(JSON.stringify({ type: 'response.cancel' }));
          activeResponseId = null;
        }
      } else if (
        (evt.type === 'response.output_audio.delta' || evt.type === 'response.audio.delta') &&
        evt.delta &&
        streamSid &&
        twilioWs.readyState === WebSocket.OPEN
      ) {
        twilioWs.send(
          JSON.stringify({
            event: 'media',
            streamSid,
            media: { payload: evt.delta },
          })
        );
      } else if (
        (evt.type === 'response.output_audio_transcript.done' || evt.type === 'response.audio_transcript.done') &&
        evt.transcript
      ) {
        transcript.push({ role: 'agent', text: String(evt.transcript).trim(), ts: new Date().toISOString() });
        void persistTranscript('in_progress');
      } else if (evt.type === 'conversation.item.input_audio_transcription.completed' && evt.transcript) {
        const text = String(evt.transcript).trim();
        transcript.push({ role: 'client', text, ts: new Date().toISOString() });
        const turn = handleClientTurn(tracker, text);

        if (turn.shouldMarkOptOut) {
          console.log(`[realtime] Immediate opt-out/DNC honored on call ${callId}`);
          closingAfterResponse = true;
          void markOptOutInDb();
          if (streamSid && twilioWs.readyState === WebSocket.OPEN) {
            twilioWs.send(JSON.stringify({ event: 'clear', streamSid }));
          }
          if (openaiWs.readyState === WebSocket.OPEN) {
            if (activeResponseId) openaiWs.send(JSON.stringify({ type: 'response.cancel' }));
            openaiWs.send(
              JSON.stringify({
                type: 'response.create',
                response: {
                  output_modalities: ['audio'],
                  instructions: `Say exactly this polite opt-out confirmation with ZERO rebuttal: "${turn.reply}"`,
                },
              })
            );
          }
          scheduleClose(6500);
        } else if (turn.action === 'graceful_exit') {
          console.log(`[realtime] Rebuttal limit reached (${turn.category}) on call ${callId}; exiting gracefully`);
          closingAfterResponse = true;
          if (openaiWs.readyState === WebSocket.OPEN) {
            if (activeResponseId) openaiWs.send(JSON.stringify({ type: 'response.cancel' }));
            openaiWs.send(
              JSON.stringify({
                type: 'response.create',
                response: {
                  output_modalities: ['audio'],
                  instructions: `Say this respectful goodbye with NO further persuasion: "${turn.reply}"`,
                },
              })
            );
          }
          scheduleClose(6500);
        } else if (turn.instructionHint && openaiWs.readyState === WebSocket.OPEN) {
          openaiWs.send(
            JSON.stringify({
              type: 'conversation.item.create',
              item: {
                type: 'message',
                role: 'system',
                content: [{ type: 'input_text', text: `[COACH] ${turn.instructionHint}` }],
              },
            })
          );
        }

        void persistTranscript('in_progress');
      }
    } catch {
      // ignore malformed frames
    }
  });

  twilioWs.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.event === 'start') {
        streamSid = msg.start?.streamSid;
        startedAt = Date.now();
        console.log(`[realtime] Twilio stream started (${streamSid}) for call ${callId}`);
        void persistTranscript('in_progress');
        maybeSendGreeting();
      } else if (msg.event === 'media' && msg.media?.payload && openaiWs.readyState === WebSocket.OPEN && !closingAfterResponse) {
        openaiWs.send(
          JSON.stringify({
            type: 'input_audio_buffer.append',
            audio: msg.media.payload,
          })
        );
      } else if (msg.event === 'stop') {
        console.log(`[realtime] Twilio stream stopped for call ${callId}`);
        void persistTranscript('completed');
        if (openaiWs.readyState === WebSocket.OPEN) openaiWs.close();
      }
    } catch {
      // ignore
    }
  });

  const cleanup = () => {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    void persistTranscript('completed');
    if (openaiWs.readyState === WebSocket.OPEN) openaiWs.close();
    if (twilioWs.readyState === WebSocket.OPEN) twilioWs.close();
  };
  twilioWs.on('close', cleanup);
  openaiWs.on('close', () => {
    if (twilioWs.readyState === WebSocket.OPEN) twilioWs.close();
  });
  openaiWs.on('error', (err) => {
    console.error('[realtime/openai]', err.message);
    cleanup();
  });
}
