import test from 'node:test';
import assert from 'node:assert/strict';
import { hasLiveCoachAccess, liveCoachGate } from '../coachAccess.mjs';

test('only active Growth and above can use Live Coach', () => {
  for (const plan_id of ['starter', 'growth', 'pro', 'agency', 'unknown']) {
    for (const status of ['active', 'inactive', 'past_due']) {
      assert.equal(
        hasLiveCoachAccess({}, { plan_id, status }),
        status === 'active' && ['growth', 'pro', 'agency'].includes(plan_id)
      );
    }
  }
  assert.equal(hasLiveCoachAccess({}, undefined), false);
  assert.equal(hasLiveCoachAccess({ role: 'owner' }, undefined), true);
  assert.equal(hasLiveCoachAccess({ email: 'julylan.johnson@gmail.com' }, undefined), true);
});

test('active tier_override grants CoachAI access while expired override denies', () => {
  assert.equal(
    hasLiveCoachAccess({}, { plan_id: 'starter', status: 'inactive', tier_override: 'growth', tier_override_expires_at: null }),
    true
  );
  assert.equal(
    hasLiveCoachAccess({}, { plan_id: 'starter', status: 'inactive', tier_override: 'agency', tier_override_expires_at: '2099-01-01T00:00:00.000Z' }),
    true
  );
  assert.equal(
    hasLiveCoachAccess({}, { plan_id: 'starter', status: 'inactive', tier_override: 'growth', tier_override_expires_at: '2000-01-01T00:00:00.000Z' }),
    false
  );
  assert.equal(
    hasLiveCoachAccess({}, { plan_id: 'starter', status: 'inactive', tier_override: 'starter', tier_override_expires_at: null }),
    false
  );
});

test('denied requests return upgrade before handler runs', async () => {
  let response;
  await liveCoachGate({
    query: async () => ({ rows: [{ plan_id: 'starter', status: 'active' }] }),
  })(
    { user: { id: 'u' } },
    {
      status(code) {
        assert.equal(code, 403);
        return this;
      },
      json(body) {
        response = body;
      },
    },
    () => assert.fail('must not run')
  );
  assert.equal(response.requiredPlan, 'growth');
  assert.match(response.error, /CoachAI/);
});
