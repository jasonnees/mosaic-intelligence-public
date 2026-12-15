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
