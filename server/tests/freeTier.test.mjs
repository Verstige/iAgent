import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  BILLING_PLANS,
  FREE_PLAN,
  formatBilling,
  getPlanById,
  publicPlans,
  userHasPaidSubscription,
  userHasProAccess,
  userHasStarterAccess,
} from '../billing.mjs';
import {
  FREE_CRM_CONTACT_LIMIT,
  freeCrmCapacityReached,
  freeCrmLimitResponse,
} from '../freeTier.mjs';
import { mountCalendar } from '../calendar.mjs';
import { mountMail } from '../mail.mjs';
import { mountAiChat } from '../aiChat.mjs';
import { mountCampaigns } from '../campaigns.mjs';
import { mountCampaignPresets } from '../campaignPresets.mjs';
import { mountGhlFeatures } from '../ghlFeatures.mjs';
import { mountDripDeliveryRoutes } from '../dripRoutes.mjs';
import { mountDripProviderRoutes } from '../dripProviders.mjs';
import { registerAgencySettingsRoutes } from '../agencySettings.mjs';
import { mountProfileRoutes } from '../profileRoutes.mjs';
import { mountDownline } from '../downline.mjs';
import { liveCoachGate } from '../coachAccess.mjs';
import { mountAiOutreach } from '../aiOutreach.mjs';

function makeBillingPool(rowsByUserId = {}) {
  return {
    async query(sql, params = []) {
      const q = String(sql).replace(/\s+/g, ' ').trim();
      if (q.includes('FROM user_billing WHERE user_id = $1')) {
        const r = rowsByUserId[params[0]];
        return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
      }
      if (q.includes('SELECT COUNT(*)::int AS total FROM clients WHERE owner_id = $1')) {
        return { rows: [{ total: rowsByUserId.__clientCount ?? 0 }], rowCount: 1 };
      }
      if (q.includes('SELECT id, name, agency_name FROM users WHERE active = TRUE')) {
        return { rows: [{ id: 'free_u', name: 'Free Agent', agency_name: 'Free Agency' }], rowCount: 1 };
      }
      if (q.startsWith('UPDATE users SET name = $1')) {
        return {
          rows: [{ id: 'free_u', email: 'free@example.test', name: params[0], agency_name: 'Free Agency', role: 'owner', is_leader: true, active: true }],
          rowCount: 1,
        };
      }
      if (q.includes('WITH RECURSIVE chain AS')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

async function req(app, method, path, body) {
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function buildApp(pool, user) {
  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, _res, next) => {
    req.user = user;
    next();
  };
  const requireLeader = (req, res, next) => (req.user?.isLeader ? next() : res.status(403).json({ error: 'Leader required' }));
  mountCalendar(app, pool, requireDb, requireAuth);
  mountMail(app, pool, requireDb, requireAuth);
  mountAiChat(app, pool, requireDb, requireAuth);
  mountCampaigns(app, pool, requireDb, requireAuth);
  mountCampaignPresets(app, pool, requireDb, requireAuth);
  mountGhlFeatures(app, pool, requireDb, requireAuth);
  mountDripDeliveryRoutes(app, pool, requireDb, requireAuth);
  mountDripProviderRoutes(app, pool, requireDb, requireAuth);
  registerAgencySettingsRoutes(app, { pool, requireDb, requireAuth, requireLeader });
  mountProfileRoutes(app, pool, requireDb, requireAuth);
  mountDownline(app, pool, requireDb, requireAuth);
  mountAiOutreach(app, pool, requireDb, requireAuth);
  app.use('/api/coach', requireDb, requireAuth, liveCoachGate(pool), (_req, res) => res.json({ ok: true }));
  return app;
}

test('publicPlans includes Free alongside preserved paid tiers with accurate limits', () => {
  const plans = publicPlans();
  assert.deepEqual(
    plans.map((p) => [p.id, p.priceMonthly]),
    [
      ['free', 0],
      ['starter', 49.99],
      ['growth', 99],
      ['pro', 179],
      ['agency', 299.99],
    ]
  );
  assert.equal(getPlanById('free').id, FREE_PLAN.id);
  assert.equal(plans[0].limits.crmContacts, FREE_CRM_CONTACT_LIMIT);
  assert.equal(plans[0].limits.kanbanContacts, FREE_CRM_CONTACT_LIMIT);
  assert.equal(BILLING_PLANS.length, 4);
});

test('formatBilling reports free tier cleanly while preserving override paid-credit blocking matrix', async () => {
  const user = { id: 'free_u', email: 'free@example.test', isLeader: true, agencyName: 'Free Agency' };
  const freeRow = {
    plan_id: 'free',
    status: 'inactive',
    monthly_credits: 0,
    credits_used: 0,
    addon_credits: 0,
    stripe_subscription_id: '',
    whop_membership_id: '',
    cycle_started_at: '2026-12-01T00:00:00.000Z',
    cycle_ends_at: '2026-12-31T00:00:00.000Z',
  };
  const bFree = formatBilling(freeRow, user);
  assert.equal(bFree.planId, 'free');
  assert.equal(bFree.isFree, true);
  assert.equal(bFree.hasStarterAccess, false);
  assert.equal(bFree.hasBasicCopilotAccess, false);
  assert.equal(bFree.hasOutreachAccess, false);
  assert.equal(bFree.hasPaidSubscription, false);
  assert.equal(bFree.limits.crmContacts, 150);

  const overrideGrowth = { ...freeRow, tier_override: 'growth', tier_override_expires_at: '2099-01-01T00:00:00.000Z' };
  const bOverride = formatBilling(overrideGrowth, user);
  assert.equal(bOverride.planId, 'growth');
  assert.equal(bOverride.isFree, false);
  assert.equal(bOverride.hasStarterAccess, true);
  assert.equal(bOverride.hasOutreachAccess, true);
  assert.equal(bOverride.hasPaidSubscription, false);
  assert.equal(bOverride.hasCampaignSendAccess, false);
  assert.equal(bOverride.hasHdVoiceAccess, false);

  const pool = makeBillingPool({ free_u: freeRow, ov_u: overrideGrowth });
  assert.equal(await userHasStarterAccess(pool, user), false);
  assert.equal(await userHasProAccess(pool, user), false);
  assert.equal(await userHasPaidSubscription(pool, user), false);
  assert.equal(await userHasStarterAccess(pool, { id: 'ov_u' }), true);
  assert.equal(await userHasProAccess(pool, { id: 'ov_u' }), true);
  assert.equal(await userHasPaidSubscription(pool, { id: 'ov_u' }), false);
});

test('free CRM contact limit enforces cap at 150 with upgrade response', async () => {
  assert.equal(await freeCrmCapacityReached(makeBillingPool({ __clientCount: 149 }), 'free_u'), false);
  assert.equal(await freeCrmCapacityReached(makeBillingPool({ __clientCount: 150 }), 'free_u'), true);
  const resp = freeCrmLimitResponse();
  assert.equal(resp.code, 'free_crm_limit_reached');
  assert.equal(resp.requiredPlan, 'starter');
  assert.equal(resp.limit, 150);
});

test('free users are blocked server-side from all locked paid features', async () => {
  const freeUser = { id: 'free_u', email: 'free@example.test', name: 'Free Agent', isLeader: true, agencyName: 'Free Agency', role: 'owner' };
  const pool = makeBillingPool({ free_u: { plan_id: 'free', status: 'inactive' } });
  const app = buildApp(pool, freeUser);

  const lockedEndpoints = [
    ['GET', '/api/calendar/status'],
    ['POST', '/api/calendar/events', { clientName: 'Test', date: '2026-12-30', time: '10:00' }],
    ['GET', '/api/bookings'],
    ['POST', '/api/public/book/free_u', { name: 'Lead', phone: '5551234567', date: '2026-12-30' }],
    ['GET', '/api/mail/status'],
    ['POST', '/api/mail/send', { to: ['a@b.com'], subject: 'Hi', body: 'Hello' }],
    ['GET', '/api/inbox/threads'],
    ['GET', '/api/ai-chat/connection'],
    ['GET', '/api/ai-chat/threads'],
    ['POST', '/api/ai-chat/threads', { title: 'Hi' }],
    ['GET', '/api/ai-chat/data/sources'],
    ['POST', '/api/ai-chat/messages', { message: 'Summarize my tasks' }],
    ['GET', '/api/ai-chat/write-permissions'],
    ['PUT', '/api/ai-chat/write-permissions', { permissions: { tasks: true } }],
    ['GET', '/api/ai-chat/actions'],
    ['POST', '/api/ai-chat/actions', { kind: 'create_task', payload: { title: 'Call', dueDate: '2026-12-30' } }],
    ['GET', '/api/coach/status'],
    ['GET', '/api/ai-outreach/status'],
    ['GET', '/api/campaigns/overview'],
    ['GET', '/api/campaigns/drips'],
    ['GET', '/api/campaigns/automations'],
    ['GET', '/api/campaigns/presets'],
    ['POST', '/api/campaigns/presets', { name: 'X' }],
    ['GET', '/api/campaigns/deliveries'],
    ['GET', '/api/campaigns/delivery-health'],
    ['GET', '/api/campaigns/readiness'],
    ['GET', '/api/workflows/campaigns'],
    ['POST', '/api/workflows/campaigns', { name: 'Flow' }],
    ['POST', '/api/intake/webhook/free_u', { name: 'Webhook Lead' }],
    ['PUT', '/api/agency-settings', { brandName: 'New Brand' }],
    ['PATCH', '/api/agency/branding', { agencyName: 'New Brand' }],
    ['PATCH', '/api/me', { agencyName: 'Renamed Brand' }],
    ['GET', '/api/downline/other_u/snapshot'],
    ['GET', '/api/downline/other_u/clients'],
  ];

  for (const [method, path, body] of lockedEndpoints) {
    const res = await req(app, method, path, body);
    assert.equal(res.status, 403, `Expected 403 for ${method} ${path}, got ${res.status} (${JSON.stringify(res.data)})`);
  }

  // Self-service profile update without changing agency branding still works on Free.
  const freeProfile = await req(app, 'PATCH', '/api/me', { name: 'Free Agent Updated', phone: '5551112222' });
  assert.equal(freeProfile.status, 200);
  assert.equal(freeProfile.data.user.name, 'Free Agent Updated');
});
