import { requireStarterAccess, userHasStarterAccess } from './billing.mjs';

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
  discordServerName: '',
  discordInviteUrl: '',
  discordPolicyWebhookUrl: '',
  discordLeaderboardWebhookUrl: '',
  discordAnnouncementsWebhookUrl: '',
};

const isValidDiscordWebhook = (url) => {
  const s = String(url || '').trim();
  return (
    s === '' ||
    s.startsWith('https://discord.com/api/webhooks/') ||
    s.startsWith('https://discordapp.com/api/webhooks/')
  );
};

const cleanDiscordWebhook = (url) => {
  const s = String(url || '').trim();
  if (
    s.startsWith('https://discord.com/api/webhooks/') ||
    s.startsWith('https://discordapp.com/api/webhooks/')
  ) {
    return s.slice(0, 300);
  }
  return '';
};

const cleanInviteUrl = (url) => {
  const s = String(url || '').trim();
  if (s.startsWith('https://discord.gg/') || s.startsWith('https://discord.com/invite/')) {
    return s.slice(0, 200);
  }
  return '';
};

export function isPlatformOwnerUser(user) {
  return (
    user?.role === 'owner' &&
    String(user?.email || '').toLowerCase() === 'julylan.johnson@gmail.com'
  ) || String(user?.email || '').toLowerCase() === 'julylan.johnson@gmail.com';
}

export async function resolveAgencyDiscordConfig(pool, user) {
  const agencyName = String(user?.agencyName || 'Independent Agency').trim();
  const agencyKey = getAgencyKey(agencyName);
  const q = await pool.query(
    'SELECT config_json FROM agency_settings WHERE agency_key = $1 LIMIT 1',
    [agencyKey]
  );
  const cfg = q.rows[0]?.config_json || {};
  const isOwner = isPlatformOwnerUser(user);
  const policyWebhook = cleanDiscordWebhook(cfg.discordPolicyWebhookUrl);
  const leaderboardWebhook = cleanDiscordWebhook(cfg.discordLeaderboardWebhookUrl) || policyWebhook;
  const announcementsWebhook = cleanDiscordWebhook(cfg.discordAnnouncementsWebhookUrl) || policyWebhook;
  const serverName = String(cfg.discordServerName || '').trim() || (isOwner ? 'Vithena Financial' : agencyName);
  return {
    agencyName,
    serverName,
    policyWebhook:
      policyWebhook || (isOwner ? cleanDiscordWebhook(process.env.DISCORD_POLICY_WEBHOOK_URL) : ''),
    leaderboardWebhook:
      leaderboardWebhook ||
      (isOwner
        ? cleanDiscordWebhook(
            process.env.DISCORD_LEADERBOARD_WEBHOOK_URL || process.env.DISCORD_POLICY_WEBHOOK_URL
          )
        : ''),
    announcementsWebhook:
      announcementsWebhook ||
      (isOwner
        ? cleanDiscordWebhook(
            process.env.DISCORD_ANNOUNCEMENTS_WEBHOOK_URL || process.env.DISCORD_POLICY_WEBHOOK_URL
          )
        : ''),
  };
}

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
    discordServerName: String(src.discordServerName || '').trim().slice(0, 80),
    discordInviteUrl: cleanInviteUrl(src.discordInviteUrl),
    discordPolicyWebhookUrl: cleanDiscordWebhook(src.discordPolicyWebhookUrl),
    discordLeaderboardWebhookUrl: cleanDiscordWebhook(src.discordLeaderboardWebhookUrl),
    discordAnnouncementsWebhookUrl: cleanDiscordWebhook(src.discordAnnouncementsWebhookUrl),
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
      const paidAccess = await userHasStarterAccess(pool, req.user);
      const canEdit = paidAccess && Boolean(
        req.user?.isLeader ||
          req.user?.isAdmin ||
          req.user?.role === 'owner' ||
          req.user?.role === 'leader'
      );
      const fullConfig = sanitizeAgencyConfig(row?.config_json || {});
      const safeConfig = canEdit
        ? fullConfig
        : {
            ...fullConfig,
            discordPolicyWebhookUrl: '',
            discordLeaderboardWebhookUrl: '',
            discordAnnouncementsWebhookUrl: '',
          };
      return res.json({
        agencyKey,
        agencyName,
        canEdit,
        isCustomized: Boolean(row),
        discordConnected: Boolean(
          fullConfig.discordPolicyWebhookUrl ||
            fullConfig.discordLeaderboardWebhookUrl ||
            fullConfig.discordAnnouncementsWebhookUrl
        ),
        updatedBy: row?.updated_by || '',
        updatedAt: row?.updated_at || null,
        config: safeConfig,
      });
    } catch (err) {
      console.error('[agency-settings get]', err);
      return res.status(500).json({ error: 'Could not load agency settings.' });
    }
  });

  app.put('/api/agency-settings', requireDb, requireAuth, requireLeader, requireStarterAccess(pool, {
    code: 'branding_upgrade_required',
    error: 'Agency branding and hierarchy controls require Starter ($49.99/month) or higher.',
  }), async (req, res) => {
    try {
      const agencyName = String(req.user.agencyName || 'Independent Agency').trim();
      const agencyKey = getAgencyKey(agencyName);
      const raw = req.body?.config || req.body || {};
      if (
        !isValidDiscordWebhook(raw.discordPolicyWebhookUrl) ||
        !isValidDiscordWebhook(raw.discordLeaderboardWebhookUrl) ||
        !isValidDiscordWebhook(raw.discordAnnouncementsWebhookUrl)
      ) {
        return res.status(400).json({
          error: 'Discord webhook URLs must start with https://discord.com/api/webhooks/.',
        });
      }
      const config = sanitizeAgencyConfig(raw);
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

  app.post('/api/agency-settings/test-discord', requireDb, requireAuth, requireLeader, requireStarterAccess(pool, {
    code: 'branding_upgrade_required',
    error: 'Agency branding controls require Starter ($49.99/month) or higher.',
  }), async (req, res) => {
    try {
      const webhookUrl = cleanDiscordWebhook(req.body?.webhookUrl);
      if (!webhookUrl) {
        return res.status(400).json({
          error: 'Paste a valid https://discord.com/api/webhooks/... URL to test.',
        });
      }
      const brand =
        String(req.body?.serverName || req.user.agencyName || 'Your Agency').trim().slice(0, 80);
      const r = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: brand,
          embeds: [
            {
              title: '✅ Discord Server Connected',
              color: 0x10b981,
              description: `**${brand}** is now connected to **iAgent**. Policy wins, leaderboards, and huddle alerts from your team will post straight to your server.`,
              footer: { text: `${brand} · Powered by iAgent` },
              timestamp: new Date().toISOString(),
            },
          ],
        }),
      });
      if (!r.ok) {
        return res.status(502).json({ error: `Discord returned HTTP ${r.status}. Check your webhook URL.` });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[agency-settings test-discord]', err);
      return res.status(500).json({ error: 'Could not reach Discord webhook.' });
    }
  });

  app.get('/api/agency-settings/admin/list', requireDb, requireAuth, async (req, res) => {
    const allowed = isPlatformOwnerUser(req.user) || Boolean(req.user?.isAdmin);
    if (!allowed) {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    try {
      const [usersQ, settingsQ] = await Promise.all([
        pool.query(`
          SELECT agency_name, role, is_leader, active
          FROM users
        `),
        pool.query(`
          SELECT agency_key, agency_name, config_json, updated_by, updated_at
          FROM agency_settings
        `),
      ]);
      const settingsMap = new Map();
      for (const s of settingsQ.rows) {
        settingsMap.set(s.agency_key, s);
      }
      const map = new Map();
      for (const u of usersQ.rows) {
        const displayName = String(u.agency_name || 'Independent Agency').trim() || 'Independent Agency';
        const key = getAgencyKey(displayName);
        const cur = map.get(key) || {
          agencyKey: key,
          agencyName: displayName,
          agents: 0,
          activeAgents: 0,
          leaders: 0,
        };
        cur.agents += 1;
        if (u.active) cur.activeAgents += 1;
        if (u.is_leader || u.role === 'owner' || u.role === 'leader') cur.leaders += 1;
        map.set(key, cur);
      }
      const agencies = Array.from(map.values())
        .map((a) => {
          const s = settingsMap.get(a.agencyKey);
          const cfg = sanitizeAgencyConfig(s?.config_json || {});
          return {
            ...a,
            isCustomized: Boolean(s),
            discordConnected: Boolean(
              cfg.discordPolicyWebhookUrl ||
                cfg.discordLeaderboardWebhookUrl ||
                cfg.discordAnnouncementsWebhookUrl
            ),
            discordServerName: cfg.discordServerName || '',
            monthlyTeamApGoal: cfg.monthlyTeamApGoal,
            annualTeamApGoal: cfg.annualTeamApGoal,
            startingCompLevel: cfg.startingCompLevel,
            maxCompLevel: cfg.maxCompLevel,
            updatedBy: s?.updated_by || '',
            updatedAt: s?.updated_at || null,
          };
        })
        .sort((a, b) => b.agents - a.agents || a.agencyName.localeCompare(b.agencyName));
      return res.json({ agencies });
    } catch (err) {
      console.error('[agency-settings admin/list]', err);
      return res.status(500).json({ error: 'Could not load agencies.' });
    }
  });

  app.post('/api/agency-settings/reset', requireDb, requireAuth, requireLeader, requireStarterAccess(pool, {
    code: 'branding_upgrade_required',
    error: 'Agency branding and hierarchy controls require Starter ($49.99/month) or higher.',
  }), async (req, res) => {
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
