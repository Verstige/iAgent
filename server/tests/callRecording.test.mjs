import test from 'node:test';
import assert from 'node:assert/strict';
import { placeOpenAIRealtimeOutboundCall } from '../realtimeBridge.mjs';

test('HD calls request dual-channel recording only when enabled', async () => {
  const originalFetch = globalThis.fetch;
  const previous = { ...process.env };
  process.env.TWILIO_ACCOUNT_SID = 'test';
  process.env.TWILIO_AUTH_TOKEN = 'test';
  try {
    for (const enabled of [true, false]) {
      globalThis.fetch = async (_url, options) => {
        assert.equal(options.body.get('Record'), enabled ? 'true' : null);
        assert.equal(options.body.get('RecordingChannels'), enabled ? 'dual' : null);
        return { ok: true, json: async () => ({ sid: 'CA_test' }) };
      };
      await placeOpenAIRealtimeOutboundCall({ callId: 'call_test', toNumber: '+15555550100', fromNumber: '+15555550101', baseUrl: 'https://example.com', recordCalls: enabled });
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN']) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  }
});
