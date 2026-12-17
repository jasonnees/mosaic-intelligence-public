import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {referenceRateRights,referenceRateRows,referenceRateIds,referenceRateTableRows} from '../web/js/nyfed-reference-rights.js';
import {toCSV} from '../web/js/model.js';

test('exact reviewed NY Fed reference-rate metadata, including distinct DFF lineage',()=>{
  assert.deepEqual(referenceRateIds,['SOFR','DFF']);
  for(const [id,name,publisher] of [['SOFR','Secured Overnight Financing Rate (SOFR)','sofr'],['DFF','Effective Federal Funds Rate (EFFR)','effr']]){
    const rights=referenceRateRights(id);
    assert.deepEqual(Object.keys(rights),['notice','terms_url','source_lineage','publisher_url']);
    assert.equal(rights.notice,`The ${name} is subject to the Terms of Use posted at newyorkfed.org. The New York Fed is not responsible for publication of the ${name} by Mosaic Income, does not endorse any particular republication, and has no liability for your use.`);
    assert.equal(rights.terms_url,'https://www.newyorkfed.org/privacy/termsofuse');
    assert.equal(rights.publisher_url,`https://www.newyorkfed.org/markets/reference-rates/${publisher}`);
  }
  assert.match(referenceRateRights('DFF').source_lineage,/Board H\.15 via FRED \(DFF\), Daily, 7-Day.*prior business day.*March 1, 2016.*FR 2420 volume-weighted median.*earlier DFF observations use the volume-weighted mean of brokered trades/);
  assert.equal(referenceRateRights('SOFR').source_lineage,'Federal Reserve Bank of New York, via FRED (SOFR).');
  for(const id of ['DGS10','VIXCLS','GACDISA066MSFRBNY',undefined,null,'constructor','__proto__'])assert.equal(referenceRateRights(id),null);
});
test('readings, history, historical evidence, and archive CSV preserve data with exact notice and source terms for just applicable rows',()=>{
  const rows=[{Series:'SOFR',Value:123,'Publisher notice':'old bogus notice'},{Series:'DGS10',Value:456},{series_id:'DFF',Value:789}];
  const enriched=referenceRateRows(rows);
  assert.equal(enriched[0].Value,123);assert.equal(enriched[2].Value,789);
  assert.deepEqual(enriched[1],rows[1]);
  for(const [n,id] of [[0,'SOFR'],[2,'DFF']]){
    const rights=referenceRateRights(id);
    assert.equal(enriched[n]['Publisher notice'],rights.notice);
    assert.equal(enriched[n]['Publisher terms'],rights.terms_url);
    assert.equal(enriched[n]['Source lineage'],rights.source_lineage);
    assert.equal(enriched[n]['Publisher source'],rights.publisher_url);
  }
  assert.ok(toCSV(enriched).includes(referenceRateRights('SOFR').notice));
  assert.ok(toCSV(enriched).includes(referenceRateRights('DFF').notice));
  assert.deepEqual(referenceRateTableRows(enriched),[{Series:'SOFR',Value:123},{Series:'DGS10',Value:456},{series_id:'DFF',Value:789}]);
  const points=[{date:'2001-01-01',DFF:42}];
  const history=referenceRateRows(points,'DFF');
  assert.equal(history[0].DFF,42);assert.equal(history[0]['Publisher notice'],referenceRateRights('DFF').notice);
  assert.deepEqual(referenceRateRows(points,'DGS10'),points);
});
test('static product notice is visible in document without requiring scripts or a collapsed panel',()=>{
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  const part=html.match(/<section class="reference-rate-product-notice"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(part);
  for(const id of referenceRateIds)assert.ok(part.includes(referenceRateRights(id).notice));
  assert.match(part,/href="https:\/\/www\.newyorkfed\.org\/privacy\/termsofuse"/);
  assert.ok(!part.includes('<details'));
});
test('browser reviewed metadata exactly matches retained publisher notice metadata',()=>{
  const catalog=JSON.parse(readFileSync(new URL('../web/data/catalog.json',import.meta.url),'utf8'));
  for(const id of referenceRateIds){
    const row=catalog.indicators.find(row=>row.series_id===id);
    const series=JSON.parse(readFileSync(new URL(`../web/data/series/${id}.json`,import.meta.url),'utf8'));
    assert.deepEqual(row.reference_rate_rights,referenceRateRights(id));
    assert.deepEqual(series.reference_rate_rights,referenceRateRights(id));
  }
  const history=JSON.parse(readFileSync(new URL('../web/data/history.json',import.meta.url),'utf8'));
  assert.deepEqual(history.manifest.sources.DFF.reference_rate_rights,referenceRateRights('DFF'));
});
