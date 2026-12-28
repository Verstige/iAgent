import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { formatBilling, userHasPaidSubscription } from '../billing.mjs';
import { mountDripDeliveryRoutes } from '../dripRoutes.mjs';
import { mountDripProviderRoutes } from '../dripProviders.mjs';
import { mountAiOutreach } from '../aiOutreach.mjs';

function makeBillingPool(rowsByUser) {
  return {
    async query(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('FROM user_billing WHERE user_id = $1')) {
        const row = rowsByUser.get(params[0]);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (q.includes('FROM drip_campaigns WHERE id=$1')) {
        return { rows: [{ id: params[0], owner_id: params[1], steps: [], agency_key: 'a' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

async function call(app, method, path, body, headers = {}) {
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } finally {
    server.close();
  }
}

test('userHasPaidSubscription rejects override-only accounts and accepts active paid subscriptions', async () => {
  const pool = makeBillingPool(
    new Map([
      [
        'override_only',
        {
          plan_id: 'starter',
          status: 'inactive',
          tier_override: 'agency',
          tier_override_expires_at: null,
          stripe_subscription_id: null,
          whop_membership_id: null,
          monthly_credits: 0,
          credits_used: 0,
          addon_credits: 0,
        },
      ],
      [
        'paid_user',
        {
          plan_id: 'growth',
          status: 'active',
          tier_override: null,
          stripe_subscription_id: 'sub_123',
          whop_membership_id: null,
          monthly_credits: 900,
          credits_used: 0,
          addon_credits: 0,
        },
      ],
    ])
  );

  assert.equal(await userHasPaidSubscription(pool, { id: 'override_only', email: 'a@b.com' }), false);
  assert.equal(await userHasPaidSubscription(pool, { id: 'paid_user', email: 'b@b.com' }), true);
  assert.equal(await userHasPaidSubscription(pool, { id: 'owner', email: 'julylan.johnson@gmail.com' }), true);

  const fmt = formatBilling(
    {
      plan_id: 'starter',
      status: 'inactive',
      tier_override: 'agency',
      tier_override_expires_at: null,
      monthly_credits: 0,
      credits_used: 0,
      addon_credits: 0,
    },
    { id: 'override_only', email: 'a@b.com' }
  );
  assert.equal(fmt.hasProAccess, true);
  assert.equal(fmt.hasPaidSubscription, false);
  assert.equal(fmt.hasHdVoiceAccess, false);
  assert.equal(fmt.hasPhoneProvisioningAccess, false);
  assert.equal(fmt.hasCampaignSendAccess, false);
  assert.equal(fmt.monthlyRemaining, 0);
});

test('override-only user is blocked from campaign live send, enroll, and test-send', async () => {
  const pool = makeBillingPool(
    new Map([
      [
        'override_only',
        {
          plan_id: 'starter',
          status: 'inactive',
          tier_override: 'agency',
          tier_override_expires_at: null,
          stripe_subscription_id: null,
          whop_membership_id: null,
        },
      ],
    ])
  );
  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, _res, next) => {
    req.user = { id: 'override_only', email: 'override@example.com', role: 'owner', isAdmin: false };
    next();
  };
  mountDripDeliveryRoutes(app, pool, requireDb, requireAuth);
  mountDripProviderRoutes(app, pool, requireDb, requireAuth);

  const liveRes = await call(app, 'POST', '/api/campaigns/drips/d1/live', { enabled: true });
  assert.equal(liveRes.status, 403);
  assert.equal(liveRes.data.code, 'paid_subscription_required');

  const enrollRes = await call(app, 'POST', '/api/campaigns/drips/d1/enroll', { clientId: 'c1' });
  assert.equal(enrollRes.status, 403);
  assert.equal(enrollRes.data.code, 'paid_subscription_required');

  const testRes = await call(app, 'POST', '/api/campaigns/test-send', { channel: 'sms' });
  assert.equal(testRes.status, 403);
  assert.equal(testRes.data.code, 'paid_subscription_required');
});

test('override-only user is blocked from HD voice and phone provisioning endpoints', async () => {
  const pool = makeBillingPool(
    new Map([
      [
        'override_only',
        {
          plan_id: 'starter',
          status: 'inactive',
          tier_override: 'agency',
          tier_override_expires_at: null,
          stripe_subscription_id: null,
          whop_membership_id: null,
        },
      ],
    ])
  );
  const app = express();
  app.use(express.json());
  const requireDb = (_req, _res, next) => next();
  const requireAuth = (req, _res, next) => {
    req.user = { id: 'override_only', email: 'override@example.com', role: 'owner', isAdmin: false };
    next();
  };
  mountAiOutreach(app, pool, requireDb, requireAuth);

  const hdRes = await call(app, 'PUT', '/api/ai-outreach/settings', { voiceEngine: 'hd' });
  assert.equal(hdRes.status, 403);
  assert.equal(hdRes.data.code, 'hd_voice_paid_required');

  const searchRes = await call(app, 'GET', '/api/ai-outreach/phone-numbers/search?areaCode=305');
  assert.equal(searchRes.status, 403);

  const provRes = await call(app, 'POST', '/api/ai-outreach/phone-numbers/provision', { phoneNumber: '+13055550100' });
  assert.equal(provRes.status, 403);

  const reqRes = await call(app, 'POST', '/api/ai-outreach/phone-request', { preferredAreaCode: '305' });
  assert.equal(reqRes.status, 403);
  assert.equal(reqRes.data.code, 'paid_subscription_required');

  const adminListRes = await call(app, 'GET', '/api/ai-outreach/admin/phone-requests');
  assert.equal(adminListRes.status, 403);

  const adminAssignRes = await call(app, 'POST', '/api/ai-outreach/admin/assign-phone', { userId: 'x', phoneNumber: '+13055550100' });
  assert.equal(adminAssignRes.status, 403);
});
