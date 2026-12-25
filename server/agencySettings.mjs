const clampNum = (val, min, max, fallback) => {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
};

export const DEFAULT_AGENCY_CONFIG = {
  monthlyTeamApGoal: 50000,
  annualTeamApGoal: 600000,
  monthlyAgentApGoal: 10000,
  startingCompLevel: 80,
  maxCompLevel: 145,
  compStep: 5,
  advancePercent: 75,
  advanceMonths: 9,
  customNote: '',
  customGrid: null,
  customBonusTiers: null,
};

export function getAgencyKey(agencyName) {
  const normalized = String(agencyName || '').trim().toLowerCase();
  return normalized || 'default';
}

export function sanitizeAgencyConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const startingCompLevel = clampNum(src.startingCompLevel, 20, 200, DEFAULT_AGENCY_CONFIG.startingCompLevel);
  const maxCompLevel = Math.max(
    startingCompLevel,
    clampNum(src.maxCompLevel, 20, 250, DEFAULT_AGENCY_CONFIG.maxCompLevel)
  );

  let customGrid = null;
  if (Array.isArray(src.customGrid) && src.customGrid.length > 0) {
    const cleaned = src.customGrid
      .slice(0, 30)
      .map((row) => {
        if (!row || typeof row !== 'object') return null;
        const level = clampNum(row.level, 1, 250, 80);
        const title = String(row.title || '').trim().slice(0, 80);
        if (!title) return null;
        const track = ['starter', 'producer_or_builder', 'builder_only'].includes(row.track)
          ? row.track
          : 'producer_or_builder';
        const out = { level, title, track };
        if (row.producerIP !== undefined && row.producerIP !== '' && Number(row.producerIP) > 0) {
          out.producerIP = clampNum(row.producerIP, 0, 100_000_000, 0);
        }
        if (row.builderIP !== undefined && row.builderIP !== '' && Number(row.builderIP) > 0) {
          out.builderIP = clampNum(row.builderIP, 0, 100_000_000, 0);
        }
        if (row.builderLegs !== undefined && row.builderLegs !== '' && Number(row.builderLegs) > 0) {
          out.builderLegs = clampNum(row.builderLegs, 0, 100, 0);
        }
        if (row.legMinIP !== undefined && row.legMinIP !== '' && Number(row.legMinIP) > 0) {
          out.legMinIP = clampNum(row.legMinIP, 0, 10_000_000, 0);
        }
        return out;
      })
      .filter(Boolean)
      .sort((a, b) => a.level - b.level);
    if (cleaned.length > 0) customGrid = cleaned;
  }

  let customBonusTiers = null;
  if (Array.isArray(src.customBonusTiers) && src.customBonusTiers.length > 0) {
    const cleaned = src.customBonusTiers
      .slice(0, 25)
      .map((row) => {
        if (!row || typeof row !== 'object') return null;
        const volumeIP = clampNum(row.volumeIP, 0, 100_000_000, 0);
        const bonus = clampNum(row.bonus, 0, 10_000_000, 0);
        if (volumeIP <= 0 || bonus <= 0) return null;
        const note = String(row.note || '').trim().slice(0, 140);
        return note ? { volumeIP, bonus, note } : { volumeIP, bonus };
      })
      .filter(Boolean)
      .sort((a, b) => a.volumeIP - b.volumeIP);
    if (cleaned.length > 0) customBonusTiers = cleaned;
  }

  return {
    monthlyTeamApGoal: clampNum(src.monthlyTeamApGoal, 0, 100_000_000, DEFAULT_AGENCY_CONFIG.monthlyTeamApGoal),
    annualTeamApGoal: clampNum(src.annualTeamApGoal, 0, 1_000_000_000, DEFAULT_AGENCY_CONFIG.annualTeamApGoal),
    monthlyAgentApGoal: clampNum(src.monthlyAgentApGoal, 0, 50_000_000, DEFAULT_AGENCY_CONFIG.monthlyAgentApGoal),
    startingCompLevel,
    maxCompLevel,
    compStep: clampNum(src.compStep, 1, 25, DEFAULT_AGENCY_CONFIG.compStep),
    advancePercent: clampNum(src.advancePercent, 0, 100, DEFAULT_AGENCY_CONFIG.advancePercent),
    advanceMonths: clampNum(src.advanceMonths, 1, 24, DEFAULT_AGENCY_CONFIG.advanceMonths),
    customNote: String(src.customNote || '').trim().slice(0, 600),
    customGrid,
    customBonusTiers,
  };
}

export function registerAgencySettingsRoutes(app, { pool, requireDb, requireAuth, requireLeader }) {
  app.get('/api/agency-settings', requireDb, requireAuth, async (req, res) => {
    try {
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const agencyKey = getAgencyKey(agencyName);
      const q = await pool.query(
        'SELECT agency_key, agency_name, config_json, updated_by, updated_at FROM agency_settings WHERE agency_key = $1 LIMIT 1',
        [agencyKey]
      );
      const row = q.rows[0];
      const canEdit = Boolean(
        req.user?.isLeader ||
          req.user?.isAdmin ||
          req.user?.role === 'owner' ||
          req.user?.role === 'leader'
      );
      return res.json({
        agencyKey,
        agencyName,
        canEdit,
        isCustomized: Boolean(row),
        updatedBy: row?.updated_by || '',
        updatedAt: row?.updated_at || null,
        config: sanitizeAgencyConfig(row?.config_json || {}),
      });
    } catch (err) {
      console.error('[agency-settings get]', err);
      return res.status(500).json({ error: 'Could not load agency settings.' });
    }
  });

  app.put('/api/agency-settings', requireDb, requireAuth, requireLeader, async (req, res) => {
    try {
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const agencyKey = getAgencyKey(agencyName);
      const config = sanitizeAgencyConfig(req.body?.config || req.body || {});
      const updatedBy = String(req.user.name || req.user.email || 'Leader').trim();
      const q = await pool.query(
        `
          INSERT INTO agency_settings (agency_key, agency_name, config_json, updated_by, updated_at)
          VALUES ($1, $2, $3::jsonb, $4, NOW())
          ON CONFLICT (agency_key)
          DO UPDATE SET
            agency_name = EXCLUDED.agency_name,
            config_json = EXCLUDED.config_json,
            updated_by = EXCLUDED.updated_by,
            updated_at = NOW()
          RETURNING agency_key, agency_name, config_json, updated_by, updated_at
        `,
        [agencyKey, agencyName, JSON.stringify(config), updatedBy]
      );
      return res.json({
        ok: true,
        agencyKey,
        agencyName,
        canEdit: true,
        isCustomized: true,
        updatedBy: q.rows[0].updated_by,
        updatedAt: q.rows[0].updated_at,
        config,
      });
    } catch (err) {
      console.error('[agency-settings put]', err);
      return res.status(500).json({ error: 'Could not save agency settings.' });
    }
  });

  app.post('/api/agency-settings/reset', requireDb, requireAuth, requireLeader, async (req, res) => {
    try {
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const agencyKey = getAgencyKey(agencyName);
      await pool.query('DELETE FROM agency_settings WHERE agency_key = $1', [agencyKey]);
      return res.json({
        ok: true,
        agencyKey,
        agencyName,
        canEdit: true,
        isCustomized: false,
        updatedBy: '',
        updatedAt: null,
        config: DEFAULT_AGENCY_CONFIG,
      });
    } catch (err) {
      console.error('[agency-settings reset]', err);
      return res.status(500).json({ error: 'Could not reset agency settings.' });
    }
  });
}
