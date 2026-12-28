import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeTierOverride,
  formatAdminCustomerRow,
  formatBilling,
  formatTierOverrideAuditRow,
  getPlanById,
} from '../billing.mjs';

const row = {
  plan_id: 'starter',
  status: 'inactive',
  monthly_credits: 0,
  credits_used: 10,
  addon_credits: 0,
};

test('override grants access and credits without changing paid billing', () => {
  const b = formatBilling({ ...row, tier_override: 'agency' }, {});
  assert.equal(b.hasProAccess, true);
  assert.equal(b.isPaid, false);
  assert.equal(b.paidPlanId, 'starter');
  assert.equal(b.planId, 'agency');
  assert.equal(b.monthlyRemaining, getPlanById('agency').monthlyCredits - 10);
  assert.equal(b.limitReached, false);
});

test('clear and expiry restore paid access and invalid tiers fail closed', () => {
  for (const extra of [
    { tier_override: null },
    { tier_override: 'agency', tier_override_expires_at: '2000-01-01' },
    { tier_override: 'invalid' },
  ]) {
    assert.equal(activeTierOverride({ ...row, ...extra }), null);
    assert.equal(formatBilling({ ...row, ...extra }, {}).hasProAccess, false);
  }
});

test('formatAdminCustomerRow preserves paid billing while exposing active and expired overrides', () => {
  const now = Date.parse('2026-12-28T00:00:00.000Z');

  // Unpaid user with active Agency override
  const overriddenFree = formatAdminCustomerRow(
    {
      id: 'u1',
      name: 'Free Agent',
      email: 'free@example.com',
      role: 'agent',
      agency_name: 'Verstige',
      plan_id: 'starter',
      status: 'inactive',
      monthly_credits: 0,
      credits_used: 50,
      addon_credits: 25,
      tier_override: 'agency',
      tier_override_reason: 'VIP comp',
      tier_override_expires_at: '2027-01-15T00:00:00.000Z',
    },
    now
  );
  assert.equal(overriddenFree.isPaid, false);
  assert.equal(overriddenFree.monthlyPrice, 0);
  assert.equal(overriddenFree.paidPlanName, 'Free');
  assert.equal(overriddenFree.tierOverride, 'agency');
  assert.equal(overriddenFree.effectivePlanId, 'agency');
  assert.equal(overriddenFree.effectivePlanName, 'Agency');
  assert.equal(overriddenFree.monthlyCredits, 4500);
  assert.equal(overriddenFree.remaining, 4475);
  assert.equal(overriddenFree.tierOverrideExpired, false);

  // Paid Starter user with active Pro override
  const overriddenPaid = formatAdminCustomerRow(
    {
      id: 'u2',
      name: 'Starter Agent',
      email: 'starter@example.com',
      role: 'agent',
      agency_name: 'Verstige',
      plan_id: 'starter',
      status: 'active',
      stripe_subscription_id: 'sub_123',
      monthly_credits: 300,
      credits_used: 100,
      addon_credits: 0,
      tier_override: 'pro',
      tier_override_reason: 'Beta tester',
      tier_override_expires_at: null,
    },
    now
  );
  assert.equal(overriddenPaid.isPaid, true);
  assert.equal(overriddenPaid.paidPlanId, 'starter');
  assert.equal(overriddenPaid.paidPlanName, 'Starter');
  assert.equal(overriddenPaid.monthlyPrice, 49.99);
  assert.equal(overriddenPaid.tierOverride, 'pro');
  assert.equal(overriddenPaid.effectivePlanName, 'Pro');
  assert.equal(overriddenPaid.monthlyCredits, 2000);
  assert.equal(overriddenPaid.remaining, 1900);

  // Expired override reverts to base credits and flags tierOverrideExpired
  const expired = formatAdminCustomerRow(
    {
      id: 'u3',
      name: 'Expired Agent',
      email: 'expired@example.com',
      role: 'agent',
      agency_name: 'Verstige',
      plan_id: 'starter',
      status: 'active',
      stripe_subscription_id: 'sub_456',
      monthly_credits: 300,
      credits_used: 20,
      addon_credits: 0,
      tier_override: 'growth',
      tier_override_reason: 'Promo',
      tier_override_expires_at: '2026-12-01T00:00:00.000Z',
    },
    now
  );
  assert.equal(expired.tierOverride, null);
  assert.equal(expired.tierOverrideRaw, 'growth');
  assert.equal(expired.tierOverrideExpired, true);
  assert.equal(expired.effectivePlanId, 'starter');
  assert.equal(expired.monthlyCredits, 300);
  assert.equal(expired.remaining, 280);

  // User with no billing row
  const noBilling = formatAdminCustomerRow(
    {
      id: 'u4',
      name: 'New User',
      email: 'new@example.com',
      role: 'agent',
      agency_name: 'Verstige',
      plan_id: null,
      status: null,
    },
    now
  );
  assert.equal(noBilling.paidPlanName, 'Free');
  assert.equal(noBilling.tierOverride, null);
  assert.equal(noBilling.remaining, 0);

  // Owner user
  const owner = formatAdminCustomerRow(
    {
      id: 'owner1',
      name: 'Julylan',
      email: 'julylan.johnson@gmail.com',
      role: 'owner',
      agency_name: 'Verstige',
      plan_id: 'agency',
      status: 'active',
    },
    now
  );
  assert.equal(owner.status, 'owner');
  assert.equal(owner.paidPlanName, 'Owner');
  assert.equal(owner.remaining, 999999);
});

test('formatTierOverrideAuditRow normalizes legacy and new audit snapshots', () => {
  const entry = formatTierOverrideAuditRow({
    id: 'tier_1',
    user_id: 'u1',
    actor_id: 'admin1',
    actor_name: 'Julylan Johnson',
    actor_email: 'julylan.johnson@gmail.com',
    created_at: '2026-12-28T01:00:00.000Z',
    before_value: {
      tier_override: 'growth',
      tier_override_reason: 'Old reason',
      tier_override_expires_at: '2027-01-01T00:00:00.000Z',
    },
    after_value: {
      tier: 'agency',
      reason: 'VIP upgrade',
      expiresAt: null,
    },
  });
  assert.equal(entry.actorName, 'Julylan Johnson');
  assert.deepEqual(entry.before, {
    tier: 'growth',
    reason: 'Old reason',
    expiresAt: '2027-01-01T00:00:00.000Z',
  });
  assert.deepEqual(entry.after, {
    tier: 'agency',
    reason: 'VIP upgrade',
    expiresAt: null,
  });
});
