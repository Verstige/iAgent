import crypto from 'node:crypto';
import { emitNotificationSafely } from './notifications.mjs';
import { syncBookingToGoogleCalendar } from './calendar.mjs';
import { triggerAutomationsSafely } from './campaigns.mjs';
import { requireStarterAccess, userHasStarterAccess } from './billing.mjs';
import { campaignWriteGate } from './campaignAccess.mjs';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

export async function initGhlSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS drip_campaigns (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      trigger_stage TEXT NOT NULL DEFAULT 'ai_call_center',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      steps JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public_bookings (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_phone TEXT NOT NULL DEFAULT '',
      client_email TEXT NOT NULL DEFAULT '',
      booking_date TEXT NOT NULL,
      booking_time TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'confirmed',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS inbound_leads (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'webhook',
      client_name TEXT NOT NULL,
      client_phone TEXT NOT NULL DEFAULT '',
      client_email TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '',
      goal TEXT NOT NULL DEFAULT 'final_expense',
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export function mountGhlFeatures(app, pool, requireDb, requireAuth) {
  const starterCampaignView = requireStarterAccess(pool, {
    code: 'campaign_upgrade_required',
    error: 'Workflows and campaigns require Starter ($49.99/month) or higher. Growth unlocks building and automations.',
  });
  const starterBookingGate = requireStarterAccess(pool, {
    code: 'booking_upgrade_required',
    error: 'Calendar bookings require Starter ($49.99/month) or higher.',
  });
  const starterInboxGate = requireStarterAccess(pool, {
    code: 'inbox_upgrade_required',
    error: 'Call, SMS, and email inbox features require Starter ($49.99/month) or higher.',
  });
  const growthCampaignWrite = campaignWriteGate(pool);

  // 1. Drip Campaigns CRUD
  app.get('/api/workflows/campaigns', requireDb, requireAuth, starterCampaignView, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT * FROM drip_campaigns WHERE owner_id = $1 ORDER BY updated_at DESC`,
        [req.user.id]
      );
      return res.json({ campaigns: q.rows });
    } catch (err) {
      console.error('[workflows/campaigns GET]', err.message);
      return res.status(500).json({ error: 'Could not load drip campaigns.' });
    }
  });

  app.post('/api/workflows/campaigns', requireDb, requireAuth, growthCampaignWrite, async (req, res) => {
    try {
      const b = req.body || {};
      const id = b.id || makeId('drip');
      const name = String(b.name || 'New Follow-Up Sequence').trim();
      const triggerStage = String(b.triggerStage || 'ai_call_center');
      const active = b.active !== false;
      const steps = Array.isArray(b.steps)
        ? b.steps
        : [
            { day: 1, channel: 'call', action: 'AI Outbound Call (Initial Contact)' },
            { day: 1, channel: 'sms', action: 'Missed-Call Text-Back if unanswered' },
            { day: 2, channel: 'call', action: 'AI Follow-Up Call' },
            { day: 4, channel: 'sms', action: 'Value Check-In SMS' },
            { day: 7, channel: 'sms', action: 'Friendly Breakup Text' },
          ];
      await pool.query(
        `
        INSERT INTO drip_campaigns (id, owner_id, name, trigger_stage, active, steps, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6::jsonb,NOW())
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          trigger_stage = EXCLUDED.trigger_stage,
          active = EXCLUDED.active,
          steps = EXCLUDED.steps,
          updated_at = NOW()
        WHERE drip_campaigns.owner_id = EXCLUDED.owner_id
        `,
        [id, req.user.id, name, triggerStage, active, JSON.stringify(steps)]
      );
      emitNotificationSafely(pool, {
        userId: req.user.id,
        category: 'workflows',
        eventType: 'workflow.campaign_saved',
        title: `Workflow ${active ? 'active' : 'paused'}: ${name}`,
        body: `${steps.length} step${steps.length === 1 ? '' : 's'} · Trigger: ${triggerStage.replace(/_/g, ' ')}`,
        deepLinkTab: 'funnels',
        deepLinkEntityType: 'campaign',
        deepLinkEntityId: id,
        severity: active ? 'success' : 'info',
        meta: { subTab: 'workflows' },
      });
      return res.json({ ok: true, id, name, triggerStage, active, steps });
    } catch (err) {
      console.error('[workflows/campaigns POST]', err.message);
      return res.status(500).json({ error: 'Could not save drip campaign.' });
    }
  });

  app.delete('/api/workflows/campaigns/:id', requireDb, requireAuth, growthCampaignWrite, async (req, res) => {
    try {
      await pool.query(`DELETE FROM drip_campaigns WHERE id = $1 AND owner_id = $2`, [
        req.params.id,
        req.user.id,
      ]);
      return res.json({ ok: true });
    } catch (err) {
      console.error('[workflows/campaigns DELETE]', err.message);
      return res.status(500).json({ error: 'Could not delete campaign.' });
    }
  });

  // Helper: resolve agent by id, email, or invite_code
  async function resolvePublicAgent(agentKey) {
    const key = String(agentKey || '').trim();
    if (!key) return null;
    const q = await pool.query(
      `SELECT id, name, agency_name FROM users WHERE active = TRUE AND (id = $1 OR LOWER(email) = LOWER($1) OR LOWER(invite_code) = LOWER($1)) LIMIT 1`,
      [key]
    );
    return q.rowCount ? q.rows[0] : null;
  }

  // 2. Public Agent Info (for /book/:agentId & /quote/:agentId)
  app.get('/api/public/agent/:agentId', requireDb, async (req, res) => {
    try {
      const u = await resolvePublicAgent(req.params.agentId);
      if (!u) return res.status(404).json({ error: 'Agent page not found.' });
      return res.json({
        id: u.id,
        name: u.name,
        agencyName: u.agency_name || 'Vithena Financial',
      });
    } catch (err) {
      console.error('[public/agent]', err.message);
      return res.status(500).json({ error: 'Could not load agent info.' });
    }
  });

  // 2b. Public Booking Link submission (/book/:agentId)
  app.post('/api/public/book/:agentId', requireDb, async (req, res) => {
    try {
      const agent = await resolvePublicAgent(req.params.agentId);
      if (!agent) return res.status(404).json({ error: 'Advisor booking link not found.' });
      const agentId = agent.id;
      if (!(await userHasStarterAccess(pool, { id: agentId }))) {
        return res.status(403).json({
          code: 'booking_upgrade_required',
          requiredPlan: 'starter',
          error: 'Online booking is not enabled on this free advisor profile.',
        });
      }
      const b = req.body || {};
      const clientName = String(b.name || '').trim();
      const clientPhone = String(b.phone || '').trim();
      const clientEmail = String(b.email || '').trim();
      const bookingDate = String(b.date || '').trim();
      const bookingTime = String(b.time || '10:00').trim();
      const notes = String(b.notes || '').trim().slice(0, 500);
      if (!clientName || !clientPhone || !bookingDate) {
        return res.status(400).json({ error: 'Name, phone, and preferred date are required.' });
      }
      const id = makeId('book');
      await pool.query(
        `INSERT INTO public_bookings (id, agent_id, client_name, client_phone, client_email, booking_date, booking_time, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, agentId, clientName, clientPhone, clientEmail, bookingDate, bookingTime, notes]
      );
      const googleSync = await syncBookingToGoogleCalendar(pool, agentId, {
        id,
        clientName,
        clientPhone,
        clientEmail,
        bookingDate,
        bookingTime,
        durationMin: Number(b.durationMin) || 30,
        notes,
      });
      try {
        await pool.query(
          `INSERT INTO ai_outreach_queue (id, owner_id, client_id, client_name, client_phone, client_email, pipeline_stage, status) VALUES ($1,$2,$3,$4,$5,$6,'ai_call_center','pending') ON CONFLICT (owner_id, client_id) DO NOTHING`,
          [makeId('q'), agentId, `book_${id}`, clientName, clientPhone, clientEmail]
        );
      } catch (qErr) {
        console.error('[public/book queue]', qErr.message);
      }
      emitNotificationSafely(pool, {
        userId: agentId,
        category: 'appointments',
        eventType: 'appointment.booked',
        title: `New appointment: ${clientName}`,
        body: `${bookingDate} at ${bookingTime}${clientPhone ? ` · ${clientPhone}` : ''}`,
        deepLinkTab: 'calendar',
        deepLinkEntityType: 'booking',
        deepLinkEntityId: id,
        severity: 'success',
      });
      triggerAutomationsSafely(pool, {
        type: 'appointment_booked',
        ownerId: agentId,
        client: { id: `book_${id}`, name: clientName, phone: clientPhone, email: clientEmail, stage: 'ai_call_center', source: 'booking_link', tags: ['booking'] },
        clientName,
        clientPhone,
        clientEmail,
      });
      return res.json({
        ok: true,
        id,
        booking: { clientName, clientPhone, clientEmail, bookingDate, bookingTime, advisor: agent.name },
        googleSynced: Boolean(googleSync?.synced),
        message: 'Appointment confirmed! We look forward to speaking with you.',
      });
    } catch (err) {
      console.error('[public/book]', err.message);
      return res.status(500).json({ error: 'Could not confirm appointment.' });
    }
  });

  app.get('/api/bookings', requireDb, requireAuth, starterBookingGate, async (req, res) => {
    try {
      const q = await pool.query(
        `SELECT * FROM public_bookings WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [req.user.id]
      );
      return res.json({ bookings: q.rows });
    } catch (err) {
      console.error('[bookings GET]', err.message);
      return res.status(500).json({ error: 'Could not load bookings.' });
    }
  });

  // 3a. Helpful GET status check for anyone opening the Lead Webhook URL in a browser
  app.get('/api/intake/webhook/:agentId', requireDb, async (req, res) => {
    const agent = await resolvePublicAgent(req.params.agentId);
    if (!agent) return res.status(404).json({ ok: false, error: 'Webhook endpoint not found.' });
    return res.json({
      ok: true,
      active: true,
      agent: agent.name,
      agency: agent.agency_name || 'Vithena Financial',
      method: 'POST',
      fields: { name: 'string (required)', phone: 'string', email: 'string', state: '2-letter', goal: 'final_expense|mortgage_protection|level_term|iul_cash_value', source: 'string', notes: 'string' },
    });
  });

  // 3b. Lead Source Webhook (Facebook Ads / Integrity / Web Forms) -> drops straight into AI Call Center queue
  app.post('/api/intake/webhook/:agentId', requireDb, async (req, res) => {
    try {
      const agent = await resolvePublicAgent(req.params.agentId);
      if (!agent) return res.status(404).json({ error: 'Advisor lead endpoint not found.' });
      const agentId = agent.id;
      if (!(await userHasStarterAccess(pool, { id: agentId }))) {
        return res.status(403).json({
          code: 'automation_upgrade_required',
          requiredPlan: 'starter',
          error: 'Lead webhook automations require Starter ($49.99/month) or higher.',
        });
      }
      const b = req.body || {};
      const clientName = String(b.name || b.full_name || `${b.first_name || ''} ${b.last_name || ''}`).trim();
      const clientPhone = String(b.phone || b.phone_number || '').trim();
      const clientEmail = String(b.email || '').trim();
      const state = String(b.state || '').trim().toUpperCase().slice(0, 2);
      const goal = String(b.goal || 'final_expense').trim();
      const source = String(b.source || 'webhook').trim();
      const notes = String(b.notes || '').trim().slice(0, 500);
      if (!clientName) return res.status(400).json({ error: 'Lead name is required.' });

      const id = makeId('lead');
      await pool.query(
        `INSERT INTO inbound_leads (id, agent_id, source, client_name, client_phone, client_email, state, goal, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, agentId, source, clientName, clientPhone, clientEmail, state, goal, notes]
      );
      if (clientPhone) {
        try {
          await pool.query(
            `INSERT INTO ai_outreach_queue (id, owner_id, client_id, client_name, client_phone, client_email, pipeline_stage, status) VALUES ($1,$2,$3,$4,$5,$6,'ai_call_center','pending') ON CONFLICT (owner_id, client_id) DO NOTHING`,
            [makeId('q'), agentId, `lead_${id}`, clientName, clientPhone, clientEmail]
          );
        } catch (qErr) {
          console.error('[intake/webhook queue]', qErr.message);
        }
      }
      emitNotificationSafely(pool, {
        userId: agentId,
        category: 'crm',
        eventType: 'crm.inbound_lead',
        title: `New inbound lead: ${clientName}`,
        body: `${source}${state ? ` · ${state}` : ''}${clientPhone ? ` · ${clientPhone}` : ''}`,
        deepLinkTab: clientPhone ? 'ai_outreach' : 'crm',
        deepLinkEntityType: 'lead',
        deepLinkEntityId: id,
        severity: 'info',
      });
      triggerAutomationsSafely(pool, {
        type: 'new_lead',
        ownerId: agentId,
        client: { id: `lead_${id}`, name: clientName, phone: clientPhone, email: clientEmail, state, goal, source, stage: 'ai_call_center', tags: [source] },
        clientName,
        clientPhone,
        clientEmail,
        state,
        source,
      });
      return res.json({ ok: true, id, queued: Boolean(clientPhone) });
    } catch (err) {
      console.error('[intake/webhook]', err.message);
      return res.status(500).json({ error: 'Could not ingest lead.' });
    }
  });

  // 4. Unified Conversation Inbox (Calls + Transcripts + SMS merged chronologically per contact)
  app.get('/api/inbox/threads', requireDb, requireAuth, starterInboxGate, async (req, res) => {
    try {
      const [callsQ, smsQ] = await Promise.all([
        pool.query(
          `SELECT id, client_name, client_phone, status, duration_sec, summary, sentiment, created_at FROM ai_outreach_calls WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 100`,
          [req.user.id]
        ),
        pool.query(
          `SELECT id, client_name, client_phone, direction, body, ai_generated, status, created_at FROM ai_outreach_messages WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 200`,
          [req.user.id]
        ),
      ]);
      const byPhone = new Map();
      const ensure = (phone, name) => {
        const key = String(phone || name || 'unknown').replace(/\D/g, '').slice(-10) || String(name || 'unknown');
        if (!byPhone.has(key)) {
          byPhone.set(key, { key, name: name || phone || 'Lead', phone: phone || '', events: [] });
        }
        return byPhone.get(key);
      };
      for (const c of callsQ.rows) {
        const t = ensure(c.client_phone, c.client_name);
        t.events.push({
          id: c.id,
          kind: 'call',
          title: `AI Call (${c.status} · ${c.duration_sec}s)`,
          body: c.summary || 'Call logged.',
          sentiment: c.sentiment,
          createdAt: c.created_at,
        });
      }
      for (const m of smsQ.rows) {
        const t = ensure(m.client_phone, m.client_name);
        t.events.push({
          id: m.id,
          kind: 'sms',
          direction: m.direction,
          title: m.direction === 'outbound' ? 'Outbound SMS' : 'Inbound SMS',
          body: m.body,
          createdAt: m.created_at,
        });
      }
      const threads = Array.from(byPhone.values()).map((t) => {
        t.events.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        return { ...t, lastAt: t.events[0]?.createdAt || '' };
      });
      threads.sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime());
      return res.json({ threads });
    } catch (err) {
      console.error('[inbox/threads]', err.message);
      return res.status(500).json({ error: 'Could not load unified inbox.' });
    }
  });
}
