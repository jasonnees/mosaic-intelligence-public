import test from 'node:test';
import assert from 'node:assert/strict';
import {protectHeldCatalog,RIGHTS_NOTICE} from '../web/js/source-rights.js';
import {effectiveObservation,effectiveEstimate} from '../web/js/model.js';
import {readFileSync} from 'node:fs';

test('cached unqualified third-party readings are withheld without a substitute estimate',()=>{
  const catalog=JSON.parse(readFileSync(new URL('../web/data/catalog.json',import.meta.url)));
  for(const sid of ['BAMLC0A0CM','BAMLH0A0HYM2','SP500','NASDAQCOM','DJIA','CSUSHPINSA']){
    const item=catalog.indicators.find(i=>i.series_id===sid);
    item.live_ok=true;item.observation={value:987654321,observed_at:'2026-11-28',status:'fresh',watch:'Not triggered'};
    item.estimate={value:987654321};item.direction={change:987654321};item.retrieved=catalog.generated;
    item.raw_points=[987654321];item.rule=['gt',987654321];item.error='';item.name='987654321';item.guide={caution:'987654321'};
    const safe=protectHeldCatalog(catalog).indicators.find(i=>i.series_id===sid);
    const observation=effectiveObservation(item,catalog);
    assert.equal(observation.status,'rights-withheld');
    assert.equal(observation.detail,RIGHTS_NOTICE);
    assert.equal(observation.value,null);
    assert.equal(observation.observed_at,null);
    assert.equal(observation.watch,'Unavailable');
    assert.equal(effectiveEstimate(item,catalog),null);
    assert.equal(safe.live_ok,false);
    assert.equal(safe.retrieved,null);
    assert.equal(safe.source_url,'https://fred.stlouisfed.org/series/'+sid);
    assert.ok(!JSON.stringify(safe).includes('987654321'));
  }
  assert.equal(protectHeldCatalog(catalog).indicators.length,77);
  assert.equal(protectHeldCatalog(catalog).indicators.filter(i=>i.live_ok).length,71);
  const other=catalog.indicators.find(i=>i.series_id==='NFCI');
  assert.equal(protectHeldCatalog(catalog).indicators.find(i=>i.series_id==='NFCI'),other);
});
