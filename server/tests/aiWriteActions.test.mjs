import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposeAiAction, confirmAiAction, writeAccess, AI_WRITE_TOOLS } from '../aiWriteActions.mjs';

const user={id:'own'};
const access={hasAccess:async()=>true};
function mock({permission=true,target={name:'Customer',phone:'+15555550100',email:'customer@example.test'},action=null}={}) {
  const calls=[]; let stored=action;
  const db={async query(sql,p=[]) {
    calls.push({sql,p});
    if(sql.includes('SELECT permissions'))return {rows:[{permissions:{tasks:permission,crm:permission,calendar:permission,messages:permission,email:permission}}]};
    if(sql.includes('SELECT data FROM clients'))return {rows:target?[{data:target}]:[]};
    if(sql.includes('INSERT INTO ai_write_actions')) { stored={id:p[0],owner_id:p[1],kind:p[2],payload:JSON.parse(p[3]),snapshot:JSON.parse(p[4]),status:'pending',expires_at:new Date(Date.now()+600000).toISOString()};return {rows:[stored]}; }
    if(sql.includes('SELECT * FROM ai_write_actions'))return {rows:stored && p[1]===stored.owner_id?[stored]:[]};
    if(sql.includes('UPDATE ai_write_actions SET status=$3')) {stored.status=p[2];return {rows:[]};}
    return {rows:[]};
  },release(){}};
  return {query:db.query,connect:async()=>db,calls,get action(){return stored;}};
}
test('Growth gate and default-off consent deny before target reads',async()=>{
  const pool=mock({permission:false});
  await assert.rejects(proposeAiAction(pool,user,'create_task',{title:'Call',dueDate:'2026-12-29'},access),/Enable tasks/);
  await assert.rejects(writeAccess(pool,user,'tasks',async()=>false),/Growth/);
  assert.equal(pool.calls.some(c=>c.sql.includes('INSERT INTO tasks')),false);
});
test('proposals reject owner injection and unknown fields; no mutation occurs before confirmation',async()=>{
  const pool=mock();
  await assert.rejects(proposeAiAction(pool,user,'edit_client',{clientId:'x',ownerId:'other',name:'New'},access),/Unsupported/);
  const a=await proposeAiAction(pool,user,'create_task',{title:'Call',dueDate:'2026-12-29'},access);
  assert.equal(a.status,'pending');
  assert.equal(pool.calls.some(c=>c.sql.includes('INSERT INTO tasks')),false);
  assert.ok(pool.calls.some(c=>c.sql.includes('ai_permission_audit')));
});
test('targets are strictly scoped to own account and absent targets fail',async()=>{
  const pool=mock({target:null});
  await assert.rejects(proposeAiAction(pool,user,'edit_client',{clientId:'other',name:'No'},access),/not found/);
  const query=pool.calls.find(c=>c.sql.includes('FROM clients'));
  assert.match(query.sql,/owner_id=\$2/);assert.deepEqual(query.p,['other','own']);
});
test('confirmation commits task and audit atomically; replay is rejected',async()=>{
  const pool=mock();
  const a=await proposeAiAction(pool,user,'create_task',{title:'Call',dueDate:'2026-12-29'},access);
  const result=await confirmAiAction(pool,user,a.id,access);
  assert.equal(result.status,'completed');
  assert.equal(pool.calls.filter(c=>c.sql.includes('INSERT INTO tasks')).length,1);
  assert.ok(pool.calls.some(c=>c.sql==='COMMIT'));
  await assert.rejects(confirmAiAction(pool,user,a.id,access),/already processed/);
  assert.equal(pool.calls.filter(c=>c.sql.includes('INSERT INTO tasks')).length,1);
});
test('cross-account confirmation, expiry, revoked consent and stale target reject',async()=>{
  const pool=mock(); const a=await proposeAiAction(pool,user,'edit_client',{clientId:'c',notes:'New'},access);
  await assert.rejects(confirmAiAction(pool,{id:'other'},a.id,access),/not found/);
  pool.action.expires_at='2000-01-01';
  await assert.rejects(confirmAiAction(pool,user,a.id,access),/expired/);
  pool.action.expires_at=new Date(Date.now()+60000).toISOString();pool.action.snapshot={name:'Changed'};
  await assert.rejects(confirmAiAction(pool,user,a.id,access),/Record changed/);
  const revoked=mock({permission:false,action:pool.action});
  await assert.rejects(confirmAiAction(revoked,user,a.id,access),/Enable crm/);
  assert.equal(pool.calls.some(c=>c.sql.startsWith('UPDATE clients')),false);
});
test('send is claimed before provider contact, recipient comes from owned client, ambiguous send cannot replay',async()=>{
  const pool=mock(); const a=await proposeAiAction(pool,user,'text_customer',{clientId:'c',body:'Hello'},access);
  let count=0;
  const send=async(_,{client})=>{count++;assert.equal(client.phone,'+15555550100');assert.equal(pool.action.status,'sending');assert.ok(pool.calls.some(c=>c.sql==='COMMIT'));throw new Error('timeout');};
  await assert.rejects(confirmAiAction(pool,user,a.id,{...access,send}),/uncertain/);
  await assert.rejects(confirmAiAction(pool,user,a.id,{...access,send}),/already processed/);
  assert.equal(count,1);
});
test('only proposal tools are exposed to model; model has no confirm or send executor',()=>{
  assert.equal(AI_WRITE_TOOLS.length,5);
  assert.ok(AI_WRITE_TOOLS.every(t=>t.function.name.startsWith('propose_my_')));
});
