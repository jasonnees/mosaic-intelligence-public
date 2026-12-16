import test from 'node:test';
import assert from 'node:assert/strict';
import {twseStatus,twseProvenance,TWSE_METADATA,TWSE_LISTINGS} from '../web/js/twse-valuation.js';

const now=Date.parse('2026-12-15T12:00:00Z');
const expiryAt=t=>new Date(t+36*3600000).toISOString();
const validExpiry=expiryAt(now);
const fixture=(generatedAt=now)=>({schema:1,generated:new Date(generatedAt).toISOString(),retrieved:new Date(generatedAt).toISOString(),trading_date:'2026-12-15',...TWSE_METADATA,source_sha256:'a'.repeat(64),source_row_count:3,error:null,
  listings:TWSE_LISTINGS.map(identity=>({...identity,listed:true,close_twd:2,pe:10,pb:2,yield_pct:0,dividend_year:2025,report_quarter:'2026Q3'}))});
test('TWSE freshness is Taipei-date age, not a current session claim',()=>{
  const data=fixture();
  assert.equal(twseStatus(data,now,validExpiry).status,'within_window');
  const day14=now+14*86400000, day15=day14+5*3600000;
  assert.equal(twseStatus(fixture(day14),day14,expiryAt(day14)).status,'within_window');
  assert.equal(twseStatus(fixture(day15),day15,expiryAt(day15)).status,'late');
  assert.equal(twseStatus(data,now+2*3600000,'2026-12-15T13:00:00Z').status,'late');
});
test('missing and malformed TWSE evidence is not current',()=>{
  const data=fixture();
  data.listings[0].pe=null;
  assert.equal(twseStatus(data,now,validExpiry).status,'partial');
  data.error='not verified';
  assert.throws(()=>twseStatus(data,now,validExpiry));
  data.error=null;
  data.trading_date='2026-12-16';
  assert.equal(twseStatus(data,now,validExpiry).status,'unavailable');
  data.trading_date='2026-02-30';
  assert.throws(()=>twseStatus(data,now,validExpiry));
  data.listings[0].code='9999';
  assert.throws(()=>twseStatus(data,now,validExpiry));
});

test('Taipei midnight skew cannot advertise a future trading date',()=>{
  const before=Date.parse('2026-12-15T15:59:00Z');
  const after=Date.parse('2026-12-15T16:00:00Z');
  const data=fixture(before);
  data.retrieved=new Date(after).toISOString();
  data.trading_date='2026-12-16';
  assert.deepEqual(twseStatus(data,before,expiryAt(before)),{status:'unavailable',age:-1});
  assert.deepEqual(twseStatus(data,after,expiryAt(before)),{status:'within_window',age:0});
});

test('same-generation malformed listing values cannot receive a healthy status',()=>{
  for(const [key,val] of [['close_twd',0],['pe',-1],['pb',0],['pe','10'],['pe',NaN],
    ['yield_pct',-1],['yield_pct','1.5'],['report_quarter','2026Q4'],['report_quarter',null],
    ['report_quarter','2026Q0'],['dividend_year',2027],['dividend_year',null],['dividend_year','2025'],
    ['listed',false]]){
    const data=fixture();
    data.listings[0][key]=val;
    assert.throws(()=>twseStatus(data,now,validExpiry),key+' '+String(val));
  }
  const missing=fixture();
  missing.listings[0].pe=null;
  assert.equal(twseStatus(missing,now,validExpiry).status,'partial');
  missing.listings[0].listed=false;
  for(const key of ['close_twd','pe','pb','yield_pct','dividend_year','report_quarter'])missing.listings[0][key]=null;
  assert.equal(twseStatus(missing,now,validExpiry).status,'partial');
});
test('missing or invalid expiry cannot identify current evidence',()=>{
  const data=fixture();
  for(const expiry of [null,undefined,'not-a-date','2026-12-16T00:00:00','2026-12-20T00:00:00Z','2026-12-15T11:00:00Z']){
    assert.equal(twseStatus(data,now,expiry).status,'unavailable');
  }
  data.trading_date='2026-12-13';
  assert.throws(()=>twseStatus(data,now,validExpiry));
});

test('retrieval and release timestamps must be credible and precede displayed evidence',()=>{
  let data=fixture();
  for(const retrieved of [null,'invalid','2026-12-14T08:00:00Z','2026-12-15T12:03:00Z','2026-12-15T12:00:00']){
    data.retrieved=retrieved;
    assert.equal(twseStatus(data,now,validExpiry).status,'unavailable');
  }
  data=fixture(Date.parse('2026-12-14T14:00:00Z'));
  // Old retrieval predates the trading date in Taipei, despite assessment on that trading date.
  assert.equal(twseStatus(data,now,expiryAt(Date.parse(data.generated))).status,'unavailable');
  data=fixture();data.generated=null;
  assert.equal(twseStatus(data,now,validExpiry).status,'unavailable');
});

test('unavailable provenance is withheld while dated stale observations retain real dates',()=>{
  const data=fixture();
  data.source_row_count=3;
  const later=now+48*3600000;
  assert.deepEqual(twseProvenance(data,twseStatus(data,later,validExpiry)),{
    tradingDate:data.trading_date,retrieved:data.retrieved,age:2,sourceRows:3});
  data.retrieved=new Date(later).toISOString();
  assert.deepEqual(twseProvenance(data,twseStatus(data,now,validExpiry)),{
    tradingDate:null,retrieved:null,age:null,sourceRows:null});
  data.retrieved=fixture().retrieved;
  data.trading_date='2026-12-16';
  assert.deepEqual(twseProvenance(data,twseStatus(data,now,validExpiry)),{
    tradingDate:null,retrieved:null,age:null,sourceRows:null});
});

test('strict approved schema, fixed identities, digest and source coverage',()=>{
  for(const mutate of [
    p=>delete p.source_sha256,p=>p.source_sha256='unknown',p=>p.source_row_count=2,
    p=>p.source_url='https://example.com',p=>p.attribution='spoof',p=>p.method='spoof',
    p=>p.listings[0].name='Spoofed',p=>p.listings[0].source_name='Spoofed',p=>p.extra=1,
    p=>p.listings[0].extra=1,p=>p.error='failure',p=>p.trading_date=null
  ]){
    const data=fixture();mutate(data);assert.throws(()=>twseStatus(data,now,validExpiry));
  }
  const failed=fixture();
  Object.assign(failed,{error:'No source',trading_date:null,retrieved:null,source_sha256:null,source_row_count:0});
  failed.listings=TWSE_LISTINGS.map(identity=>({...identity,listed:false,close_twd:null,pe:null,pb:null,yield_pct:null,dividend_year:null,report_quarter:null}));
  assert.equal(twseStatus(failed,now,validExpiry).status,'unavailable');
  failed.listings[0].pe=10;
  assert.throws(()=>twseStatus(failed,now,validExpiry));
});
