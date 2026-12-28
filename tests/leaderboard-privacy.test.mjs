import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('leaderboard response excludes compensation even when database rows contain it', async () => {
  const source = readFileSync(new URL('../server/index.mjs', import.meta.url), 'utf8');
  const route = source.slice(source.indexOf("app.get('/api/leaderboard'"), source.indexOf('// Post formatted Daily'));
  let handler;
  let result;
  const rows = [20, 40].map((premium, i) => ({
    id: String(i), name: `Agent ${i}`, agency_name: 'Agency', role: 'agent',
    comp_level: 95, compLevel: 95, commissionLevel: 95,
    client_data: { policy: { status: 'issued', monthlyPremium: premium } },
  }));
  vm.runInNewContext(route, {
    app: { get: (_path, _db, _auth, fn) => { handler = fn; } },
    requireDb() {}, requireAuth() {},
    pool: {
      query: async (sql) => {
        assert.doesNotMatch(sql, /comp_level|SELECT\s+\*/i);
        assert.doesNotMatch(sql, /\bFROM workspaces\b|\bJOIN workspaces\b/i, 'must query clients table, not removed workspaces table');
        assert.match(sql, /LEFT JOIN clients\b/i);
        return { rows };
      },
    },
    console,
  });
  await handler({}, { json: (value) => { result = JSON.parse(JSON.stringify(value)); } });
  assert.deepEqual(Object.keys(result.producers[0]).sort(), ['id', 'name', 'agencyName', 'role', 'policies', 'monthly', 'ap'].sort());
  assert.doesNotMatch(JSON.stringify(result), /comp_level|compLevel|commissionLevel/);
  assert.deepEqual(result.producers.map(p => p.ap), [480, 240]);
  assert.equal(result.agencies[0].ap, 720);
  assert.equal(result.agencies[0].policies, 2);
});
