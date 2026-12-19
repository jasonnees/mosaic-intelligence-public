import test from 'node:test';
import assert from 'node:assert/strict';
import {historicalReading,tradeHeading} from '../web/js/reading-archive.js';

const generated='2026-12-19T00:00:00Z',now=Date.parse(generated);
const row={generated:'2026-12-18T00:00:00Z',retrieved:'2026-12-18T00:01:00Z',observed:'2026-10-01',value:123,payload_sha256:'e'.repeat(64)};
function reading(patch={},id='BOPTEXP'){
  return historicalReading({generated,mode:'scheduled',reading_archive:{[id]:{...row,...patch}}},id,now);
}

test('only dated older evidence for allowed series appears in the archive',()=>{
  assert.equal(reading().value,123);
  for(const id of ['SP500','portwatch:chokepoint1','MORTGAGE30US','__proto__'])assert.equal(reading({},id),null);
  for(const patch of [{generated},{retrieved:'2027-12-18T00:00:00Z'},{observed:'2026-10-02'},{observed:'2026-12-01'},
    {payload_sha256:''},{value:Infinity},{value:'123'},{watch:'current'}])assert.equal(reading(patch),null);
});

test('trade comparisons require current, same-month sources and honor equal values',()=>{
  const date=row.observed;
  const sources=['exports','imports'].map(kind=>({id:'trade:'+kind,status:'current',latest_observation:date}));
  const trade={exports:[{date,value_millions:1}],imports:[{date,value_millions:2}]};
  const title=()=>tradeHeading(trade,sources);
  assert.match(title(),/imports exceed exports · 2026-10/);
  trade.exports[0].value_millions=2;
  assert.match(title(),/exports equal imports/);
  trade.exports[0].value_millions=3;
  assert.match(title(),/exports exceed imports/);
  sources[0].status='late';
  assert.equal(title(),'U.S. goods and services trade');
  sources[0].status='current';
  trade.exports[0].date=sources[0].latest_observation='2026-09-01';
  assert.equal(title(),'U.S. goods and services trade');
});
