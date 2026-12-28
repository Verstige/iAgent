import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scopedPool, sourceForQuery, SOURCES } from '../aiPermissions.mjs';
test('every source defaults denied and denied queries never read source tables',async()=>{
 const calls=[];
 const pool={async query(sql){calls.push(sql);return {rows:[]};}};
 const scoped=scopedPool(pool,'u');
 for(const sql of ['SELECT * FROM clients','SELECT * FROM tasks','SELECT * FROM mail_thread_state','SELECT * FROM calendar_connections','SELECT * FROM campaign_automations','SELECT * FROM ai_outreach_messages','SELECT * FROM ai_outreach_calls']) assert.deepEqual(await scoped.query(sql),{rows:[],rowCount:0});
 assert.ok(calls.every(s=>s.includes('FROM ai_permissions')));
 assert.equal(SOURCES.length,8);
});
test('revocation is checked on each read',async()=>{
 let allowed=true;let reads=0;
 const pool={async query(sql){if(sql.includes('FROM ai_permissions'))return {rows:[{permissions:{crm:allowed?'read':'off'}}]};if(sql.startsWith('SELECT')) reads++;return {rows:[],rowCount:0};}};
 const scoped=scopedPool(pool,'u');await scoped.query('SELECT * FROM clients');allowed=false;await scoped.query('SELECT * FROM clients');assert.equal(reads,1);
 assert.equal(sourceForQuery('SELECT * FROM unknown'),null);
});
