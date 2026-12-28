import crypto from 'node:crypto';
import { getAgencyKey } from './agencySettings.mjs';
import { activeTierOverride } from './billing.mjs';

export const DEFAULT_PIPELINE_COLUMNS = [
  { id: 'new_lead', label: 'New Lead', color: '#475569', bg: 'rgba(71,85,105,0.10)', isDefault: true },
  { id: 'ai_call_center', label: 'AI Call Center', color: '#5c5478', bg: 'rgba(92,84,120,0.11)', isDefault: true },
  { id: 'follow_up', label: 'Follow-Up', color: '#9a5b13', bg: 'rgba(154,91,19,0.10)', isDefault: true },
  { id: 'quoted', label: 'Quoted', color: '#475a7d', bg: 'rgba(71,90,125,0.10)', isDefault: true },
  { id: 'app_submitted', label: 'App Submitted', color: '#2a626b', bg: 'rgba(42,98,107,0.10)', isDefault: true },
  { id: 'pending_uw', label: 'Pending UW', color: '#8f5440', bg: 'rgba(143,84,64,0.10)', isDefault: true },
  { id: 'issued', label: 'Issued / In Force', color: '#1f7a4d', bg: 'rgba(31,122,77,0.10)', isDefault: true },
];

export const DEFAULT_PIPELINE_STAGE_IDS = new Set(DEFAULT_PIPELINE_COLUMNS.map((c) => c.id));

export const KANBAN_COLOR_PALETTE = [
  '#475569', // Slate
  '#5c5478', // Plum
  '#475a7d', // Steel Blue
  '#2563eb', // Blue
  '#0891b2', // Cyan
  '#2a626b', // Teal
  '#1f7a4d', // Forest Green
  '#9a5b13', // Amber
  '#d97706', // Gold
  '#8f5440', // Terracotta
  '#dc2626', // Crimson
  '#9333ea', // Violet
];

const MAX_COLUMNS = 30;
const VALID_ID_RE = /^[a-z0-9][a-z0-9_-]{0,48}$/;
const VALID_HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function hexToRgbaBg(hex, alpha = 0.12) {
  const clean = VALID_HEX_RE.test(String(hex || '')) ? String(hex) : '#475569';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function slugifyStageId(label) {
  const base = String(label || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return base || `stage_${crypto.randomBytes(3).toString('hex')}`;
}

export function sanitizeKanbanColumns(rawColumns) {
  if (!Array.isArray(rawColumns) || rawColumns.length === 0) {
    return { ok: false, error: 'At least one column is required.' };
  }
  if (rawColumns.length > MAX_COLUMNS) {
    return { ok: false, error: `Maximum of ${MAX_COLUMNS} columns allowed.` };
  }

  const seenIds = new Set();
  const cleaned = [];

  for (let i = 0; i < rawColumns.length; i += 1) {
    const raw = rawColumns[i];
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: `Invalid column entry at position ${i + 1}.` };
    }
    const label = String(raw.label || '').trim().slice(0, 40);
    if (!label) {
      return { ok: false, error: `Column ${i + 1} needs a name.` };
    }

    const rawId = String(raw.id || '').trim().toLowerCase();
    let id = VALID_ID_RE.test(rawId) ? rawId : slugifyStageId(label);
    if (seenIds.has(id)) {
      let suffix = 2;
      while (seenIds.has(`${id}_${suffix}`) && suffix < 100) suffix += 1;
      id = `${id}_${suffix}`;
      if (seenIds.has(id)) {
        id = `stage_${crypto.randomBytes(3).toString('hex')}`;
      }
    }
    seenIds.add(id);

    const rawColor = String(raw.color || '').trim();
    const color = VALID_HEX_RE.test(rawColor)
      ? rawColor.toLowerCase()
      : KANBAN_COLOR_PALETTE[i % KANBAN_COLOR_PALETTE.length];

    const defaultMatch = DEFAULT_PIPELINE_COLUMNS.find((d) => d.id === id);
    cleaned.push({
      id,
      label,
      color,
      bg: hexToRgbaBg(color, defaultMatch && color === defaultMatch.color ? 0.11 : 0.12),
      isDefault: Boolean(defaultMatch),
    });
  }

  return { ok: true, columns: cleaned };
}

function hydrateStoredColumns(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const res = sanitizeKanbanColumns(raw);
  return res.ok ? res.columns : null;
}

export async function canManageAgencyKanban(pool, user) {
  if (!user) return false;
  if (user.isAdmin || user.isLeader || user.role === 'owner' || user.role === 'leader') {
    return true;
  }
  if (!pool || !user.id) return false;
  try {
    const q = await pool.query(
      'SELECT tier_override, tier_override_expires_at FROM user_billing WHERE user_id = $1 LIMIT 1',
      [user.id]
    );
    return activeTierOverride(q.rows[0]) === 'agency';
  } catch {
    return false;
  }
}

export async function initKanbanColumnsSchema(pool) {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kanban_column_configs (
      scope TEXT NOT NULL CHECK (scope IN ('user', 'agency')),
      scope_key TEXT NOT NULL,
      columns_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_by TEXT,
      updated_by_name TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (scope, scope_key)
    );
  `);
}

export async function resolveKanbanColumns(pool, user) {
  const agencyName = String(user?.agencyName || user?.agency_name || 'Independent Agency').trim();
  const agencyKey = getAgencyKey(agencyName);
  const canManageAgency = await canManageAgencyKanban(pool, user);

  if (!pool || !user?.id) {
    return {
      columns: DEFAULT_PIPELINE_COLUMNS,
      source: 'default',
      userColumns: null,
      agencyColumns: null,
      agencyKey,
      agencyName,
      agencyUpdatedBy: '',
      agencyUpdatedAt: null,
      canManageAgency,
      defaults: DEFAULT_PIPELINE_COLUMNS,
    };
  }

  const q = await pool.query(
    `SELECT scope, scope_key, columns_json, updated_by, updated_by_name, updated_at
     FROM kanban_column_configs
     WHERE (scope = 'user' AND scope_key = $1)
        OR (scope = 'agency' AND scope_key = $2)`,
    [user.id, agencyKey]
  );

  const userRow = q.rows.find((r) => r.scope === 'user');
  const agencyRow = q.rows.find((r) => r.scope === 'agency');
  const userColumns = userRow ? hydrateStoredColumns(userRow.columns_json) : null;
  const agencyColumns = agencyRow ? hydrateStoredColumns(agencyRow.columns_json) : null;

  let source = 'default';
  let columns = DEFAULT_PIPELINE_COLUMNS;
  if (userColumns) {
    source = 'user';
    columns = userColumns;
  } else if (agencyColumns) {
    source = 'agency';
    columns = agencyColumns;
  }

  return {
    columns,
    source,
    userColumns,
    agencyColumns,
    agencyKey,
    agencyName,
    agencyUpdatedBy: agencyRow?.updated_by_name || '',
    agencyUpdatedAt: agencyRow?.updated_at || null,
    canManageAgency,
    defaults: DEFAULT_PIPELINE_COLUMNS,
  };
}

export async function resolveStageLabelMap(pool, userOrId) {
  const map = {};
  for (const col of DEFAULT_PIPELINE_COLUMNS) {
    map[col.id] = col.label;
  }
  map.contacted = 'Contacted';

  if (!pool || !userOrId) return map;

  try {
    let user = null;
    if (typeof userOrId === 'string') {
      const uq = await pool.query(
        'SELECT id, agency_name FROM users WHERE id = $1 LIMIT 1',
        [userOrId]
      );
      if (uq.rowCount === 0) return map;
      user = { id: uq.rows[0].id, agencyName: uq.rows[0].agency_name };
    } else {
      user = {
        id: userOrId.id,
        agencyName: userOrId.agencyName || userOrId.agency_name || 'Independent Agency',
      };
    }

    const agencyKey = getAgencyKey(user.agencyName);
    const q = await pool.query(
      `SELECT scope, columns_json
       FROM kanban_column_configs
       WHERE (scope = 'user' AND scope_key = $1)
          OR (scope = 'agency' AND scope_key = $2)`,
      [user.id, agencyKey]
    );
    // Apply agency first, then personal overrides so labels always reflect custom names
    const agencyRow = q.rows.find((r) => r.scope === 'agency');
    const userRow = q.rows.find((r) => r.scope === 'user');
    for (const row of [agencyRow, userRow]) {
      if (!row || !Array.isArray(row.columns_json)) continue;
      for (const col of row.columns_json) {
        if (col && typeof col.id === 'string' && typeof col.label === 'string' && col.label.trim()) {
          map[col.id] = col.label.trim();
        }
      }
    }
  } catch (err) {
    console.warn('[kanbanColumns] label lookup failed:', err?.message || err);
  }
  return map;
}

export function formatStageLabel(stageId, labelMap = {}) {
  const id = String(stageId || '').trim();
  if (!id) return '';
  if (labelMap && labelMap[id]) return labelMap[id];
  const def = DEFAULT_PIPELINE_COLUMNS.find((c) => c.id === id);
  if (def) return def.label;
  return id
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function mountKanbanColumns(app, pool, requireDb, requireAuth) {
  app.get('/api/crm/columns', requireDb, requireAuth, async (req, res) => {
    try {
      const state = await resolveKanbanColumns(pool, req.user);
      return res.json(state);
    } catch (err) {
      console.error('[crm/columns get]', err);
      return res.status(500).json({ error: 'Could not load Kanban columns.' });
    }
  });

  app.put('/api/crm/columns', requireDb, requireAuth, async (req, res) => {
    try {
      const scope = req.body?.scope === 'agency' ? 'agency' : 'user';
      const canManageAgency = await canManageAgencyKanban(pool, req.user);
      if (scope === 'agency' && !canManageAgency) {
        return res.status(403).json({ error: 'Only agency leaders or admins can update the shared agency pipeline.' });
      }

      const validated = sanitizeKanbanColumns(req.body?.columns);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const columns = validated.columns;
      const validIds = new Set(columns.map((c) => c.id));

      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const scopeKey = scope === 'agency' ? getAgencyKey(agencyName) : req.user.id;
      const updatedByName = String(req.user.name || req.user.email || 'Advisor').trim();

      // Determine previously active columns + any explicitly requested reassignment sources
      const prevState = await resolveKanbanColumns(pool, req.user);
      const prevColumns = scope === 'agency'
        ? (prevState.agencyColumns || DEFAULT_PIPELINE_COLUMNS)
        : prevState.columns;
      const reassignMapRaw = req.body?.reassignMap && typeof req.body.reassignMap === 'object'
        ? req.body.reassignMap
        : {};
      const deletedIdSet = new Set(
        [
          ...prevColumns.map((c) => c.id),
          ...Object.keys(reassignMapRaw).map((k) => String(k || '').trim()),
        ].filter((id) => id && !validIds.has(id))
      );
      const deletedIds = Array.from(deletedIdSet);

      const fallbackId = validIds.has(String(req.body?.reassignDeletedTo || ''))
        ? String(req.body.reassignDeletedTo)
        : columns[0].id;

      const reassignedCounts = {};
      let totalReassigned = 0;

      // Save config
      await pool.query(
        `INSERT INTO kanban_column_configs (scope, scope_key, columns_json, updated_by, updated_by_name, updated_at)
         VALUES ($1, $2, $3::jsonb, $4, $5, NOW())
         ON CONFLICT (scope, scope_key)
         DO UPDATE SET
           columns_json = EXCLUDED.columns_json,
           updated_by = EXCLUDED.updated_by,
           updated_by_name = EXCLUDED.updated_by_name,
           updated_at = NOW()`,
        [scope, scopeKey, JSON.stringify(columns), req.user.id, updatedByName]
      );

      // Atomically reassign own clients out of deleted columns (for personal board saves)
      if (scope === 'user' && deletedIds.length > 0) {
        const labelMap = Object.fromEntries(columns.map((c) => [c.id, c.label]));
        for (const oldId of deletedIds) {
          const requestedTarget = String(reassignMapRaw[oldId] || '').trim();
          const targetId = validIds.has(requestedTarget) ? requestedTarget : fallbackId;
          const targetLabel = labelMap[targetId] || targetId;
          const noteText = `Stage moved to ${targetLabel} (column removed).`;
          const activityEntry = JSON.stringify([
            {
              id: `act_${crypto.randomBytes(4).toString('hex')}`,
              type: 'stage',
              text: noteText,
              timestamp: new Date().toISOString(),
            },
          ]);
          const upd = await pool.query(
            `UPDATE clients
             SET data = jsonb_set(
               jsonb_set(
                 jsonb_set(data, '{stage}', to_jsonb($3::text), TRUE),
                 '{updatedAt}', to_jsonb($4::text), TRUE
               ),
               '{activity}', $5::jsonb || COALESCE(data->'activity', '[]'::jsonb), TRUE
             ),
             updated_at = NOW()
             WHERE owner_id = $1 AND data->>'stage' = $2`,
            [req.user.id, oldId, targetId, new Date().toISOString(), activityEntry]
          );
          if (upd.rowCount > 0) {
            reassignedCounts[oldId] = { to: targetId, count: upd.rowCount };
            totalReassigned += upd.rowCount;
          }
        }
      }

      const nextState = await resolveKanbanColumns(pool, req.user);
      return res.json({
        ok: true,
        scope,
        reassignedCount: totalReassigned,
        reassigned: reassignedCounts,
        ...nextState,
      });
    } catch (err) {
      console.error('[crm/columns put]', err);
      return res.status(500).json({ error: 'Could not save Kanban columns.' });
    }
  });

  app.delete('/api/crm/columns', requireDb, requireAuth, async (req, res) => {
    try {
      const scope = req.query?.scope === 'agency' ? 'agency' : 'user';
      const canManageAgency = await canManageAgencyKanban(pool, req.user);
      if (scope === 'agency' && !canManageAgency) {
        return res.status(403).json({ error: 'Only agency leaders or admins can reset the shared agency pipeline.' });
      }
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const scopeKey = scope === 'agency' ? getAgencyKey(agencyName) : req.user.id;
      await pool.query(
        'DELETE FROM kanban_column_configs WHERE scope = $1 AND scope_key = $2',
        [scope, scopeKey]
      );
      const nextState = await resolveKanbanColumns(pool, req.user);
      return res.json({ ok: true, scope, ...nextState });
    } catch (err) {
      console.error('[crm/columns delete]', err);
      return res.status(500).json({ error: 'Could not reset Kanban columns.' });
    }
  });
}
