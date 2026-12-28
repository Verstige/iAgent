import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { emitNotificationSafely } from './notifications.mjs';
import {
  completeComposioOAuthCallback,
  createComposioClient,
  disconnectComposioToolkit,
  getComposioConfig,
  getStoredComposioConnection,
  initiateComposioOAuth,
  publicConnectionSummary,
  sanitizeComposioError,
} from './composio.mjs';
import { requireStarterAccess } from './billing.mjs';

const DEFAULT_SLOT_TIMES = ['09:00', '10:00', '11:30', '13:00', '14:30', '16:00', '17:30', '19:00'];

function isDirectGoogleConfigured() {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REDIRECT_URI &&
      /^[a-f\d]{64}$/i.test(process.env.CALENDAR_TOKEN_KEY || '')
  );
}

function getEncryptionKey() {
  return Buffer.from(process.env.CALENDAR_TOKEN_KEY, 'hex');
}

function seal(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

function open(value) {
  const b = Buffer.from(value, 'base64');
  const c = createDecipheriv('aes-256-gcm', getEncryptionKey(), b.subarray(0, 12));
  c.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([c.update(b.subarray(28)), c.final()]).toString());
}

function parseIsoDate(dateStr) {
  const s = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : s;
}

function normalizeTime(timeStr) {
  const s = String(timeStr || '10:00').trim();
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  if (!m) return '10:00';
  const hh = Math.min(23, Math.max(0, Number(m[1])));
  const mm = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function extractItems(payload, keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) {
    const val = key.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), payload);
    if (Array.isArray(val)) return val;
  }
  return [];
}

function normalizeComposioEvent(e) {
  const startRaw = e?.start?.dateTime || e?.start?.date || e?.start || '';
  const endRaw = e?.end?.dateTime || e?.end?.date || e?.end || startRaw;
  return {
    id: String(e?.id || ''),
    eventId: String(e?.id || ''),
    title: String(e?.summary || e?.title || 'Busy'),
    start: String(startRaw),
    end: String(endRaw),
    allDay: Boolean(e?.start?.date && !e?.start?.dateTime),
    location: String(e?.location || ''),
    description: String(e?.description || '').slice(0, 400),
    url: e?.htmlLink || e?.url || '',
    calendar: String(e?.organizer?.displayName || e?.calendar || 'Google Calendar'),
    source: 'google_composio',
    editable: true,
  };
}

function overlaps(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

export async function initCalendarSyncSchema(pool) {
  if (!pool) return;
  await pool.query(`
    ALTER TABLE public_bookings ADD COLUMN IF NOT EXISTS google_event_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE public_bookings ADD COLUMN IF NOT EXISTS sync_status TEXT NOT NULL DEFAULT 'local';
    ALTER TABLE public_bookings ADD COLUMN IF NOT EXISTS duration_min INTEGER NOT NULL DEFAULT 30;
    ALTER TABLE public_bookings ADD COLUMN IF NOT EXISTS google_event_url TEXT NOT NULL DEFAULT '';
  `);
}

export async function listComposioCalendarEvents(pool, userId, { timeMin, timeMax, client = createComposioClient() } = {}) {
  const conn = await getStoredComposioConnection(pool, userId, 'googlecalendar');
  if (!conn || String(conn.status || '').toUpperCase() !== 'ACTIVE') return null;
  if (!getComposioConfig('googlecalendar').configured) return null;
  const minIso = timeMin || new Date().toISOString();
  const maxIso = timeMax || new Date(Date.now() + 90 * 86400000).toISOString();
  const result = await client.executeTool({
    userId,
    connectedAccountId: conn.connected_account_id,
    toolkitSlug: 'googlecalendar',
    toolSlug: 'GOOGLECALENDAR_EVENTS_LIST',
    args: {
      calendarId: 'primary',
      timeMin: minIso,
      timeMax: maxIso,
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 250,
    },
  });
  const items = extractItems(result, ['data.items', 'data.events', 'items', 'events', 'data.response_data.items']);
  await pool.query(
    `UPDATE composio_connections SET last_synced_at = NOW(), updated_at = NOW() WHERE user_id = $1 AND toolkit_slug = 'googlecalendar'`,
    [userId]
  );
  return items.filter((e) => e?.status !== 'cancelled').map(normalizeComposioEvent);
}

export async function createComposioCalendarEvent(
  pool,
  userId,
  { title, date, time, durationMin = 30, description = '', attendeeEmail = '', attendeeName = '', location = '', timeZone },
  { client = createComposioClient() } = {}
) {
  const conn = await getStoredComposioConnection(pool, userId, 'googlecalendar');
  if (!conn || String(conn.status || '').toUpperCase() !== 'ACTIVE') return { synced: false, reason: 'not_connected' };
  if (!getComposioConfig('googlecalendar').configured) return { synced: false, reason: 'not_configured' };

  const safeDate = parseIsoDate(date);
  if (!safeDate) return { synced: false, reason: 'invalid_date' };
  const safeTime = normalizeTime(time);
  const startDt = new Date(`${safeDate}T${safeTime}:00`);
  if (Number.isNaN(startDt.getTime())) return { synced: false, reason: 'invalid_time' };
  const endDt = new Date(startDt.getTime() + Math.max(15, Math.min(240, Number(durationMin) || 30)) * 60000);
  const tz = String(timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York');

  const attendees = [];
  if (attendeeEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(attendeeEmail)) {
    attendees.push({ email: attendeeEmail, ...(attendeeName ? { displayName: attendeeName } : {}) });
  }

  const res = await client.executeTool({
    userId,
    connectedAccountId: conn.connected_account_id,
    toolkitSlug: 'googlecalendar',
    toolSlug: 'GOOGLECALENDAR_CREATE_EVENT',
    args: {
      calendar_id: 'primary',
      summary: String(title || 'Client Appointment').slice(0, 160),
      description: String(description || '').slice(0, 1500),
      location: String(location || '').slice(0, 200),
      start_datetime: startDt.toISOString(),
      end_datetime: endDt.toISOString(),
      timezone: tz,
      event_duration_hour: Math.floor((Number(durationMin) || 30) / 60),
      event_duration_minutes: (Number(durationMin) || 30) % 60,
      ...(attendees.length ? { attendees: attendees.map((a) => a.email) } : {}),
      create_meeting_room: false,
    },
  });

  const payload = res?.data?.response_data || res?.data || res || {};
  const eventId = String(payload?.id || payload?.event?.id || '');
  const eventUrl = String(payload?.htmlLink || payload?.event?.htmlLink || '');
  return {
    synced: Boolean(eventId) && res?.successful !== false,
    eventId,
    eventUrl,
  };
}

export async function syncBookingToGoogleCalendar(pool, agentId, booking, opts = {}) {
  try {
    const title = `Booked: ${booking.clientName}`;
    const descParts = [
      booking.clientPhone ? `Phone: ${booking.clientPhone}` : '',
      booking.clientEmail ? `Email: ${booking.clientEmail}` : '',
      booking.notes ? `Notes: ${booking.notes}` : '',
      'Scheduled via iAgent Booking Link',
    ].filter(Boolean);
    const out = await createComposioCalendarEvent(
      pool,
      agentId,
      {
        title,
        date: booking.bookingDate,
        time: booking.bookingTime,
        durationMin: booking.durationMin || 30,
        description: descParts.join('\n'),
        attendeeEmail: booking.clientEmail,
        attendeeName: booking.clientName,
      },
      opts
    );
    if (out.synced && booking.id) {
      await pool.query(
        `UPDATE public_bookings SET google_event_id = $2, google_event_url = $3, sync_status = 'synced' WHERE id = $1 AND agent_id = $4`,
        [booking.id, out.eventId || '', out.eventUrl || '', agentId]
      );
    }
    return out;
  } catch (err) {
    console.warn('[calendar:syncBooking]', sanitizeComposioError(err));
    if (booking.id) {
      await pool
        .query(`UPDATE public_bookings SET sync_status = 'sync_failed' WHERE id = $1 AND agent_id = $2`, [
          booking.id,
          agentId,
        ])
        .catch(() => {});
    }
    return { synced: false, reason: 'sync_failed' };
  }
}

export async function getAgentAvailability(pool, agentId, dateStr, durationMin = 30, { client = createComposioClient() } = {}) {
  const safeDate = parseIsoDate(dateStr);
  if (!safeDate) throw new Error('Valid YYYY-MM-DD date is required.');
  const dur = Math.max(15, Math.min(180, Number(durationMin) || 30));
  const dayStart = new Date(`${safeDate}T00:00:00`);
  const dayEnd = new Date(`${safeDate}T23:59:59`);

  const busyRanges = [];
  let source = 'local_bookings';

  // Local iAgent bookings
  const localQ = await pool.query(
    `SELECT booking_time, COALESCE(duration_min, 30) AS duration_min
     FROM public_bookings
     WHERE agent_id = $1 AND booking_date = $2 AND status <> 'cancelled'`,
    [agentId, safeDate]
  );
  for (const row of localQ.rows) {
    const start = new Date(`${safeDate}T${normalizeTime(row.booking_time)}:00`);
    const end = new Date(start.getTime() + (Number(row.duration_min) || 30) * 60000);
    if (!Number.isNaN(start.getTime())) busyRanges.push({ start, end });
  }

  // Google Calendar free/busy via Composio (never leaks event titles!)
  const conn = await getStoredComposioConnection(pool, agentId, 'googlecalendar');
  if (conn && String(conn.status || '').toUpperCase() === 'ACTIVE' && getComposioConfig('googlecalendar').configured) {
    try {
      const fb = await client.executeTool({
        userId: agentId,
        connectedAccountId: conn.connected_account_id,
        toolkitSlug: 'googlecalendar',
        toolSlug: 'GOOGLECALENDAR_FREE_BUSY_QUERY',
        args: {
          timeMin: dayStart.toISOString(),
          timeMax: dayEnd.toISOString(),
          items: [{ id: 'primary' }],
        },
      });
      const busyItems = extractItems(fb, [
        'data.calendars.primary.busy',
        'data.response_data.calendars.primary.busy',
        'calendars.primary.busy',
      ]);
      for (const slot of busyItems) {
        const s = new Date(slot?.start || '');
        const e = new Date(slot?.end || '');
        if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
          busyRanges.push({ start: s, end: e });
        }
      }
      source = 'google_composio';
    } catch (err) {
      console.warn('[calendar:freebusy]', sanitizeComposioError(err));
    }
  }

  const slots = DEFAULT_SLOT_TIMES.map((time) => {
    const s = new Date(`${safeDate}T${time}:00`);
    const e = new Date(s.getTime() + dur * 60000);
    const busy = busyRanges.some((r) => overlaps(s, e, r.start, r.end));
    return { time, available: !busy };
  });

  return { date: safeDate, durationMin: dur, source, slots };
}

export function mountCalendar(app, pool, requireDb, requireAuth, { composioClient = createComposioClient() } = {}) {
  const guard = [requireDb, requireAuth];
  const starterGuard = [...guard, requireStarterAccess(pool, {
    code: 'calendar_upgrade_required',
    error: 'Gmail and Google Calendar booking require Starter ($49.99/month) or higher.',
  })];

  // Unified status endpoint — never exposes tokens or API keys
  app.get('/api/calendar/status', ...starterGuard, async (req, res) => {
    try {
      const composioRow = await getStoredComposioConnection(pool, req.user.id, 'googlecalendar').catch(() => null);
      const directQ = await pool.query('SELECT 1 FROM calendar_connections WHERE user_id=$1', [req.user.id]);
      const directConnected = directQ.rowCount > 0;
      const directConfigured = isDirectGoogleConfigured();
      const composioSummary = publicConnectionSummary(composioRow, 'googlecalendar');
      const connected = composioSummary.connected || directConnected;
      const configured = composioSummary.configured || directConfigured;
      const provider = composioSummary.connected ? 'composio' : directConnected ? 'google_direct' : null;
      return res.json({
        configured,
        connected,
        provider,
        composio: composioSummary,
        directGoogle: { configured: directConfigured, connected: directConnected },
        capabilities: {
          read: connected,
          write: composioSummary.connected,
          freeBusy: composioSummary.connected,
        },
      });
    } catch (err) {
      console.error('[calendar/status]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not check calendar status.' });
    }
  });

  // --- Composio Google Calendar OAuth routes ---
  app.post('/api/calendar/composio/connect', ...starterGuard, async (req, res) =>
    initiateComposioOAuth(pool, req, res, {
      toolkitSlug: 'googlecalendar',
      callbackPath: '/api/calendar/composio/callback',
      client: composioClient,
    })
  );

  app.get('/api/calendar/composio/callback', ...starterGuard, async (req, res) =>
    completeComposioOAuthCallback(pool, req, res, {
      toolkitSlug: 'googlecalendar',
      redirectBase: '/?tab=calendar&calendar',
      client: composioClient,
    })
  );

  app.delete('/api/calendar/composio/connection', ...starterGuard, async (req, res) => {
    try {
      const out = await disconnectComposioToolkit(pool, req.user.id, 'googlecalendar', { client: composioClient });
      return res.json(out);
    } catch (err) {
      console.error('[calendar/composio/disconnect]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not disconnect Google Calendar.' });
    }
  });

  // --- Direct Google Calendar OAuth routes (preserved for backwards compatibility) ---
  app.post('/api/calendar/connect', ...starterGuard, async (req, res) => {
    if (!isDirectGoogleConfigured()) {
      return res.status(503).json({
        error: 'Google Calendar connection is awaiting app administrator setup.',
        missingEnv: getComposioConfig('googlecalendar').missingEnv,
      });
    }
    const state = randomBytes(32).toString('hex');
    await pool.query('DELETE FROM calendar_oauth_states WHERE expires_at < NOW()');
    await pool.query(
      "INSERT INTO calendar_oauth_states(state,user_id,session_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '10 minutes')",
      [state, req.user.id, req.sessionTokenHash]
    );
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: process.env.GOOGLE_REDIRECT_URI,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/calendar.readonly',
      access_type: 'offline',
      prompt: 'consent',
      state,
    }).toString();
    res.json({ url: url.toString() });
  });

  app.get('/api/calendar/callback', ...starterGuard, async (req, res) => {
    if (!isDirectGoogleConfigured()) return res.redirect('/?calendar=unavailable');
    const q = await pool.query(
      'DELETE FROM calendar_oauth_states WHERE state=$1 AND user_id=$2 AND session_hash=$3 AND expires_at>NOW() RETURNING *',
      [String(req.query.state || ''), req.user.id, req.sessionTokenHash]
    );
    if (!q.rowCount) return res.status(400).send('Calendar authorization expired. Please connect again.');
    if (req.query.error) return res.redirect('/?calendar=denied');
    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          code: String(req.query.code || ''),
          client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: process.env.GOOGLE_REDIRECT_URI,
          grant_type: 'authorization_code',
        }),
      });
      const t = await response.json();
      if (!response.ok || !t.refresh_token || !String(t.scope).includes('calendar.readonly')) {
        throw new Error('Authorization failed');
      }
      await pool.query(
        'INSERT INTO calendar_connections(user_id,tokens) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET tokens=$2',
        [req.user.id, seal({ ...t, expires: Date.now() + t.expires_in * 1000 })]
      );
      res.redirect('/?calendar=connected');
    } catch {
      res.redirect('/?calendar=error');
    }
  });

  app.delete('/api/calendar/connection', ...starterGuard, async (req, res) => {
    const q = await pool.query('DELETE FROM calendar_connections WHERE user_id=$1 RETURNING tokens', [req.user.id]);
    if (q.rowCount && isDirectGoogleConfigured()) {
      try {
        const t = open(q.rows[0].tokens);
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          body: new URLSearchParams({ token: t.refresh_token }),
        });
      } catch {
        /* local disconnect remains effective */
      }
    }
    await disconnectComposioToolkit(pool, req.user.id, 'googlecalendar', { client: composioClient }).catch(() => {});
    res.json({ ok: true });
  });

  // --- Read synced events (Composio preferred, direct Google fallback) ---
  app.get('/api/calendar/events', ...starterGuard, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const composioEvents = await listComposioCalendarEvents(pool, req.user.id, { client: composioClient });
      if (composioEvents !== null) {
        return res.json({
          events: composioEvents.sort((a, b) => a.start.localeCompare(b.start)),
          provider: 'composio',
          syncedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      console.error('[calendar/events composio]', sanitizeComposioError(err));
      return res.status(502).json({ error: sanitizeComposioError(err) });
    }

    if (!isDirectGoogleConfigured()) {
      return res.status(503).json({
        error: 'Google Calendar is awaiting administrator setup.',
        missingEnv: getComposioConfig('googlecalendar').missingEnv,
      });
    }
    const q = await pool.query('SELECT tokens FROM calendar_connections WHERE user_id=$1', [req.user.id]);
    if (!q.rowCount) return res.status(409).json({ error: 'Connect your Google Calendar first.' });
    try {
      let t = open(q.rows[0].tokens);
      if (t.expires < Date.now() + 60000) {
        const r = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          body: new URLSearchParams({
            client_id: process.env.GOOGLE_CLIENT_ID,
            client_secret: process.env.GOOGLE_CLIENT_SECRET,
            refresh_token: t.refresh_token,
            grant_type: 'refresh_token',
          }),
        });
        const fresh = await r.json();
        if (!r.ok) throw new Error('Reconnect your Google Calendar.');
        t = { ...t, ...fresh, expires: Date.now() + fresh.expires_in * 1000 };
        await pool.query('UPDATE calendar_connections SET tokens=$2 WHERE user_id=$1', [req.user.id, seal(t)]);
      }
      const get = async (url) => {
        const r = await fetch(url, { headers: { Authorization: `Bearer ${t.access_token}` } });
        if (!r.ok) throw new Error('Google Calendar could not load. Try reconnecting.');
        return r.json();
      };
      const calendars = [];
      let pageToken;
      do {
        const p = await get(
          `https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`
        );
        calendars.push(...(p.items || []));
        pageToken = p.nextPageToken;
      } while (pageToken);
      const events = [];
      for (const c of calendars) {
        let next;
        do {
          const params = new URLSearchParams({
            timeMin: new Date().toISOString(),
            timeMax: new Date(Date.now() + 90 * 86400000).toISOString(),
            singleEvents: 'true',
            orderBy: 'startTime',
            maxResults: '250',
            ...(next ? { pageToken: next } : {}),
          });
          const p = await get(
            `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(c.id)}/events?${params}`
          );
          events.push(
            ...(p.items || [])
              .filter((e) => e.status !== 'cancelled')
              .map((e) => ({
                id: c.id + e.id,
                eventId: e.id,
                title: e.summary || 'Busy',
                start: e.start?.dateTime || e.start?.date,
                end: e.end?.dateTime || e.end?.date,
                allDay: Boolean(e.start?.date),
                location: e.location || '',
                url: e.htmlLink,
                calendar: c.summary,
                source: 'google_direct',
                editable: false,
              }))
          );
          next = p.nextPageToken;
        } while (next);
      }
      return res.json({
        events: events.sort((a, b) => a.start.localeCompare(b.start)),
        provider: 'google_direct',
        syncedAt: new Date().toISOString(),
      });
    } catch (e) {
      return res.status(502).json({ error: e.message || 'Calendar unavailable' });
    }
  });

  // --- Two-way appointment create (mirrors to public_bookings + pushes to Google Calendar via Composio) ---
  app.post('/api/calendar/events', ...starterGuard, async (req, res) => {
    try {
      const b = req.body || {};
      const clientName = String(b.clientName || b.title || '').trim().slice(0, 120);
      const clientPhone = String(b.clientPhone || '').trim().slice(0, 40);
      const clientEmail = String(b.clientEmail || '').trim().slice(0, 160);
      const date = parseIsoDate(b.date);
      const time = normalizeTime(b.time);
      const durationMin = Math.max(15, Math.min(240, Number(b.durationMin) || 30));
      const notes = String(b.notes || '').trim().slice(0, 500);
      const syncToGoogle = b.syncToGoogle !== false;
      if (!clientName || !date) {
        return res.status(400).json({ error: 'Client name/title and date are required.' });
      }
      const id = `book_${randomBytes(6).toString('hex')}`;
      await pool.query(
        `INSERT INTO public_bookings (id, agent_id, client_name, client_phone, client_email, booking_date, booking_time, duration_min, notes, status, sync_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'confirmed','local')`,
        [id, req.user.id, clientName, clientPhone, clientEmail, date, time, durationMin, notes]
      );
      let sync = { synced: false, reason: 'disabled' };
      if (syncToGoogle) {
        sync = await syncBookingToGoogleCalendar(
          pool,
          req.user.id,
          { id, clientName, clientPhone, clientEmail, bookingDate: date, bookingTime: time, durationMin, notes },
          { client: composioClient }
        );
      }
      emitNotificationSafely(pool, {
        userId: req.user.id,
        category: 'appointments',
        eventType: 'appointment.created',
        title: `Appointment scheduled: ${clientName}`,
        body: `${date}${time ? ` at ${time}` : ''} · ${durationMin} min`,
        deepLinkTab: 'calendar',
        deepLinkEntityType: 'booking',
        deepLinkEntityId: id,
        severity: 'success',
        dedupeKey: `ev:appt:${id}`,
      });
      return res.json({
        ok: true,
        booking: {
          id,
          client_name: clientName,
          client_phone: clientPhone,
          client_email: clientEmail,
          booking_date: date,
          booking_time: time,
          duration_min: durationMin,
          notes,
          status: 'confirmed',
          sync_status: sync.synced ? 'synced' : sync.reason === 'sync_failed' ? 'sync_failed' : 'local',
          google_event_id: sync.eventId || '',
          google_event_url: sync.eventUrl || '',
        },
        googleSync: sync,
      });
    } catch (err) {
      console.error('[calendar/events POST]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not create appointment.' });
    }
  });

  // --- Two-way delete/cancel appointment ---
  app.delete('/api/calendar/events/:id', ...starterGuard, async (req, res) => {
    try {
      const targetId = String(req.params.id || '').trim();
      const q = await pool.query(
        `DELETE FROM public_bookings WHERE id = $1 AND agent_id = $2 RETURNING google_event_id, client_name, booking_date, booking_time`,
        [targetId, req.user.id]
      );
      if (q.rowCount > 0) {
        const deletedRow = q.rows[0];
        emitNotificationSafely(pool, {
          userId: req.user.id,
          category: 'appointments',
          eventType: 'appointment.cancelled',
          title: `Appointment cancelled: ${deletedRow.client_name || 'Client'}`,
          body: `${deletedRow.booking_date || ''}${deletedRow.booking_time ? ` at ${deletedRow.booking_time}` : ''}`.trim() || 'Removed from your calendar.',
          deepLinkTab: 'calendar',
          deepLinkEntityType: 'booking',
          deepLinkEntityId: targetId,
          severity: 'warning',
        });
      }
      let googleDeleted = false;
      const googleEventId = q.rowCount ? q.rows[0].google_event_id : targetId;
      if (googleEventId) {
        const conn = await getStoredComposioConnection(pool, req.user.id, 'googlecalendar').catch(() => null);
        if (conn && String(conn.status || '').toUpperCase() === 'ACTIVE' && getComposioConfig('googlecalendar').configured) {
          try {
            await composioClient.executeTool({
              userId: req.user.id,
              connectedAccountId: conn.connected_account_id,
              toolkitSlug: 'googlecalendar',
              toolSlug: 'GOOGLECALENDAR_DELETE_EVENT',
              args: { calendar_id: 'primary', event_id: googleEventId },
            });
            googleDeleted = true;
          } catch (err) {
            console.warn('[calendar/events DELETE google]', sanitizeComposioError(err));
          }
        }
      }
      if (!q.rowCount && !googleDeleted) {
        return res.status(404).json({ error: 'Appointment not found.' });
      }
      return res.json({ ok: true, localDeleted: q.rowCount > 0, googleDeleted });
    } catch (err) {
      console.error('[calendar/events DELETE]', sanitizeComposioError(err));
      return res.status(500).json({ error: 'Could not cancel appointment.' });
    }
  });

  // --- Authenticated availability check ---
  app.get('/api/calendar/availability', ...starterGuard, async (req, res) => {
    try {
      const date = String(req.query.date || new Date().toISOString().slice(0, 10));
      const duration = Number(req.query.duration) || 30;
      const avail = await getAgentAvailability(pool, req.user.id, date, duration, { client: composioClient });
      return res.json(avail);
    } catch (err) {
      return res.status(400).json({ error: sanitizeComposioError(err) });
    }
  });

  // --- Public booking availability (busy/free booleans only; ZERO private event data!) ---
  app.get('/api/public/availability/:agentId', requireDb, async (req, res) => {
    try {
      const key = String(req.params.agentId || '').trim();
      const agentQ = await pool.query(
        `SELECT id FROM users WHERE active = TRUE AND (id = $1 OR LOWER(email) = LOWER($1) OR LOWER(invite_code) = LOWER($1)) LIMIT 1`,
        [key]
      );
      if (!agentQ.rowCount) return res.status(404).json({ error: 'Advisor not found.' });
      const date = String(req.query.date || new Date().toISOString().slice(0, 10));
      const duration = Number(req.query.duration) || 30;
      const avail = await getAgentAvailability(pool, agentQ.rows[0].id, date, duration, { client: composioClient });
      return res.json({
        date: avail.date,
        durationMin: avail.durationMin,
        slots: avail.slots,
      });
    } catch (err) {
      return res.status(400).json({ error: sanitizeComposioError(err) });
    }
  });
}
