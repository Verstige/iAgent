import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BILLING_PLANS } from '../billing.mjs';
import {
  COMPETITORS,
  COMPARISON_ROWS,
  IAGENT_TIERS,
  computeCompetitorCost,
  computeStackComparison,
} from '../../src/data/competitorComparison.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

test('comparison tiers match server billing catalog prices and credits exactly', () => {
  assert.equal(IAGENT_TIERS.length, BILLING_PLANS.length);
  for (const plan of BILLING_PLANS) {
    const tier = IAGENT_TIERS.find((t) => t.id === plan.id);
    assert.ok(tier, `missing tier ${plan.id} in competitorComparison.ts`);
    assert.equal(tier.priceMonthly, plan.priceMonthly, `${plan.id} price mismatch`);
    assert.equal(tier.credits, plan.monthlyCredits, `${plan.id} credits mismatch`);
  }
});

test('every competitor has a local logo file, official https source URL, and footnote', () => {
  assert.ok(COMPETITORS.length >= 12, 'expected broad competitor coverage');
  const required = ['calendly', 'pipedrive', 'gohighlevel', 'sparklife', 'hubspot', 'salesforce', 'close', 'agencyzoom', 'redtail', 'mailchimp', 'twilio', 'aircall'];
  for (const id of required) {
    assert.ok(COMPETITORS.some((c) => c.id === id), `missing required competitor ${id}`);
  }
  for (const app of COMPETITORS) {
    assert.ok(app.sourceUrl.startsWith('https://'), `${app.id} needs https sourceUrl`);
    assert.ok(app.verifiedDate.length > 0, `${app.id} needs verifiedDate`);
    assert.ok(app.footnote.length > 20, `${app.id} needs honest footnote`);
    const logoPath = path.join(rootDir, 'public', app.logo.replace(/^\//, ''));
    assert.ok(fs.existsSync(logoPath), `missing logo file ${logoPath}`);
    assert.ok(fs.statSync(logoPath).size > 200, `logo file too small ${logoPath}`);
  }
});

test('every comparison matrix row covers every competitor cleanly', () => {
  assert.ok(COMPARISON_ROWS.length >= 10);
  for (const row of COMPARISON_ROWS) {
    for (const app of COMPETITORS) {
      const cell = row.competitors[app.id];
      assert.ok(cell, `row ${row.id} missing competitor ${app.id}`);
      assert.ok(cell.label.length > 0, `row ${row.id} empty label for ${app.id}`);
    }
  }
});

test('cost math handles per-seat, flat, 3-seat minimum, 7-user flat block, annual, and honest negative savings', () => {
  const byId = Object.fromEntries(COMPETITORS.map((c) => [c.id, c]));

  // Aircall 3-seat minimum
  assert.equal(computeCompetitorCost(byId.aircall, 1, 'monthly'), 120);
  assert.equal(computeCompetitorCost(byId.aircall, 3, 'monthly'), 120);
  assert.equal(computeCompetitorCost(byId.aircall, 4, 'monthly'), 160);
  assert.equal(computeCompetitorCost(byId.aircall, 1, 'annual'), 90);

  // AgencyZoom flat up to 7 users
  assert.equal(computeCompetitorCost(byId.agencyzoom, 1, 'monthly'), 199);
  assert.equal(computeCompetitorCost(byId.agencyzoom, 7, 'monthly'), 199);
  assert.equal(computeCompetitorCost(byId.agencyzoom, 8, 'monthly'), 398);

  // Flat apps stay flat
  assert.equal(computeCompetitorCost(byId.gohighlevel, 1, 'monthly'), 97);
  assert.equal(computeCompetitorCost(byId.gohighlevel, 5, 'monthly'), 97);
  assert.equal(computeCompetitorCost(byId.mailchimp, 4, 'monthly'), 60);

  // Default 1-seat stack vs Growth ($99): Calendly 12 + Pipedrive 49 + Mailchimp 60 + Aircall 120 + Zapier 29.99 = 270.99
  const solo = computeStackComparison({
    appIds: ['calendly', 'pipedrive', 'mailchimp', 'aircall', 'zapier'],
    seats: 1,
    billing: 'monthly',
    tierId: 'growth',
  });
  assert.equal(solo.stackMonthly, 270.99);
  assert.equal(solo.iagentMonthly, 99);
  assert.equal(solo.monthlySavings, 171.99);
  assert.equal(solo.annualSavings, 2063.88);
  assert.equal(solo.percentSaved, 63);

  // Honest negative savings: Calendly alone ($12) vs Growth ($99)
  const neg = computeStackComparison({
    appIds: ['calendly'],
    seats: 1,
    billing: 'monthly',
    tierId: 'growth',
  });
  assert.equal(neg.monthlySavings, -87);
  assert.equal(neg.annualSavings, -1044);

  // Per-account iAgent scaling for 3 seats
  const team = computeStackComparison({
    appIds: ['sparklife'],
    seats: 3,
    billing: 'monthly',
    tierId: 'growth',
  });
  assert.equal(team.stackMonthly, 597);
  assert.equal(team.iagentMonthly, 297);
  assert.equal(team.monthlySavings, 300);
});
