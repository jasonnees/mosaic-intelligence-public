import test from 'node:test';
import assert from 'node:assert/strict';
import {realDollarSummary,REAL_DOLLAR_SOURCE} from '../web/js/real-dollar-index.js';

const now=new Date('2026-12-17T01:00:00Z'),generated='2026-12-17T00:30:00Z';
const catalog={generated,expires:'2026-12-18T12:30:00Z'};
function fixture(){
  const points=Array.from({length:251},(_,i)=>({date:new Date(Date.UTC(2006,i,1)).toISOString().slice(0,10),value:100}));
  points.at(-1).value=120;
  points.at(-13).value=110;
  return {schema:1,generated,source:{...REAL_DOLLAR_SOURCE},retrieved:'2026-12-17T00:31:00Z',sha256:'a'.repeat(64),error:null,points};
}
const summarize=(data,c=catalog,n=now)=>realDollarSummary(data,c,n);
test('whole prior history independently computes median, tie rank, exact same-month comparison',()=>{
  const f=fixture(),r=summarize(f);
  assert.equal(r.status,'within_window');
  assert.equal(r.snapshot,'within-window');
  assert.deepEqual(r.benchmark,{n:250,start:'2006-01-01',end:'2026-10-01',median:100,percentile:100});
  assert.equal(r.latest.date,'2026-11-01');
  assert.equal(r.prior.date,'2025-11-01');
  assert.equal(r.yearChange,100*(120/110-1));
  f.points.at(-1).value=100;
  assert.equal(summarize(f).benchmark.percentile,49.8);
});
test('missing benchmark month is marked and cannot be substituted',()=>{
  const f=fixture();f.points[2].value=null;
  const r=summarize(f);
  assert.equal(r.status,'partial');assert.equal(r.missing,1);assert.equal(r.benchmark,null);
  assert.equal(r.yearChange,100*(120/110-1));
  f.points.at(-13).value=null;
  assert.equal(summarize(f).yearChange,null);
});
test('missing trailing month not replaced with previous numeric level',()=>{
  const f=fixture();f.points.at(-1).value=null;
  const r=summarize(f);
  assert.equal(r.latest.date,'2026-11-01');assert.equal(r.latest.value,null);
  assert.equal(r.latestActual.date,'2026-10-01');assert.equal(r.referenceAge,45);
  assert.equal(r.age,76);assert.equal(r.status,'late');
  assert.equal(r.benchmark,null);assert.equal(r.yearChange,null);
});
test('old data and expired or malformed snapshots retain dated history but suppress rank',()=>{
  const f=fixture();f.points=f.points.slice(0,-2);
  assert.equal(summarize(f).status,'late');assert.equal(summarize(f).benchmark,null);
  assert.equal(summarize(f).latest.date,'2026-09-01');
  const staleCatalog={...catalog,expires:'2026-12-17T00:45:00Z'};
  assert.equal(summarize(fixture(),staleCatalog).snapshot,'expired');
  assert.equal(summarize(fixture(),staleCatalog).yearChange,null);
  assert.equal(summarize(fixture(),{...catalog,expires:'bogus'}).snapshot,'unverified');
  assert.equal(summarize(fixture(),{...catalog,expires:'bogus'}).benchmark,null);
});
test('malformed, wrong publisher, mismatched generation, hidden evidence or month gaps fail closed',()=>{
  for(const tamper of [
    f=>{f.source.csv_url='https://example.test';},
    f=>{f.source.publisher='Unknown';},
    f=>{f.generated='2026-12-16T00:30:00Z';},
    f=>{f.sha256=null;},
    f=>{f.schema=true;},
    f=>{f.retrieved='2026-12-01T00:00:00Z';},
    f=>{f.extra='private';},
    f=>{f.points[1].extra='private';},
    f=>{f.points.splice(1,1);},
    f=>{f.points[1].date='2006-02-02';},
    f=>{f.points[1].value='100';},
    f=>{f.points[1].value=0;},
    f=>{f.points[1].value=Infinity;},
    f=>{f.points.at(-1).value=1e308;f.points.at(-13).value=1e-308;},
    f=>{f.points.push({date:'2026-12-01',value:100});},
  ]){
    const f=fixture();tamper(f);
    assert.equal(summarize(f).status,'unavailable');assert.equal(summarize(f).latest,null);
  }
});
test('explicit unavailable export does not publish metrics or claim source success',()=>{
  const f={...fixture(),points:[],retrieved:null,sha256:null,error:'Official FRED source unavailable or not verified.'};
  assert.equal(summarize(f).status,'unavailable');assert.equal(summarize(f).benchmark,null);
  f.sha256='a'.repeat(64);
  assert.equal(summarize(f).status,'unavailable');
  assert.match(summarize(f).reason,/evidence/);
});
test('only the exact FRED API source can replace CSV provenance',()=>{
  const f=fixture();
  delete f.source.csv_url;
  f.source.api_url='https://api.stlouisfed.org/fred/series/observations';
  assert.equal(summarize(f).status,'within_window');
  f.source.csv_url=REAL_DOLLAR_SOURCE.csv_url;
  assert.equal(summarize(f).status,'unavailable');
  delete f.source.csv_url;
  f.source.api_url+='?unexpected=1';
  assert.equal(summarize(f).status,'unavailable');
});
