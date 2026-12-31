import test from 'node:test';
import assert from 'node:assert/strict';
import {incomeBridge,cashBridge,companyFlowFresh,companySankey,signedUSD} from '../web/js/company-flows.js';
const fact=(tag,value)=>({tag,value});
const row=(revenue,profit,cfo,capex)=>({end:'2026-06-30',free_cash_flow:cfo-capex,facts:{
  revenue:fact('RevenueFromContractWithCustomerExcludingAssessedTax',revenue),net_income:fact('NetIncomeLoss',profit),
  operating_cash_flow:fact('NetCashProvidedByUsedInOperatingActivities',cfo),capital_expenditures:fact('PaymentsToAcquireProductiveAssets',capex)}});
function conservation(model){
  const incoming=model.links.filter(l=>l.target===0).reduce((s,l)=>s+l.cents,0);
  const outgoing=model.links.filter(l=>l.source===0).reduce((s,l)=>s+l.cents,0);
  assert.equal(incoming,outgoing);
  assert.ok(model.links.every(l=>Number.isSafeInteger(l.cents)&&l.cents>0));
}
test('positive annual facts reconcile as two separate exact-cent identities',()=>{
  const x=row(1000.25,200.50,190.75,70.25);
  const income=incomeBridge(x),cash=cashBridge(x);
  conservation(income);conservation(cash);
  assert.deepEqual(income.rows.map(r=>r.cents),[100025,20050,79975]);
  assert.deepEqual(cash.rows.map(r=>r.cents),[19075,7025,12050]);
  assert.equal(cash.rows[1].source,'PaymentsToAcquireProductiveAssets');
  assert.equal(income.rows[2].source,'Calculated: revenue minus net income');
  const trace=companySankey(income,String);
  assert.equal(trace.type,'sankey');
  assert.deepEqual(trace.link.value,[100025/1e11,20050/1e11,79975/1e11]);
});
test('negative loss and FCF reverse the balancing bands; no financing is inferred',()=>{
  const x=row(100,-20,-15,5),income=incomeBridge(x),cash=cashBridge(x);
  conservation(income);conservation(cash);
  assert.deepEqual(income.rows.map(r=>r.cents),[10000,-2000,12000]);
  assert.deepEqual(cash.rows.map(r=>r.cents),[-1500,500,-2000]);
  assert.equal(income.links.find(l=>l.description.includes('Net income / loss')).target,0);
  assert.equal(cash.links.find(l=>l.description.includes('Operating cash flow')).source,0);
  assert.equal(cash.links.find(l=>l.description.includes('Free cash flow proxy')).target,0);
  assert.ok(income.nodes.some(n=>n.label==='Net loss (offset)'));
  assert.ok(cash.nodes.some(n=>n.label==='FCF deficit (offset)'));
  conservation(incomeBridge(row(40,50,20,5))); // net increase, not negative ordinary expenses
  conservation(incomeBridge(row(-40,-50,0,0))); // negative reported revenue reverses its direction
  conservation(cashBridge(row(100,-10,20,30))); // positive CFO but FCF deficit
});
test('zero, missing, inconsistent and unsafe amounts remain explicit',()=>{
  const allZero=incomeBridge(row(0,0,0,0));
  assert.deepEqual(allZero.rows.map(r=>r.cents),[0,0,0]);assert.equal(allZero.links.length,0);
  assert.equal(companySankey(allZero,String),null);
  assert.equal(incomeBridge(row(100,0,100,0)).links.length,2);
  const x=row(100,20,100,25);x.facts.revenue=null;assert.equal(incomeBridge(x),null);
  assert.ok(cashBridge(x));x.facts.capital_expenditures=null;assert.equal(cashBridge(x),null);
  assert.equal(cashBridge({...row(100,20,100,25),free_cash_flow:76}),null);
  assert.equal(cashBridge(row(100,20,100,-1)),null);
  assert.equal(incomeBridge(row(Number.MAX_SAFE_INTEGER,20,100,25)),null);
  assert.equal(incomeBridge(row(.001,0,0,0)),null);
  assert.equal(cashBridge(row(0,0,.3,.2)).rows[2].cents,10); // decimal subtraction remains exact in cents
  assert.equal(signedUSD(-101),'-1.01');assert.equal(signedUSD(0),'0.00');
});
test('freshness rejects stale and future snapshots, old annual periods and offline data',()=>{
  const now=Date.parse('2026-12-30T12:00:00Z'),base={now,generated:'2026-12-30T11:00:00Z',expires:'2026-12-31T00:00:00Z',sourceMode:'scheduled',expired:false,latest:{end:'2026-06-30'}};
  assert.equal(companyFlowFresh(base),true);
  assert.equal(companyFlowFresh({...base,expired:true}),false);
  assert.equal(companyFlowFresh({...base,expires:'2026-12-30T11:30:00Z'}),false);
  assert.equal(companyFlowFresh({...base,expires:null}),false);
  assert.equal(companyFlowFresh({...base,sourceMode:'offline'}),false);
  assert.equal(companyFlowFresh({...base,generated:'2026-12-28T00:00:00Z'}),false);
  assert.equal(companyFlowFresh({...base,generated:'2026-12-31T00:00:00Z'}),false);
  assert.equal(companyFlowFresh({...base,latest:{end:'2025-06-30'}}),false);
  assert.equal(companyFlowFresh({...base,latest:{end:'2027-01-01'}}),false);
  assert.equal(companyFlowFresh({...base,latest:null}),false);
});
