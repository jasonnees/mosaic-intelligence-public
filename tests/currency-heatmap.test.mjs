import test from 'node:test';
import assert from 'node:assert/strict';
import {currencyHeatmap,currencyHeatmapRows,CURRENCY_HEATMAP_CODES} from '../web/js/currency-heatmap.js';
import {currencyHeatmapFixture} from './fixtures/currency-heatmap.mjs';

const calculate=f=>currencyHeatmap(f.data,f.catalog,f.data.sources,f.data.watches.currencies,f.now);
const cell=(m,code,h)=>m.rows.find(r=>r.code===code).cells.find(c=>c.h===h);
test('currency matrix cross-checks exact horizons, real zero, signs and coverage',()=>{
  const f=currencyHeatmapFixture(),m=calculate(f);
  assert.equal(m.rows.length,12);assert.equal(m.total,24);assert.equal(m.available,7);
  assert.ok(Math.abs(cell(m,'GBP',30).value+10)<1e-10);
  assert.ok(Math.abs(cell(m,'GBP',90).value-12.5)<1e-10);
  assert.equal(cell(m,'JPY',30).value,0);
  assert.equal(cell(m,'CHF',90).value,null);
  assert.equal(cell(m,'AUD',30).value,null);
  assert.equal(cell(m,'MXN',30).value,null);
  assert.equal(m.rows[0].quote,'EUR per USD');
  assert.equal(cell(m,'GBP',90).from,f.data.watches.currencies[1].comparison_dates[90]);
  assert.equal(cell(m,'GBP',90).to,f.data.watches.currencies[1].observed_at);
  assert.ok(Math.abs(m.magnitude-20)<1e-10);
  const exported=currencyHeatmapRows(m);
  assert.equal(exported.length,24);assert.ok(exported.every(r=>r.Publisher==='European Central Bank'));
  assert.equal(exported.find(r=>r.Currency==='JPY'&&r['Target horizon (days)']===30)['Change (%)'],0);
  assert.equal(exported.find(r=>r.Currency==='CHF'&&r['Target horizon (days)']===90)['Change (%)'],null);
  assert.deepEqual(m.rows.map(r=>r.code),CURRENCY_HEATMAP_CODES);
});
test('withhold expired, offline, future, or mismatched snapshots',()=>{
  for(const change of [
    f=>f.catalog.expires=new Date(+f.now-1000).toISOString(),
    f=>f.catalog.mode='offline',
    f=>f.catalog.generated=new Date(+f.now+3600000).toISOString(),
    f=>f.data.generated='different',
    f=>f.catalog.expires=new Date(+f.now+3*86400000).toISOString(),
  ]){
    const f=currencyHeatmapFixture();change(f);assert.equal(calculate(f).available,0);
  }
});
test('reject wrong comparison dates or values without losing the independently verified horizon',()=>{
  const f=currencyHeatmapFixture(),g=f.data.watches.currencies[1];
  g.comparison_dates[90]=g.comparison_dates[30];
  assert.equal(cell(calculate(f),'GBP',90).value,null);assert.notEqual(cell(calculate(f),'GBP',30).value,null);
  g.change_30d_pct=123;
  assert.equal(cell(calculate(f),'GBP',30).value,null);
});
test('withhold invalid source identity, retrieval, duplicate histories and mismatching latest values',()=>{
  for(const change of [
    f=>f.data.sources[1].source_url='https://example.com',
    f=>f.data.sources[1].retrieval_status='unavailable',
    f=>f.data.sources[1].retrieved='2001-01-01',
    f=>f.data.watches.currencies[1].quote='USD per GBP',
    f=>f.data.watches.currencies[1].latest=666,
    f=>f.data.sources.push({...f.data.sources[1]}),
    f=>f.data.series.currencies.GBP.splice(1,0,{...f.data.series.currencies.GBP[0]}),
    f=>f.data.series.currencies.GBP[0].value=0,
  ]){
    const f=currencyHeatmapFixture();change(f);const m=calculate(f);
    assert.equal(cell(m,'GBP',30).value,null);assert.equal(cell(m,'GBP',90).value,null);
    assert.equal(cell(m,'JPY',30).value,0);
  }
});
