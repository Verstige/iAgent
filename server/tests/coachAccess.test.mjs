import test from 'node:test';
import assert from 'node:assert/strict';
import { hasLiveCoachAccess, liveCoachGate } from '../coachAccess.mjs';
test('only active Growth and above can use Live Coach', () => {
  for (const plan_id of ['starter', 'growth', 'pro', 'agency', 'unknown']) for (const status of ['active', 'inactive', 'past_due']) assert.equal(hasLiveCoachAccess({}, {plan_id, status}), status === 'active' && ['growth','pro','agency'].includes(plan_id));
  assert.equal(hasLiveCoachAccess({}, undefined), false);
  assert.equal(hasLiveCoachAccess({role:'owner'}, undefined), true);
});
test('denied requests return upgrade before handler runs', async () => {
  let response;
  await liveCoachGate({query: async () => ({rows: [{plan_id:'starter',status:'active'}]})})({user:{id:'u'}}, {status(code) {assert.equal(code,403);return this;},json(body){response=body;}}, () => assert.fail('must not run'));
  assert.equal(response.requiredPlan,'growth');
});
