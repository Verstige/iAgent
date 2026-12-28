import test from 'node:test';
import assert from 'node:assert/strict';
import { activeTierOverride, formatBilling, getPlanById } from '../billing.mjs';
const row = { plan_id: 'starter', status: 'inactive', monthly_credits: 0, credits_used: 10, addon_credits: 0 };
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
 for (const extra of [{ tier_override: null }, { tier_override: 'agency', tier_override_expires_at: '2000-01-01' }, { tier_override: 'invalid' }]) {
  assert.equal(activeTierOverride({ ...row, ...extra }), null);
  assert.equal(formatBilling({ ...row, ...extra }, {}).hasProAccess, false);
 }
});
