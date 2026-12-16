import test from 'node:test';
import assert from 'node:assert/strict';
import {syntheticContextMarkers} from './browser/synthetic-catalog.mjs';
const base={schema:1,generated:'2026-12-16T12:00:00Z',release_id:'fake',expires:'2026-12-17T12:00:00Z',indicators:[{series_id:'DGS10'}],research_context_schema:2,treasury_curve_schema:1,corporate_valuation_schema:1,twse_valuation_schema:1,implied_erp_schema:1,wdi_equity_size_schema:1,future_optional_schema:1};
test('Synthetic catalogs advertise only explicitly mocked optional contexts',()=>{
  for(const markers of [{twse_valuation_schema:1},{corporate_valuation_schema:1,implied_erp_schema:1},{treasury_curve_schema:1},{wdi_equity_size_schema:1},{}]){
    const data=syntheticContextMarkers({...base},markers);
    assert.deepEqual(Object.fromEntries(Object.entries(data).filter(([key])=>key.endsWith('_schema'))),markers);
    for(const key of ['schema','generated','release_id','expires','indicators'])assert.equal(data[key],base[key]);
  }
});
test('Synthetic marker helper rejects an attempt to overwrite non-context fields',()=>{
  assert.throws(()=>syntheticContextMarkers({...base},{schema:2}));
  assert.throws(()=>syntheticContextMarkers({...base},{wdi_equity_size_schema:false}));
});
