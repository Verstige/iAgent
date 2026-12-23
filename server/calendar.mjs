import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

export function mountCalendar(app, pool, requireDb, requireAuth) {
  const configured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI && /^[a-f\d]{64}$/i.test(process.env.CALENDAR_TOKEN_KEY || ''));
  const key = () => Buffer.from(process.env.CALENDAR_TOKEN_KEY, 'hex');
  function seal(value) { const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key(), iv); const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64'); }
  function open(value) { const b = Buffer.from(value, 'base64'); const c = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); c.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([c.update(b.subarray(28)), c.final()]).toString()); }
  const guard = [requireDb, requireAuth];
  app.get('/api/calendar/status', ...guard, async (req, res) => {
    const q = await pool.query('SELECT 1 FROM calendar_connections WHERE user_id=$1', [req.user.id]);
    res.json({ configured: configured(), connected: q.rowCount > 0 });
  });
  app.post('/api/calendar/connect', ...guard, async (req, res) => {
    if (!configured()) return res.status(503).json({ error: 'Google Calendar connection is awaiting app administrator setup.' });
    const state = randomBytes(32).toString('hex');
    await pool.query('DELETE FROM calendar_oauth_states WHERE expires_at < NOW()');
    await pool.query("INSERT INTO calendar_oauth_states(state,user_id,session_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '10 minutes')", [state, req.user.id, req.sessionTokenHash]);
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: process.env.GOOGLE_REDIRECT_URI, response_type: 'code', scope: 'https://www.googleapis.com/auth/calendar.readonly', access_type: 'offline', prompt: 'consent', state }).toString();
    res.json({ url: url.toString() });
  });
  app.get('/api/calendar/callback', ...guard, async (req, res) => {
    if (!configured()) return res.redirect('/?calendar=unavailable');
    const q = await pool.query('DELETE FROM calendar_oauth_states WHERE state=$1 AND user_id=$2 AND session_hash=$3 AND expires_at>NOW() RETURNING *', [String(req.query.state || ''), req.user.id, req.sessionTokenHash]);
    if (!q.rowCount) return res.status(400).send('Calendar authorization expired. Please connect again.');
    if (req.query.error) return res.redirect('/?calendar=denied');
    try {
      const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ code: String(req.query.code || ''), client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: process.env.GOOGLE_REDIRECT_URI, grant_type: 'authorization_code' }) });
      const t = await response.json();
      if (!response.ok || !t.refresh_token || !String(t.scope).includes('calendar.readonly')) throw new Error('Authorization failed');
      await pool.query('INSERT INTO calendar_connections(user_id,tokens) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET tokens=$2', [req.user.id, seal({ ...t, expires: Date.now() + t.expires_in * 1000 })]);
      res.redirect('/?calendar=connected');
    } catch { res.redirect('/?calendar=error'); }
  });
  app.delete('/api/calendar/connection', ...guard, async (req, res) => {
    const q = await pool.query('DELETE FROM calendar_connections WHERE user_id=$1 RETURNING tokens', [req.user.id]);
    if (q.rowCount && configured()) {
      try { const t = open(q.rows[0].tokens); await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: t.refresh_token }) }); } catch { /* local disconnect remains effective */ }
    }
    res.json({ ok: true });
  });
  app.get('/api/calendar/events', ...guard, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!configured()) return res.status(503).json({ error: 'Google Calendar is awaiting administrator setup.' });
    const q = await pool.query('SELECT tokens FROM calendar_connections WHERE user_id=$1', [req.user.id]);
    if (!q.rowCount) return res.status(409).json({ error: 'Connect your Google Calendar first.' });
    try {
      let t = open(q.rows[0].tokens);
      if (t.expires < Date.now() + 60000) {
        const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, refresh_token: t.refresh_token, grant_type: 'refresh_token' }) });
        const fresh = await r.json(); if (!r.ok) throw new Error('Reconnect your Google Calendar.');
        t = { ...t, ...fresh, expires: Date.now() + fresh.expires_in * 1000 };
        await pool.query('UPDATE calendar_connections SET tokens=$2 WHERE user_id=$1', [req.user.id, seal(t)]);
      }
      const get = async (url) => { const r = await fetch(url, { headers: { Authorization: `Bearer ${t.access_token}` } }); if (!r.ok) throw new Error('Google Calendar could not load. Try reconnecting.'); return r.json(); };
      const calendars = []; let pageToken;
      do { const p = await get(`https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250${pageToken ? '&pageToken='+encodeURIComponent(pageToken) : ''}`); calendars.push(...(p.items || [])); pageToken=p.nextPageToken; } while(pageToken);
      const events = [];
      for (const c of calendars) {
        let next;
        do { const params = new URLSearchParams({ timeMin: new Date().toISOString(), timeMax: new Date(Date.now()+90*86400000).toISOString(), singleEvents:'true', orderBy:'startTime', maxResults:'250', ...(next ? {pageToken:next} : {}) });
          const p = await get(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(c.id)}/events?${params}`);
          events.push(...(p.items || []).filter(e=>e.status!=='cancelled').map(e=>({ id:c.id+e.id, title:e.summary || 'Busy', start:e.start?.dateTime || e.start?.date, end:e.end?.dateTime || e.end?.date, allDay:Boolean(e.start?.date), location:e.location || '', url:e.htmlLink, calendar:c.summary })));
          next=p.nextPageToken;
        } while(next);
      }
      res.json({ events: events.sort((a,b)=>a.start.localeCompare(b.start)), syncedAt:new Date().toISOString() });
    } catch (e) { res.status(502).json({ error: e.message || 'Calendar unavailable' }); }
  });
}
