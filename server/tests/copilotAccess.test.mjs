import { test } from 'node:test';
import assert from 'node:assert/strict';
import { userHasBasicCopilotAccess, userHasFullCopilotAccess, basicCopilotGate } from '../copilotAccess.mjs';
import { runAiChatTurn } from '../aiChat.mjs';
import { executeAiReadTool } from '../aiReadTools.mjs';
import { proposeAiAction, confirmAiAction } from '../aiWriteActions.mjs';
const user={id:'agent',role:'agent'};
const paid=plan=>({plan_id:plan,status:'active',stripe_subscription_id:'sub_test'});
const poolFor=row=>({query:async(sql,params)=>{
  if(sql.includes('FROM user_billing')) {assert.equal(params[0],'agent');return {rows:row?[row]:[]};}
  return {rows:[]};
}});
test('Starter basic and Growth full access matrix uses active provider billing',async()=>{
  for(const [row,basic,full] of [
    [null,false,false],[paid('free'),false,false],[paid('starter'),true,false],
    [paid('growth'),true,true],[paid('pro'),true,true],[paid('agency'),true,true],
    [{...paid('growth'),status:'past_due'},false,false],
    [{plan_id:'growth',status:'active'},false,false],
    [{...paid('starter'),stripe_subscription_id:'',whop_membership_id:'member_test'},true,false],
    [{plan_id:'free',tier_override:'growth',tier_override_expires_at:'2099-01-01'},true,true],
    [{plan_id:'free',tier_override:'growth',tier_override_expires_at:'2000-01-01'},false,false],
  ]) {
    assert.equal(await userHasBasicCopilotAccess(poolFor(row),user),basic,JSON.stringify(row));
    assert.equal(await userHasFullCopilotAccess(poolFor(row),user),full,JSON.stringify(row));
  }
  assert.equal(await userHasBasicCopilotAccess(null,{id:'owner',role:'owner'}),false);
  assert.equal(await userHasBasicCopilotAccess(null,null),false);
});
test('basic gate denies unpaid requests with Starter upgrade response',async()=>{
  let status,body,next=false;
  await basicCopilotGate(poolFor(null))({user},{status(s){status=s;return this;},json(b){body=b;}},()=>{next=true;});
  assert.equal(status,403);assert.equal(body.requiredPlan,'starter');assert.equal(next,false);
});
test('unpaid direct reads and chat reject before account reads or provider calls',async()=>{
  const pool=poolFor(null);
  assert.equal((await executeAiReadTool(pool,user,'get_my_tasks',{})).code,'copilot_upgrade_required');
  await assert.rejects(runAiChatTurn({pool,user,auth:{},history:[],userMessage:'Tasks?',fetchImpl:async()=>{throw new Error('Provider must not be called');}}),e=>e.status===403);
});
test('Starter chat offers reads and basic insights; Growth gets proposal tools and full persona',async()=>{
  for(const plan of ['starter','growth']) {
    let body;
    await runAiChatTurn({pool:poolFor(paid(plan)),user,auth:{url:'https://example.test',mode:'openai_api_key',model:'test'},history:[],userMessage:'Help organize my day',
      fetchImpl:async(_,init)=>{body=JSON.parse(init.body);return new Response(JSON.stringify({output_text:'Ready.'}),{headers:{'content-type':'application/json'}});}});
    assert.ok(body.tools.some(t=>t.name==='get_my_tasks'));
    assert.equal(body.tools.some(t=>t.name==='propose_my_create_task'),plan==='growth');
    assert.match(body.instructions,plan==='growth'?/Growth\+ Copilot:/ : /Starter basic assistant:/);
  }
});
test('Starter cannot propose writes or confirm a proposal after downgrade',async()=>{
  const db=poolFor(paid('starter'));
  await assert.rejects(proposeAiAction(db,user,'create_task',{title:'No',dueDate:'2026-12-29'}),/Growth/);
  const query=db.query;
  db.query=async(sql,params)=>sql.includes('FROM ai_write_actions')?{rows:[{id:'pending',owner_id:user.id,kind:'create_task',status:'pending',payload:{title:'No',dueDate:'2026-12-29'},snapshot:null,expires_at:'2099-01-01'}]}:query(sql,params);
  db.release=()=>{};db.connect=async()=>db;
  await assert.rejects(confirmAiAction(db,user,'pending'),/Growth/);
});
