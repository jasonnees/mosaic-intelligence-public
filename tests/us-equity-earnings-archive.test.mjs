import test from 'node:test';
import assert from 'node:assert/strict';
import {ANNUAL_SOURCE,ANNUAL_ROWS,annualEarningsArchive} from '../web/js/us-equity-earnings-archive.js';

test('pinned annual exhibit retains each exact authored aggregate, count and source vintage',()=>{
  assert.deepEqual(annualEarningsArchive().map(r=>[r.date,r.firms,r.multiple]),[
    ['2023-01-05',7165,19.859941551758705],
    ['2024-01-05',6481,29.340768012728674],
    ['2025-01-05',6062,32.70109629763277],
    ['2026-01-05',5994,34.21901693603695],
  ]);
  assert.equal(ANNUAL_SOURCE.checked,'2026-12-16');
  assert.ok(Object.isFrozen(ANNUAL_ROWS)&&ANNUAL_ROWS.every(Object.isFrozen));
  assert.ok(ANNUAL_ROWS.every(r=>r.date<ANNUAL_SOURCE.checked));
});

test('fixed exhibit refuses gaps, wrong dates, values or provenance',()=>{
  const copies=()=>structuredClone(ANNUAL_ROWS);
  for(const mutate of [
    (r)=>r.pop(),(r)=>r.reverse(),(r)=>r[0].date='2022-01-05',(r)=>r[0].date='2023-01-01',
    (r)=>r[0].multiple=NaN,(r)=>r[0].multiple=null,(r)=>r[0].multiple=0,(r)=>r[0].firms=1.2,
    (r)=>r[0].source='https://example.org/pedata22.xls',(r)=>r[0].source=r[1].source,
    (r)=>r[0].sha256='',(r)=>r[0].bytes=0,(r)=>r[0].extra='unsupported'
  ]){
    const rows=copies();mutate(rows);assert.equal(annualEarningsArchive(rows),null);
  }
});
