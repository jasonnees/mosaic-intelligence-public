import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dcfe,reverseDcf,sensitivityGrid,annualMetrics,historicalFcfMultiples,historicalFcfMultipleSummary,peerFcfComparison,sectorGuidance,macroScenarioInputs,costOfEquity,VALUATION_LIMITS} from '../web/js/company-valuation.js';

const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),a+' != '+b);
const base={cashFlow:100,growth:6,discount:9,terminalGrowth:2.5};
function year(y,{cfo=100,capex=20,revenue=300,netIncome=50,dilutedShares=10,capexTag='PaymentsToAcquirePropertyPlantAndEquipment'}={}){
  const fact=value=>value===null?null:{value};
  return {start:`${y}-01-01`,end:`${y}-12-31`,filed:`${y+1}-02-15`,accession:'0000000001-25-000001',
    facts:{operating_cash_flow:fact(cfo),capital_expenditures:capex===null?null:{value:capex,tag:capexTag},revenue:fact(revenue),net_income:fact(netIncome),diluted_shares:fact(dilutedShares)},
    free_cash_flow:cfo===null||capex===null?null:cfo-capex};
}

test('flat cash flow is the same as an infinite perpetuity',()=>{
  const d=dcfe({cashFlow:100,growth:0,discount:10,terminalGrowth:0});
  close(d.equityValue,1000);
  close(d.terminalValue,1000);
  close(d.pvCashFlows+d.pvTerminalValue,d.equityValue);
  close(d.terminalSharePct,d.pvTerminalValue/d.equityValue*100);
  assert.equal(d.projections.length,10);
  close(d.projections[0].presentValue,100/1.1);
});

test('growing perpetuity identities and unit consistency',()=>{
  const d=dcfe({cashFlow:100,growth:3,discount:8,terminalGrowth:3});
  close(d.equityValue,100*1.03/.05);
  const s=dcfe({...base,cashFlow:base.cashFlow*1e9});
  const r=dcfe(base);
  close(s.equityValue,r.equityValue*1e9);
  close(s.terminalSharePct,r.terminalSharePct);
  close(r.projections.at(-1).cashFlow,100*1.06**10);
});

test('invalid assumptions fail closed, including negative FCFE and near-singular rates',()=>{
  for(const changes of [
    {cashFlow:0},{cashFlow:-1},{cashFlow:'100'},{cashFlow:Infinity},{cashFlow:null},
    {growth:-100},{growth:101},{growth:NaN},{discount:0},{discount:101},
    {discount:2.5},{discount:2.4},{terminalGrowth:Infinity},{terminalGrowth:21},
    {years:0},{years:31},{years:10.5},{cashFlow:Number.MAX_VALUE},
  ]) assert.equal(dcfe({...base,...changes}),null,JSON.stringify(changes));
});

test('reverse DCF recovers known model-implied growth including contraction',()=>{
  for(const growth of [-99.9,-70,-12,0,6,35,100]){
    const input={...base,growth};
    const price=dcfe(input).equityValue;
    const reversed=reverseDcf({...input,marketValue:price});
    assert.ok(reversed, String(growth));
    close(reversed.growth,growth,1e-7);
    close(reversed.equityValue,price,1e-9);
  }
  assert.equal(reverseDcf({...base,marketValue:0}),null);
  assert.equal(reverseDcf({...base,marketValue:Infinity}),null);
  const min=dcfe({...base,growth:VALUATION_LIMITS.growthMin}).equityValue;
  const max=dcfe({...base,growth:VALUATION_LIMITS.growthMax}).equityValue;
  assert.equal(reverseDcf({...base,marketValue:min/2}),null);
  assert.equal(reverseDcf({...base,marketValue:max*2}),null);
});

test('sensitivity has expected monotonicity; invalid discount spread withheld',()=>{
  const grid=sensitivityGrid(base);
  assert.deepEqual(grid.growthRates,[4,6,8]);
  assert.deepEqual(grid.discountRates,[8,9,10]);
  close(grid.rows[1].values[1],dcfe(base).equityValue);
  assert.ok(grid.rows.every(r=>r.values[0]<r.values[1]&&r.values[1]<r.values[2]));
  assert.ok(grid.rows[0].values.every((v,i)=>v>grid.rows[1].values[i]&&grid.rows[1].values[i]>grid.rows[2].values[i]));
  assert.deepEqual(sensitivityGrid({...base,discount:3}).rows[0].values,[null,null,null]);
  assert.equal(sensitivityGrid(base,{growthStep:0}),null);
});

test('annual FCF proxy reconciles CFO and cash capex; notes via explicit denominators',()=>{
  const r=annualMetrics([year(2025)],400);
  const a=r.latest;
  assert.equal(a.freeCashFlow,80);
  assert.equal(a.fcfPerShare,8);
  close(a.fcfMargin,80/300*100);
  close(a.fcfConversion,160);
  close(r.fcfYield,20);
  assert.equal(r.priceToFcf,5);
  assert.equal(annualMetrics([year(2025)]).fcfYield,null);
});

test('gaps, negative FCF, negative earnings and missing optional fields are distinct',()=>{
  const r=annualMetrics([year(2024),year(2025,{cfo:10,capex:20,netIncome:-5,revenue:null,dilutedShares:null})],100);
  assert.equal(r.latest.freeCashFlow,-10);
  assert.equal(r.latest.fcfConversion,null);
  assert.equal(r.latest.fcfMargin,null);
  assert.equal(r.latest.fcfPerShare,null);
  assert.equal(r.fcfYield,-10);
  assert.equal(r.priceToFcf,null);
  assert.equal(r.growth[1],null);
  const missing=annualMetrics([year(2024),year(2025,{capex:null})],100);
  assert.equal(missing.latest.end,'2025-12-31');
  assert.equal(missing.latest.freeCashFlow,null);
  assert.equal(missing.fcfYield,null);
  assert.equal(missing.growth[1],null);
  assert.equal(annualMetrics([year(2025,{cfo:null})]).latest.freeCashFlow,null);
  assert.equal(annualMetrics([]).latest,null);
  const forged={...year(2025),free_cash_flow:90};
  assert.equal(annualMetrics([forged]),null);
  assert.equal(annualMetrics([year(2025,{capex:-10})]),null);
  assert.equal(annualMetrics([year(2025),year(2025)]),null);
  assert.equal(annualMetrics([{...year(2025),start:'2025-02-30'}]),null);
});

test('1, 3, 5 and 10 year fiscal growth needs complete contiguous fiscal history',()=>{
  const records=Array.from({length:11},(_,i)=>year(2015+i,{cfo:100*1.1**i,capex:0}));
  const {growth}=annualMetrics(records);
  for(const n of [1,3,5,10])close(growth[n],10);
  const gap=annualMetrics(records.filter(r=>r.end!=='2023-12-31')).growth;
  close(gap[1],10);
  for(const n of [3,5,10])assert.equal(gap[n],null);
  const noTen=annualMetrics(records.slice(1)).growth;
  close(noTen[5],10);
  assert.equal(noTen[10],null);
  const leapA={...year(2024),start:'2023-12-31',end:'2024-12-28'};
  const leapB={...year(2025,{cfo:108,capex:20}),start:'2024-12-29',end:'2025-12-27'};
  close(annualMetrics([leapA,leapB]).growth[1],10);
});

test('historical market multiples need exact dated caps, no current-price fallback',()=>{
  const a=[year(2024),year(2025)];
  const m=historicalFcfMultiples(a,{'2024-12-31':800});
  assert.equal(m[0].priceToFcf,10);
  assert.equal(m[0].fcfYield,10);
  assert.equal(m[1].marketCap,null);
  assert.equal(m[1].priceToFcf,null);
});

test('seed companies have illustrative research group and distinct sector caveats',()=>{
  const tickers='AAPL ABBV AMD AMZN CAT COST CRM CSCO HD IBM INTC JNJ KO LOW MCD MRK MSFT NVDA ORCL PEP PG QCOM TSLA TXN WMT'.split(' ');
  for(const ticker of tickers){
    const g=sectorGuidance(ticker);
    assert.notEqual(g.sector,'Other / unclassified',ticker);
    assert.ok(g.method.length>20&&g.caution.length>20);
  }
  assert.equal(sectorGuidance('NVDA').sector,'Semiconductors');
  assert.match(sectorGuidance('Banks & insurers').caution,/Do not use/);
  assert.match(sectorGuidance('REITs').method,/FFO/);
  assert.equal(sectorGuidance('constructor').sector,'Other / unclassified');
});

test('macro shocks are explicit assumptions, not automatic corporate discount rates',()=>{
  const shifted=macroScenarioInputs(base,{growthShock:-2,discountShock:1});
  assert.equal(shifted.growth,4);
  assert.equal(shifted.discount,10);
  assert.equal(shifted.terminalGrowth,2.5);
  assert.ok(dcfe(shifted).equityValue<dcfe(base).equityValue);
  assert.equal(macroScenarioInputs(base,{discountShock:-7}),null);
  assert.equal(costOfEquity({riskFree:4,beta:1.2,equityRiskPremium:5}),10);
  assert.equal(costOfEquity({riskFree:4,beta:1.2}),null);
});

test('historical median only uses exact positive matched fiscal-end multiples',()=>{
  const annual=[year(2023),year(2024),year(2025,{cfo:10})];
  const summary=historicalFcfMultipleSummary(annual,{'2023-12-31':800,'2024-12-31':1600,'2025-12-31':10000});
  assert.equal(summary.comparisonCount,2);
  assert.equal(summary.medianMultiple,15);
  assert.equal(summary.minMultiple,10);
  assert.equal(summary.maxMultiple,20);
  assert.equal(historicalFcfMultipleSummary(annual,{'2024-12-31':800}).medianMultiple,null);
});

test('peer multiples require separately entered caps, same research group, comparable annual fiscal dates',()=>{
  const companies=[
    {ticker:'AMD',annual:[year(2025)]},
    {ticker:'NVDA',annual:[year(2025)]},
    {ticker:'TXN',annual:[year(2025)]},
    {ticker:'INTC',annual:[year(2025,{cfo:10})]},
    {ticker:'QCOM',annual:[year(2024)]},
    {ticker:'KO',annual:[year(2025)]},
  ];
  const caps={AMD:1600,NVDA:800,TXN:2400,INTC:200,QCOM:100,KO:100};
  const r=peerFcfComparison(companies,'AMD',caps,'2026-03-31');
  assert.equal(r.comparisonCount,2);
  assert.equal(r.medianPeerMultiple,20);
  assert.equal(r.subjectPremiumPct,0);
  assert.equal(r.peers.find(p=>p.ticker==='INTC').fcfYield,-5);
  assert.equal(r.peers.find(p=>p.ticker==='INTC').priceToFcf,null);
  assert.equal(r.peers.find(p=>p.ticker==='QCOM').reason,'mismatched-fiscal-period');
  assert.ok(!r.peers.some(p=>p.ticker==='KO'));
  assert.equal(peerFcfComparison(companies,'AMD',{AMD:1600,NVDA:800},'2026-03-31').medianPeerMultiple,null);
  assert.equal(peerFcfComparison(companies,'AMD',caps,'2026-01-10').medianPeerMultiple,null);
  assert.equal(peerFcfComparison(companies,'AMD',caps,'2030-01-10').medianPeerMultiple,null);
  assert.equal(peerFcfComparison(companies,'AMD',caps,'2026-02-30'),null);
});

test('different capex tag scopes break CAGR, historical median and peer median eligibility',()=>{
  const broad='PaymentsToAcquireProductiveAssets';
  const a=[year(2024),year(2025,{capexTag:broad})];
  assert.equal(annualMetrics(a).growth[1],null);
  const summary=historicalFcfMultipleSummary(a,{'2024-12-31':800,'2025-12-31':800});
  assert.equal(summary.mixedCapexScope,true);
  assert.equal(summary.medianMultiple,null);
  assert.equal(summary.rows[1].capexTag,broad);
  const p=peerFcfComparison([{ticker:'AMD',annual:a},{ticker:'NVDA',annual:[year(2025)]}],
    'AMD',{AMD:800,NVDA:800},'2026-03-01');
  assert.equal(p.peers[0].reason,'mismatched-capex-scope');
  assert.equal(p.comparisonCount,0);
  assert.equal(annualMetrics([year(2025,{capexTag:'UnknownTag'})]),null);
});

test('malformed model calls and absent subject annual basis fail closed',()=>{
  assert.equal(dcfe(null),null);
  assert.equal(reverseDcf(null),null);
  assert.equal(sensitivityGrid(base,null),null);
  assert.equal(macroScenarioInputs(base,null),null);
  assert.equal(costOfEquity(null),null);
  const c=[{ticker:'AMD',annual:[]},{ticker:'NVDA',annual:[year(2025)]},{ticker:'TXN',annual:[year(2025)]}];
  const r=peerFcfComparison(c,'AMD',{AMD:800,NVDA:800,TXN:800},'2026-03-01');
  assert.equal(r.comparisonCount,0);
  assert.equal(r.medianPeerMultiple,null);
  assert.ok(r.peers.every(p=>p.reason==='subject-period-unavailable'&&p.priceToFcf===null));
});
