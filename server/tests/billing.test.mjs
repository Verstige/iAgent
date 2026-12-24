import assert from 'node:assert/strict';
import test from 'node:test';
import { BILLING_PLANS, CREDIT_COSTS, CREDIT_PACKS, formatBilling, getPlanById } from '../billing.mjs';

test('billing catalog exposes 4 affordable tiers and 3 top-up packs', () => {
  assert.equal(BILLING_PLANS.length, 4);
  assert.deepEqual(
    BILLING_PLANS.map((p) => p.priceMonthly),
    [49, 99, 179, 299]
  );
  assert.equal(CREDIT_PACKS.length, 3);
  assert.deepEqual(
    CREDIT_PACKS.map((p) => p.credits),
    [250, 1000, 3000]
  );
  assert.equal(CREDIT_COSTS.ai_call_per_min, 5);
  assert.equal(CREDIT_COSTS.ai_call_summary, 1);
  assert.equal(CREDIT_COSTS.ai_sms_send, 1);
});

test('getPlanById falls back to starter for unknown plan ids', () => {
  assert.equal(getPlanById('pro').name, 'Pro');
  assert.equal(getPlanById('nonexistent').id, 'starter');
});

test('formatBilling enforces hard limit for agents and unlimited for owner email', () => {
  const exhaustedRow = {
    plan_id: 'starter',
    status: 'active',
    monthly_credits: 300,
    credits_used: 300,
    addon_credits: 0,
    cycle_started_at: '2026-12-01T00:00:00.000Z',
    cycle_ends_at: '2026-12-31T00:00:00.000Z',
  };
  const agentBilling = formatBilling(exhaustedRow, { role: 'agent', email: 'agent@example.com' });
  assert.equal(agentBilling.unlimited, false);
  assert.equal(agentBilling.totalRemaining, 0);
  assert.equal(agentBilling.limitReached, true);

  const ownerBilling = formatBilling(exhaustedRow, { role: 'leader', email: 'julylan.johnson@gmail.com' });
  assert.equal(ownerBilling.unlimited, true);
  assert.equal(ownerBilling.limitReached, false);
});
