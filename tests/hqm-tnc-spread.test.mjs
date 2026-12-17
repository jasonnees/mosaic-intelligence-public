import test from 'node:test';
import assert from 'node:assert/strict';
import {HQM_TNC_SOURCE,HQM_TNC_EXHIBIT,hqmTncSpread} from '../web/js/hqm-tnc-spread.js';

test('frozen Treasury month-end spot spread uses matching maturities and all 33 source months',()=>{
  const r=hqmTncSpread();
  assert.deepEqual([r.firstMonth,r.latestMonth,r.priorEnd,r.coverage,r.n],['2024-03','2026-11','2026-10',33,32]);
  assert.deepEqual(r.readings,[
    {years:5,hqm:5.43,tnc:4.77,current:66,median:55,percentile:96.875},
    {years:10,hqm:5.88,tnc:4.93,current:95,median:83,percentile:81.25},
    {years:20,hqm:6.35,tnc:5.54,current:81,median:78,percentile:68.75},
    {years:30,hqm:6.75,tnc:5.39,current:136,median:100.5,percentile:98.4375},
  ]);
  assert.equal(HQM_TNC_SOURCE.checked,'2026-12-16');
  assert.deepEqual(HQM_TNC_SOURCE.hqm,{url:'https://home.treasury.gov/system/files/226/hqmeom_24_28.xls',bytes:73216,sha256:'b87130e49820b895742d21767f9771799c631cc4e92e4504ac5159a564385a01'});
  assert.deepEqual(HQM_TNC_SOURCE.tnc,{url:'https://home.treasury.gov/system/files/226/tnceom_23_27.xlsx',bytes:45419,sha256:'a0026be23ada7969260119ff8429224bd80ff2dd87bd5c3c456fc252f2df9031'});
  assert.ok(Object.isFrozen(HQM_TNC_EXHIBIT)&&Object.isFrozen(HQM_TNC_EXHIBIT.rows)&&HQM_TNC_EXHIBIT.rows.every(Object.isFrozen));
});

test('fixed paired exhibit refuses any missing, duplicate, malformed or mismatched observation',()=>{
  for(const mutate of [
    d=>d.rows.pop(),d=>d.rows.reverse(),d=>d.rows[0][0]='2024-02',
    d=>d.rows[2][0]=d.rows[1][0],d=>d.rows[0][1]=null,d=>d.rows[0][1]=NaN,
    d=>d.rows[0][1]=1.1,d=>d.rows[0].pop(),d=>d.rows.at(-1)[1]++,
    d=>d.latestHQM[0]=NaN,d=>d.latestTNC[0]=0,d=>d.latestHQM.pop(),d=>d.extra=true,
  ]){
    const copy=structuredClone(HQM_TNC_EXHIBIT);mutate(copy);
    assert.equal(hqmTncSpread(copy),null);
  }
});

test('prior sample excludes the latest observation and midpoint rank handles all ties',()=>{
  const copy=structuredClone(HQM_TNC_EXHIBIT);
  for(const r of copy.rows)r[1]=66;
  const r=hqmTncSpread(copy);
  assert.equal(r.readings[0].median,66);
  assert.equal(r.readings[0].percentile,50);
  assert.equal(r.n,32);
});
