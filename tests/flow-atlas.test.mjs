import test from 'node:test';
import assert from 'node:assert/strict';
import {flowAtlas,sankeyTrace} from '../web/js/flow-atlas.js';
import {flowFixture} from './fixtures/flow-atlas.mjs';

const now=new Date('2026-12-30T12:00:00Z');
const fresh=()=>flowFixture(now);
const atlas=({data,catalog})=>flowAtlas(data,catalog,now);

test('signed net private and official components reconcile in billions without negative band widths',()=>{
  const {tic,trade,holdings}=atlas(fresh());
  assert.deepEqual(tic.rows,[['Foreign private',100],['Foreign official',-20],['Published total',80],['Rounding difference',0]]);
  const trace=sankeyTrace(tic,s=>s);
  assert.equal(trace.type,'sankey');assert.deepEqual(trace.link.value,[100,20,80]);
  const hub=tic.nodes.findIndex(n=>n.label.includes('reconciliation'));
  assert.equal(tic.links.filter(l=>l.target===hub).reduce((s,l)=>s+l.value,0),tic.links.filter(l=>l.source===hub).reduce((s,l)=>s+l.value,0));
  assert.deepEqual(trade.links.map(l=>l.value),[320,250]);
  assert.deepEqual(trade.summary,{label:'Trade deficit',value:70});
  assert.equal(holdings.summary.value,1010);
  assert.deepEqual(holdings.rows,[['A',300],['B',200],['C',140],['D',100],['F',90],['Other listed jurisdictions',80],['All Other (published)',100],['Published grand total',1010]]);
  assert.equal(holdings.links.reduce((s,l)=>s+l.value,0),1010);
  assert.ok(!holdings.rows.some(([key])=>key.includes('Foreign Official')));
});

test('negative total and independently signed components preserve the reconciliation direction',()=>{
  const f=fresh(),p=f.data.series.capital_flows[0],s=f.data.watches.capital_flows[0];
  Object.assign(p,{total_net_inflows_millions:-50000,private_net_inflows_millions:10000,official_net_inflows_millions:-60001});
  Object.assign(s,p);
  const {tic}=atlas(f);
  assert.equal(tic.summary.label,'Net outflow');
  assert.equal(tic.rows.at(-1)[1],.001);
  const trace=sankeyTrace(tic,s=>s);
  assert.ok(trace.link.value.every(v=>v>0));
  const hub=tic.nodes.findIndex(n=>n.label.includes('reconciliation'));
  const inSum=tic.links.filter(l=>l.target===hub).reduce((sum,l)=>sum+l.value,0);
  const outSum=tic.links.filter(l=>l.source===hub).reduce((sum,l)=>sum+l.value,0);
  assert.ok(Math.abs(inSum-outSum)<1e-10);
});

test('missing, late, future, misdated, inconsistent or mismatched readings do not become diagrams',()=>{
  for(const change of [
    f=>{f.data.sources[0].status='unavailable';},
    f=>{f.data.sources[0].latest_observation='2026-10-01';},
    f=>{f.data.sources[0].freshness_budget_days=999;},
    f=>{f.data.watches.capital_flows[0].total_net_inflows_millions+=1;},
    f=>{f.data.series.capital_flows[0].total_net_inflows_millions+=100;f.data.watches.capital_flows[0].total_net_inflows_millions+=100;},
    f=>{const p=f.data.series.capital_flows[0],s=f.data.watches.capital_flows[0];p.date=s.observed_at=f.data.sources[0].latest_observation='2027-01-01';},
  ]){
    const f=fresh();change(f);assert.equal(atlas(f).tic,null);assert.ok(atlas(f).trade);
  }
  const f=fresh();
  f.data.series.trade.exports[0].date=f.data.sources[3].latest_observation=f.data.watches.trade[1].observed_at='2026-10-01';
  assert.equal(atlas(f).trade,null);
  f.data.series.treasury_holdings[0].countries[0].holdings_billions=500;
  assert.equal(atlas(f).holdings,null);
});

test('stale catalog, offline mode and release mismatch withhold all charts',()=>{
  const blank={tic:null,trade:null,holdings:null};
  let f=fresh();f.catalog.expires='2026-12-29T00:00:00Z';assert.deepEqual(atlas(f),blank);
  f=fresh();f.catalog.mode='offline';assert.deepEqual(atlas(f),blank);
  f=fresh();f.data.generated='2026-12-29T00:00:00Z';assert.deepEqual(atlas(f),blank);
});

test('country labels are escaped when translated into Plotly text',()=>{
  const f=fresh();f.data.series.treasury_holdings[0].countries[0].country='<test>';
  const {holdings}=atlas(f);
  const tr=sankeyTrace(holdings,text=>text.replaceAll('<','&lt;').replaceAll('>','&gt;'));
  assert.ok(tr.node.label.includes('&lt;test&gt;'));
  assert.ok(tr.link.customdata.some(x=>x.includes('&lt;test&gt;')));
});
