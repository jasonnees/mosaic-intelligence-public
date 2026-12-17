import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {syntheticContextMarkers} from './browser/synthetic-catalog.mjs';
import {fetchSnapshot,snapshotPath,verifyCatalogAddress} from '../web/js/release-data.js';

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

// An explicitly synthetic fixture can inherit any number of optional markers
// from the production catalog, but cannot manufacture their matching payloads.
const generated='2026-12-16T20:00:00Z';
const release_id=createHash('sha256').update(generated).digest('hex');
const original={
  schema:1,generated,release_id,expires:'2026-12-17T20:00:00Z',
  indicators:[{series_id:'VIXCLS'}],research_context_schema:2,treasury_curve_schema:1,
  real_dollar_schema:1,fhfa_housing_schema:1,treasury_cash_schema:1,private_credit_schema:1
};

test('legacy synthetic fixtures remove inherited markers but preserve the base catalog fields',async()=>{
  const fixture=structuredClone(original);
  delete fixture.release_id;
  // Without isolation, the real-dollar marker correctly rejects this catalog.
  await assert.rejects(verifyCatalogAddress(fixture),e=>e.reason==='real-dollar-address-required');
  const expected={schema:1,generated,expires:original.expires,indicators:original.indicators};
  assert.deepEqual(syntheticContextMarkers(fixture),expected);
  assert.deepEqual(await verifyCatalogAddress(fixture),expected);
  assert.equal(snapshotPath('macro',fixture),'/data/macro.json');
  assert.equal(original.real_dollar_schema,1);
  assert.equal(original.release_id,release_id);
});

test('addressed synthetic views retain their pointer; declared context is explicit',async()=>{
  const fixture=syntheticContextMarkers(structuredClone(original),{real_dollar_schema:1});
  assert.deepEqual(Object.keys(fixture).filter(k=>k.endsWith('_schema')),['real_dollar_schema']);
  await verifyCatalogAddress(fixture);
  assert.equal(snapshotPath('real-dollar-index',fixture),'/data/releases/'+release_id+'/real-dollar-index.json');
  const paths=[];
  const payload={generated,points:[]};
  assert.deepEqual(await fetchSnapshot('real-dollar-index',fixture,async path=>{
    paths.push(path);return {ok:true,json:async()=>payload};
  }),payload);
  assert.deepEqual(paths,['/data/releases/'+release_id+'/real-dollar-index.json']);
  // Deliberately malformed new-marker tests keep the strict production guard.
  const invalid={...fixture};delete invalid.release_id;
  await assert.rejects(verifyCatalogAddress(invalid),e=>e.reason==='real-dollar-address-required');
  await assert.rejects(fetchSnapshot('real-dollar-index',invalid,async path=>{
    paths.push(path);throw Error('Unexpected network request');
  }),e=>e.reason==='real-dollar-address-required');
  assert.equal(paths.length,1);
  await assert.rejects(verifyCatalogAddress({...fixture,release_id:'0'.repeat(64)}),e=>e.reason==='catalog-pointer-mismatch');
});

test('explicit synthetic legacy context keeps only its mocked schema marker',async()=>{
  const fixture=structuredClone(original);delete fixture.release_id;
  syntheticContextMarkers(fixture,{research_context_schema:1});
  assert.deepEqual(Object.keys(fixture).filter(k=>k.endsWith('_schema')),['research_context_schema']);
  await verifyCatalogAddress(fixture);
  assert.equal(snapshotPath('household-stress',fixture),'/data/household-stress.json');
  assert.throws(()=>syntheticContextMarkers(fixture,{real_dollar_schema:true}),/Invalid synthetic context marker/);
});

test('Synthetic optional-context isolation cannot remove or overwrite the daily-market rights hold',()=>{
  const fixture={...base,market_history_publication_hold:1,real_dollar_schema:1};
  assert.equal(syntheticContextMarkers(fixture,{real_dollar_schema:1}).market_history_publication_hold,1);
  assert.throws(()=>syntheticContextMarkers(fixture,{market_history_publication_hold:2}));
  assert.equal(fixture.market_history_publication_hold,1);
});
