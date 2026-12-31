import test from 'node:test';
import assert from 'node:assert/strict';
import {COMPANY_UNIVERSE,validateCompanyResearch,companyDataStatus,companyFlowCoverage,companyFlowCoverageText,renderCompanyResearch} from '../web/js/company-research-view.js';

const SOURCE='https://data.sec.gov/api/xbrl/companyfacts/';
const errors=['Offline preview; source not requested.','SEC data unavailable or not verified.','SEC access limited; remaining issuer requests paused.','SEC retrieval paused after consecutive source failures.','SEC retrieval time budget reached; remaining issuer requests paused.','SEC contact identity not configured; source not requested.'];
const PP='PaymentsToAcquirePropertyPlantAndEquipment',PRODUCTIVE='PaymentsToAcquireProductiveAssets';
function fixture(){
  return {schema:1,generated:'2025-07-01T00:00:00Z',source:SOURCE,companies:Object.entries(COMPANY_UNIVERSE).map(([ticker,cik],i)=>({
    ticker,cik,name:null,source_url:SOURCE+'CIK'+String(cik).padStart(10,'0')+'.json',
    source_sha256:null,error:errors[i%errors.length],annual:[],
  }))};
}
function row(y,tag=PP,freeCashFlow=80){
  return {start:y+'-01-01',end:y+'-12-31',filed:y+1+'-03-01',accession:'0000320193-24-000001',
    facts:{operating_cash_flow:{tag:'NetCashProvidedByUsedInOperatingActivities',value:100},capital_expenditures:freeCashFlow===null?null:{tag,value:20},revenue:null,net_income:null,diluted_shares:null},free_cash_flow:freeCashFlow};
}
function available(c,annual){Object.assign(c,{name:c.ticker,source_sha256:'b'.repeat(64),error:null,annual});}

test('all explicit source unavailable states preserve the issuer universe',()=>{
  const d=fixture();
  assert.equal(validateCompanyResearch(d),true);
  const status=companyDataStatus(d,Date.parse(d.generated));
  assert.equal(status.available,0);
  assert.equal(status.unavailable.length,25);
  assert.equal(status.partialHistory.length,25);
  assert.equal(status.late.length,0);
});
test('full coverage, stale missing latest, and different capex scopes match backend status',()=>{
  const d=fixture();
  available(d.companies[0],Array.from({length:11},(_,i)=>row(2014+i)));
  available(d.companies[1],Array.from({length:11},(_,i)=>row(2014+i,i===0?PRODUCTIVE:PP)));
  available(d.companies[2],[row(2023,PP,null)]);
  assert.equal(validateCompanyResearch(d),true);
  const status=companyDataStatus(d,Date.parse(d.generated));
  assert.equal(status.available,2);
  assert.equal(status.unavailable.includes('AMD'),true);
  assert.equal(status.late.includes('AMD'),true);
  assert.equal(status.partialHistory.includes('AAPL'),false);
  assert.equal(status.partialHistory.includes('ABBV'),true);
  assert.equal(status.partialHistory.includes('AMD'),true);
});
test('issuer identity, source, provenance, annual dates and cash-flow identity fail closed',()=>{
  const d=fixture();
  available(d.companies[0],[row(2024)]);
  assert.equal(validateCompanyResearch(d),true);
  const mutations=[
    d=>d.companies[0].cik=1,
    d=>d.companies[0].source_url='https://example.invalid/',
    d=>d.companies[0].source_sha256='bad',
    d=>d.companies[0].annual[0].free_cash_flow=81,
    d=>{const row=d.companies[0].annual[0];row.facts.operating_cash_flow.value=-1e308;row.facts.capital_expenditures.value=1e308;row.free_cash_flow=-Infinity;},
    d=>d.companies[0].annual[0].facts.capital_expenditures.tag='unknown',
    d=>d.companies[0].annual[0].filed='2024-02-01',
    d=>d.companies[0].annual[0].start='2024-02-30',
    d=>d.generated='2025-07-01T00:00:00',
    d=>d.generated=new Date(Date.now()+600000).toISOString(),
  ];
  for(const mutate of mutations){const copy=structuredClone(d);mutate(copy);assert.equal(validateCompanyResearch(copy),false);}
});

test('server-independent public research view renders dated financial history and no invented valuation',()=>{
  const d=fixture();
  available(d.companies[0],Array.from({length:11},(_,i)=>row(2014+i)));
  const traces=[];
  const ctx={
    esc:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    fmt:(v,n)=>v.toFixed(n),
    intro:(k,h,p)=>`<h1>${h}</h1><p>${p}</p>`,
    notice:v=>`<p>${v}</p>`,metric:(k,v,n)=>`<p>${k} ${v} ${n??''}</p>`,
    table:rows=>JSON.stringify(rows),
    plot:(...args)=>{traces.push(args);return '<div>chart</div>';},
    macro:[],
  };
  const content=renderCompanyResearch(d,ctx);
  assert.match(content,/Company research/);
  assert.match(content,/fiscal year ended 2024-12-31/);
  assert.match(content,/No fair value estimate is available yet/);
  assert.match(content,/Market capitalization/);
  assert.match(content,/FCF \/ diluted share \(as filed\)/);
  assert.match(content,/Historical and peer valuation/);
  assert.match(content,/Company fundamentals screener/);
  assert.match(content,/Cash capex basis/);
  assert.match(content,/Filter by capex basis/);
  assert.equal(traces.length,1);
  assert.equal(traces[0][0][0].x.length,11);
  assert.equal(traces[0][3],false);
  const offline=renderCompanyResearch(null,ctx);
  assert.match(offline,/snapshot is unavailable or could not be verified/);
  assert.match(offline,/No earlier period is substituted/);
  assert.doesNotMatch(offline,/10-K filing<\/a>/);
});

test('current issuer view renders two separate signed diagrams and local CSV provenance',()=>{
  const now=new Date(),year=now.getUTCFullYear()-(now.toISOString().slice(5,10)>='03-01'?1:2),d=fixture();
  d.generated=now.toISOString();
  const annual=row(year);
  annual.facts.revenue={tag:'Revenues',value:400};annual.facts.net_income={tag:'NetIncomeLoss',value:-20};
  available(d.companies[0],[annual]);
  assert.equal(validateCompanyResearch(d),true);
  const traceCalls=[],downloads=[];
  const ctx={esc:v=>String(v??''),fmt:(v,n)=>v.toFixed(n),intro:(k,h,p)=>`<h1>${h}</h1><p>${p}</p>`,
    notice:v=>`<p>${v}</p>`,metric:(k,v,n)=>`<p>${k} ${v} ${n??''}</p>`,table:rows=>JSON.stringify(rows),
    plot:(...args)=>{traceCalls.push(args);return '<div>chart</div>';},download:(label,rows,file)=>{downloads.push({label,rows,file});return '<button>CSV</button>';},
    macro:[],sourceMode:'scheduled',expires:new Date(+now+3600000).toISOString(),expired:false};
  const content=renderCompanyResearch(d,ctx);
  assert.equal(traceCalls.length,3);assert.equal(traceCalls[0][0][0].type,'sankey');assert.equal(traceCalls[1][0][0].type,'sankey');
  assert.match(content,/Net reduction|net reduction/);assert.match(content,/-20\.00/);assert.match(content,/not a source of cash/);
  assert.equal(downloads.length,2);assert.equal(downloads[0].rows[2]['Signed USD'],'420.00');
  assert.match(downloads[0].rows[2]['Source filing'],/sec\.gov\/Archives\/edgar\/data\/320193\//);
  assert.equal(downloads[0].rows[2]['Fiscal end'],annual.end);
  const withheld=renderCompanyResearch(d,{...ctx,expired:true});
  assert.match(withheld,/Company financial diagrams are withheld/);assert.doesNotMatch(withheld,/data-company-flow="income"/);
});

test('flow coverage counts only current drawable diagrams and explicitly withholds missing SEC contact',()=>{
  const d=fixture(),now=Date.parse(d.generated),opts={now,expires:'2025-07-02T00:00:00Z',sourceMode:'scheduled'};
  for(const c of d.companies)c.error='SEC contact identity not configured; source not requested.';
  let coverage=companyFlowCoverage(d,opts);
  assert.deepEqual(coverage,{available:0,total:25,contactMissing:true});
  assert.match(companyFlowCoverageText(coverage),/0 \/ 25 issuers.*no source request was made/);
  available(d.companies[0],[row(2024)]);
  available(d.companies[1],[row(2023)]);
  coverage=companyFlowCoverage(d,opts);
  assert.deepEqual(coverage,{available:1,total:25,contactMissing:false});
  assert.equal(companyFlowCoverage(d,{...opts,sourceMode:'offline'}).available,0);
  assert.equal(companyFlowCoverage(d,{...opts,expires:'2025-06-30T00:00:00Z'}).available,0);
});
