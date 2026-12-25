import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateExtraCallCredits, isWithinCallingHours } from '../aiOutreach.mjs';

test('calculateExtraCallCredits reconciles actual call minutes above initial 5-credit reserve', () => {
  assert.equal(calculateExtraCallCredits(0), 0);
  assert.equal(calculateExtraCallCredits(45), 0);
  assert.equal(calculateExtraCallCredits(60), 0);
  assert.equal(calculateExtraCallCredits(61), 5);
  assert.equal(calculateExtraCallCredits(180), 10);
  assert.equal(calculateExtraCallCredits(302), 25);
});

test('isWithinCallingHours respects timezone and start/end window', () => {
  const settings = {
    timezone: 'America/New_York',
    callingHoursStart: '09:00',
    callingHoursEnd: '19:00',
  };
  // 2026-12-24 15:00 UTC = 10:00 AM ET (inside window)
  assert.equal(isWithinCallingHours(settings, new Date('2026-12-24T15:00:00Z')), true);
  // 2026-12-24 03:00 UTC = 10:00 PM ET (outside window)
  assert.equal(isWithinCallingHours(settings, new Date('2026-12-24T03:00:00Z')), false);
});
