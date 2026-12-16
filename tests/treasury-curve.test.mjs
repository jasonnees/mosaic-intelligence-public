import test from 'node:test';
import assert from 'node:assert/strict';
import {curveSummary,MATURITIES} from '../web/js/treasury-curve.js';
const now=new Date('2026-12-15T20:20:00Z');
function payload(kind='nominal'){
  const n=MATURITIES[kind].length;
  const make=(date,v)=>({date,values:Array(n).fill(v)});
  return {schema:1,generated:now.toISOString(),sources:[
    {kind,year:2025,rows:[make('2025-12-31',2)],error:null},
    {kind,year:2026,rows:[make('2026-11-12',3),make('2026-12-15',4)],error:null}
  ]};
}
test('Treasury comparison selects prior actual observation, within seven days of 30-day target',()=>{
  const p=payload(),result=curveSummary(p,'nominal',now);
  assert.equal(result.status,'current');
  assert.equal(result.latest.date,'2026-12-15');
  assert.equal(result.previous.date,'2026-11-12');
  p.sources[1].rows[0].date='2026-11-06';
  assert.equal(curveSummary(p,'nominal',now).previous,null);
});
test('Treasury failed current-year retrieval cannot claim current from earlier year',()=>{
  const p=payload();p.sources[1].rows=[];p.sources[1].error='failed';
  assert.equal(curveSummary(p,'nominal',now).status,'unavailable');
});
test('Treasury latest missing maturity, old release, and missing history remain explicit',()=>{
  const p=payload();p.sources[1].rows[1].values[0]=null;
  assert.equal(curveSummary(p,'nominal',now).status,'partial');
  assert.equal(curveSummary(p,'nominal',new Date('2026-12-17T20:20:00Z')).status,'late');
  p.sources[0].rows=[];p.sources[0].error='failed';
  assert.equal(curveSummary(p,'nominal',now).historyIncomplete,true);
});
test('Treasury real yields may be negative, but not non-finite or duplicate dates',()=>{
  const p=payload('real');p.sources[1].rows[1].values[0]=-0.5;
  assert.equal(curveSummary(p,'real',now).status,'current');
  p.sources[1].rows[1].values[0]=NaN;
  assert.throws(()=>curveSummary(p,'real',now));
  p.sources[1].rows[1].values[0]=1;p.sources[1].rows[1].date=p.sources[1].rows[0].date;
  assert.throws(()=>curveSummary(p,'real',now));
});

test('Treasury browser rejects weekend and post-release observations and rejected archives with rows',()=>{
  const p=payload();
  // Saturday, but before release.
  p.sources[1].rows[0].date='2026-11-14';
  assert.throws(()=>curveSummary(p,'nominal',now),/Malformed Treasury curve/);
  // Valid weekday, but after release and not in the future of viewing time.
  p.sources[1].rows[0].date='2026-11-12';
  p.sources[1].rows[1].date='2026-12-16';
  assert.throws(()=>curveSummary(p,'nominal',new Date('2026-12-17T12:00:00Z')),/Malformed Treasury curve/);
  p.sources[1].rows[1].date='2026-12-15';
  p.sources[0].error='Source unavailable';
  assert.throws(()=>curveSummary(p,'nominal',now),/Unverified Treasury curve data/);
});
