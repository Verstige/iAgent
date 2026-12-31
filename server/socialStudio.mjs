import { randomUUID } from 'node:crypto';
import { getMetaConfig } from './socialMeta.mjs';

const ALLOWED_STATUSES = new Set(['draft', 'scheduled', 'archived']);
const ALLOWED_NETWORKS = new Set(['neutral', 'facebook_page', 'instagram_business']);

function cleanTimezone(tz) {
  const s = String(tz || 'UTC').trim().slice(0, 64);
  try {
    Intl.DateTimeFormat(undefined, { timeZone: s });
    return s;
  } catch {
    return 'UTC';
  }
}

export async function initSocialStudioSchema(pool) {
  if (!pool) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS social_studio_items (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('draft','template','calendar')),
    title TEXT NOT NULL DEFAULT '', data JSONB NOT NULL DEFAULT '{}',
    scheduled_at TIMESTAMPTZ, status TEXT NOT NULL DEFAULT 'draft',
    compliance JSONB NOT NULL DEFAULT '{"reviewed":false,"approved":false,"notes":""}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  ); CREATE INDEX IF NOT EXISTS social_studio_owner_kind_idx ON social_studio_items(owner_id,kind,updated_at DESC)`);
}

export function mountSocialStudio(app, pool, requireDb, requireAuth, deps = {}) {
  const guard = [requireDb, requireAuth];
  const audit = typeof deps.audit === 'function' ? deps.audit : async () => {};
  const publishingFlag = () => Boolean(getMetaConfig(deps.getEnv ? deps.getEnv() : process.env).publishingEnabled);

  app.get('/api/social-studio/items', ...guard, async (req, res) => {
    const kind = String(req.query.kind || '');
    try {
      const q = await pool.query(
        `SELECT id,kind,title,data,scheduled_at,status,compliance,created_at,updated_at FROM social_studio_items WHERE owner_id=$1 AND ($2='' OR kind=$2) ORDER BY updated_at DESC`,
        [req.user.id, kind]
      );
      res.json({ items: q.rows, publishingEnabled: publishingFlag() });
    } catch (e) {
      console.error('[social-studio list]', e.message);
      res.status(500).json({ error: 'Could not load social studio items.' });
    }
  });

  app.post('/api/social-studio/items', ...guard, async (req, res) => {
    const kind = String(req.body?.kind || '');
    if (!['draft', 'template', 'calendar'].includes(kind)) {
      return res.status(400).json({ error: 'Unsupported item type.' });
    }
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const rawData = req.body?.data && typeof req.body.data === 'object' ? { ...req.body.data } : {};
    if (rawData.timezone) rawData.timezone = cleanTimezone(rawData.timezone);
    if (rawData.network && !ALLOWED_NETWORKS.has(String(rawData.network))) rawData.network = 'neutral';
    const scheduledAt = req.body?.scheduledAt || null;
    const requestedStatus = String(req.body?.status || (kind === 'calendar' && scheduledAt ? 'scheduled' : 'draft'));
    const status = ALLOWED_STATUSES.has(requestedStatus) ? requestedStatus : 'draft';
    const compliance =
      req.body?.compliance && typeof req.body.compliance === 'object'
        ? req.body.compliance
        : { reviewed: false, approved: false, notes: '' };
    try {
      const id = randomUUID();
      const q = await pool.query(
        `INSERT INTO social_studio_items(id,owner_id,kind,title,data,scheduled_at,status,compliance) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8::jsonb) RETURNING id,kind,title,data,scheduled_at,status,compliance,created_at,updated_at`,
        [id, req.user.id, kind, title, JSON.stringify(rawData), scheduledAt, status, JSON.stringify(compliance)]
      );
      await audit({
        ownerId: req.user.id,
        entityType: 'item',
        entityId: id,
        action: compliance.approved ? 'item_created_approved' : 'item_created',
        details: { kind, status, hasScheduledAt: Boolean(scheduledAt) },
      });
      res.status(201).json({ item: q.rows[0], publishingEnabled: publishingFlag() });
    } catch (e) {
      console.error('[social-studio create]', e.message);
      res.status(500).json({ error: 'Could not save social studio item.' });
    }
  });

  app.patch('/api/social-studio/items/:id', ...guard, async (req, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const rawData = req.body?.data && typeof req.body.data === 'object' ? { ...req.body.data } : {};
    if (rawData.timezone) rawData.timezone = cleanTimezone(rawData.timezone);
    if (rawData.network && !ALLOWED_NETWORKS.has(String(rawData.network))) rawData.network = 'neutral';
    const scheduledAt = req.body?.scheduledAt || null;
    const compliance =
      req.body?.compliance && typeof req.body.compliance === 'object'
        ? req.body.compliance
        : { reviewed: false, approved: false, notes: '' };
    try {
      const q = await pool.query(
        `UPDATE social_studio_items SET title=$3,data=$4::jsonb,scheduled_at=$5,compliance=$6::jsonb,updated_at=NOW() WHERE id=$1 AND owner_id=$2 RETURNING id,kind,title,data,scheduled_at,status,compliance,created_at,updated_at`,
        [req.params.id, req.user.id, title, JSON.stringify(rawData), scheduledAt, JSON.stringify(compliance)]
      );
      if (!q.rowCount) return res.status(404).json({ error: 'Item not found.' });
      await audit({
        ownerId: req.user.id,
        entityType: 'item',
        entityId: req.params.id,
        action: compliance.approved ? 'item_updated_approved' : 'item_updated',
        details: { approved: Boolean(compliance.approved), hasScheduledAt: Boolean(scheduledAt) },
      });
      res.json({ item: q.rows[0], publishingEnabled: publishingFlag() });
    } catch (e) {
      console.error('[social-studio update]', e.message);
      res.status(500).json({ error: 'Could not update social studio item.' });
    }
  });

  app.delete('/api/social-studio/items/:id', ...guard, async (req, res) => {
    try {
      const q = await pool.query(
        'DELETE FROM social_studio_items WHERE id=$1 AND owner_id=$2 RETURNING id',
        [req.params.id, req.user.id]
      );
      if (!q.rowCount) return res.status(404).json({ error: 'Item not found.' });
      await audit({
        ownerId: req.user.id,
        entityType: 'item',
        entityId: req.params.id,
        action: 'item_deleted',
        details: {},
      });
      res.json({ ok: true });
    } catch (e) {
      console.error('[social-studio delete]', e.message);
      res.status(500).json({ error: 'Could not delete social studio item.' });
    }
  });
}
