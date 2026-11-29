import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {simulate,effectiveObservation,effectiveEstimate,toCSV,clip,latestAvailableReading} from '../web/js/model.js';
const data=JSON.parse(readFileSync(new URL('../web/data/portfolio.json',import.meta.url))).returns;
const cases=JSON.parse(readFileSync(new URL('./parity.json',import.meta.url)));
test('unofficial CPI estimate is withheld for stale, failed, expired or future data',()=>{
  const now=new Date('2026-11-29T12:00:00Z'),snapshot={generated:'2026-11-29',expires:'2026-11-30'};
  const item={live_ok:true,max_age_days:100,observation:{status:'insufficient history',known_limitation:'bls_cpi_october_2025_missing_base',observed_at:'2026-10-01',value:null,watch:'Unavailable'},estimate:{value:3.2,observed_at:'2026-10-01'}};
  assert.equal(effectiveEstimate(item,snapshot,now).value,3.2);
  assert.equal(item.observation.value,null);assert.equal(item.observation.watch,'Unavailable');
  for(const changed of [{...item,live_ok:false},{...item,max_age_days:10},{...item,timing:{deadline:'2026-11-28'}},{...item,estimate:{value:3.2,observed_at:'2027-01-01'}}])assert.equal(effectiveEstimate(changed,snapshot,now),null);
  assert.equal(effectiveEstimate(item,{...snapshot,expires:'2026-11-28'},now),null);
  assert.equal(effectiveEstimate(item,{...snapshot,generated:'2026-12-01'},now),null);
});
test('browser matches Python across all stress periods, allocations and inflation bases',()=>{
  for(const c of cases){
    const r=simulate(data,c.weights,c.start,c.end,c.balance,c.real);
    for(const [key,v] of Object.entries(c.expected)){
      if(v===null||['peak','trough','recovery','worstYearDate'].includes(key))assert.equal(r[key],v,`${c.label} ${c.start} real=${c.real} ${key}`);
      else assert.ok(Math.abs(r[key]-v)<=Math.max(1e-8,Math.abs(v)*1e-10),`${c.label} ${c.start} real=${c.real} ${key}: ${r[key]} != ${v}`);
    }
    c.path.forEach((p,n)=>assert.ok(Math.abs(r.path[n].value-p.value)<=Math.max(1e-7,Math.abs(p.value)*1e-10)));
  }
});
test('invalid allocations and missing history fail closed',()=>{
  for(const w of [{stocks:60,treasuries:30,cash:0},{stocks:NaN,treasuries:0,cash:0},{stocks:110,treasuries:-10,cash:0}])assert.throws(()=>simulate(data,w,2007,2009));
  assert.throws(()=>simulate(data,{stocks:60,treasuries:30,cash:10},2007,2009,-5));
  assert.throws(()=>simulate(data.filter(r=>r.year!==2008),{stocks:60,treasuries:30,cash:10},2007,2009));
});
test('expired snapshots and publication deadlines suppress watch signals',()=>{
  const item={observation:{status:'fresh',watch:'Watch',observed_at:'2026-11-28',value:32},max_age_days:10,timing:{}};
  assert.equal(effectiveObservation(item,{expires:'2026-11-30'},new Date('2026-11-29')).watch,'Watch');
  assert.equal(effectiveObservation(item,{expires:'2026-11-28'},new Date('2026-11-29')).watch,'Unavailable');
  assert.equal(effectiveObservation({...item,timing:{deadline:'2026-11-28'}},{expires:'2026-11-30'},new Date('2026-11-29')).status,'stale');
  assert.equal(effectiveObservation(item,{expires:'2027-01-01'},new Date('2026-12-20')).status,'stale');
  assert.equal(effectiveObservation(item,{expires:'not-a-date'},new Date('2026-11-29')).watch,'Unavailable');
  assert.equal(effectiveObservation(item,{expires:'2026-12-31'},new Date('2026-11-20')).value,null);
});
test('CSV protects formula strings and retains zero and missing values',()=>{
  const csv=toCSV([{name:'=IMPORTDATA("x")',value:0,missing:null}]);
  assert.match(csv,/IMPORTDATA/);assert.match(csv,/"'=IMPORTDATA/);assert.match(csv,/,0,$/);
});
test('history filtering respects the selected calendar window',()=>{
  const points=[{date:'2020-11-28'},{date:'2021-11-29'},{date:'2026-11-29'}];
  assert.equal(clip(points,5,new Date('2026-11-29')).length,2);assert.equal(clip(points,0).length,3);
});

test('summary readings retain actual observation dates without filling missing months',()=>{
  const now=new Date('2026-11-29');
  const rows=[{date:'2026-09-01',headline:3.74,core:0},{date:'2026-10-01',headline:null,core:null}];
  assert.deepEqual(latestAvailableReading(rows,'headline',now),{date:'2026-09-01',value:3.74});
  assert.deepEqual(latestAvailableReading(rows,'core',now),{date:'2026-09-01',value:0});
  assert.equal(rows[1].headline,null);
  assert.equal(latestAvailableReading(rows,'missing',now),null);
  assert.deepEqual(latestAvailableReading([...rows,{date:'2027-01-01',headline:8},{date:'bad',headline:9},{date:'2026-11-01',headline:Infinity}],'headline',now),{date:'2026-09-01',value:3.74});
  assert.deepEqual(latestAvailableReading([...rows,{date:'2026-10-01',headline:4.1}].reverse(),'headline',now),{date:'2026-10-01',value:4.1});
});
