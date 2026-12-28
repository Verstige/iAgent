import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignWriteGate } from '../campaignAccess.mjs';

test('campaign mutations reject users without outreach access with an upgrade response', async () => {
  let status, body, called = false;
  await campaignWriteGate({}, async () => false)({ user: { id: 'starter' } }, {
    status(value) { status = value; return this; }, json(value) { body = value; },
  }, () => { called = true; });
  assert.equal(status, 403);
  assert.equal(body.requiredPlan, 'growth');
  assert.equal(called, false);
});
test('campaign mutations accept outreach access', async () => {
  let called = false;
  await campaignWriteGate({}, async () => true)({ user: { id: 'growth' } }, {}, () => { called = true; });
  assert.equal(called, true);
});
test('access failures propagate without allowing mutation', async () => {
  const failure = new Error('unavailable');
  let forwarded;
  await campaignWriteGate({}, async () => { throw failure; })({ user: {} }, {}, error => { forwarded = error; });
  assert.equal(forwarded, failure);
});
