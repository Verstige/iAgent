import crypto from 'node:crypto';
import { requireStarterAccess } from './billing.mjs';
import { campaignWriteGate } from './campaignAccess.mjs';

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

export const VALID_PRESET_CATEGORIES = new Set([
  'sms',
  'email',
  'call',
  'voicemail',
  'wait',
  'condition',
  'task',
  'tag',
  'appointment',
]);

export const VALID_DELAY_UNITS = new Set(['minutes', 'hours', 'days']);
export const VALID_SCOPES = new Set(['personal', 'agency']);

export function normalizeAgencyKey(agencyName) {
  const cleaned = String(agencyName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return cleaned || 'independent';
}

export function isAgencyManager(user) {
  if (!user) return false;
  return Boolean(
    user.isAdmin ||
      user.isLeader ||
      user.role === 'owner' ||
      user.role === 'leader'
  );
}

export function formatTimingLabel(delayValue, delayUnit) {
  const value = Math.max(0, Math.min(365, Math.round(Number(delayValue) || 0)));
  const unit = VALID_DELAY_UNITS.has(delayUnit) ? delayUnit : 'days';
  if (value === 0) return 'Immediate';
  const singular = unit.slice(0, -1);
  return `Wait ${value} ${value === 1 ? singular : unit}`;
}

export function sanitizePresetPayload(body = {}) {
  const rawCategory = String(body.category || body.channel || 'sms').trim().toLowerCase();
  const category = VALID_PRESET_CATEGORIES.has(rawCategory) ? rawCategory : null;
  if (!category) {
    return { error: `Invalid preset category "${rawCategory}".` };
  }

  const rawChannel = String(body.channel || category).trim().toLowerCase();
  const channel = VALID_PRESET_CATEGORIES.has(rawChannel) ? rawChannel : category;

  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) {
    return { error: 'Preset name is required.' };
  }

  const description = String(body.description || '').trim().slice(0, 240);
  const subject = String(body.subject || '').trim().slice(0, 160);
  const copy = String(body.copy || '').trim().slice(0, 2000);
  const rawScope = String(body.scope || 'personal').trim().toLowerCase();
  const scope = VALID_SCOPES.has(rawScope) ? rawScope : 'personal';

  const delayValue = Math.max(0, Math.min(365, Math.round(Number(body.delayValue ?? body.delay_value ?? 0) || 0)));
  const rawUnit = String(body.delayUnit || body.delay_unit || 'days').trim().toLowerCase();
  const delayUnit = VALID_DELAY_UNITS.has(rawUnit) ? rawUnit : 'days';
  const timingLabel =
    String(body.timingLabel || body.timing_label || '').trim().slice(0, 48) ||
    formatTimingLabel(delayValue, delayUnit);

  const tags = Array.isArray(body.tags)
    ? Array.from(
        new Set(
          body.tags
            .map((t) => String(t || '').trim().toLowerCase().slice(0, 32))
            .filter(Boolean)
        )
      ).slice(0, 8)
    : [];

  const config =
    body.config && typeof body.config === 'object' && !Array.isArray(body.config)
      ? body.config
      : {};

  const favorite = Boolean(body.favorite);

  return {
    data: {
      name,
      description,
      category,
      channel,
      subject,
      copy,
      scope,
      delayValue,
      delayUnit,
      timingLabel,
      tags,
      config,
      favorite,
      icon: String(body.icon || '').trim().slice(0, 32),
    },
  };
}

export function canUserReadPreset(user, row) {
  if (!user || !row) return false;
  if (row.owner_id === user.id) return true;
  if (row.scope !== 'agency') return false;
  return normalizeAgencyKey(user.agencyName) === row.agency_key;
}

export function canUserModifyPreset(user, row) {
  if (!user || !row) return false;
  if (row.owner_id === user.id) return true;
  if (user.isAdmin) return true;
  if (row.scope === 'agency' && isAgencyManager(user)) {
    return normalizeAgencyKey(user.agencyName) === row.agency_key;
  }
  return false;
}

export function rowToPreset(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerName: row.owner_name || '',
    agencyKey: row.agency_key,
    agencyName: row.agency_name || '',
    scope: row.scope === 'agency' ? 'agency' : 'personal',
    category: row.category,
    channel: row.channel,
    icon: row.icon || '',
    name: row.name,
    description: row.description || '',
    subject: row.subject || '',
    copy: row.copy || '',
    timingLabel: row.timing_label || formatTimingLabel(row.delay_value, row.delay_unit),
    delayValue: Number(row.delay_value) || 0,
    delayUnit: row.delay_unit || 'days',
    config: row.config && typeof row.config === 'object' ? row.config : {},
    tags: Array.isArray(row.tags) ? row.tags : [],
    favorite: Boolean(row.favorite),
    useCount: Number(row.use_count) || 0,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : '',
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : '',
  };
}

export async function initCampaignPresetsSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS campaign_presets (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      owner_name TEXT NOT NULL DEFAULT '',
      agency_key TEXT NOT NULL DEFAULT 'independent',
      agency_name TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT 'personal' CHECK (scope IN ('personal', 'agency')),
      category TEXT NOT NULL,
      channel TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      copy TEXT NOT NULL DEFAULT '',
      timing_label TEXT NOT NULL DEFAULT 'Immediate',
      delay_value INTEGER NOT NULL DEFAULT 0,
      delay_unit TEXT NOT NULL DEFAULT 'days' CHECK (delay_unit IN ('minutes', 'hours', 'days')),
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      favorite BOOLEAN NOT NULL DEFAULT FALSE,
      use_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_presets_owner ON campaign_presets(owner_id);
    CREATE INDEX IF NOT EXISTS idx_campaign_presets_agency_scope ON campaign_presets(agency_key, scope);
    CREATE INDEX IF NOT EXISTS idx_campaign_presets_category ON campaign_presets(category);
  `);
}

export function mountCampaignPresets(app, pool, requireDb, requireAuth) {
  const paidView = requireStarterAccess(pool, {
    code: 'campaign_upgrade_required',
    error: 'Campaign presets require Starter ($49.99/month) or higher. Growth unlocks editing and automations.',
  });
  const growthWrite = campaignWriteGate(pool);
  // List presets accessible to the user (personal + same-agency shared)
  app.get('/api/campaigns/presets', requireDb, requireAuth, paidView, async (req, res) => {
    try {
      const agencyKey = normalizeAgencyKey(req.user.agencyName);
      const params = [req.user.id, agencyKey];
      const clauses = [`(owner_id = $1 OR (scope = 'agency' AND agency_key = $2))`];

      const category = String(req.query.category || '').trim().toLowerCase();
      if (category && category !== 'all' && VALID_PRESET_CATEGORIES.has(category)) {
        params.push(category);
        clauses.push(`category = $${params.length}`);
      }

      const scope = String(req.query.scope || '').trim().toLowerCase();
      if (scope === 'personal') {
        clauses.push(`owner_id = $1`);
      } else if (scope === 'agency') {
        clauses.push(`scope = 'agency' AND agency_key = $2`);
      }

      const search = String(req.query.q || '').trim().toLowerCase();
      if (search) {
        params.push(`%${search}%`);
        clauses.push(
          `(LOWER(name) LIKE $${params.length} OR LOWER(description) LIKE $${params.length} OR LOWER(copy) LIKE $${params.length})`
        );
      }

      const q = await pool.query(
        `SELECT * FROM campaign_presets WHERE ${clauses.join(' AND ')} ORDER BY favorite DESC, use_count DESC, updated_at DESC LIMIT 300`,
        params
      );

      return res.json({
        presets: q.rows.map((row) => ({
          ...rowToPreset(row),
          canEdit: canUserModifyPreset(req.user, row),
        })),
      });
    } catch (err) {
      console.error('[campaigns/presets GET]', err.message);
      return res.status(500).json({ error: 'Could not load campaign presets.' });
    }
  });

  // Create custom preset (personal or agency-shared)
  app.post('/api/campaigns/presets', requireDb, requireAuth, growthWrite, async (req, res) => {
    try {
      const parsed = sanitizePresetPayload(req.body);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const d = parsed.data;
      const id = makeId('pst');
      const agencyKey = normalizeAgencyKey(req.user.agencyName);
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const ownerName = String(req.user.name || req.user.email || 'Advisor').trim();

      const ins = await pool.query(
        `
        INSERT INTO campaign_presets (
          id, owner_id, owner_name, agency_key, agency_name, scope,
          category, channel, icon, name, description, subject, copy,
          timing_label, delay_value, delay_unit, config, tags, favorite, updated_at
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,$19,NOW())
        RETURNING *
        `,
        [
          id,
          req.user.id,
          ownerName,
          agencyKey,
          agencyName,
          d.scope,
          d.category,
          d.channel,
          d.icon,
          d.name,
          d.description,
          d.subject,
          d.copy,
          d.timingLabel,
          d.delayValue,
          d.delayUnit,
          JSON.stringify(d.config),
          JSON.stringify(d.tags),
          d.favorite,
        ]
      );

      const preset = { ...rowToPreset(ins.rows[0]), canEdit: true };
      return res.status(201).json({ ok: true, preset });
    } catch (err) {
      console.error('[campaigns/presets POST]', err.message);
      return res.status(500).json({ error: 'Could not create campaign preset.' });
    }
  });

  // Update existing preset
  app.put('/api/campaigns/presets/:id', requireDb, requireAuth, growthWrite, async (req, res) => {
    try {
      const existing = await pool.query(`SELECT * FROM campaign_presets WHERE id = $1 LIMIT 1`, [
        req.params.id,
      ]);
      if (!existing.rowCount) {
        return res.status(404).json({ error: 'Preset not found.' });
      }
      const row = existing.rows[0];
      if (!canUserModifyPreset(req.user, row)) {
        return res.status(403).json({ error: 'You do not have permission to edit this preset.' });
      }

      const merged = {
        ...rowToPreset(row),
        ...(req.body || {}),
      };
      const parsed = sanitizePresetPayload(merged);
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const d = parsed.data;

      const upd = await pool.query(
        `
        UPDATE campaign_presets
        SET
          scope = $2,
          category = $3,
          channel = $4,
          icon = $5,
          name = $6,
          description = $7,
          subject = $8,
          copy = $9,
          timing_label = $10,
          delay_value = $11,
          delay_unit = $12,
          config = $13::jsonb,
          tags = $14::jsonb,
          favorite = $15,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
        `,
        [
          row.id,
          d.scope,
          d.category,
          d.channel,
          d.icon,
          d.name,
          d.description,
          d.subject,
          d.copy,
          d.timingLabel,
          d.delayValue,
          d.delayUnit,
          JSON.stringify(d.config),
          JSON.stringify(d.tags),
          d.favorite,
        ]
      );

      return res.json({ ok: true, preset: { ...rowToPreset(upd.rows[0]), canEdit: true } });
    } catch (err) {
      console.error('[campaigns/presets PUT]', err.message);
      return res.status(500).json({ error: 'Could not update campaign preset.' });
    }
  });

  // Delete preset
  app.delete('/api/campaigns/presets/:id', requireDb, requireAuth, growthWrite, async (req, res) => {
    try {
      const existing = await pool.query(`SELECT * FROM campaign_presets WHERE id = $1 LIMIT 1`, [
        req.params.id,
      ]);
      if (!existing.rowCount) {
        return res.status(404).json({ error: 'Preset not found.' });
      }
      if (!canUserModifyPreset(req.user, existing.rows[0])) {
        return res.status(403).json({ error: 'You do not have permission to delete this preset.' });
      }
      await pool.query(`DELETE FROM campaign_presets WHERE id = $1`, [req.params.id]);
      return res.json({ ok: true });
    } catch (err) {
      console.error('[campaigns/presets DELETE]', err.message);
      return res.status(500).json({ error: 'Could not delete campaign preset.' });
    }
  });

  // Duplicate preset into caller's personal library
  app.post('/api/campaigns/presets/:id/duplicate', requireDb, requireAuth, growthWrite, async (req, res) => {
    try {
      const existing = await pool.query(`SELECT * FROM campaign_presets WHERE id = $1 LIMIT 1`, [
        req.params.id,
      ]);
      if (!existing.rowCount) {
        return res.status(404).json({ error: 'Preset not found.' });
      }
      const row = existing.rows[0];
      if (!canUserReadPreset(req.user, row)) {
        return res.status(403).json({ error: 'You do not have access to this preset.' });
      }
      const id = makeId('pst');
      const agencyKey = normalizeAgencyKey(req.user.agencyName);
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const ownerName = String(req.user.name || req.user.email || 'Advisor').trim();
      const copyName = String(req.body?.name || `${row.name} (Copy)`).trim().slice(0, 80);

      const ins = await pool.query(
        `
        INSERT INTO campaign_presets (
          id, owner_id, owner_name, agency_key, agency_name, scope,
          category, channel, icon, name, description, subject, copy,
          timing_label, delay_value, delay_unit, config, tags, favorite, updated_at
        )
        VALUES ($1,$2,$3,$4,$5,'personal',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,FALSE,NOW())
        RETURNING *
        `,
        [
          id,
          req.user.id,
          ownerName,
          agencyKey,
          agencyName,
          row.category,
          row.channel,
          row.icon || '',
          copyName,
          row.description || '',
          row.subject || '',
          row.copy || '',
          row.timing_label || formatTimingLabel(row.delay_value, row.delay_unit),
          Number(row.delay_value) || 0,
          row.delay_unit || 'days',
          JSON.stringify(row.config || {}),
          JSON.stringify(row.tags || []),
        ]
      );
      return res.status(201).json({ ok: true, preset: { ...rowToPreset(ins.rows[0]), canEdit: true } });
    } catch (err) {
      console.error('[campaigns/presets duplicate]', err.message);
      return res.status(500).json({ error: 'Could not duplicate preset.' });
    }
  });

  // Track usage count when dropped onto canvas
  app.post('/api/campaigns/presets/:id/use', requireDb, requireAuth, growthWrite, async (req, res) => {
    try {
      const existing = await pool.query(`SELECT * FROM campaign_presets WHERE id = $1 LIMIT 1`, [
        req.params.id,
      ]);
      if (!existing.rowCount) {
        return res.status(404).json({ error: 'Preset not found.' });
      }
      if (!canUserReadPreset(req.user, existing.rows[0])) {
        return res.status(403).json({ error: 'You do not have access to this preset.' });
      }
      const upd = await pool.query(
        `UPDATE campaign_presets SET use_count = use_count + 1, updated_at = updated_at WHERE id = $1 RETURNING use_count`,
        [req.params.id]
      );
      return res.json({ ok: true, useCount: upd.rows[0]?.use_count ?? 1 });
    } catch (err) {
      console.error('[campaigns/presets use]', err.message);
      return res.status(500).json({ error: 'Could not record preset usage.' });
    }
  });
}
