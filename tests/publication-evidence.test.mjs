import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicationCoverageLabel,contextMetricStatus} from '../web/js/household.js';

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
