import WebSocket, { WebSocketServer } from 'ws';

const DEFAULT_HD_MODEL = process.env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1';

const HD_CALL_INSTRUCTIONS = (agentName, clientName) =>
  [
    `You are ${agentName || 'Alex'}, a warm, calm, senior insurance concierge calling for Julylan Johnson at Family First Life.`,
    `Speak naturally, unhurried, and human—short 1-to-2 sentence turns, asking only one question at a time.`,
    `Follow the crisp call flow: (1) Confirm you reached ${clientName || 'the client'} and check if now is an okay minute,`,
    `(2) ask whether final expenses or leaving money to family matters most and whether they have existing coverage,`,
    `(3) do a brief light health/medications/tobacco check, (4) mention we shop multiple A-rated carriers for permanent, fixed, living-benefit coverage,`,
    `and (5) offer two easy times for a 10-minute review directly with licensed agent Julylan Johnson.`,
    `If asked whether you are AI, answer honestly and warmly: "Yes, I am an AI assistant helping Julylan Johnson at Family First Life—I can answer quick questions or get you booked directly with Julylan."`,
    `Compliance: Never quote exact binding rates, never guarantee approval, and NEVER ask for SSN, bank routing/account, or card details.`,
  ].join(' ');

export async function placeOpenAIRealtimeOutboundCall({
  callId,
  toNumber,
  fromNumber,
  baseUrl,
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
    twilioWs.close();
    return;
  }

  let streamSid = null;
  let startedAt = Date.now();
  let callRow = null;
  let voice = 'marin';
  const transcript = [];

  try {
    const q = await pool.query(`SELECT * FROM ai_outreach_calls WHERE id = $1 LIMIT 1`, [callId]);
    callRow = q.rows[0] || null;
    if (callRow?.owner_id) {
      const stQ = await pool.query(`SELECT hd_voice, agent_name FROM ai_outreach_settings WHERE owner_id = $1 LIMIT 1`, [
        callRow.owner_id,
      ]);
      if (stQ.rows[0]?.hd_voice) voice = stQ.rows[0].hd_voice;
      if (callRow && stQ.rows[0]?.agent_name) callRow._agentName = stQ.rows[0].agent_name;
    }
  } catch (err) {
    console.error('[realtime/load]', err.message);
  }

  const openaiWs = new WebSocket(
    `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(DEFAULT_HD_MODEL)}`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    }
  );

  const persistTranscript = async (status) => {
    try {
      const durationSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
      await pool.query(
        `UPDATE ai_outreach_calls SET status = $1, duration_sec = $2, transcript = $3::jsonb, ended_at = CASE WHEN $4 THEN NOW() ELSE ended_at END WHERE id = $5`,
        [status, durationSec, JSON.stringify(transcript), status === 'completed', callId]
      );
    } catch {
      // non-fatal
    }
  };

  openaiWs.on('open', () => {
    const sessionUpdate = {
      type: 'session.update',
      session: {
        type: 'realtime',
        output_modalities: ['audio'],
        instructions: HD_CALL_INSTRUCTIONS(callRow?._agentName, callRow?.client_name),
        audio: {
          input: {
            format: { type: 'audio/pcmu' },
            transcription: { model: 'whisper-1' },
            turn_detection: {
              type: 'server_vad',
              threshold: 0.5,
              prefix_padding_ms: 300,
              silence_duration_ms: 700,
            },
          },
          output: {
            format: { type: 'audio/pcmu' },
            voice,
          },
        },
      },
    };
    openaiWs.send(JSON.stringify(sessionUpdate));

    // Send warm opening greeting immediately
    openaiWs.send(
      JSON.stringify({
        type: 'response.create',
        response: {
          output_modalities: ['audio'],
          instructions: `Greet ${callRow?.client_name || 'them'} warmly by name as ${callRow?._agentName || 'Alex'} calling for Julylan Johnson at Family First Life about the life insurance info they requested, and ask if now is an okay minute.`,
        },
      })
    );
  });

  openaiWs.on('message', (raw) => {
    try {
      const evt = JSON.parse(raw.toString());
      if (evt.type === 'error') {
        console.error('[realtime/openai error]', JSON.stringify(evt.error || evt));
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
        transcript.push({ role: 'client', text: String(evt.transcript).trim(), ts: new Date().toISOString() });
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
        void persistTranscript('in_progress');
      } else if (msg.event === 'media' && msg.media?.payload && openaiWs.readyState === WebSocket.OPEN) {
        openaiWs.send(
          JSON.stringify({
            type: 'input_audio_buffer.append',
            audio: msg.media.payload,
          })
        );
      } else if (msg.event === 'stop') {
        void persistTranscript('completed');
        openaiWs.close();
      }
    } catch {
      // ignore
    }
  });

  const cleanup = () => {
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
