import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MARKET_HISTORY_HOLD,MARKET_HISTORY_SOURCE,marketHoldMarked,verifiedTeachingHistory} from '../web/js/market-history-rights.js';
const get=()=>JSON.parse(readFileSync(new URL('../web/data/history.json',import.meta.url)));
test('all held daily paths explicitly empty, macro evidence remains intact',()=>{
  const h=get();assert.equal(verifiedTeachingHistory(h),true);
  assert.equal(marketHoldMarked(h),true);assert.deepEqual(h.manifest.sources.market,MARKET_HISTORY_SOURCE);
  assert.equal(h.cases.length,12);
  for(const c of h.cases)for(const v of Object.values(c.variants)){
    assert.deepEqual(v.market,[]);assert.ok(v.evidence.length);assert.ok(Object.keys(v.indicators).length);
  }
  const dff=h.cases.find(x=>x.id==='volcker').variants.full.indicators.DFF;
  assert.ok(dff.points.length);assert.ok(dff.definition.reference_rate_rights.notice);
});
test('markers, source metadata, exact variants, and former raw/derived aliases fail closed',()=>{
  for(const alter of [
    h=>delete h[MARKET_HISTORY_HOLD],
    h=>h[MARKET_HISTORY_HOLD]=true,
    h=>delete h.manifest[MARKET_HISTORY_HOLD],
    h=>h.manifest.sources.market.retrieved_at='2026-12-17T00:00:00Z',
    h=>h.manifest.files['market.csv.gz']='0'.repeat(64),
    h=>delete h.cases[0].variants.full.market,
    h=>h.cases.at(-1).variants.pre.market=[{date:'2026-12-01',return_pct:987654321}],
    h=>h.cases.at(-1).variants.pre.wealth=[987654321],
    h=>h.cases[0].variants.full.indicators.OTHER={definition:{},points:[]},
    h=>h.cases[0].variants.full.indicators[Object.keys(h.cases[0].variants.full.indicators)[0]].points[0].drawdown_pct=987654321,
    h=>h.cases[0].variants.full.indicators[Object.keys(h.cases[0].variants.full.indicators)[0]].points[0].value=[987654321],
    h=>h.cases.pop(),
    h=>h.cases.at(-1).id=h.cases[0].id,
    h=>h.cases[0].archives.push({series_id:'DFF',return_pct:987654321}),
  ]){const h=get();alter(h);assert.equal(verifiedTeachingHistory(h),false);}
  assert.equal(marketHoldMarked({[MARKET_HISTORY_HOLD]:'1'}),false);
  assert.equal(marketHoldMarked({[MARKET_HISTORY_HOLD]:true}),false);
});
