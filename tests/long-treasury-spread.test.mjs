import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {longTreasurySpread} from '../web/js/treasury-regimes.js';

const ids=['DGS5','DGS30'],generated='2006-06-05T12:00:00Z',expires='2006-06-06T12:00:00Z',now=new Date(generated);
function fixture(){
  const dates=['2002-02-15','2006-02-28','2006-03-31','2006-04-28','2006-05-31','2006-06-01','2006-06-05'];
  const values=[[3,4,4,4,4,4,4.5],[10,99,3,4.25,4.25,99,4.75]];
  const snapshot={generated,expires,indicators:ids.map((series_id,i)=>({series_id,source:'fred',source_url:'https://fred.stlouisfed.org/series/'+series_id,
    reliability:'official',frequency:'daily',unit:'%',raw_unit:'%',transform:'level',live_ok:true,max_age_days:10,
    observation:{status:'fresh',observed_at:dates.at(-1),value:values[i].at(-1)}}))};
  const payloads=ids.map((series_id,i)=>({series_id,generated,points:dates.map((date,j)=>({date,[series_id]:values[i][j]}))}));
  return {snapshot,payloads};
}
const run=(f,clock=now)=>longTreasurySpread(f.snapshot,f.payloads,clock);

test('uses only full post-resumption months, exact shared day and midrank for ties',()=>{
  const r=run(fixture());
  assert.deepEqual(r,{status:'current',latestDate:'2006-06-05',benchmarkStart:'2006-03-31',benchmarkEnd:'2006-05-31',
    n:3,five:4.5,thirty:4.75,slope:25,median:25,percentile:100*2/3});
});
test('month-end calendar gaps and nulls cannot become zero or carry',()=>{
  for(const mutate of [
    f=>f.payloads[1].points.splice(3,1),
    f=>f.payloads[1].points[3].DGS30=null,
    f=>f.payloads[1].points[3].date='2006-04-27',
    f=>f.payloads.forEach(p=>p.points[3].date='2006-04-21')
  ]){const f=fixture();mutate(f);assert.match(run(f).reason,/2 of 3 expected matched months since March 2006/);}
});
test('last valid common date is chosen, and even median preserves half-basis points',()=>{
  const f=fixture();
  f.payloads[1].points[2].DGS30=3.01;
  f.payloads[0].points.splice(3,0,{date:'2006-04-24',DGS5:4});
  f.payloads[1].points.splice(3,0,{date:'2006-04-24',DGS30:4.24});
  f.payloads[1].points[4].DGS30=null;
  let r=run(f);assert.equal(r.median,24);assert.equal(r.percentile,100*2.5/3);
  for(const [i,p] of f.payloads.entries()){
    p.points.splice(5,1);p.points[5].date='2006-05-01';p.points[6].date='2006-05-05';
    f.snapshot.indicators[i].observation.observed_at='2006-05-05';
  }
  f.snapshot.generated='2006-05-05T12:00:00Z';f.snapshot.expires='2006-05-06T12:00:00Z';
  f.payloads.forEach(p=>p.generated=f.snapshot.generated);
  r=run(f,new Date(f.snapshot.generated));assert.equal(r.n,2);assert.equal(r.median,-37.5);
});
test('wrong release/source/date/value, stale or malformed data remove all comparison metrics',()=>{
  assert.equal(run(fixture(),new Date('2006-06-07')).status,'unavailable');
  for(const mutate of [
    f=>f.snapshot.expires='2006-06-09T12:00:00Z',
    f=>f.snapshot.indicators[1].source_url='https://fred.stlouisfed.org/series/OTHER',
    f=>f.snapshot.indicators[1].observation.status='stale',
    f=>f.payloads[1].generated='2006-06-04T12:00:00Z',
    f=>f.payloads[1].points[2].DGS30='4',
    f=>f.payloads[1].points[2].date='2006-03-32',
    f=>f.snapshot.indicators[1].observation.value=4.9,
    f=>{f.payloads[1].points.pop();f.snapshot.indicators[1].observation.observed_at='2006-06-01';f.snapshot.indicators[1].observation.value=99;}
  ]){const f=fixture();mutate(f);const r=run(f);assert.equal(r.status,'unavailable');assert.equal(r.slope,undefined);}
});
test('retained actual data preserve a complete post-resumption benchmark and expire',()=>{
  const load=n=>JSON.parse(fs.readFileSync(new URL('../web/data/'+n+'.json',import.meta.url),'utf8'));
  const c=load('catalog'),p=ids.map(id=>load('series/'+id)),r=longTreasurySpread(c,p,new Date(c.generated));
  assert.equal(r.status,'current');assert.equal(r.benchmarkStart,'2006-03-31');assert.ok(r.n>=245);
  assert.equal(longTreasurySpread(c,p,new Date(Date.parse(c.expires)+1)).status,'unavailable');
});
