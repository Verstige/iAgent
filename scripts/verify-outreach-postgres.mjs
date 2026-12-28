// Actual implementation against isolated tables in a disposable PostgreSQL schema.
// No calls, SMS, customer data or production tables are touched.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import { initBillingSchema, consumeCredits } from '../server/billing.mjs';
import { initAiOutreachSchema, claimNextQueueLead } from '../server/aiOutreach.mjs';
const connectionString = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
assert.ok(connectionString, 'TEST_DATABASE_URL or DATABASE_URL required (use an isolated test database or Railway private network)');
const admin = new pg.Pool({ connectionString, max: 2, connectionTimeoutMillis: 15000 });
const schema = `launch_qa_${crypto.randomBytes(6).toString('hex')}`;
let pool;
try {
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = new pg.Pool({ connectionString, max: 12, options: `-c search_path=${schema}`, connectionTimeoutMillis: 15000 });
  await initBillingSchema(pool);
  await initAiOutreachSchema(pool);
  for (const workers of [3, 5, 10]) {
    const user = { id: `qa_${workers}`, email: 'qa@example.invalid', role: 'agent' };
    await pool.query("INSERT INTO user_billing (user_id, plan_id, status, monthly_credits) VALUES ($1,'pro','active',5)", [user.id]);
    const spends = await Promise.all(Array.from({ length: workers }, (_, i) => consumeCredits(pool, user, { action: 'qa', amount: 5, idempotencyKey: `${user.id}_${i}` })));
    assert.equal(spends.filter(x => x.allowed).length, 1);
    await pool.query('UPDATE user_billing SET credits_used=0 WHERE user_id=$1', [user.id]);
    const repeats = await Promise.all(Array.from({ length: workers }, () => consumeCredits(pool, user, { action: 'qa', amount: 5, idempotencyKey: `${user.id}_same` })));
    assert.equal(repeats.filter(x => x.duplicate).length, workers - 1);
    const balance = (await pool.query('SELECT credits_used, addon_credits FROM user_billing WHERE user_id=$1', [user.id])).rows[0];
    assert.equal(balance.credits_used, 5);
    assert.equal(balance.addon_credits, 0);
    await pool.query("INSERT INTO ai_outreach_queue (id,owner_id,client_id,client_name,client_phone,status) VALUES ($1,$2,'qa','QA','+15555550100','pending')", [`q_${workers}`, user.id]);
    const claims = await Promise.all(Array.from({ length: workers }, () => claimNextQueueLead(pool, { ownerId: user.id, maxAttempts: 3 })));
    assert.equal(claims.filter(Boolean).length, 1);
    console.log(JSON.stringify({ workers, database: 'actual PostgreSQL', overspendWinners: 1, duplicateDeductions: 0, claimWinners: 1, providerCalls: 0, passed: true }));
  }
} finally {
  if (pool) await pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
}
