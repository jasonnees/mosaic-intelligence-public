import test from 'node:test';
import assert from 'node:assert/strict';
import {validateGlobalCompanyResearch,globalCompanyDataStatus,globalFcfGrowth,renderGlobalCompanyResearch} from '../web/js/global-company-view.js';
import {globalReleaseFixture} from './fixtures/global-company-release.mjs';

const generated='2026-12-27T01:00:00Z',now=Date.parse(generated);
test('verified derived observations preserve currency, source and age evidence',()=>{
  const d=globalReleaseFixture(generated);
  assert.equal(validateGlobalCompanyResearch(d,now),true);
  assert.deepEqual(globalCompanyDataStatus(d,now),{available:4,total:5,unavailable:[],incomplete:['TM'],late:['TM','TSM'],partialHistory:['ASML','NVO','TM','TSM']});
  const later=Date.parse('2027-07-01');
  assert.deepEqual(globalCompanyDataStatus(d,later).late,['ASML','NVO','SAP','TM','TSM']);
});
test('offline/unverified sources never acquire verified retrieval or fallback currency data',()=>{
  const d=globalReleaseFixture(generated,{offline:true});
  assert.equal(validateGlobalCompanyResearch(d,now),true);
  assert.equal(globalCompanyDataStatus(d,now).available,0);
  assert.deepEqual(globalCompanyDataStatus(d,now).unavailable,['ASML','NVO','SAP','TM','TSM']);
  d.companies[0].source_retrieved_at=generated;
  assert.equal(validateGlobalCompanyResearch(d,now),false);
});
test('strict issuer, timing, filing arithmetic, scope and warning integrity',()=>{
  const d=globalReleaseFixture(generated);
  const mutations=[
    p=>p.companies[0].currency='USD',
    p=>p.companies[0].taxonomy='ifrs-full',
    p=>p.companies[0].source_url='https://example.invalid/fake',
    p=>p.companies[0].source_sha256='bad',
    p=>p.companies[0].source_retrieved_at='2026-12-27T00:59:00Z',
    p=>p.companies[0].source_retrieved_at='2026-12-27T01:06:00Z',
    p=>p.companies[0].annual.at(-1).free_cash_flow_proxy+=1,
    p=>p.companies[0].annual.at(-1).form='10-K',
    p=>p.companies[0].annual.at(-1).capex_scope='broad-noncurrent-assets',
    p=>p.companies.at(-1).latest_period_status='within-age-window',
    p=>p.companies.at(-1).warnings=[],
  ];
  for(const mutate of mutations){const copy=structuredClone(d);mutate(copy);assert.equal(validateGlobalCompanyResearch(copy,now),false);}
});
test('growth requires contiguous annual periods and consistent positive endpoint scope',()=>{
  const annual=[{start:'2020-01-01',end:'2020-12-31',free_cash_flow_proxy:100,capex_scope:'cash-ppe'},
    {start:'2021-01-01',end:'2021-12-31',free_cash_flow_proxy:110,capex_scope:'cash-ppe'}];
  assert.ok(Math.abs(globalFcfGrowth(annual,1)-10)<1e-10);
  annual[1].capex_scope='broad-noncurrent-assets';
  assert.equal(globalFcfGrowth(annual,1),null);
  annual[1].capex_scope='cash-ppe';annual[1].start='2021-02-01';
  assert.equal(globalFcfGrowth(annual,1),null);
  annual[1].start='2021-01-01';annual[1].free_cash_flow_proxy=null;
  assert.equal(globalFcfGrowth(annual,1),null);
});
test('render offline prototype is explicit and local-currency model remains hypothetical',()=>{
  const ctx={
    esc:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    fmt:(v,n)=>v.toFixed(n),
    intro:(k,h,p)=>`<h1>${h}</h1><p>${p}</p>`,
    notice:v=>`<p>${v}</p>`,metric:(k,v,n)=>`<p>${k} ${v} ${n??''}</p>`,
    table:rows=>JSON.stringify(rows),plot:()=>'<div>chart</div>',
  };
  const html=renderGlobalCompanyResearch(null,ctx);
  assert.match(html,/snapshot is unavailable or could not be verified/);
  assert.match(html,/Normalized FCFE \(EUR B\)/);
  assert.match(html,/No valuation is supplied automatically/);
  assert.match(html,/not ranked across currencies/);
  assert.doesNotMatch(html,/20-F filing<\/a>/);
});
