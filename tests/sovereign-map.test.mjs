import test from 'node:test';
import assert from 'node:assert/strict';
import {sovereignMap,sovereignMapRows} from '../web/js/sovereign-map.js';
import {sovereignMapFixture} from './fixtures/sovereign-map.mjs';

const model=f=>sovereignMap(f.data,f.catalog,f.now);
const row=(m,code)=>m.tiles.find(r=>r.code===code);
test('Same-quarter BIS comparison shows exact ratios, fixed bands and coverage',()=>{
  const f=sovereignMapFixture(),m=model(f);
  assert.equal(m.date,f.latest);assert.equal(m.available,6);assert.equal(m.total,8);
  assert.deepEqual(m.tiles.map(r=>r.code),['CA','US','GB','DE','FR','CN','JP','AU']);
  assert.equal(row(m,'CA').value,0);assert.equal(row(m,'CA').band,'under50');
  assert.equal(row(m,'GB').band,'under100');assert.equal(row(m,'DE').band,'under150');
  assert.equal(row(m,'FR').band,'under200');assert.equal(row(m,'CN').band,'over200');
  assert.equal(row(m,'JP').value,null);assert.equal(row(m,'JP').date,f.prior);
  assert.equal(row(m,'JP').status,'Different latest quarter');
  assert.equal(row(m,'AU').status,'Not current');assert.equal(row(m,'AU').value,null);
  const csv=sovereignMapRows(m);
  assert.equal(csv.length,8);assert.equal(csv[0]['Debt / GDP (%)'],0);
  assert.equal(csv[6]['Debt / GDP (%)'],null);assert.equal(csv[6]['Map quarter end'],f.latest);
  assert.equal(csv[6]['Latest verified quarter end'],f.prior);
  assert.match(csv[0].Dataset,/WS_TC 2.0/);assert.match(csv[0].Publisher,/BIS/);
  assert.match(csv[0].Source,/Q\.CA\.G\.A\.N\.770\.A$/);
});
test('Withhold noncurrent snapshots and unqualified source transports',()=>{
  for(const change of [
    f=>{f.catalog.mode='offline';},f=>{f.catalog.expires=new Date(+f.now-1).toISOString();},
    f=>{f.data.generated='2020-01-01T00:00:00Z';},f=>{f.catalog.expires='not a date';},
    f=>{f.data.transport='unknown';},f=>{f.data.schema=2;},
  ]){
    const f=sovereignMapFixture();change(f);const m=model(f);
    assert.equal(m.available,0);assert.equal(m.date,null);
    assert.ok(m.tiles.every(r=>r.value===null&&r.band==='missing'));
  }
});
test('Identity, observation integrity, duplicates, suppression and freshness fail closed',()=>{
  for(const change of [
    m=>{m.publisher='wrong';},m=>{m.unit='USD';},m=>{m.source_sha256=null;},m=>{m.error='Unavailable';},
    m=>{m.retrieved='2020-01-01T00:00:00Z';},m=>{m.freshness_budget_days=999;},
    m=>{m.points.at(-1).value=null;},m=>{m.points.at(-1).value=-1;},
    m=>{m.points.at(-1).date='2026-10-01';m.latest_observation='2026-10-01';},
    m=>{m.points.reverse();},m=>{m.status='late';},
  ]){
    const f=sovereignMapFixture();change(f.data.metrics[0]);const m=model(f);
    assert.equal(m.available,5);assert.equal(row(m,'CA').value,null);assert.equal(row(m,'CA').band,'missing');
  }
  const f=sovereignMapFixture();f.data.metrics.push({...f.data.metrics[0]});
  assert.equal(row(model(f),'CA').status,'Duplicate source record');
});
test('Source capture must be coherent; bulk transport is the same definition',()=>{
  const f=sovereignMapFixture();f.data.metrics[0].source_sha256='f'.repeat(64);
  assert.equal(model(f).available,0);assert.equal(row(model(f),'CA').status,'Source capture mismatch');
  const bulk=sovereignMapFixture();bulk.data.transport='BIS compact bulk';
  assert.equal(model(bulk).available,6);assert.equal(model(bulk).transport,'BIS compact bulk');
});
