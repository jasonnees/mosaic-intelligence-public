import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {treasuryHistory} from '../web/js/treasury-history.js';

const ids=['DGS10','DFII10'];
const generated='2003-04-05T12:00:00Z',expires='2003-04-07T00:00:00Z',now=new Date(generated);
function fixture(){
  const snapshot={generated,expires,indicators:ids.map((series_id,i)=>({series_id,source:'fred',source_url:'https://fred.stlouisfed.org/series/'+series_id,reliability:'official',
      frequency:'daily',unit:'%',raw_unit:'%',transform:'level',live_ok:true,max_age_days:10,
      observation:{status:'fresh',observed_at:'2003-04-04',value:i?0:3}}))};
  const dates=['2003-01-24','2003-01-31','2003-02-21','2003-03-31','2003-04-01','2003-04-04'];
  const values=[[9,1,3,3,99,3],[-9,-1,0,2,99,0]];
  const payloads=ids.map((series_id,i)=>({series_id,generated,points:dates.map((date,j)=>({date,[series_id]:values[i][j]}))}));
  return {snapshot,payloads};
}
const run=(f,clock=now)=>treasuryHistory(f.snapshot,f.payloads,clock);
test('same-date last observations within seven days; excludes current month and includes tied midrank',()=>{
  const f=fixture(),r=run(f);
  assert.equal(r.status,'current');assert.equal(r.n,3);assert.equal(r.expected,3);
  assert.equal(r.latestDate,'2003-04-04');assert.equal(r.benchmarkStart,'2003-01-31');
  assert.equal(r.benchmarkEnd,'2003-03-31');assert.equal(r.nominal.median,3);
  assert.equal(r.real.median,0);assert.equal(r.nominal.current,3);assert.equal(r.real.current,0);
  assert.equal(r.nominal.percentile,100*2/3);assert.equal(r.real.percentile,50);
  assert.deepEqual(r.realRegime,{current:'zero',counts:{negative:1,zero:1,positive:1},priorYear:null});
});
test('missing monthly pair, too-early reading, or different monthly dates do not get carried',()=>{
  for(const change of [
    f=>f.payloads[1].points.splice(2,1),
    f=>{for(const p of f.payloads)p.points[2].date='2003-02-20';},
    f=>{f.payloads[1].points[2].date='2003-02-24';},
    f=>{f.payloads[1].points[2].DFII10=null;}
  ]){
    const f=fixture();change(f);
    assert.match(run(f).reason,/2 of 3 expected paired months/);
    assert.equal(run(f).nominal,undefined);assert.equal(run(f).realRegime,undefined);
  }
});
test('same date selection uses last joint valid reading even when later independent observations exist',()=>{
  const f=fixture();
  f.payloads[1].points[2].date='2003-02-20';
  f.payloads[1].points.splice(3,0,{date:'2003-02-21',DFII10:0});
  f.payloads[0].points.splice(3,0,{date:'2003-02-28',DGS10:20});
  const r=run(f);
  assert.equal(r.status,'current');assert.equal(r.nominal.percentile,100*2/3);
});
test('stale snapshot, stale current observation, wrong release and wrong metadata all withhold ranks',()=>{
  assert.match(run(fixture(),new Date('2003-04-08')).reason,/expired/);
  for(const change of [
    f=>f.snapshot.indicators[0].max_age_days=.5,
    f=>f.snapshot.indicators[0].observation.status='stale',
    f=>f.snapshot.indicators[0].live_ok=false,
    f=>f.snapshot.indicators[0].unit='index',
    f=>f.snapshot.indicators[0].source='other',
    f=>f.snapshot.indicators[1].source_url='https://example.invalid/series/DFII10',
    f=>f.payloads[0].generated='2003-04-05T11:00:00Z',
    f=>f.payloads[0].series_id='DFII10',
    f=>f.snapshot.indicators[0].observation.value=2,
    f=>{f.snapshot.indicators[0].observation.observed_at='2003-04-03';f.payloads[0].points.at(-1).date='2003-04-03';}
  ]){
    const f=fixture();change(f);
    assert.equal(run(f).status,'unavailable');assert.equal(run(f).nominal,undefined);
  }
});
test('future, duplicate, impossible, weekend, nonnumeric and missing dates/values do not enter ranking',()=>{
  for(const change of [
    f=>f.payloads[0].points.push({date:'2003-04-07',DGS10:3}),
    f=>f.payloads[0].points[1].date=f.payloads[0].points[0].date,
    f=>f.payloads[0].points[2].date='2003-02-31',
    f=>f.payloads[0].points[2].date='2003-02-22',
    f=>f.payloads[0].points[2].DGS10='3',
    f=>f.payloads[0].points[2].DGS10=3.001,
    f=>delete f.payloads[0].points[2].DGS10,
    f=>delete f.payloads[0].points[2].date
  ]){
    const f=fixture();change(f);assert.match(run(f).reason,/malformed/);
  }
});
test('actual retained data use complete history and become unavailable after the release expires',()=>{
  const load=n=>JSON.parse(fs.readFileSync(new URL('../web/data/'+n+'.json',import.meta.url),'utf8'));
  const snapshot=load('catalog'),payloads=ids.map(id=>load('series/'+id));
  // Snapshot files intentionally remain historical evidence. Never test them as current in real time.
  const clock=new Date(snapshot.generated),r=treasuryHistory(snapshot,payloads,clock);
  assert.equal(r.status,'current');assert.equal(r.n,r.expected);assert.ok(r.n>=286);
  assert.equal(r.benchmarkStart,'2003-01-31');
  const expired=new Date(Date.parse(snapshot.expires)+1);
  assert.equal(treasuryHistory(snapshot,payloads,expired).status,'unavailable');
});

function priorYearFixture(){
  const f=fixture(),current='2004-04-02',generated='2004-04-03T12:00:00Z',expires='2004-04-05T00:00:00Z';
  Object.assign(f.snapshot,{generated,expires});
  for(const [i,id] of ids.entries()){
    const points=[];
    // Every completed month contributes a real paired month-end observation;
    // deliberately include an extra date, not the last selected March/April value.
    for(let d=new Date('2003-01-01');d.toISOString().slice(0,7)<'2004-04';d.setUTCMonth(d.getUTCMonth()+1)){
      const day=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0));
      while([0,6].includes(day.getUTCDay()))day.setUTCDate(day.getUTCDate()-1);
      points.push({date:day.toISOString().slice(0,10),[id]:i?-0.25:4});
    }
    points.push({date:'2003-04-02',[id]:i?-1.25:3});
    points.push({date:current,[id]:i?0.37:4});
    points.sort((a,b)=>a.date.localeCompare(b.date));
    f.payloads[i]={series_id:id,generated,points};
    Object.assign(f.snapshot.indicators[i].observation,{observed_at:current,value:i?0.37:4});
  }
  return {f,clock:new Date(generated)};
}

test('real regimes use only paired monthly values; exact calendar-year match computes integer basis points',()=>{
  const {f,clock}=priorYearFixture(),r=run(f,clock);
  assert.equal(r.status,'current');assert.equal(r.n,15);
  assert.deepEqual(r.realRegime,{current:'positive',counts:{negative:15,zero:0,positive:0},
    priorYear:{date:'2003-04-02',value:-1.25,changeBps:162}});
  // A new negative latest reading cannot change the historical counts.
  f.snapshot.indicators[1].observation.value=-1.35;
  f.payloads[1].points.at(-1).DFII10=-1.35;
  const negative=run(f,clock).realRegime;
  assert.equal(negative.current,'negative');assert.equal(negative.priorYear.changeBps,-10);
  assert.deepEqual(negative.counts,r.realRegime.counts);
});
test('annual change withheld if either series lacks exact prior date; nearby dates are not substituted',()=>{
  for(const i of [0,1]){
    const {f,clock}=priorYearFixture();
    f.payloads[i].points.find(r=>r.date==='2003-04-02').date='2003-04-03';
    const r=run(f,clock);
    assert.equal(r.status,'current');assert.equal(r.realRegime.priorYear,null);
    assert.deepEqual(r.realRegime.counts,{negative:15,zero:0,positive:0});
  }
});
test('unverified release timestamp, overlong expiry and trailing unavailable value withhold real regimes',()=>{
  for(const change of [
    f=>{f.snapshot.generated='2003-04-05';},
    f=>{f.snapshot.generated='2003-02-31T12:00:00Z';},
    f=>{f.snapshot.expires='2003-04-10T00:00:00Z';},
    f=>{f.snapshot.indicators[1].observation.observed_at='2003-04-01';f.snapshot.indicators[1].observation.value=99;f.payloads[1].points.at(-1).DFII10=null;}
  ]){
    const f=fixture();change(f);
    const r=run(f);
    assert.equal(r.status,'unavailable');assert.equal(r.realRegime,undefined);
  }
});
