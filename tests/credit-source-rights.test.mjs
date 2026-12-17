import test from 'node:test';
import assert from 'node:assert/strict';
import {protectHeldCatalog,RIGHTS_NOTICE,ENERGY_RIGHTS_NOTICE,VIX_RIGHTS_NOTICE,PMMS_RIGHTS_NOTICE,heldPublisherEvidence,heldReason,publicationHeld} from '../web/js/source-rights.js';
import {effectiveObservation,effectiveEstimate} from '../web/js/model.js';
import {readFileSync} from 'node:fs';

test('cached unqualified third-party readings are withheld without a substitute estimate',()=>{
  const catalog=JSON.parse(readFileSync(new URL('../web/data/catalog.json',import.meta.url)));
  for(const sid of ['BAMLC0A0CM','BAMLH0A0HYM2','SP500','NASDAQCOM','DJIA','CSUSHPINSA','DCOILWTICO','DCOILBRENTEU','DHHNGSP','VIXCLS','MORTGAGE15US','MORTGAGE30US']){
    const item=catalog.indicators.find(i=>i.series_id===sid);
    item.live_ok=true;item.observation={value:987654321,observed_at:'2026-11-28',status:'fresh',watch:'Not triggered'};
    item.estimate={value:987654321};item.direction={change:987654321};item.retrieved=catalog.generated;
    item.raw_points=[987654321];item.rule=['gt',987654321];item.error='';item.name='987654321';item.guide={caution:'987654321'};
    const safe=protectHeldCatalog(catalog).indicators.find(i=>i.series_id===sid);
    const observation=effectiveObservation(item,catalog);
    assert.equal(observation.status,'rights-withheld');
    assert.equal(observation.detail,heldReason(sid));
    const evidence=heldPublisherEvidence(sid);
    const energy=['DCOILWTICO','DCOILBRENTEU','DHHNGSP'].includes(sid);
    const pmms=['MORTGAGE15US','MORTGAGE30US'].includes(sid);
    assert.equal(observation.detail,sid==='VIXCLS'?VIX_RIGHTS_NOTICE:energy?ENERGY_RIGHTS_NOTICE:pmms?PMMS_RIGHTS_NOTICE:RIGHTS_NOTICE);
    if(energy){
      assert.match(evidence,/^https:\/\/www\.eia\.gov\//);
      assert.equal(safe.unit,sid==='DHHNGSP'?'dollars per million BTU':'dollars per barrel');
      assert.equal(safe.raw_unit,safe.unit);assert.equal(safe.domain,'inflation');assert.equal(safe.reliability,'third-party');
    }
    if(sid==='VIXCLS'){assert.equal(evidence,'https://www.cboe.com/use-of-content');assert.equal(safe.unit,'index');assert.equal(safe.rule,null);}
    if(pmms){assert.equal(evidence,'https://www.freddiemac.com/terms/linking');assert.equal(safe.unit,'%');assert.equal(safe.raw_unit,'%');assert.equal(safe.frequency,'weekly');assert.equal(safe.max_age_days,21);assert.equal(safe.domain,'housing');assert.equal(safe.reliability,'third-party');}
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
  assert.equal(protectHeldCatalog(catalog).indicators.filter(i=>i.live_ok).length,65);
  const other=catalog.indicators.find(i=>i.series_id==='NFCI');
  assert.equal(protectHeldCatalog(catalog).indicators.find(i=>i.series_id==='NFCI'),other);
  assert.equal(publicationHeld('GASREGW'),false);
  assert.equal(publicationHeld('ELEC.PRICE.US-RES.M'),false);
  for(const independent of ['HOUST','USSTHPI','SOFR','DFF'])assert.equal(publicationHeld(independent),false);
});
