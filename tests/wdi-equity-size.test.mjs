import test from 'node:test';
import assert from 'node:assert/strict';
import {SOURCE,COUNTRIES,equitySizeSummary,equitySizeSnapshotStatus} from '../web/js/wdi-equity-size.js';
const now=new Date('2026-12-16T19:00:00Z');
function fixture(){return {schema:1,source:SOURCE,generated:now.toISOString(),retrieved:now.toISOString(),source_collection_updated:'2026-12-16',sha256:'a'.repeat(64),error:null,points:Array.from({length:51},(_,i)=>({year:1975+i,...Object.fromEntries(Object.keys(COUNTRIES).map(cid=>[cid,cid==='GBR'&&(i>=48||(i>=40&&i<=45))?null:i+30]))}))};}
test('Annual common periods preserve missing latest year and actual old observation',()=>{const p=fixture(),r=equitySizeSummary(p,now);assert.equal(r.expected,2025);assert.equal(r.rows.find(x=>x.cid==='GBR').common,null);assert.equal(r.rows.find(x=>x.cid==='GBR').latestYear,2022);assert.equal(r.rows.find(x=>x.cid==='USA').common,80);assert(equitySizeSummary(p,new Date('2027-01-02T00:00:00Z')).rows.every(x=>x.common===null));});
test('Trailing explicit missing years are distinct from years outside snapshot and older interior gaps',()=>{
  const p=fixture(),size=equitySizeSummary(p,now),uk=size.rows.find(x=>x.cid==='GBR');
  assert.deepEqual([uk.missingFrom,uk.missingThrough,size.snapshotThrough],[2023,2025,2025]);
  const next=equitySizeSummary(p,new Date('2027-01-02T00:00:00Z'));
  assert.deepEqual([next.expected,next.snapshotThrough],[2026,2025]);
  assert.deepEqual([next.rows.find(x=>x.cid==='USA').missingFrom,next.rows.find(x=>x.cid==='USA').missingThrough],[null,null]);
  assert.deepEqual([next.rows.find(x=>x.cid==='GBR').missingFrom,next.rows.find(x=>x.cid==='GBR').missingThrough],[2023,2025]);
  p.points.forEach(row=>row.GBR=null);const absent=equitySizeSummary(p,now).rows.find(x=>x.cid==='GBR');
  assert.deepEqual([absent.latestYear,absent.missingFrom,absent.missingThrough],[null,1975,2025]);
});
test('Reject false origin, generation, receipt, hash, source date and invalid periods',()=>{for(const patch of [{source:{...SOURCE,license:'Other'}},{retrieved:null},{sha256:null},{error:'Failure'},{generated:'2026-12-17T00:00:00Z'},{retrieved:'2026-12-15T00:00:00Z'},{source_collection_updated:'2026-12-17'}])assert.throws(()=>equitySizeSummary({...fixture(),...patch},now));const p=fixture();p.points[4].USA=true;assert.throws(()=>equitySizeSummary(p,now));const q=fixture();q.points.pop();assert.throws(()=>equitySizeSummary(q,now));});
test('Unavailable data has no source evidence or values',()=>{const p={schema:1,source:SOURCE,generated:now.toISOString(),retrieved:null,sha256:null,error:'Official WDI source unavailable or not verified.',source_collection_updated:null,points:[]};assert(equitySizeSummary(p,now).unavailable);assert.throws(()=>equitySizeSummary({...p,sha256:'a'.repeat(64)},now));});

test('Catalog expiry must be known, consistent with generation, and within snapshot limits',()=>{
  const catalog={generated:'2026-12-16T18:00:00Z',expires:'2026-12-17T18:00:00Z'};
  assert.equal(equitySizeSnapshotStatus(catalog,now),'within-window');
  for(const bad of [{expires:null},{expires:'bad'},{expires:'2026-12-16T17:00:00Z'},{expires:catalog.generated},{expires:'2026-12-18T18:00:00Z'},{expires:'2026-12-16T19:00:00'},{generated:'2026-12-16T19:06:00Z'}])assert.equal(equitySizeSnapshotStatus({...catalog,...bad},now),'unverified');
  assert.equal(equitySizeSnapshotStatus(catalog,new Date('2026-12-17T18:01:00Z')),'expired');
  assert.equal(equitySizeSnapshotStatus({generated:catalog.generated,expires:'2026-12-18T06:01:00Z'},new Date('2026-12-18T06:00:30Z')),'expired');
});
