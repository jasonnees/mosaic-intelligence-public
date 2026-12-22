import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicationCoverageLabel,contextMetricStatus,datedHouseholdCoverage} from '../web/js/household.js';

test('publication coverage does not change stale observation age',()=>{
  const metric={status:'late',latest_observation:'2025-12-31',freshness_budget_days:210,release_evidence:{coverage_status:'matched'}};
  assert.equal(contextMetricStatus(metric,'2026-12-15T00:00:00Z',new Date('2026-12-15T12:00:00Z')),'late');
  assert.match(publicationCoverageLabel(metric),/Matched publisher-listed period at retrieval/);
});
test('publication coverage separates mismatch, archive unavailable and unknown',()=>{
  const value=coverage_status=>publicationCoverageLabel({release_evidence:{coverage_status}});
  assert.equal(value('mismatch'),'Publisher/file period mismatch');
  assert.equal(value('unverified_archive'),'Publisher listing found; archive unverified');
  assert.equal(value('unknown'),'Publisher listing unverified');
  assert.equal(publicationCoverageLabel({}),'Publisher listing unverified');
});

test('historical group requires a recent verified listing, matching usable point and known age policy',()=>{
  const generated='2026-12-18T12:00:00Z',now=new Date('2026-12-18T13:00:00Z');
  const observed='2025-12-31';
  const e={coverage_status:'matched',reported_through:observed,checked_at:generated,published:'2026-09-30',
    precision:'day',source_page:'https://www.fhfa.gov/data/nmdb',page_sha256:'b'.repeat(64)};
  const m={id:'arm_origination_share',publisher:'FHFA NMDB',status:'late',latest_observation:observed,
    retrieved:generated,points:[{date:observed,value:0}],freshness_budget_days:210,release_evidence:e};
  assert.equal(datedHouseholdCoverage(m,generated,now).through,observed);
  assert.equal(contextMetricStatus(m,generated,now),'late');
  assert.equal(datedHouseholdCoverage(m,generated,new Date('2026-12-20T12:00:00Z')),null);
  for(const patch of [{status:'unavailable'},{id:'other'},{publisher:'CFPB'},{error:'fetch failed'},
    {points:[]},{points:[{date:observed,value:null}]},{points:[...m.points,{date:'2026-03-31',value:null}]},
    {retrieved:'2025-01-01'},{freshness_budget_days:365},{release_evidence:null}]){
    assert.equal(datedHouseholdCoverage({...m,...patch},generated,now),null);
  }
  for(const patch of [{coverage_status:'mismatch'},{coverage_status:'unknown'},{checked_at:'2025-01-01'},
    {reported_through:'2026-03-31'},{published:'2026-02-31'},{published:'2027-03-31'},
    {precision:'month'},{source_page:null},{page_sha256:''}]){
    assert.equal(datedHouseholdCoverage({...m,release_evidence:{...e,...patch}},generated,now),null);
  }
});
