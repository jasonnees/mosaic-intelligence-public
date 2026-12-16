import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {treasuryRegimes} from '../web/js/treasury-regimes.js';

const ids=['DGS10','DGS2','DGS3MO'],generated='1982-04-05T12:00:00Z',expires='1982-04-06T12:00:00Z',now=new Date(generated);
function fixture(){
  const vals=[[3,3,3,4,5],[3,4,2,2,5.01],[4,2,3,3,4.9]],dates=['1982-01-29','1982-02-26','1982-03-31','1982-04-01','1982-04-05'];
  const snapshot={generated,expires,indicators:ids.map((series_id,i)=>({series_id,source:'fred',source_url:'https://fred.stlouisfed.org/series/'+series_id,
    reliability:'official',frequency:'daily',unit:'%',raw_unit:'%',transform:'level',live_ok:true,max_age_days:10,
    observation:{status:'fresh',observed_at:dates.at(-1),value:vals[i].at(-1)}}))};
  const payloads=ids.map((series_id,i)=>({series_id,generated,points:dates.map((date,j)=>({date,[series_id]:vals[i][j]}))}));
  return {snapshot,payloads};
}
const run=(f,clock=now)=>treasuryRegimes(f.snapshot,f.payloads,clock);
test('common month-end observations, current month excluded, exact signs and bps without float artifacts',()=>{
  const r=run(fixture());assert.deepEqual(r,{status:'current',latestDate:'1982-04-05',benchmarkStart:'1982-01-29',
    benchmarkEnd:'1982-03-31',n:3,two:{current:-1,inverted:1,flat:1,positive:1},three:{current:10,inverted:1,flat:1,positive:1}});
});
test('latest joint dated reading, not individually latest month values',()=>{
  const f=fixture();
  for(const p of f.payloads)p.points[2].date='1982-03-24';
  f.payloads[0].points.splice(3,0,{date:'1982-03-31',DGS10:99});
  f.payloads[1].points.splice(3,0,{date:'1982-03-31',DGS2:1});
  f.payloads[2].points.splice(3,0,{date:'1982-03-31',DGS3MO:null});
  const r=run(f);assert.equal(r.status,'current');assert.equal(r.benchmarkEnd,'1982-03-24');assert.equal(r.two.positive,1);
});
test('missing, unmatched, too early or explicit null in any series withholds both frequencies',()=>{
  for(const change of [
    f=>f.payloads[2].points.splice(2,1),
    f=>f.payloads[2].points[2].date='1982-03-30',
    f=>{for(const p of f.payloads)p.points[2].date='1982-03-23';},
    f=>f.payloads[1].points[2].DGS2=null
  ]){
    const f=fixture();change(f);const r=run(f);
    assert.match(r.reason,/2 of 3 expected matched months/);assert.equal(r.two,undefined);
  }
});
test('release, strict timestamps, current date, and exact official nominal metadata all fail closed',()=>{
  assert.equal(run(fixture(),new Date('1982-04-07')).status,'unavailable');
  assert.equal(run(fixture(),new Date('bad')).status,'unavailable');
  for(const change of [
    f=>f.snapshot.generated='1982-02-30T12:00:00Z',
    f=>f.snapshot.expires='1982-04-07T12:00:00Z',
    f=>delete f.snapshot.expires,
    f=>f.snapshot.generated='1982-04-05T12:06:00Z',
    f=>f.snapshot.indicators[0].source_url='https://fred.stlouisfed.org/series/T10Y2Y',
    f=>f.snapshot.indicators[0].source='other',
    f=>f.snapshot.indicators[0].unit='index',
    f=>f.snapshot.indicators[0].max_age_days=11,
    f=>f.snapshot.indicators[0].observation.status='stale',
    f=>f.snapshot.indicators[0].live_ok=false,
    f=>f.payloads[0].generated='1982-04-05T11:30:00Z',
    f=>f.payloads[0].series_id='DFII10',
    f=>f.snapshot.indicators[0].observation.value=9,
    f=>{f.snapshot.indicators[0].observation.observed_at='1982-04-02';f.payloads[0].points.at(-1).date='1982-04-02';},
    f=>f.snapshot.indicators.push(f.snapshot.indicators[0])
  ]){
    const f=fixture();change(f);assert.equal(run(f).status,'unavailable');assert.equal(run(f).two,undefined);
  }
});
test('malformed dates and values cannot become selected observations',()=>{
  for(const change of [
    f=>f.payloads[0].points.push({date:'1982-04-06',DGS10:3}),
    f=>f.payloads[0].points[1].date=f.payloads[0].points[0].date,
    f=>f.payloads[0].points[1].date='1982-02-30',
    f=>f.payloads[0].points[1].date='1982-02-27',
    f=>f.payloads[0].points[1].DGS10='3',
    f=>f.payloads[0].points[1].DGS10=3.001,
    f=>delete f.payloads[0].points[1].DGS10
  ]){
    const f=fixture();change(f);assert.match(run(f).reason,/malformed/);
  }
});
test('retained dated release has complete common benchmark; expires without carrying observations',()=>{
  const load=n=>JSON.parse(fs.readFileSync(new URL('../web/data/'+n+'.json',import.meta.url),'utf8'));
  const snapshot=load('catalog'),payloads=ids.map(id=>load('series/'+id));
  const r=treasuryRegimes(snapshot,payloads,new Date(snapshot.generated));
  assert.equal(r.status,'current');assert.ok(r.n>=536);assert.equal(r.benchmarkStart,'1982-01-29');
  for(const v of [r.two,r.three])assert.equal(v.inverted+v.flat+v.positive,r.n);
  assert.equal(treasuryRegimes(snapshot,payloads,new Date(Date.parse(snapshot.expires)+1)).status,'unavailable');
});
