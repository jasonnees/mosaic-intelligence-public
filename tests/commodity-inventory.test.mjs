import test from 'node:test';
import assert from 'node:assert/strict';
import {inventorySummary,inventorySnapshotStatus} from '../web/js/commodity-inventory.js';
const source={publisher:'U.S. Energy Information Administration (EIA)',url:'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WCESTUS1&f=W',series_id:'WCESTUS1',unit:'thousand barrels',frequency:'weekly (Friday ending)',method_url:'https://www.eia.gov/petroleum/supply/weekly/pdf/wpsr-methodology.pdf',definition_url:'https://www.eia.gov/TODAYinEnergy/detail.php?id=28292',reuse_url:'https://www.eia.gov/about/copyrights_reuse.php',comparable_from:'2016-10-07',seasonal_offsets_weeks:[52,104,157,209,261],freshness_budget_days:13};
function fixture(missing=null){
  const last=Date.parse('2026-11-20'),week=7*86400000;
  const points=Array.from({length:262},(_,i)=>({date:new Date(last-(261-i)*week).toISOString().slice(0,10),value:missing===i?null:400000+i}));
  const reference=[52,104,157,209,261].map(i=>points[261-i]);
  const available=reference.every(p=>p.value!==null);
  const mean=available?reference.reduce((s,p)=>s+p.value,0)/5:null;
  return {schema:1,source,points,generated:'2026-11-29T12:00:00Z',retrieved:'2026-11-29T12:00:01Z',sha256:'a'.repeat(64),error:null,published:'2026-11-25',next_release:'2026-12-02',seasonal:{reference,mean,min:available?400000:null,max:available?400209:null,difference:available&&points.at(-1).value!==null?points.at(-1).value-mean:null}};
}
test('Exact reference values and publisher date freshness',()=>{
  const p=fixture();
  assert.equal(inventorySummary(p,new Date('2026-11-29T12:01:00Z')).status,'current');
  assert.equal(inventorySummary(p,new Date('2026-12-02T12:00:00Z')).status,'due');
  assert.equal(inventorySummary(p,new Date('2026-12-03T12:00:00Z')).status,'late');
});
test('Missing week or latest reading cannot generate a comparison',()=>{
  const now=new Date('2026-11-29T12:01:00Z');
  assert.equal(inventorySummary(fixture(52),now).reference.mean,null);
  assert.equal(inventorySummary(fixture(261),now).status,'partial');
  assert.equal(inventorySummary(fixture(261),now).reference.difference,null);
});
test('Client rejects source identity, arithmetic and date tampering',()=>{
  const now=new Date('2026-11-29T12:01:00Z');
  const p=fixture();p.seasonal.mean+=50;assert.throws(()=>inventorySummary(p,now));
  const q=fixture();q.source={...source,url:'https://unapproved.example/'};assert.throws(()=>inventorySummary(q,now));
  const r=fixture();r.points[3].date=r.points[2].date;assert.throws(()=>inventorySummary(r,now));
});

test('Proof of verified source retrieval and generation chronology required',()=>{
  const now=new Date('2026-11-29T12:01:00Z');
  for(const patch of [{generated:'2026-11-30T12:00:00Z'},{generated:'2026-11-24T12:00:00Z'},{generated:null},{retrieved:null},{retrieved:'2026-11-28T12:00:00Z'},{retrieved:'2026-11-29T12:10:00Z'},{sha256:null},{sha256:'z'.repeat(64)},{error:'source unavailable'},{source:{...source,publisher:'Other'}},{source:{...source,seasonal_offsets_weeks:[51,104,157,209,261]}}])assert.throws(()=>inventorySummary({...fixture(),...patch},now));
  const unavailable={schema:1,source,generated:'2026-11-29T12:00:00Z',published:null,next_release:null,retrieved:null,sha256:null,error:'Official EIA source unavailable or not verified.',seasonal:null,points:[]};
  assert.equal(inventorySummary(unavailable,now).status,'unavailable');
  assert.throws(()=>inventorySummary({...unavailable,sha256:'a'.repeat(64)},now));
});

test('Unknown, inconsistent and overdue snapshot expiry cannot imply a current reading',()=>{
  const now=new Date('2026-11-29T12:01:00Z'),catalog={generated:'2026-11-29T12:00:00Z',expires:'2026-11-30T12:00:00Z'};
  assert.equal(inventorySnapshotStatus(catalog,now),'within-window');
  for(const patch of [{expires:null},{expires:'bad'},{expires:'2026-11-29T11:00:00Z'},{expires:catalog.generated},{expires:'2026-12-01T12:00:00Z'},{expires:'2026-11-30T12:00:00'},{generated:'2026-11-29T12:07:00Z'}])assert.equal(inventorySnapshotStatus({...catalog,...patch},now),'unverified');
  assert.equal(inventorySnapshotStatus(catalog,new Date('2026-11-30T12:01:00Z')),'expired');
  assert.equal(inventorySnapshotStatus({...catalog,expires:'2026-12-01T00:01:00Z'},new Date('2026-12-01T00:00:30Z')),'expired');
});
