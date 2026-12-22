import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mortgageReset, contextMetricStatus} from '../web/js/household.js';
const x={balance:250000,months:300,current:3.5,index:4,margin:2.5,periodicCap:2,lifetimeCap:5,initial:3.5,floor:0};
test('ARM payment applies periodic and lifetime caps',()=>{
  const r=mortgageReset(x);
  assert.equal(r.reset,5.5);assert.ok(Math.abs(r.before-1251.56)<.1);assert.ok(r.after>r.before);
  assert.equal(mortgageReset({...x,lifetimeCap:1}).reset,4.5);
  assert.equal(mortgageReset({...x,index:0,margin:0,floor:2}).reset,2);
});
test('zero rates, invalid inputs, impossible caps',()=>{
  const r=mortgageReset({...x,current:0,initial:0,index:0,margin:0});
  assert.equal(r.before,250000/300);assert.equal(r.change,0);
  for(const changes of [{balance:0},{months:2.5},{index:NaN},{floor:7}])assert.equal(mortgageReset({...x,...changes}),null);
});
test('late sources and snapshot expiry cannot become current',()=>{
  const m={status:'current',latest_observation:'2026-06-30',freshness_budget_days:210};
  assert.equal(contextMetricStatus(m,'2026-12-15T00:00:00Z',new Date('2026-12-15T12:00:00Z')),'current');
  assert.equal(contextMetricStatus(m,'2026-12-13T00:00:00Z',new Date('2026-12-15T12:00:00Z')),'late');
  assert.equal(contextMetricStatus({...m,status:'unavailable'},'2026-12-15T00:00:00Z'),'unavailable');
});
test('First adjustment uses the initial rate and its own cap, later adjustments use current terms',()=>{
  const inputs={...x,initial:3.125,current:4,firstCap:2,periodicCap:0.5};
  const first=mortgageReset({...inputs,stage:'first',current:NaN,periodicCap:NaN});
  assert.equal(first.reset,5.125);
  assert.equal(first.lower,1.125);
  assert.equal(first.before,mortgageReset({...x,current:3.125}).before);
  const later=mortgageReset({...inputs,stage:'later',firstCap:NaN});
  assert.equal(later.reset,4.5);
  assert.equal(later.lower,3.5);
  assert.equal(mortgageReset({...inputs,stage:'later',index:0,margin:0}).reset,3.5);
  assert.equal(mortgageReset({...inputs,stage:'first',firstCap:NaN}),null);
  assert.equal(mortgageReset({...inputs,stage:'unknown'}),null);
});
test('Exact decimal cap boundaries allow an unchanged payment without allowing an overage',()=>{
  const inputs={...x,initial:2.03,lifetimeCap:2,current:4.03};
  const r=mortgageReset(inputs);
  assert.equal(r.reset,4.03);
  assert.equal(r.change,0);
  assert.equal(mortgageReset({...inputs,current:4.030001}),null);
  assert.equal(mortgageReset({...inputs,floor:4.030001}),null);
});
test('Incomplete or out-of-range assumptions never produce payments',()=>{
  for(const key of Object.keys(x)){
    for(const invalid of [NaN,Infinity,null,'',-1])assert.equal(mortgageReset({...x,[key]:invalid}),null,key);
  }
  for(const invalid of [{balance:0.001},{balance:100000001},{months:481},{months:0},{margin:40.1}])
    assert.equal(mortgageReset({...x,...invalid}),null);
});
