import { getAppUrl } from './appUrl.mjs';
import { initPublicSlugs, mountPublicSlugs } from './publicSlugs.mjs';
import { liveCoachGate } from './coachAccess.mjs';
import { initCoachSchema, mountCoach } from './coach.mjs';
import { initAiPermissions, mountAiPermissions } from './aiPermissions.mjs';
import { initAiSecuritySchema, mountAiSecurityAdmin } from './aiSecurity.mjs';
import { initAiChatSchema, mountAiChat } from './aiChat.mjs';
import { initDripDelivery, startDripDelivery } from './dripDelivery.mjs';
import { initDripProviders, mountDripProviderRoutes, sendDripProvider, reconcileDripProviders } from './dripProviders.mjs';
import { mountDripDeliveryRoutes } from './dripRoutes.mjs';
import { mountReviews } from './reviews.mjs';
import { mountIntake } from './intake.mjs';
import { initCalendarSyncSchema, mountCalendar } from './calendar.mjs';
import { initComposioSchema } from './composio.mjs';
import { initMailSchema, mountMail, startGmailNotificationSync } from './mail.mjs';
import {
  initOnboardingEmailSchema,
  mountOnboardingEmails,
  sendOnboardingStep,
  startOnboardingEmailScheduler,
} from './onboardingEmails.mjs';
import { mountDownline } from './downline.mjs';
import { initSocialStudioSchema, mountSocialStudio } from './socialStudio.mjs';
import { initSocialMetaSchema, mountSocialMeta, recordSocialAudit } from './socialMeta.mjs';
import { initAiOutreachSchema, mountAiOutreach, startAiOutreachScheduler } from './aiOutreach.mjs';
import { hasClientDncFlag, initDncSuppressionSchema, recordDncSuppression } from './dncSuppression.mjs';
import {
  attributeSignupReferral,
  ensureAffiliateProfile,
  initAffiliateSchema,
  mountAffiliates,
} from './affiliates.mjs';
import { activeTierOverride, createStripeMigrationActions, handleStripeWebhook, handleWhopWebhook, initBillingSchema, mountBilling, requireStarterAccess, userHasStarterAccess } from './billing.mjs';
import { freeCrmCapacityReached, freeCrmLimitResponse } from './freeTier.mjs';
import { initGhlSchema, mountGhlFeatures } from './ghlFeatures.mjs';
import { initCampaignPresetsSchema, mountCampaignPresets } from './campaignPresets.mjs';
import {
  initCampaignsSchema,
  mountCampaigns,
  startCampaignsScheduler,
  triggerAutomationsSafely,
} from './campaigns.mjs';
import { initChatSchema, mountChat, publishPolicyIssuedDealCard } from './chat.mjs';
import { mountProfileRoutes } from './profileRoutes.mjs';
import { isPolicyClosedTransition } from './dealCards.mjs';
import {
  emitNotificationSafely,
  initNotificationSchema,
  mountNotifications,
  notifyAuthorizedAgencyAudience,
} from './notifications.mjs';
import { initPushSchema } from './push.mjs';
import { initEmailAlertSchema, startNotificationDigestScheduler } from './emailAlerts.mjs';
import {
  isPlatformOwnerUser,
  registerAgencySettingsRoutes,
  resolveAgencyDiscordConfig,
} from './agencySettings.mjs';
import { attachRealtimeBridge } from './realtimeBridge.mjs';
import express from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearSessionCookie,
  createSession,
  hashPassword,
  makeId,
  makeInviteCode,
  resolveUser,
  setSessionCookie,
  verifyPassword,
} from './auth.mjs';
import { createPool, getDownlineIds, initSchema, rowToApplication, rowToUser } from './db.mjs';
import {
  formatStageLabel,
  initKanbanColumnsSchema,
  mountKanbanColumns,
  resolveStageLabelMap,
} from './kanbanColumns.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../dist');

const app = express();
// Redirect old public links; provider POST callbacks remain directly reachable.
app.use((req, res, next) => {
  const host = String(req.headers.host || '').split(':')[0];
  if (host === 'iagent-production-71267844.up.railway.app' && ['GET', 'HEAD'].includes(req.method) && !req.path.startsWith('/api/')) {
    return res.redirect(301, getAppUrl() + req.originalUrl);
  }
  next();
});
const PORT = Number(process.env.PORT) || 3001;
const pool = createPool();

// Trust Railway's reverse proxy for Secure cookies & IP logging
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);
// Stripe & Whop webhooks require raw body for HMAC signature verification (must be BEFORE express.json)
app.post(
  '/api/billing/stripe/webhook',
  express.raw({ type: 'application/json' }),
  (req, res) => handleStripeWebhook(req, res, pool)
);
app.post(
  '/api/billing/whop/webhook',
  express.raw({ type: 'application/json' }),
  (req, res) => handleWhopWebhook(req, res, pool)
);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false }));

// Simple in-memory rate limit for auth endpoints
const authHits = new Map();
function authRateLimit(req, res, next) {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const windowMs = 60_000;
  const maxAttempts = 25;
  const bucket = (authHits.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (bucket.length >= maxAttempts) {
    return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
  }
  bucket.push(now);
  authHits.set(ip, bucket);
  next();
}

function requireDb(req, res, next) {
  if (!pool) {
    return res.status(503).json({
      error: 'Cloud accounts are temporarily unavailable. Please try again shortly.',
    });
  }
  next();
}

async function requireAuth(req, res, next) {
  try {
    const resolved = await resolveUser(pool, req);
    if (!resolved) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    req.user = resolved.user;
    req.sessionTokenHash = resolved.tokenHash;
    next();
  } catch (err) {
    console.error('[auth]', err);
    return res.status(500).json({ error: 'Authentication check failed' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

async function requireLeader(req, res, next) {
  try {
    const result = await pool.query('SELECT tier_override, tier_override_expires_at FROM user_billing WHERE user_id=$1', [req.user?.id]);
    if (activeTierOverride(result.rows[0]) === 'agency') return next();
  } catch (error) { return next(error); }

  if (!req.user?.isLeader && !req.user?.isAdmin && req.user?.role !== 'owner' && req.user?.role !== 'leader') {
    return res.status(403).json({ error: 'Leader access required' });
  }
  next();
}

mountCalendar(app, pool, requireDb, requireAuth);
mountAiPermissions(app, pool, requireDb, requireAuth);
mountAiSecurityAdmin(app, pool, requireDb, requireAuth, requireAdmin);
mountAiChat(app, pool, requireDb, requireAuth);
mountMail(app, pool, requireDb, requireAuth);
mountDownline(app, pool, requireDb, requireAuth);
mountReviews(app, pool, requireDb, requireAuth, authRateLimit);
mountIntake(app, pool, requireDb, requireAuth, authRateLimit);
mountAiOutreach(app, pool, requireDb, requireAuth);
mountBilling(app, pool, requireDb, requireAuth);
mountAffiliates(app, pool, requireDb, requireAuth, requireAdmin, authRateLimit, createStripeMigrationActions());
mountGhlFeatures(app, pool, requireDb, requireAuth);
mountCampaigns(app, pool, requireDb, requireAuth);
mountKanbanColumns(app, pool, requireDb, requireAuth);
mountDripProviderRoutes(app, pool, requireDb, requireAuth);
mountDripDeliveryRoutes(app, pool, requireDb, requireAuth);
mountCampaignPresets(app, pool, requireDb, requireAuth);
mountNotifications(app, pool, requireDb, requireAuth);
mountChat(app, pool, requireDb, requireAuth);
mountProfileRoutes(app, pool, requireDb, requireAuth);

// Native Policy -> Discord submission endpoint (client-safe embed, no SSN/phone/health info)
app.post('/api/discord/submit-policy', requireDb, requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const discordCfg = await resolveAgencyDiscordConfig(pool, req.user);
    const requestedWebhook = String(b.webhookUrl || '').trim();
    const webhookUrl = requestedWebhook || discordCfg.policyWebhook;
    if (!webhookUrl.startsWith('https://discord.com/api/webhooks/') && !webhookUrl.startsWith('https://discordapp.com/api/webhooks/')) {
      return res.status(400).json({
        error: 'No Discord server is connected for your agency yet. Ask your agency leader to add a webhook under Business → Customize Agency → Discord.',
      });
    }
    const monthly = Number(b.monthlyPremium) || 0;
    const ap = Number(b.annualizedPremium) || monthly * 12;
    const agentName = String(b.agentName || req.user.name || 'Agent').trim();
    const agencyName = String(b.agencyName || req.user.agencyName || discordCfg.agencyName).trim();
    const botName = discordCfg.serverName || agencyName;
    const carrier = String(b.carrier || 'TBD').trim();
    const product = String(b.product || 'Life Insurance').trim();
    const status = String(b.status || 'Submitted').trim();
    const state = String(b.state || '—').trim().toUpperCase();
    const apLabel = `$${Math.round(ap).toLocaleString('en-US')}`;
    const payload = {
      username: botName,
      content: `🎉 **${agentName}** from **${agencyName}** — **${apLabel} AP!**`,
      embeds: [
        {
          title: '💰 Production Submitted',
          color: 0x10b981,
          fields: [
            { name: 'Agent', value: agentName, inline: true },
            { name: 'Agency', value: agencyName, inline: true },
            { name: 'Premium', value: `${apLabel} AP ($${monthly.toFixed(2)}/mo)`, inline: false },
            { name: 'Product', value: product, inline: true },
            { name: 'Carrier', value: carrier, inline: true },
            { name: 'Status', value: status, inline: true },
            { name: 'State', value: state || '—', inline: true },
          ],
          footer: { text: `${botName} · Production Tracker` },
          timestamp: new Date().toISOString(),
        },
      ],
    };
    const r = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      return res.status(502).json({ error: `Discord webhook returned ${r.status}` });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('[discord/submit-policy]', err.message);
    return res.status(500).json({ error: 'Could not post policy to Discord.' });
  }
});

// Live Multi-Agency Leaderboard (client-safe: names, agencies & aggregate AP only)
app.get('/api/leaderboard', requireDb, requireAuth, async (_req, res) => {
  try {
    const q = await pool.query(`
      SELECT u.id, u.name, u.agency_name, u.role,
             c.data AS client_data
      FROM users u
      LEFT JOIN clients c ON c.owner_id = u.id
      WHERE u.active = TRUE
    `);
    const userMap = new Map();
    for (const row of q.rows) {
      let entry = userMap.get(row.id);
      if (!entry) {
        entry = {
          id: row.id,
          name: row.name,
          agencyName: row.agency_name || 'Independent Agency',
          role: row.role,
          policies: 0,
          monthly: 0,
        };
        userMap.set(row.id, entry);
      }
      const c = row.client_data;
      if (c && typeof c === 'object') {
        const status = String(c?.policy?.status || '').toLowerCase();
        const stage = String(c?.stage || '').toLowerCase();
        if (status === 'issued' || stage === 'issued') {
          const prem = Number(c?.policy?.monthlyPremium || c?.monthlyBudget || 0);
          if (prem > 0) {
            entry.policies += 1;
            entry.monthly += prem;
          }
        }
      }
    }

    const producers = [];
    const agencyMap = new Map();

    for (const entry of userMap.values()) {
      const ap = entry.monthly * 12;
      producers.push({
        id: entry.id,
        name: entry.name,
        agencyName: entry.agencyName,
        role: entry.role,
        policies: entry.policies,
        monthly: Number(entry.monthly.toFixed(2)),
        ap: Number(ap.toFixed(2)),
      });

      const cur = agencyMap.get(entry.agencyName) || {
        agencyName: entry.agencyName,
        agents: 0,
        policies: 0,
        monthly: 0,
        ap: 0,
      };
      cur.agents += 1;
      cur.policies += entry.policies;
      cur.monthly += entry.monthly;
      cur.ap += ap;
      agencyMap.set(entry.agencyName, cur);
    }

    producers.sort((a, b) => b.ap - a.ap || b.policies - a.policies || a.name.localeCompare(b.name));
    const agencies = Array.from(agencyMap.values())
      .map((a) => ({ ...a, monthly: Number(a.monthly.toFixed(2)), ap: Number(a.ap.toFixed(2)) }))
      .sort((a, b) => b.ap - a.ap || b.agents - a.agents);

    return res.json({ producers, agencies, updatedAt: new Date().toISOString() });
  } catch (err) {
    console.error('[leaderboard]', err.message);
    return res.status(500).json({ error: 'Could not load leaderboard.' });
  }
});

// Post formatted Daily AP Leaderboard straight to Discord
app.post('/api/discord/post-leaderboard', requireDb, requireAuth, async (req, res) => {
  try {
    const canPost =
      isPlatformOwnerUser(req.user) ||
      Boolean(req.user?.isLeader || req.user?.isAdmin || req.user?.role === 'leader' || req.user?.role === 'owner');
    if (!canPost) return res.status(403).json({ error: 'Agency leader access required.' });
    const discordCfg = await resolveAgencyDiscordConfig(pool, req.user);
    const webhookUrl = String(req.body?.webhookUrl || discordCfg.leaderboardWebhook || '').trim();
    if (!webhookUrl.startsWith('https://discord.com/api/webhooks/') && !webhookUrl.startsWith('https://discordapp.com/api/webhooks/')) {
      return res.status(400).json({
        error: 'No Discord server is connected for your agency yet. Add your webhook under Business → Customize Agency → Discord.',
      });
    }
    const rows = Array.isArray(req.body?.producers) ? req.body.producers.slice(0, 10) : [];
    const lines = rows.length
      ? rows.map((p, i) => {
          const badge = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `**#${i + 1}**`;
          return `${badge} **${p.name}** · *${p.agencyName}* — **$${Math.round(Number(p.ap) || 0).toLocaleString()} AP** (${p.policies} pol)`;
        })
      : ['No submitted policies yet today — first one on the board sets the pace!'];

    const botName = discordCfg.serverName || discordCfg.agencyName;
    const r = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: botName,
        embeds: [{
          title: '🏆 Daily AP Leaderboard',
          color: 0x10b981,
          description: lines.join('\n'),
          footer: { text: `${botName} · Powered by iAgent` },
          timestamp: new Date().toISOString(),
        }],
      }),
    });
    if (!r.ok) return res.status(502).json({ error: `Discord returned ${r.status}` });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[discord/post-leaderboard]', err.message);
    return res.status(500).json({ error: 'Could not post leaderboard.' });
  }
});

// Post Morning Huddle / Dialing Floor reminder to Discord
app.post('/api/discord/post-huddle', requireDb, requireAuth, async (req, res) => {
  try {
    const canPost =
      isPlatformOwnerUser(req.user) ||
      Boolean(req.user?.isLeader || req.user?.isAdmin || req.user?.role === 'leader' || req.user?.role === 'owner');
    if (!canPost) return res.status(403).json({ error: 'Agency leader access required.' });
    const discordCfg = await resolveAgencyDiscordConfig(pool, req.user);
    const webhookUrl = String(req.body?.webhookUrl || discordCfg.announcementsWebhook || '').trim();
    if (!webhookUrl.startsWith('https://discord.com/api/webhooks/') && !webhookUrl.startsWith('https://discordapp.com/api/webhooks/')) {
      return res.status(400).json({
        error: 'No Discord server is connected for your agency yet. Add your webhook under Business → Customize Agency → Discord.',
      });
    }
    const botName = discordCfg.serverName || discordCfg.agencyName;
    const r = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: botName,
        content: String(req.body?.message || '☀️ **Morning Huddle starts in 15 minutes!** Hop into **VOICE → Morning Huddle** and pull up **iAgent**.'),
        embeds: [{
          title: '🎧 Daily Call Block & Huddle',
          color: 0x34d399,
          description: 'Bring your top 3 goals, check your **iAgent → Calendar & Tasks**, and lock in your daily activity!',
          footer: { text: `${botName} · Powered by iAgent` },
          timestamp: new Date().toISOString(),
        }],
      }),
    });
    if (!r.ok) return res.status(502).json({ error: `Discord returned ${r.status}` });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[discord/post-huddle]', err.message);
    return res.status(500).json({ error: 'Could not post huddle reminder.' });
  }
});

// Public non-sensitive list of Leaders for the application "Referred By" dropdown
app.get('/api/leaders', requireDb, async (_req, res) => {
  try {
    const q = await pool.query(
      `
      SELECT id, name, agency_name, role
      FROM users
      WHERE active = TRUE AND (is_leader = TRUE OR role IN ('owner', 'leader'))
      ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'leader' THEN 1 ELSE 2 END, name ASC
      `
    );
    return res.json({
      leaders: q.rows.map((r) => ({
        id: r.id,
        name: r.name,
        agencyName: r.agency_name,
        role: r.role,
      })),
    });
  } catch (err) {
    console.error('[leaders]', err);
    return res.status(500).json({ error: 'Could not load leaders list.' });
  }
});

// Health check
app.get('/api/health', async (_req, res) => {
  if (!pool) return res.json({ ok: true, db: false, mode: 'no-db' });
  try {
    await pool.query('SELECT 1');
    const scheduler = await pool.query(`SELECT heartbeat > NOW()-INTERVAL '2 minutes' AS healthy FROM drip_worker_health WHERE id=1`);
    if (!scheduler.rows[0]?.healthy) return res.status(503).json({ ok: false, db: true, scheduler: 'stalled' });
    return res.json({ ok: true, db: true, scheduler: 'healthy' });
  } catch (err) {
    console.error('[health]', err.message);
    return res.status(500).json({ ok: false, db: false });
  }
});

// Public non-sensitive setup check (just tells UI if first account becomes Admin)
app.get('/api/setup-status', requireDb, async (_req, res) => {
  try {
    const q = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');
    return res.json({ needsFirstAdmin: q.rows[0].cnt === 0 });
  } catch {
    return res.json({ needsFirstAdmin: false });
  }
});

// Public invite code lookup (shows only inviter name & agency)
app.get('/api/invites/:code', requireDb, async (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Invite code required' });
  try {
    const q = await pool.query(
      'SELECT name, agency_name, role FROM users WHERE UPPER(invite_code) = $1 AND active = TRUE LIMIT 1',
      [code]
    );
    if (q.rowCount === 0) return res.status(404).json({ error: 'Invite code not found' });
    return res.json({
      valid: true,
      uplineName: q.rows[0].name,
      agencyName: q.rows[0].agency_name,
    });
  } catch (err) {
    console.error('[invite lookup]', err);
    return res.status(500).json({ error: 'Could not verify invite code' });
  }
});

// Sign Up
app.post('/api/auth/signup', authRateLimit, requireDb, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const name = String(req.body?.name || '').trim();
  const agencyName = String(req.body?.agencyName || '').trim() || 'Independent Agency';
  const npn = String(req.body?.npn || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const inviteCodeInput = String(req.body?.inviteCode || '').trim().toUpperCase();

  if (!name || name.length < 2) {
    return res.status(400).json({ error: 'Please enter your full name.' });
  }
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  try {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    let uplineId = null;
    let role = 'owner';
    let compLevel = 80;
    let finalAgency = agencyName;
    let isAdmin = false;
    let isLeader = false;
    let onboardingCompleted = false;
    let lifecycleStage = 'onboarding';

    // First user in the entire system becomes the Agency Admin & Leader (already onboarded)
    const countRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');
    if (countRes.rows[0].cnt === 0) {
      isAdmin = true;
      isLeader = true;
      onboardingCompleted = true;
      lifecycleStage = 'active';
    } else if (
      process.env.ADMIN_EMAIL &&
      email === process.env.ADMIN_EMAIL.trim().toLowerCase()
    ) {
      isAdmin = true;
      isLeader = true;
      onboardingCompleted = true;
      lifecycleStage = 'active';
    }

    if (inviteCodeInput) {
      const inv = await pool.query(
        'SELECT id, agency_name FROM users WHERE UPPER(invite_code) = $1 AND active = TRUE LIMIT 1',
        [inviteCodeInput]
      );
      if (inv.rowCount === 0) {
        return res.status(400).json({ error: 'That team invite code was not found.' });
      }
      uplineId = inv.rows[0].id;
      finalAgency = inv.rows[0].agency_name || agencyName;
      role = 'agent';
      compLevel = 80;
    } else if (!isAdmin) {
      // If they didn't enter an invite code but applied with a Referred By Leader, auto-attach them!
      const appRef = await pool.query(
        `SELECT referred_by_leader_id FROM applications WHERE LOWER(email) = $1 AND referred_by_leader_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
        [email]
      );
      if (appRef.rowCount > 0 && appRef.rows[0].referred_by_leader_id) {
        uplineId = appRef.rows[0].referred_by_leader_id;
        role = 'agent';
        compLevel = 80;
      }
    }

    const userId = makeId('usr');
    const passwordHash = hashPassword(password);
    const inviteCode = makeInviteCode(name);

    const created = await pool.query(
      `
      INSERT INTO users (
        id, email, password_hash, name, agency_name, phone, npn,
        role, comp_level, upline_id, invite_code, appearance,
        is_admin, is_leader, onboarding_completed, lifecycle_stage,
        onboarding_progress
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'dark', $12, $13, $14, $15, '{"checkedIds":[]}'::jsonb)
      RETURNING *
      `,
      [
        userId, email, passwordHash, name, finalAgency, phone, npn,
        role, compLevel, uplineId, inviteCode,
        isAdmin, isLeader, onboardingCompleted, lifecycleStage,
      ]
    );

    // Automatically link any prior application matching this email
    await pool.query(
      `UPDATE applications SET linked_user_id = $1, status = 'converted', updated_at = NOW() WHERE LOWER(email) = $2 AND linked_user_id IS NULL`,
      [userId, email]
    );

    // Ensure every new user immediately has an affiliate profile & attribute referral if ?ref= code provided
    await ensureAffiliateProfile(pool, { id: userId, name, inviteCode });
    // Fail-soft Day 0 welcome email (logs exact missing var or provider error instead of silently swallowing)
    void sendOnboardingStep(pool, { id: userId, email, name }, 'day0_welcome')
      .then((r) => {
        if (!r?.sent && !r?.skipped) {
          console.warn('[signup/welcome-email] failed:', { userId, status: r?.status || 0, error: r?.error || '' });
        }
      })
      .catch((err) => console.warn('[signup/welcome-email] exception:', err?.message || err));
    const referralCodeInput = String(req.body?.referralCode || inviteCodeInput || '').trim().toUpperCase();
    if (referralCodeInput) {
      await attributeSignupReferral(pool, {
        referredUser: { id: userId, email, phone },
        referralCode: referralCodeInput,
        signupIp: req.ip || '',
        source: req.body?.referralCode ? 'link' : 'code',
      }).catch((e) => console.warn('[signup/referral]', e.message));
    }

    const token = await createSession(pool, userId);
    setSessionCookie(res, token);

    if (uplineId) {
      notifyAuthorizedAgencyAudience(pool, {
        subjectUserId: userId,
        directLeaderId: uplineId,
        excludeUserIds: [userId],
        includeAdmins: false,
        category: 'agency',
        eventType: 'agency.member_joined',
        title: `New team member joined: ${name}`,
        body: `${finalAgency} · Added to your downline.`,
        deepLinkTab: 'downline',
        deepLinkEntityType: 'member',
        deepLinkEntityId: userId,
        severity: 'success',
        dedupeKeyPrefix: `ev:member_joined:${userId}`,
      }).catch(() => {});
    } else {
      // Standalone signups are NOT in an admin's upline tree; route admin notice to Admin Console instead of Downline.
      notifyAuthorizedAgencyAudience(pool, {
        excludeUserIds: [userId],
        includeAdmins: true,
        category: 'agency',
        eventType: 'admin.agency_signup',
        title: `New agency signed up: ${finalAgency || name}`,
        body: `${name} · Standalone account (not in your downline).`,
        deepLinkTab: 'admin',
        deepLinkEntityType: 'user',
        deepLinkEntityId: userId,
        severity: 'info',
        dedupeKeyPrefix: `ev:agency_signup:${userId}`,
      }).catch(() => {});
    }

    return res.status(201).json({
      user: rowToUser(created.rows[0]),
    });
  } catch (err) {
    console.error('[signup]', err);
    return res.status(500).json({ error: 'Could not create account.' });
  }
});

// Log In
app.post('/api/auth/login', authRateLimit, requireDb, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    const q = await pool.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [email]);
    if (q.rowCount === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const row = q.rows[0];
    if (!row.active) {
      return res.status(403).json({ error: 'This account has been deactivated by your agency.' });
    }
    if (!verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = await createSession(pool, row.id);
    setSessionCookie(res, token);

    return res.json({ user: rowToUser(row) });
  } catch (err) {
    console.error('[login]', err);
    return res.status(500).json({ error: 'Could not sign in.' });
  }
});

// Log Out
app.post('/api/auth/logout', async (req, res) => {
  try {
    if (pool) {
      const resolved = await resolveUser(pool, req);
      if (resolved) {
        await pool.query('DELETE FROM sessions WHERE token_hash = $1', [resolved.tokenHash]);
      }
    }
  } catch (err) {
    console.error('[logout]', err);
  }
  clearSessionCookie(res);
  return res.json({ ok: true });
});

// Fetch full scoped workspace (user + downline team + scoped clients + private tasks)
app.get('/api/workspace', requireDb, requireAuth, async (req, res) => {
  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);

    const [teamRes, clientsRes, tasksRes] = await Promise.all([
      pool.query(
        'SELECT * FROM users WHERE id = ANY($1::text[]) ORDER BY created_at ASC',
        [downlineIds]
      ),
      pool.query(
        'SELECT data, owner_id FROM clients WHERE owner_id = ANY($1::text[]) ORDER BY updated_at DESC',
        [downlineIds]
      ),
      pool.query(
        'SELECT data FROM tasks WHERE owner_id = $1 ORDER BY updated_at DESC',
        [req.user.id]
      ),
    ]);

    return res.json({
      user: req.user,
      team: teamRes.rows.map(rowToUser),
      clients: clientsRes.rows.map((r) => ({ ...r.data, ownerId: r.owner_id })),
      tasks: tasksRes.rows.map((r) => r.data),
    });
  } catch (err) {
    console.error('[workspace]', err);
    return res.status(500).json({ error: 'Could not load workspace.' });
  }
});

// Upsert Client (authorized if owner OR inside downline)
app.put('/api/clients/:id', requireDb, requireAuth, async (req, res) => {
  const clientId = String(req.params.id || '').trim();
  const payload = req.body;
  if (!clientId || !payload || typeof payload !== 'object') {
    return res.status(400).json({ error: 'Invalid client payload' });
  }

  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);
    const existing = await pool.query('SELECT owner_id, data FROM clients WHERE id = $1', [clientId]);
    const isNew = existing.rowCount === 0;
    const prevData = isNew ? null : existing.rows[0].data || {};

    let ownerId = req.user.id;
    if (!isNew) {
      ownerId = existing.rows[0].owner_id;
      if (!downlineIds.includes(ownerId)) {
        return res.status(403).json({ error: 'Not authorized to update this client.' });
      }
    } else if (payload.ownerId && downlineIds.includes(payload.ownerId)) {
      ownerId = payload.ownerId;
    }

    const cleanData = { ...payload, id: clientId, ownerId };
    const clientDb = await pool.connect();
    try {
      await clientDb.query('BEGIN');
      await clientDb.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [ownerId]);
      if (isNew && !(await userHasStarterAccess(pool, ownerId === req.user.id ? req.user : { id: ownerId }))) {
        if (await freeCrmCapacityReached(clientDb, ownerId)) {
          const limitError = new Error(freeCrmLimitResponse().error);
          limitError.code = 'free_crm_limit_reached';
          throw limitError;
        }
      }
      await clientDb.query(
        `INSERT INTO clients (id, owner_id, data, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE
         SET data = EXCLUDED.data, updated_at = NOW()`,
        [clientId, ownerId, JSON.stringify(cleanData)]
      );
      await clientDb.query('COMMIT');
    } catch (writeErr) {
      await clientDb.query('ROLLBACK').catch(() => {});
      if (writeErr?.code === 'free_crm_limit_reached') {
        return res.status(402).json({ ...freeCrmLimitResponse(), error: writeErr.message });
      }
      throw writeErr;
    } finally {
      clientDb.release();
    }

    const clientName = String(cleanData.name || 'Client').trim();
    if (hasClientDncFlag(cleanData)) {
      await recordDncSuppression(pool, {
        ownerId,
        clientId,
        phone: cleanData.phone || '',
        email: cleanData.email || '',
        sourceChannel: 'crm',
        reason: 'crm_dnc_flag',
      });
    }
    const prevStage = String(prevData?.stage || '');
    const nextStage = String(cleanData.stage || '');
    const prevPolicyStatus = String(prevData?.policy?.status || '');
    const nextPolicyStatus = String(cleanData.policy?.status || '');
    const monthly = Number(cleanData.policy?.monthlyPremium || 0);
    const ap = Math.round(monthly * 12);

    if (isNew) {
      const stageLabels = await resolveStageLabelMap(pool, ownerId);
      const nextStageLabel = formatStageLabel(nextStage, stageLabels) || 'New Lead';
      emitNotificationSafely(pool, {
        userId: ownerId,
        category: 'crm',
        eventType: 'crm.client_created',
        title: `New client added: ${clientName}`,
        body: `${cleanData.state ? `${cleanData.state} · ` : ''}Stage: ${nextStageLabel}`,
        deepLinkTab: 'crm',
        deepLinkEntityType: 'client',
        deepLinkEntityId: clientId,
        severity: 'info',
      });
      triggerAutomationsSafely(pool, {
        type: 'new_lead',
        ownerId,
        client: cleanData,
        toStage: nextStage,
        stageLabels,
        source: cleanData.source || 'crm',
      });
      if (isPolicyClosedTransition({ isNew: true, prevData: null, nextData: cleanData })) {
        publishPolicyIssuedDealCard(pool, {
          clientId,
          ownerId,
          client: cleanData,
          source: 'crm_auto',
        }).catch(() => {});
      }
    } else if (nextPolicyStatus === 'issued' && prevPolicyStatus !== 'issued' || (nextStage === 'issued' && prevStage !== 'issued')) {
      const carrierLabel = String(cleanData.policy?.carrierName || cleanData.contract?.recommendedCarrier || '').trim();
      const productLabel = String(cleanData.policy?.productName || cleanData.recommendedProduct || 'Policy').trim();
      const apText = ap > 0 ? `$${ap.toLocaleString('en-US')} AP` : '';
      emitNotificationSafely(pool, {
        userId: ownerId,
        category: 'crm',
        eventType: 'crm.policy_issued',
        title: `Policy closed: ${clientName}${apText ? ` · ${apText}` : ''}`,
        body: [carrierLabel, productLabel].filter(Boolean).join(' · ') || 'Issued policy saved in CRM.',
        deepLinkTab: 'crm',
        deepLinkEntityType: 'client',
        deepLinkEntityId: clientId,
        severity: 'success',
      });
      notifyAuthorizedAgencyAudience(pool, {
        subjectUserId: ownerId,
        excludeUserIds: [ownerId],
        includeAdmins: false,
        category: 'agency',
        eventType: 'agency.downline_policy_issued',
        title: `Downline policy closed: ${req.user.name}${apText ? ` · ${apText}` : ''}`,
        body: [carrierLabel, productLabel].filter(Boolean).join(' · ') || `${req.user.name} issued a policy.`,
        deepLinkTab: 'downline',
        deepLinkEntityType: 'member',
        deepLinkEntityId: ownerId,
        severity: 'success',
        dedupeKeyPrefix: `ev:policy_issued:${clientId}`,
      }).catch(() => {});
      if (isPolicyClosedTransition({ isNew: false, prevData, nextData: cleanData })) {
        publishPolicyIssuedDealCard(pool, {
          clientId,
          ownerId,
          client: cleanData,
          source: 'crm_auto',
        }).catch(() => {});
      }
      triggerAutomationsSafely(pool, {
        type: 'policy_issued',
        ownerId,
        client: cleanData,
        fromStage: prevStage,
        toStage: nextStage,
      });
      if (nextStage && nextStage !== prevStage) {
        const stageLabels = await resolveStageLabelMap(pool, ownerId);
        triggerAutomationsSafely(pool, {
          type: 'kanban_transition',
          ownerId,
          client: cleanData,
          fromStage: prevStage,
          toStage: nextStage,
          stageLabels,
        });
      }
    } else if (nextStage && nextStage !== prevStage) {
      const stageLabels = await resolveStageLabelMap(pool, ownerId);
      const nextStageLabel = formatStageLabel(nextStage, stageLabels);
      emitNotificationSafely(pool, {
        userId: ownerId,
        category: 'crm',
        eventType: 'crm.stage_changed',
        title: `Stage updated: ${clientName}`,
        body: `Moved to ${nextStageLabel}.`,
        deepLinkTab: 'crm',
        deepLinkEntityType: 'client',
        deepLinkEntityId: clientId,
        severity: 'info',
      });
      triggerAutomationsSafely(pool, {
        type: 'kanban_transition',
        ownerId,
        client: cleanData,
        fromStage: prevStage,
        toStage: nextStage,
        stageLabels,
      });
    }

    // Tag-added automation trigger
    if (!isNew) {
      const prevTags = new Set(
        (Array.isArray(prevData?.tags) ? prevData.tags : []).map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)
      );
      const nextTags = (Array.isArray(cleanData.tags) ? cleanData.tags : [])
        .map((t) => String(t || '').trim().toLowerCase())
        .filter(Boolean);
      const addedTags = Array.from(new Set(nextTags.filter((t) => !prevTags.has(t))));
      if (addedTags.length > 0) {
        triggerAutomationsSafely(pool, {
          type: 'tag_added',
          ownerId,
          client: cleanData,
          tag: addedTags[0],
          addedTags,
        });
      }
    }

    return res.json({ client: cleanData });
  } catch (err) {
    console.error('[put client]', err);
    return res.status(500).json({ error: 'Could not save client.' });
  }
});

// Delete Client
app.delete('/api/clients/:id', requireDb, requireAuth, async (req, res) => {
  const clientId = String(req.params.id || '').trim();
  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);
    const existing = await pool.query('SELECT owner_id FROM clients WHERE id = $1', [clientId]);
    if (existing.rowCount === 0) return res.json({ ok: true });
    if (!downlineIds.includes(existing.rows[0].owner_id)) {
      return res.status(403).json({ error: 'Not authorized to delete this client.' });
    }
    await pool.query('DELETE FROM clients WHERE id = $1', [clientId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[delete client]', err);
    return res.status(500).json({ error: 'Could not delete client.' });
  }
});

// Upsert Task (private per authenticated user)
app.put('/api/tasks/:id', requireDb, requireAuth, async (req, res) => {
  const taskId = String(req.params.id || '').trim();
  const payload = req.body;
  if (!taskId || !payload || typeof payload !== 'object') {
    return res.status(400).json({ error: 'Invalid task payload' });
  }

  try {
    const existing = await pool.query('SELECT owner_id FROM tasks WHERE id = $1', [taskId]);
    const isNewTask = existing.rowCount === 0;
    if (!isNewTask && existing.rows[0].owner_id !== req.user.id) {
      return res.status(403).json({ error: 'Not authorized to edit this task.' });
    }
    const cleanData = { ...payload, id: taskId };
    await pool.query(
      `
      INSERT INTO tasks (id, owner_id, data, updated_at)
      VALUES ($1, $2, $3::jsonb, NOW())
      ON CONFLICT (id) DO UPDATE
      SET data = EXCLUDED.data, updated_at = NOW()
      `,
      [taskId, req.user.id, JSON.stringify(cleanData)]
    );
    if (isNewTask && !cleanData.completed && cleanData.title) {
      const today = new Date().toISOString().slice(0, 10);
      const due = String(cleanData.dueDate || '').slice(0, 10);
      emitNotificationSafely(pool, {
        userId: req.user.id,
        category: 'tasks',
        eventType: due && due < today ? 'task.overdue' : due === today ? 'task.due_today' : 'task.created',
        title: due && due < today ? `Overdue task: ${cleanData.title}` : due === today ? `Due today: ${cleanData.title}` : `New task: ${cleanData.title}`,
        body: due ? `Due ${due}${cleanData.dueTime ? ` at ${cleanData.dueTime}` : ''}.` : 'Added to your task list.',
        deepLinkTab: 'tasks',
        deepLinkEntityType: 'task',
        deepLinkEntityId: taskId,
        severity: due && due < today ? 'danger' : due === today ? 'warning' : 'info',
      });
    }
    return res.json({ task: cleanData });
  } catch (err) {
    console.error('[put task]', err);
    return res.status(500).json({ error: 'Could not save task.' });
  }
});

// Delete Task
app.delete('/api/tasks/:id', requireDb, requireAuth, async (req, res) => {
  const taskId = String(req.params.id || '').trim();
  try {
    await pool.query('DELETE FROM tasks WHERE id = $1 AND owner_id = $2', [taskId, req.user.id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[delete task]', err);
    return res.status(500).json({ error: 'Could not delete task.' });
  }
});

// Update downline member comp level / role (upline only, paid plan required for hierarchy controls)
app.patch('/api/team/:id', requireDb, requireAuth, requireStarterAccess(pool, {
  code: 'hierarchy_upgrade_required',
  error: 'Hierarchy and comp-level controls require Starter ($49.99/month) or higher.',
}), async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);
    if (!downlineIds.includes(targetId)) {
      return res.status(403).json({ error: 'Not authorized to manage this team member.' });
    }
    const compLevel = Math.max(50, Math.min(145, Number(req.body?.compLevel) || 80));
    const updated = await pool.query(
      'UPDATE users SET comp_level = $1 WHERE id = $2 RETURNING *',
      [compLevel, targetId]
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: 'Member not found' });
    if (targetId !== req.user.id) {
      emitNotificationSafely(pool, {
        userId: targetId,
        category: 'agency',
        eventType: 'agency.member_updated',
        title: `Account level updated`,
        body: `${req.user.name} updated your profile settings.`,
        deepLinkTab: 'business',
        deepLinkEntityType: 'member',
        deepLinkEntityId: targetId,
        severity: 'info',
      });
    }
    return res.json({ member: rowToUser(updated.rows[0]) });
  } catch (err) {
    console.error('[patch team]', err);
    return res.status(500).json({ error: 'Could not update team member.' });
  }
});

// Public New Agent Application Submission
app.post('/api/applications', authRateLimit, requireDb, async (req, res) => {
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const state = String(req.body?.state || '').trim().toUpperCase().slice(0, 2);
  const licensedStatus = ['licensed', 'studying', 'unlicensed'].includes(req.body?.licensedStatus)
    ? req.body.licensedStatus
    : 'unlicensed';
  const npn = String(req.body?.npn || '').trim();
  const availability = req.body?.availability === 'part_time' ? 'part_time' : 'full_time';
  const experience = String(req.body?.experience || '').trim();
  const referredBy = String(req.body?.referredBy || '').trim();
  const referredByLeaderIdRaw = String(req.body?.referredByLeaderId || '').trim();
  const monthlyIncomeGoal = String(req.body?.monthlyIncomeGoal || '').trim();
  const whyInsurance = String(req.body?.whyInsurance || '').trim();

  if (!fullName || !email.includes('@') || !phone || !state) {
    return res.status(400).json({ error: 'Name, valid email, phone, and state are required.' });
  }

  try {
    let validLeaderId = null;
    let finalReferredBy = referredBy;
    if (referredByLeaderIdRaw) {
      const ld = await pool.query(
        `SELECT id, name FROM users WHERE id = $1 AND active = TRUE AND (is_leader = TRUE OR role IN ('owner', 'leader')) LIMIT 1`,
        [referredByLeaderIdRaw]
      );
      if (ld.rowCount > 0) {
        validLeaderId = ld.rows[0].id;
        finalReferredBy = ld.rows[0].name;
      }
    }

    const id = makeId('app');
    const created = await pool.query(
      `
      INSERT INTO applications (
        id, full_name, email, phone, state, licensed_status, npn,
        availability, experience, referred_by, referred_by_leader_id, monthly_income_goal, why_insurance, status
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'new')
      RETURNING *
      `,
      [
        id, fullName, email, phone, state, licensedStatus, npn,
        availability, experience, finalReferredBy, validLeaderId, monthlyIncomeGoal, whyInsurance,
      ]
    );
    notifyAuthorizedAgencyAudience(pool, {
      directLeaderId: validLeaderId,
      includeAdmins: true,
      category: 'agency',
      eventType: 'agency.application_received',
      title: `New agent application: ${fullName}`,
      body: `${state} · ${licensedStatus}${finalReferredBy ? ` · Referred by ${finalReferredBy}` : ''}`,
      deepLinkTab: 'admin',
      deepLinkEntityType: 'application',
      deepLinkEntityId: id,
      severity: 'info',
      dedupeKeyPrefix: `ev:app_new:${id}`,
    }).catch(() => {});

    return res.status(201).json({ application: rowToApplication(created.rows[0]) });
  } catch (err) {
    console.error('[create application]', err);
    return res.status(500).json({ error: 'Could not submit application.' });
  }
});

// Self-service profile, onboarding, passport and study routes.
// (moved to server/profileRoutes.mjs)
// Leader's Recruiting & Applicants Lifecycle feed (scoped to self + downline)
app.get('/api/leader/applicants', requireDb, requireAuth, requireLeader, async (req, res) => {
  try {
    const downlineIds = await getDownlineIds(pool, req.user.id);
    const q = await pool.query(
      `
      SELECT * FROM applications
      WHERE referred_by_leader_id = ANY($1::text[])
      ORDER BY created_at DESC
      `,
      [downlineIds]
    );
    return res.json({ applications: q.rows.map(rowToApplication) });
  } catch (err) {
    console.error('[leader applicants]', err);
    return res.status(500).json({ error: 'Could not load recruited applicants.' });
  }
});

// === ADMIN CONSOLE API ===
app.get('/api/admin/overview', requireDb, requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [appsRes, usersRes, clientsRes] = await Promise.all([
      pool.query('SELECT * FROM applications ORDER BY created_at DESC'),
      pool.query('SELECT * FROM users ORDER BY created_at DESC'),
      pool.query('SELECT owner_id, data FROM clients'),
    ]);

    const statsByOwner = new Map();
    for (const row of clientsRes.rows) {
      const oid = row.owner_id;
      const cur = statsByOwner.get(oid) || { clientCount: 0, issuedCount: 0, totalAP: 0 };
      cur.clientCount += 1;
      const mo = Number(row.data?.policy?.monthlyPremium || 0);
      cur.totalAP += mo * 12;
      if (row.data?.stage === 'issued' || row.data?.policy?.status === 'issued') cur.issuedCount += 1;
      statsByOwner.set(oid, cur);
    }

    const users = usersRes.rows.map((r) => {
      const u = rowToUser(r);
      const st = statsByOwner.get(u.id) || { clientCount: 0, issuedCount: 0, totalAP: 0 };
      return { ...u, stats: st };
    });

    return res.json({
      applications: appsRes.rows.map(rowToApplication),
      users,
    });
  } catch (err) {
    console.error('[admin overview]', err);
    return res.status(500).json({ error: 'Could not load admin overview.' });
  }
});

app.patch('/api/admin/applications/:id', requireDb, requireAuth, requireAdmin, async (req, res) => {
  const appId = String(req.params.id || '').trim();
  const allowed = ['new', 'reviewing', 'interview', 'approved', 'rejected', 'converted'];
  try {
    const existing = await pool.query('SELECT * FROM applications WHERE id = $1', [appId]);
    if (existing.rowCount === 0) return res.status(404).json({ error: 'Application not found' });
    const row = existing.rows[0];
    const status = allowed.includes(req.body?.status) ? req.body.status : row.status;
    const adminNotes =
      req.body?.adminNotes !== undefined ? String(req.body.adminNotes) : row.admin_notes;

    const updated = await pool.query(
      `UPDATE applications SET status = $1, admin_notes = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [status, adminNotes, appId]
    );
    if (status !== row.status) {
      const targetRecipients = [row.referred_by_leader_id, row.linked_user_id].filter(Boolean);
      for (const recipientId of new Set(targetRecipients)) {
        emitNotificationSafely(pool, {
          userId: recipientId,
          category: 'agency',
          eventType: 'agency.application_updated',
          title: `Application ${status}: ${row.full_name}`,
          body: `Status updated from ${row.status} to ${status}.`,
          deepLinkTab: recipientId === row.referred_by_leader_id ? 'downline' : 'onboarding',
          deepLinkEntityType: 'application',
          deepLinkEntityId: appId,
          severity: status === 'approved' ? 'success' : status === 'rejected' ? 'warning' : 'info',
        });
      }
    }
    return res.json({ application: rowToApplication(updated.rows[0]) });
  } catch (err) {
    console.error('[admin patch app]', err);
    return res.status(500).json({ error: 'Could not update application.' });
  }
});

app.delete('/api/admin/applications/:id', requireDb, requireAuth, requireAdmin, async (req, res) => {
  const appId = String(req.params.id || '').trim();
  try {
    await pool.query('DELETE FROM applications WHERE id = $1', [appId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[admin delete app]', err);
    return res.status(500).json({ error: 'Could not delete application.' });
  }
});

app.patch('/api/admin/users/:id', requireDb, requireAuth, requireAdmin, async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  try {
    const existing = await pool.query('SELECT * FROM users WHERE id = $1', [targetId]);
    if (existing.rowCount === 0) return res.status(404).json({ error: 'User not found' });
    const row = existing.rows[0];

    const lifecycleStages = ['applied', 'approved', 'onboarding', 'contracting', 'active', 'paused'];
    const lifecycleStage = lifecycleStages.includes(req.body?.lifecycleStage)
      ? req.body.lifecycleStage
      : row.lifecycle_stage;
    const role = ['owner', 'leader', 'agent'].includes(req.body?.role) ? req.body.role : row.role;
    const compLevel =
      req.body?.compLevel !== undefined
        ? Math.max(50, Math.min(145, Number(req.body.compLevel) || row.comp_level))
        : row.comp_level;
    const active = req.body?.active !== undefined ? Boolean(req.body.active) : row.active;
    const isAdmin = req.body?.isAdmin !== undefined ? Boolean(req.body.isAdmin) : row.is_admin;
    const isLeader =
      req.body?.isLeader !== undefined
        ? Boolean(req.body.isLeader)
        : role === 'owner' || role === 'leader'
        ? true
        : row.is_leader;
    const onboardingCompleted =
      req.body?.onboardingCompleted !== undefined
        ? Boolean(req.body.onboardingCompleted)
        : row.onboarding_completed;
    const writingNumbers =
      req.body?.writingNumbers && typeof req.body.writingNumbers === 'object'
        ? req.body.writingNumbers
        : row.writing_numbers;

    const updated = await pool.query(
      `
      UPDATE users
      SET lifecycle_stage = $1,
          role = $2,
          comp_level = $3,
          active = $4,
          is_admin = $5,
          is_leader = $6,
          onboarding_completed = $7,
          onboarding_completed_at = CASE WHEN $7 AND onboarding_completed_at IS NULL THEN NOW() ELSE onboarding_completed_at END,
          writing_numbers = $8::jsonb
      WHERE id = $9
      RETURNING *
      `,
      [
        lifecycleStage,
        role,
        compLevel,
        active,
        isAdmin,
        isLeader,
        onboardingCompleted,
        JSON.stringify(writingNumbers || {}),
        targetId,
      ]
    );
    if (
      lifecycleStage !== row.lifecycle_stage ||
      role !== row.role ||
      active !== row.active ||
      isAdmin !== row.is_admin ||
      isLeader !== row.is_leader
    ) {
      emitNotificationSafely(pool, {
        userId: targetId,
        category: 'agency',
        eventType: 'agency.member_updated',
        title: 'Your account status was updated',
        body: `Stage: ${lifecycleStage} · Role: ${role}${!active ? ' · Paused' : ''}`,
        deepLinkTab: 'home',
        deepLinkEntityType: 'member',
        deepLinkEntityId: targetId,
        severity: active ? 'info' : 'warning',
      });
    }
    return res.json({ user: rowToUser(updated.rows[0]) });
  } catch (err) {
    console.error('[admin patch user]', err);
    return res.status(500).json({ error: 'Could not update user.' });
  }
});

app.use('/api/coach', requireDb, requireAuth, liveCoachGate(pool));
mountCoach(app, pool, requireDb, requireAuth);
mountSocialStudio(app, pool, requireDb, requireAuth, { audit: (entry) => recordSocialAudit(pool, entry) });
mountSocialMeta(app, pool, requireDb, requireAuth);
registerAgencySettingsRoutes(app, { pool, requireDb, requireAuth, requireLeader });

mountOnboardingEmails(app, pool, requireDb, requireAuth);

// Serve built Vite frontend
const indexHtmlPath = path.join(distDir, 'index.html');
app.use(
  express.static(distDir, {
    dotfiles: 'allow',
    setHeaders(res, filePath) {
      if (filePath.endsWith(`${path.sep}sw.js`)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Service-Worker-Allowed', '/');
      } else if (filePath.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      }
    },
  })
);
mountPublicSlugs(app, { pool, requireDb, requireAuth });
app.get('/{*splat}', (_req, res) => {
  if (fs.existsSync(indexHtmlPath)) {
    return res.type('html').send(fs.readFileSync(indexHtmlPath, 'utf8'));
  }
  return res.status(404).send('Frontend build not found. Run npm run build.');
});

async function start() {
  try {
    await initSchema(pool);
    await initKanbanColumnsSchema(pool);
    await initPublicSlugs(pool);
    await initAiPermissions(pool);
    await initAiSecuritySchema(pool);
    await initAiChatSchema(pool);
    await initComposioSchema(pool);
    await initAiOutreachSchema(pool);
    await initDncSuppressionSchema(pool);
    await initBillingSchema(pool);
    await initAffiliateSchema(pool);
    await initGhlSchema(pool);
    await initCalendarSyncSchema(pool);
    await initMailSchema(pool);
    startGmailNotificationSync(pool);
    await initCampaignsSchema(pool);
    await initCampaignPresetsSchema(pool);
    await initNotificationSchema(pool);
    await initPushSchema(pool);
    await initEmailAlertSchema(pool);
    await initOnboardingEmailSchema(pool);
    await initChatSchema(pool);
    await initCoachSchema(pool);
    await initSocialStudioSchema(pool);
    await initSocialMetaSchema(pool);
    startAiOutreachScheduler(pool);
    startCampaignsScheduler(pool);
    startNotificationDigestScheduler(pool);
    startOnboardingEmailScheduler(pool);
    if (pool) {
      await initDripDelivery(pool);
      await initDripProviders(pool);
      startDripDelivery(pool, input => sendDripProvider(pool, input));
      const deliveryPoll = setInterval(() => { reconcileDripProviders(pool).catch(err => console.error("[drip/reconcile]", err.message)); }, 60000);
      deliveryPoll.unref();
    }
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`[iAgent] Server listening on http://0.0.0.0:${PORT} (db: ${pool ? 'connected' : 'disabled'})`);
    });
    attachRealtimeBridge(server, pool);
  } catch (err) {
    console.error('[iAgent] Startup failed:', err);
    process.exit(1);
  }
}

start();
