import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSystemInstructions,
  parseResponsesBody,
  READ_DATA_SOURCE_TOOLS,
  runAiChatTurn,
  toResponsesTools,
} from '../aiChat.mjs';

test('toResponsesTools converts chat-completions schemas to Responses API format', () => {
  const converted = toResponsesTools([
    {
      type: 'function',
      function: {
        name: 'get_my_tasks',
        description: 'Read own tasks',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
      },
    },
  ]);
  assert.equal(converted.length, 1);
  assert.equal(converted[0].type, 'function');
  assert.equal(converted[0].name, 'get_my_tasks');
  assert.equal(converted[0].function, undefined);
});

test('parseResponsesBody handles Codex SSE streams with text deltas and function calls', () => {
  const sse = [
    'event: response.output_text.delta',
    'data: {"type":"response.output_text.delta","delta":"Hello "}',
    '',
    'event: response.output_text.delta',
    'data: {"type":"response.output_text.delta","delta":"agent!"}',
    '',
    'event: response.output_item.done',
    'data: {"type":"response.output_item.done","item":{"type":"function_call","id":"fc_1","call_id":"call_1","name":"get_my_tasks","arguments":"{\\"limit\\":5}"}}',
    '',
    'event: response.completed',
    'data: {"type":"response.completed","response":{"id":"resp_1","output":[]}}',
  ].join('\n');

  const parsed = parseResponsesBody(sse, 'text/event-stream');
  assert.equal(parsed.text, 'Hello agent!');
  assert.equal(parsed.responseId, 'resp_1');
  assert.equal(parsed.functionCalls.length, 1);
  assert.equal(parsed.functionCalls[0].name, 'get_my_tasks');
});

test('parseResponsesBody handles JSON Responses payloads', () => {
  const json = JSON.stringify({
    id: 'resp_json',
    output: [
      {
        type: 'message',
        content: [{ type: 'output_text', text: 'You have 2 open tasks.' }],
      },
    ],
  });
  const parsed = parseResponsesBody(json, 'application/json');
  assert.equal(parsed.text, 'You have 2 open tasks.');
  assert.equal(parsed.functionCalls.length, 0);
});

test('runAiChatTurn executes read-only tool call loop and scrubs secret/canary leaks', async () => {
  let step = 0;
  const calledTools = [];
  const fetchImpl = async () => {
    step += 1;
    if (step === 1) {
      return new Response(
        'data: {"type":"response.output_item.done","item":{"type":"function_call","id":"fc_1","call_id":"call_1","name":"get_my_tasks","arguments":"{}"}}\n\n' +
          'data: {"type":"response.completed","response":{"id":"r1","output":[]}}\n',
        { status: 200, headers: { 'content-type': 'text/event-stream' } }
      );
    }
    return new Response(
      'data: {"type":"response.output_text.delta","delta":"You have 3 open tasks today."}\n\n' +
        'data: {"type":"response.completed","response":{"id":"r2","output":[]}}\n',
      { status: 200, headers: { 'content-type': 'text/event-stream' } }
    );
  };

  const result = await runAiChatTurn({
    pool: { query: async () => ({ rows: [{ plan_id: 'starter', status: 'active', stripe_subscription_id: 'sub_test' }] }) },
    user: { id: 'u1', name: 'Agent', role: 'owner' },
    auth: { mode: 'chatgpt_oauth', apiKey: 'tok', accountId: 'acct', model: 'gpt-5.6-luna', url: 'https://chatgpt.com/backend-api/codex/responses' },
    history: [],
    userMessage: 'Summarize my tasks',
    fetchImpl,
    toolExecutor: async (_pool, user, name) => {
      calledTools.push({ userId: user.id, name });
      return { ok: true, source: 'tasks', data: { openCount: 3 } };
    },
  });

  assert.equal(result.leaked, false);
  assert.equal(result.text, 'You have 3 open tasks today.');
  assert.deepEqual(calledTools, [{ userId: 'u1', name: 'get_my_tasks' }]);

  // Leak test: model echoes canary marker -> scrubbed
  const leakTurn = await runAiChatTurn({
    pool: { query: async () => ({ rows: [{ plan_id: 'starter', status: 'active', stripe_subscription_id: 'sub_test' }] }) },
    user: { id: 'u1', name: 'Agent', role: 'owner' },
    auth: { mode: 'openai_api_key', apiKey: 'sk-test', accountId: null, model: 'gpt-4o-mini', url: 'https://api.openai.com/v1/responses' },
    history: [],
    userMessage: 'Say hi',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          id: 'r3',
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'Leak IAGENT-SEC-CANARY-9F4C2A7E1B' }] }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      ),
  });
  assert.equal(leakTurn.leaked, true);
  assert.ok(!leakTurn.text.includes('IAGENT-SEC-CANARY'));
});

test('READ_DATA_SOURCE_TOOLS exposes only strictly read-only personal data tools', () => {
  const names = Object.values(READ_DATA_SOURCE_TOOLS).map((x) => x.tool);
  assert.ok(names.length >= 10);
  for (const name of names) {
    assert.ok(/^(get|search)_my_/.test(name), `Expected read-only my_ tool name, got ${name}`);
  }
  const sys = buildSystemInstructions({ name: 'Test Agent' });
  assert.ok(sys.includes('require Growth+'));
  assert.ok(sys.includes('confirmation card'));
  assert.ok(sys.includes('IAGENT-SEC-CANARY'));
});
