import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {COMPENSATION_IDS as ids,inflationCompensationHistory} from '../web/js/inflation-compensation-history.js';

const generated='2003-04-05T12:00:00Z',expires='2003-04-07T00:00:00Z',now=new Date(generated);
function fixture(){
  const dates=['2003-01-24','2003-01-31','2003-02-21','2003-03-31','2003-04-01','2003-04-04'];
  const values=[[9,1,3,3,99,3],[-9,-1,0,2,99,0],[9,4,3,2,99,1]];
  const catalog={generated,expires,indicators:ids.map((series_id,i)=>({series_id,source:'fred',
    source_url:'https://fred.stlouisfed.org/series/'+series_id,reliability:'official',frequency:'daily',
    unit:'%',raw_unit:'%',transform:'level',live_ok:true,max_age_days:10,
    observation:{status:'fresh',observed_at:dates.at(-1),value:values[i].at(-1)}}))};
  const payloads=ids.map((series_id,i)=>({series_id,generated,points:dates.map((date,j)=>({date,[series_id]:values[i][j]}))}));
  return {catalog,payloads};
}
const run=(f,clock=now)=>inflationCompensationHistory(f.catalog,f.payloads,clock);
function withheld(result,reason){
  assert.equal(result.status,'unavailable');
  assert.equal(result.readings,undefined);
  if(reason)assert.match(result.reason,reason);
}
test('uses a last joint observation per completed month, excludes latest month, exact tie midpoint, and allows negative or zero rates',()=>{
  assert.deepEqual(run(fixture()),{status:'current',latestDate:'2003-04-04',benchmarkStart:'2003-01-31',
    benchmarkEnd:'2003-03-31',n:3,readings:[
      {id:'T5YIE',current:3,median:3,percentile:100*2/3},
      {id:'T10YIE',current:0,median:0,percentile:50},
      {id:'T5YIFR',current:1,median:3,percentile:0}]});
});
test('last common real observation, not independent series dates; seven-day month-end limit is inclusive',()=>{
  const f=fixture();
  f.payloads[0].points.splice(3,0,{date:'2003-02-28',T5YIE:20});
  f.payloads[1].points.splice(3,0,{date:'2003-02-28',T10YIE:20});
  f.payloads[2].points.splice(3,0,{date:'2003-02-28',T5YIFR:null});
  assert.deepEqual(run(f),run(fixture()));
});
test('even historical median, exact end dates, and current value above all observations',()=>{
  const f=fixture();
  // The latest common date is May 2; April now contributes a completed month.
  for(const [i,p] of f.payloads.entries()){
    const id=ids[i],value=[4,1,5][i];
    p.points.push({date:'2003-04-30',[id]:[1,2,1][i]},{date:'2003-05-02',[id]:value});
    Object.assign(f.catalog.indicators[i].observation,{observed_at:'2003-05-02',value});
    p.generated='2003-05-03T12:00:00Z';
  }
  f.catalog.generated='2003-05-03T12:00:00Z';f.catalog.expires='2003-05-05T00:00:00Z';
  const r=run(f,new Date(f.catalog.generated));
  assert.equal(r.n,4);assert.equal(r.benchmarkEnd,'2003-04-30');
  assert.deepEqual(r.readings[0],{id:'T5YIE',current:4,median:2,percentile:100});
});
test('missing or too-early common monthly observations never silently shorten the benchmark',()=>{
  for(const change of [
    f=>f.payloads[2].points.splice(2,1),
    f=>{for(const p of f.payloads)p.points[2].date='2003-02-20';},
    f=>{f.payloads[2].points[2].date='2003-02-24';},
    f=>{f.payloads[2].points[2].T5YIFR=null;}
  ]){
    const f=fixture();change(f);withheld(run(f),/2 of 3 expected matched months/);
  }
});
test('strict release expiry, timestamp and freshness checks; latest month cannot be supplied from a stale looking current status',()=>{
  for(const clock of [new Date('2003-04-07T00:00:00.001Z'),new Date('bad'),new Date('2003-04-05T11:54:59Z'),null])
    withheld(run(fixture(),clock),/expired or unverified/);
  for(const change of [
    f=>f.catalog.generated='2003-02-30T12:00:00Z',
    f=>f.catalog.expires='2003-04-07T12:00:00Z',
    f=>delete f.catalog.expires,
    f=>f.catalog.indicators[0].observation.status='stale',
    f=>f.catalog.indicators[0].observation.observed_at='2003-03-25',
    f=>f.catalog.indicators[0].observation.value=null,
    f=>f.catalog.indicators[0].observation.observed_at='2003-04-07',
    f=>f.catalog.indicators[0].observation.value=3.01,
    f=>{f.catalog.indicators[0].observation.observed_at='2003-04-03';f.payloads[0].points.at(-1).date='2003-04-03';},
    f=>{f.catalog.indicators[0].observation.observed_at='2003-04-01';f.payloads[0].points.at(-1).T5YIE=null;f.catalog.indicators[0].observation.value=99;}
  ]){
    const f=fixture();change(f);withheld(run(f));
  }
});
test('wrong generation, series identity, redirected/unapproved metadata, or duplicate catalog entry fail closed',()=>{
  for(const change of [
    f=>f.catalog.indicators[0].source_url='https://example.test/T5YIE',
    f=>f.catalog.indicators[0].source_url='https://fred.stlouisfed.org/series/T10YIE',
    f=>f.catalog.indicators[0].source='other',
    f=>f.catalog.indicators[0].reliability='unofficial',
    f=>f.catalog.indicators[0].raw_unit='index',
    f=>f.catalog.indicators[0].unit='index',
    f=>f.catalog.indicators[0].frequency='monthly',
    f=>f.catalog.indicators[0].transform='yoy',
    f=>f.catalog.indicators[0].max_age_days=11,
    f=>f.catalog.indicators[0].live_ok=false,
    f=>f.catalog.indicators.push(f.catalog.indicators[0]),
    f=>f.payloads[0].generated='2003-04-05T11:30:00Z',
    f=>f.payloads[0].series_id='DGS10'
  ]){
    const f=fixture();change(f);withheld(run(f),/metadata or data release/);
  }
});
test('rejects future, out-of-order, duplicate, impossible, weekend, non-numeric or absent observations',()=>{
  for(const change of [
    f=>f.payloads[0].points.push({date:'2003-04-07',T5YIE:3}),
    f=>f.payloads[0].points[1].date=f.payloads[0].points[0].date,
    f=>f.payloads[0].points[2].date='2003-01-30',
    f=>f.payloads[0].points[2].date='2003-02-31',
    f=>f.payloads[0].points[2].date='2003-02-22',
    f=>f.payloads[0].points[2].T5YIE='3',
    f=>f.payloads[0].points[2].T5YIE=Infinity,
    f=>f.payloads[0].points[2].T5YIE=101,
    f=>delete f.payloads[0].points[2].T5YIE,
    f=>delete f.payloads[0].points[2].date
  ]){
    const f=fixture();change(f);withheld(run(f),/malformed or unverified/);
  }
});
test('retained real historical release uses complete same-date coverage and expires without preserving ranks',()=>{
  const load=n=>JSON.parse(fs.readFileSync(new URL('../web/data/'+n+'.json',import.meta.url),'utf8'));
  const catalog=load('catalog'),payloads=ids.map(id=>load('series/'+id));
  const result=inflationCompensationHistory(catalog,payloads,new Date(catalog.generated));
  assert.equal(result.status,'current');assert.ok(result.n>=286);
  assert.equal(result.benchmarkStart,'2003-01-31');
  for(const r of result.readings)assert.ok(r.percentile>=0&&r.percentile<=100);
  withheld(inflationCompensationHistory(catalog,payloads,new Date(Date.parse(catalog.expires)+1)),/expired/);
});
