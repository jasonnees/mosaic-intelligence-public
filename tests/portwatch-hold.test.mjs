import {test} from 'node:test';
import assert from 'node:assert/strict';
import {protectPortwatchSnapshot,PORTWATCH_REASON} from '../web/js/portwatch-hold.js';
test('old or fabricated shipping payload is reduced to eight metadata-only held rows',()=>{
  const currency={id:'currency:USD',status:'current',latest_observation:'2026-12-11'};
  const current={schema:2,sources:[currency,{id:'portwatch:chokepoint1',status:'current',retrieved:'2026-12-11',latest_observation:'2026-12-11'}],
    source_registry:{'currency:USD':{publisher:'ECB'},'portwatch:chokepoint1':{reuse_status:'unverified'}},
    domain_health:{currencies:{quorum_met:true},shipping:{quorum_met:true}},
    watches:{shipping:[{id:'chokepoint1',seven_day_average:10,below_baseline_pct:25,status:'watch'}],
      shipping_patterns:[{id:'suez_cape_rerouting',suez_below_baseline_pct:25,status:'possible rerouting pattern'}]},
    series:{shipping:{chokepoint1:[{date:'2026-12-11',value:10}]},currencies:{USD:[{date:'2026-12-11',value:1.2}]}}};
  const held=protectPortwatchSnapshot(current);
  assert.equal(held.sources.length,9);
  assert.equal(held.sources[0],currency);
  assert.ok(held.sources.slice(1).every(s=>s.status==='unavailable'&&s.retrieved===null&&s.latest_observation===null&&s.note===PORTWATCH_REASON));
  assert.deepEqual(held.domain_health.currencies,{quorum_met:true});
  assert.equal(held.domain_health.shipping.current_sources,0);
  assert.equal(held.domain_health.shipping.source_count,8);
  assert.equal(held.domain_health.shipping.minimum_current,5);
  assert.equal(held.domain_health.shipping.quorum_met,false);
  assert.equal(held.watches.shipping.length,8);
  assert.ok(held.watches.shipping.every(w=>w.status==='not evaluated'&&w.observed_at===null&&w.latest_transits===null&&w.seven_day_average===null&&w.below_baseline_pct===null&&w.seasonal_baseline===null));
  assert.ok(Object.values(held.series.shipping).every(p=>p.length===0));
  assert.deepEqual(held.watches.shipping_patterns.map(p=>p.status),['not evaluated']);
  assert.deepEqual(held.series.currencies,current.series.currencies);
  assert.equal(current.series.shipping.chokepoint1[0].value,10); // nonmutating
  assert.deepEqual(protectPortwatchSnapshot(held),held);
});
test('empty legacy offline preview retains empty source inventory',()=>{
  const held=protectPortwatchSnapshot({schema:1,sources:[],watches:{shipping:[]},series:{shipping:{}}});
  assert.equal(held.sources.length,0);
  assert.deepEqual(held.watches.shipping,[]);
  assert.deepEqual(held.series.shipping,{});
  assert.deepEqual(held.watches.shipping_patterns,[]);
});
