import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createComposioCalendarEvent, mountCalendar } from '../calendar.mjs';
function fixture(query) { const routes=new Map();const app={get:(p,...h)=>routes.set('GET '+p,h.at(-1)),post:(p,...h)=>routes.set('POST '+p,h.at(-1)),delete:(p,...h)=>routes.set('DELETE '+p,h.at(-1))};mountCalendar(app,{query},()=>{},()=>{});return routes; }
function response(){return {code:200,status(n){this.code=n;return this;},set(){return this;},json(v){this.data=v;return this;},send(v){this.data=v;return this;}};}
test('status reports current user connection without exposing tokens',async()=>{let args;const routes=fixture(async(sql,p)=>{args=p;return {rowCount:1};});const res=response();await routes.get('GET /api/calendar/status')({user:{id:'agent-1'}},res);assert.deepEqual(args,['agent-1']);assert.equal(res.data.connected,true);assert.equal('tokens' in res.data,false);});
test('connect fails clearly without OAuth configuration',async()=>{delete process.env.GOOGLE_CLIENT_ID;const routes=fixture(async()=>{throw Error('must not store state');});const res=response();await routes.get('POST /api/calendar/connect')({user:{id:'a'}},res);assert.equal(res.code,503);});
test('callback rejects state belonging to another session',async()=>{process.env.GOOGLE_CLIENT_ID='test';process.env.GOOGLE_CLIENT_SECRET='test';process.env.GOOGLE_REDIRECT_URI='https://example.com/api/calendar/callback';process.env.CALENDAR_TOKEN_KEY='a'.repeat(64);let params;const routes=fixture(async(sql,p)=>{params=p;return {rowCount:0};});const res=response();await routes.get('GET /api/calendar/callback')({query:{state:'old-state'},user:{id:'agent-a'},sessionTokenHash:'session-a'},res);assert.equal(res.code,400);assert.deepEqual(params,['old-state','agent-a','session-a']);});

test('public availability returns only time and available boolean (no private event titles)', async () => {
  const prev = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-composio-key';
  const routes = new Map();
  const app = {
    get: (p, ...h) => routes.set('GET ' + p, h.at(-1)),
    post: (p, ...h) => routes.set('POST ' + p, h.at(-1)),
    delete: (p, ...h) => routes.set('DELETE ' + p, h.at(-1)),
  };
  const composioClient = {
    executeTool: async () => ({
      data: {
        calendars: {
          primary: {
            busy: [{ start: '2026-12-30T15:00:00Z', end: '2026-12-30T16:00:00Z', summary: 'PRIVATE MEDICAL APPT' }],
          },
        },
      },
    }),
  };
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM users')) return { rowCount: 1, rows: [{ id: 'agent-1' }] };
      if (sql.includes('FROM public_bookings')) return { rowCount: 1, rows: [{ booking_time: '10:00', duration_min: 30 }] };
      if (sql.includes('FROM composio_connections')) {
        return {
          rowCount: 1,
          rows: [{ user_id: 'agent-1', toolkit_slug: 'googlecalendar', connected_account_id: 'ca_cal_1', status: 'ACTIVE', account_email: 'agent@agency.com' }],
        };
      }
      return { rowCount: 0, rows: [] };
    },
  };
  mountCalendar(app, pool, () => {}, () => {}, { composioClient });
  const res = response();
  try {
    await routes.get('GET /api/public/availability/:agentId')(
      { params: { agentId: 'agent-1' }, query: { date: '2026-12-30', duration: '30' } },
      res
    );
    assert.equal(res.code, 200);
    assert.equal(JSON.stringify(res.data).includes('PRIVATE MEDICAL APPT'), false);
    const tenAm = res.data.slots.find((s) => s.time === '10:00');
    assert.equal(tenAm.available, false);
    assert.deepEqual(Object.keys(tenAm).sort(), ['available', 'time']);
  } finally {
    if (prev === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prev;
  }
});

test('POST /api/calendar/events creates local booking and syncs to Google Calendar via Composio', async () => {
  const prev = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test-composio-key';
  const routes = new Map();
  const app = {
    get: (p, ...h) => routes.set('GET ' + p, h.at(-1)),
    post: (p, ...h) => routes.set('POST ' + p, h.at(-1)),
    delete: (p, ...h) => routes.set('DELETE ' + p, h.at(-1)),
  };
  let toolCalled = '';
  const composioClient = {
    executeTool: async ({ toolSlug }) => {
      toolCalled = toolSlug;
      return { successful: true, data: { id: 'gcal_evt_77', htmlLink: 'https://calendar.google.com/event?eid=77' } };
    },
  };
  const pool = {
    query: async (sql) => {
      if (sql.includes('FROM composio_connections')) {
        return {
          rowCount: 1,
          rows: [{ user_id: 'agent-1', toolkit_slug: 'googlecalendar', connected_account_id: 'ca_cal_1', status: 'ACTIVE', account_email: 'agent@agency.com' }],
        };
      }
      return { rowCount: 1, rows: [] };
    },
  };
  mountCalendar(app, pool, () => {}, () => {}, { composioClient });
  const res = response();
  try {
    await routes.get('POST /api/calendar/events')(
      {
        user: { id: 'agent-1' },
        body: { clientName: 'Jane Doe', clientEmail: 'jane@example.com', date: '2026-12-30', time: '13:00', durationMin: 30 },
      },
      res
    );
    assert.equal(res.code, 200);
    assert.equal(toolCalled, 'GOOGLECALENDAR_CREATE_EVENT');
    assert.equal(res.data.googleSync.synced, true);
    assert.equal(res.data.booking.sync_status, 'synced');
    assert.equal(res.data.booking.google_event_id, 'gcal_evt_77');
  } finally {
    if (prev === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = prev;
  }
});

test('calendar creation requires a Google event ID before reporting sync success', async () => {
  const previous = process.env.COMPOSIO_API_KEY;
  process.env.COMPOSIO_API_KEY = 'test';
  try {
    const pool = { query: async () => ({ rows: [{ status: 'ACTIVE', connected_account_id: 'ca_test' }] }) };
    for (const result of [{ successful: true, data: {} }, { successful: false, data: { id: 'event' } }]) {
      const output = await createComposioCalendarEvent(pool, 'agent', { title: 'Test', date: '2026-12-30', time: '10:00' }, { client: { executeTool: async () => result } });
      assert.equal(output.synced, false);
    }
  } finally {
    if (previous === undefined) delete process.env.COMPOSIO_API_KEY;
    else process.env.COMPOSIO_API_KEY = previous;
  }
});
