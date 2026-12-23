import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({resolve(specifier,context,next){try{return next(specifier,context);}catch(error){if(specifier.startsWith('.')&&!/\.[a-z]+$/.test(specifier))return next(specifier+'.ts',context);throw error;}}});
const { PRELOADED_CLIENT_PROFILES } = await import('../../src/data/clientProfiles.ts');
const { createInitialWalkthrough,evaluateWalkthrough } = await import('../../src/utils/underwritingEngine.ts');
test('veteran templates cover transition, mortgage and legacy without assuming benefits',()=>{
  const presets=PRELOADED_CLIENT_PROFILES.filter(p=>p.segment==='veterans');
  assert.equal(presets.length,3);
  assert.deepEqual(new Set(presets.map(p=>p.goal)),new Set(['level_term','mortgage_protection','final_expense']));
  for(const p of presets){assert.equal(p.veteranProfile.enabled,true);assert.equal(p.veteranProfile.existingCoverage,'unknown');assert.equal(p.veteranProfile.contactPermission,false);assert.equal(p.veteranProfile.serviceConnectedDisability,'unknown');assert.equal(p.selectedConditions.length,0);}
});
test('veteran status and disability review fields never change private underwriting results',()=>{
  const state=createInitialWalkthrough('agent');const base=evaluateWalkthrough(state);
  const p=PRELOADED_CLIENT_PROFILES.find(p=>p.segment==='veterans');
  const veteran=evaluateWalkthrough({...state,veteranProfile:{...p.veteranProfile,serviceConnectedDisability:'yes'}});
  assert.deepEqual(veteran,base);
});
