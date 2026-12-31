import test from 'node:test';
import assert from 'node:assert/strict';
import {twseScatter,twseScatterRows} from '../web/js/twse-scatter.js';
import {twseScatterFixture} from './fixtures/twse-scatter.mjs';
const model=f=>twseScatter(f.data,f.catalog,+f.now);
test('A selected local-listing scatter uses paired multiples on the same session and latest report quarter',()=>{
  const f=twseScatterFixture(),m=model(f);
  assert.equal(m.available,2);assert.equal(m.total,3);
  assert.equal(m.trading,f.trading);assert.equal(m.quarter,f.latest);
  assert.deepEqual(m.points.map(p=>[p.pe,p.pb,p.codes]),[[10,2,['2330']],[24,8,['2317']]]);
  assert.equal(m.rows[2].status,'Different report quarter');assert.equal(m.rows[2].pe,null);
  const rows=twseScatterRows(m);
  assert.equal(rows[0]['P/E (times)'],10);assert.equal(rows[2]['Report quarter'],f.prior);
  assert.equal(rows[2]['Scatter report quarter'],f.latest);assert.equal(rows[2]['P/B (times)'],null);
  assert.match(rows[0].Attribution,/Open Government Data License/);
  assert.match(rows[0].Dataset,/11764/);
});
test('Unavailable pairs and partial unrelated fields are treated separately; at least two pairs needed',()=>{
  const f=twseScatterFixture();f.data.listings[1].pb=null;const m=model(f);
  assert.equal(m.available,1);assert.equal(m.points.length,0);
  assert.equal(m.rows[1].status,'Paired multiples unavailable');
  const partial=twseScatterFixture();partial.data.listings[0].yield_pct=null;
  assert.equal(model(partial).available,2);
});
test('Duplicate coordinates are grouped with exact issuer identities, not visually overlaid',()=>{
  const f=twseScatterFixture();Object.assign(f.data.listings[1],{pe:10,pb:2});
  const m=model(f);assert.equal(m.available,2);assert.equal(m.points.length,1);
  assert.deepEqual(m.points[0].codes,['2330','2317']);assert.equal(m.rows.length,3);
});
test('Stale, malformed, unsupported, or inconsistent release data are never plotted or exported as values',()=>{
  for(const change of [
    f=>{f.catalog.mode='offline';},f=>{f.catalog.expires=new Date(+f.now-1).toISOString();},
    f=>{f.catalog.release_id='missing';},f=>{delete f.catalog.twse_valuation_schema;},
    f=>{f.catalog.generated='2020-01-01T00:00:00Z';},
    f=>{f.data.listings[0].pe=0;},f=>{f.data.listings[0].pb=-1;},f=>{f.data.listings[0].name='Spoof';},
    f=>{f.data.retrieved=new Date(+f.now+3600000).toISOString();},
  ]){
    const f=twseScatterFixture();change(f);const m=model(f);
    assert.equal(m.available,0);assert.equal(m.points.length,0);
    assert.ok(m.rows.every(r=>r.pe===null&&r.pb===null));assert.equal(m.trading,null);
  }
});
