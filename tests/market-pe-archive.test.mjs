import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {MARKET_PE_CSV,MARKET_PE_SOURCE,marketPeArchive} from '../web/js/market-pe-archive.js';

test('T36 preserves the exact June announcement and the three reported months',async()=>{
  const s=MARKET_PE_SOURCE,digest=createHash('sha256').update(MARKET_PE_CSV).digest('hex');
  assert.equal(digest,'4072279f758a2dc46481272e4705379415cf513ff7701a60ed268710ec41e583');
  assert.equal(Buffer.byteLength(MARKET_PE_CSV),325);
  assert.equal(s.sha256,digest);
  assert.equal(s.announcement,'2026-06-22');
  assert.equal(s.retrieved,'2026-12-18');
  assert.equal(s.csv,'https://stat.fsc.gov.tw/api/v1/public/datasets/103937/export');
  assert.deepEqual(MARKET_PE_CSV.trim().split('\n').slice(1).map(line=>line.split(',').slice(2,4)),[
    ['20260622','202602'],['20260622','202603'],['20260622','202604']
  ]);
  // Independent transcription in source order. Taiwan March and April also
  // match 本益比 in the bureau's separate T24 file, dataset 104039.
  const rows=await marketPeArchive();
  assert.deepEqual(rows.map(r=>[r.market,...r.values]),[
    ['Shanghai',17.09,16.10,16.97],['London',17.72,16.67,16.51],
    ['Singapore',15.25,14.95,15.69],['Japan',21.80,19.20,20.40],
    ['Shenzhen',34.42,30.32,32.68],['New York',27.46,26.24,27.56],
    ['Taiwan',27.46,24.18,29.25],['Nasdaq',24.73,21.86,15.56],
    ['Korea',26.04,21.01,27.36],['Hong Kong',15.61,13.36,13.30]
  ]);
});

test('any altered market, month, value, missing field or encoding suppresses the archive',async()=>{
  for(const bad of [null,MARKET_PE_CSV.slice(1),MARKET_PE_CSV.replace('上海','臺灣'),
    MARKET_PE_CSV.replace('202604','202605'),MARKET_PE_CSV.replace('15.56','15.57'),
    MARKET_PE_CSV.replace('15.56',''),MARKET_PE_CSV.replaceAll('\n','\r\n')])
    assert.equal(await marketPeArchive(bad),null);
});
