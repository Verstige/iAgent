import test from 'node:test';
import assert from 'node:assert/strict';
import { withinWindow,optedOut,dispatchDrip } from '../dripDelivery.mjs';
test('recipient window accounts for DST and weekends',()=>{
 const schedule={enabled:true,timezone:'America/New_York',startHour:9,endHour:19,days:[1,2,3,4,5]};
 assert.equal(withinWindow(schedule,new Date('2026-03-09T12:59:00Z')),false);
 assert.equal(withinWindow(schedule,new Date('2026-03-09T13:00:00Z')),true);
 assert.equal(withinWindow(schedule,new Date('2026-03-08T15:00:00Z')),false);
});
test('opt out blocks provider invocation',async()=>{
 let calls=0;
 const result=await dispatchDrip(async()=>{calls++;},{id:'e:0',step:{channel:'sms'}},{tags:['STOP']});
 assert.equal(result.status,'cancelled');assert.equal(calls,0);
 assert.equal(optedOut({emailOptOut:true},'email'),true);
});
test('mocked SMS email and call preserve provider IDs and stable idempotency keys',async()=>{
 for(const channel of ['sms','email','call']) {
 const job={id:`enrollment:${channel}`,step:{channel}};
 const result=await dispatchDrip(async input=>{assert.equal(input.idempotencyKey,job.id);return {id:'provider-123',status:'sent'};},job,{});
 assert.deepEqual(result,{status:'sent',providerId:'provider-123'});
 }
});
test('simulation cannot count as acknowledged live delivery',async()=>{
 await assert.rejects(dispatchDrip(async()=>({simulated:true,status:'sent'}),{id:'e:1',step:{channel:'sms'}},{}),/acknowledge/);
});

test('worker materializes due steps, claims once, records acknowledgement and does not resend',async()=>{
 const {tickDripDelivery}=await import('../dripDelivery.mjs');
 let claimed=false,sends=0,recorded;
 const job={id:'e:0',enrollment_id:'e',step_index:0,owner_id:'u',client_id:'c',attempts:0,step:{channel:'sms'},schedule:{enabled:false},client:{timezone:'America/New_York',consentToContact:true}};
 const db={release(){},async query(sql,args){
  if(sql.includes('SELECT d.*')){if(claimed)return {rows:[]};claimed=true;return {rows:[job]};}
  if(sql.includes('SELECT e.status'))return {rows:[{status:'active',active:true,delivery_enabled:true}]};
  if(sql.includes('SELECT data FROM clients'))return {rows:[{data:job.client}]};
  if(sql.includes('provider_id=$3'))recorded=args;
  return {rows:[]};
 }};
 const pool={query:db.query,async connect(){return db;}};
 // Fixed window-independent email still observes recipient hours, choose a zone currently in daytime.
 job.client.timezone=['Pacific/Honolulu','America/New_York','Asia/Tokyo','Europe/London'].find(timezone=>withinWindow({enabled:true,timezone,startHour:9,endHour:19,days:[0,1,2,3,4,5,6]},new Date()));
 const provider=async()=>{sends++;return {id:'SM_mock',status:'sent'};};
 await tickDripDelivery(pool,provider);await tickDripDelivery(pool,provider);
 assert.equal(sends,1);assert.equal(recorded[1],'sent');assert.equal(recorded[2],'SM_mock');
});
for (const scenario of ['paused','cancelled','optout','retry','uncertain']) test(`worker ${scenario} lifecycle`,async()=>{
 const {tickDripDelivery}=await import('../dripDelivery.mjs');let selected=false,recorded,sends=0;
 const timezone=['Pacific/Honolulu','America/New_York','Asia/Tokyo','Europe/London'].find(timezone=>withinWindow({enabled:true,timezone,startHour:9,endHour:19,days:[0,1,2,3,4,5,6]},new Date()));
 const client={timezone,consentToContact:true,...(scenario==='optout'?{dnc:true}:{})};
 const db={release(){},async query(sql,args){
 if(sql.includes('SELECT d.*')){if(selected)return {rows:[]};selected=true;return {rows:[{id:'e:1',enrollment_id:'e',owner_id:'u',client_id:'c',attempts:1,step:{channel:'email'},schedule:{enabled:false},client}]};}
 if(sql.includes('SELECT e.status'))return {rows:[{status:['paused','cancelled'].includes(scenario)?scenario:'active',active:true,delivery_enabled:true}]};
 if(sql.includes('SELECT data FROM clients'))return {rows:[{data:client}]};
 if(sql.includes('provider_id=$3'))recorded=args;
 return {rows:[]};}};
 await tickDripDelivery({query:db.query,async connect(){return db;}},async()=>{sends++;throw Object.assign(new Error('Mock rejection'),scenario==='retry'?{safeToRetry:true}:{});});
 assert.equal(recorded[1],['retry','paused'].includes(scenario)?'pending':scenario==='uncertain'?'unknown':'cancelled');
 assert.equal(sends,['retry','uncertain'].includes(scenario)?1:0);
 if(scenario==='retry')assert.equal(recorded[4],60);
});
