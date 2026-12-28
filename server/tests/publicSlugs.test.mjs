import test from 'node:test';
import assert from 'node:assert/strict';
import {slugError} from '../publicSlugs.mjs';
test('valid public slugs',()=>{for(const slug of ['julylan','agent-123','abc','a'.repeat(48)]) assert.equal(slugError(slug),null);});
test('reserved and invalid public slugs',()=>{for(const slug of ['api','admin','book','quote','ab','AName','-abc','abc-','a/b','a.b','a'.repeat(49),null]) assert.ok(slugError(slug));});
import express from 'express';
import {mountPublicSlugs} from '../publicSlugs.mjs';
test('historical links redirect to latest slug and preserve query',async()=>{
 const app=express();const queries=[];
 mountPublicSlugs(app,{pool:{query:async(sql,args)=>{queries.push(args);return {rows:sql.includes('SELECT *')?[{owner_id:'agent',kind:'book',current:false}]:[{slug:'new-name'}]};}},requireDb:(q,s,n)=>n(),requireAuth:(q,s,n)=>n()});
 const server=app.listen(0);try{const response=await fetch(`http://localhost:${server.address().port}/old-name?source=email`,{redirect:'manual'});assert.equal(response.status,301);assert.equal(response.headers.get('location'),'/new-name?source=email');assert.equal(queries.length,2);}finally{server.close();}
});
test('current links resolve to owner booking page',async()=>{
 const app=express();mountPublicSlugs(app,{pool:{query:async()=>({rows:[{owner_id:'agent-1',kind:'book',current:true}]})},requireDb:(q,s,n)=>n(),requireAuth:(q,s,n)=>n()});const server=app.listen(0);try{const response=await fetch(`http://localhost:${server.address().port}/julylan`,{redirect:'manual'});assert.equal(response.status,302);assert.equal(response.headers.get('location'),'/book/agent-1');}finally{server.close();}
});
test('historical link with missing current target returns 404',async()=>{
 const app=express();mountPublicSlugs(app,{pool:{query:async(sql)=>({rows:sql.includes('SELECT *')?[{owner_id:'agent',kind:'book',current:false}]:[]})},requireDb:(q,s,n)=>n(),requireAuth:(q,s,n)=>n()});const server=app.listen(0);try{const response=await fetch(`http://localhost:${server.address().port}/old-orphan`,{redirect:'manual'});assert.equal(response.status,404);}finally{server.close();}
});
test('availability distinguishes current owner slug, available slug, and taken slug',async()=>{
 const app=express();
 mountPublicSlugs(app,{
  pool:{query:async(_sql,[slug])=>({rows:slug==='mine'?[{owner_id:'u1',kind:'book'}]:slug==='taken'?[{owner_id:'u2',kind:'book'}]:[]})},
  requireDb:(q,s,n)=>n(),
  requireAuth:(q,_s,n)=>{q.user={id:'u1'};n();}
 });
 const server=app.listen(0);
 try{
  const base=`http://localhost:${server.address().port}/api/public-links/availability`;
  const mine=await (await fetch(`${base}?kind=book&slug=mine`)).json();
  assert.deepEqual(mine,{available:true,isCurrent:true});
  const free=await (await fetch(`${base}?kind=book&slug=fresh-slug`)).json();
  assert.deepEqual(free,{available:true,isCurrent:false});
  const taken=await (await fetch(`${base}?kind=book&slug=taken`)).json();
  assert.deepEqual(taken,{available:false,isCurrent:false});
  const bad=await (await fetch(`${base}?kind=book&slug=admin`)).json();
  assert.equal(bad.available,false);
  assert.ok(bad.error);
 }finally{server.close();}
});
