import test from 'node:test';
import assert from 'node:assert/strict';
import {erpSummary,ERP_METADATA} from '../web/js/implied-erp.js';
const now=new Date('2026-12-16T12:00:00Z');
function fixture(){
  const generated=now.toISOString(),catalog={generated,expires:'2026-12-17T12:00:00Z'},points=[];
  for(let d=new Date('2008-09-01');d<=new Date('2026-12-01');d.setUTCMonth(d.getUTCMonth()+1)){
    const date=d.toISOString().slice(0,10);
    points.push({date,value:date<'2016-01-01'?null:date==='2026-12-01'?5:4});
  }
  return {catalog,payload:{schema:1,generated,...ERP_METADATA,points,retrieved:generated,source_sha256:'a'.repeat(64),error:null}};
}
const run=(f,clock=now)=>erpSummary(f.payload,f.catalog,clock);
test('separate model history, exact calendar, prior-only median/rank',()=>{
  const r=run(fixture());
  assert.equal(r.status,'within_window');assert.deepEqual(r.latest,{date:'2026-12-01',value:5});
  assert.deepEqual(r.reference,{n:131,first:'2016-01-01',last:'2026-11-01',median:4,percentile:100});
});
test('gap, stale release, or trailing null suppress reference but preserve last reported date',()=>{
  const f=fixture();f.payload.points[100].value=null;
  assert.equal(run(f).status,'partial');assert.equal(run(f).reference,null);
  f.payload.points.at(-1).value=null;
  assert.equal(run(f).latest.date,'2026-11-01');
  assert.equal(run(f,new Date('2026-12-18')).status,'late');
  assert.equal(run(f,new Date('2026-12-18')).reference,null);
});
test('wrong release/source/digest, unapproved columns or calendar are rejected',()=>{
  for(const change of [
    f=>f.payload.generated='2026-12-16T10:00:00Z',f=>f.payload.source_url='https://example.invalid',
    f=>f.payload.points[100].value='5%',f=>f.payload.points[0].value=4,f=>f.payload.points[100].date=f.payload.points[99].date,
    f=>f.payload.points[100].raw_price=100,f=>f.payload.source_sha256='fake'
  ]){
    const f=fixture();change(f);assert.throws(()=>run(f),/Unverified/);
  }
});
test('unavailable source is explicit and cannot publish readings',()=>{
  const f=fixture();Object.assign(f.payload,{error:'Unavailable',points:[],retrieved:null,source_sha256:null});
  assert.equal(run(f).status,'unavailable');
  f.payload.points=[{date:'2008-09-01',value:4}];assert.throws(()=>run(f),/Unverified/);
});

test('strict zoned timestamps reject impossible calendar dates, malformed time and invalid viewing clock',()=>{
  for(const v of ['2026-02-30T12:00:00Z','2026-11-31T12:00:00Z','2026-12-16T24:00:00Z','2026-12-16T12:00:60Z','2026-12-16T12:00:00','2026-12-16T12:00:00+24:00',null]){
    const f=fixture();f.payload.generated=f.catalog.generated=v;
    assert.throws(()=>run(f),/Unverified/);
    const r=fixture();r.payload.retrieved=v;
    assert.throws(()=>run(r),/Unverified/);
  }
  for(const clock of [new Date(NaN),null,{}])assert.throws(()=>run(fixture(),clock),/Unverified/);
  const future=fixture();
  future.catalog.generated=future.payload.generated=future.payload.retrieved='2026-12-16T12:05:01Z';
  assert.throws(()=>run(future),/Unverified/);
  const valid=fixture();
  valid.catalog.generated=valid.payload.generated=valid.payload.retrieved='2026-12-16T06:00:00.000123-06:00';
  assert.equal(run(valid).status,'within_window');
});

test('missing, invalid, reversed or oversized expiry withholds rank, and stale coverage stays explicit',()=>{
  for(const expiry of [undefined,null,'2026-11-31T00:00:00Z','2026-12-16T12:00:00Z','2026-12-15T12:00:00Z','2026-12-18T00:00:00.001Z','2027-01-01T00:00:00Z','2026-12-17T12:00:00']){
    const f=fixture();f.catalog.expires=expiry;f.payload.points[100].value=null;
    const r=run(f);
    assert.equal(r.status,'late');assert.equal(r.reference,null);assert.equal(r.missing,1);
  }
  const f=fixture();f.catalog.expires='2026-12-18T00:00:00Z';
  assert.equal(run(f).status,'within_window');
});
