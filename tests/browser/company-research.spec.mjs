import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {createHash} from 'node:crypto';
import {COMPANY_UNIVERSE} from '../../web/js/company-research-view.js';

const SOURCE='https://data.sec.gov/api/xbrl/companyfacts/';
const today=new Date().toISOString().slice(0,10);
const currentYear=new Date().getUTCFullYear();
const fiscalYear=currentYear-(today>=currentYear+'-03-01'?1:2);
const tag=(name,value)=>({tag:name,value});
function annual(year,cik,fcf){
  return {start:year+'-01-01',end:year+'-12-31',filed:(year+1)+'-03-01',
    accession:String(cik).padStart(10,'0')+'-'+String(year+1).slice(-2)+'-000001',
    free_cash_flow:fcf*1e9,
    facts:{
      operating_cash_flow:tag('NetCashProvidedByUsedInOperatingActivities',(fcf+25)*1e9),
      capital_expenditures:tag('PaymentsToAcquirePropertyPlantAndEquipment',25e9),
      revenue:tag('RevenueFromContractWithCustomerExcludingAssessedTax',fcf*5e9),
      net_income:tag('NetIncomeLoss',fcf*2e9),
      diluted_shares:tag('WeightedAverageNumberOfDilutedSharesOutstanding',5e9),
    }};
}
function companies({offline=false}={}){
  return Object.entries(COMPANY_UNIVERSE).map(([ticker,cik])=>{
    const unavailable=offline||ticker==='ABBV';
    const latest=ticker==='AAPL'?80:ticker==='MSFT'?45:ticker==='CRM'?10:ticker==='CSCO'?20:30;
    return {ticker,cik,name:unavailable?null:({AAPL:'Apple Inc.',MSFT:'Microsoft Corporation'}[ticker]??ticker+' fixture'),
      source_url:SOURCE+'CIK'+String(cik).padStart(10,'0')+'.json',
      source_sha256:unavailable?null:'a'.repeat(64),
      error:unavailable?(offline?'Offline preview; source not requested.':'SEC data unavailable or not verified.'):null,
      annual:unavailable?[]:Array.from({length:11},(_,i)=>{const a=annual(fiscalYear-10+i,cik,latest-10+i);if(ticker==='AMZN')a.facts.capital_expenditures.tag='PaymentsToAcquireProductiveAssets';return a;})};
  });
}
async function mockCompanies(page,{offline=false,malformed=false,missingCapex=false,late=false,losses=false,missingRevenue=false,missingContact=false}={}){
  const generated=new Date().toISOString(),releaseId=createHash('sha256').update(generated).digest('hex');
  await page.route('**/data/catalog.json',async route=>{
    const res=await route.fetch(),catalog=await res.json();
    catalog.release_id=releaseId;
    catalog.generated=generated;
    catalog.expires=new Date(Date.now()+3600000).toISOString();
    catalog.mode=offline?'offline':'scheduled';
    syntheticContextMarkers(catalog,{company_research_schema:1});
    await route.fulfill({response:res,json:catalog});
  });
  const issuers=companies({offline:offline||missingContact});
  if(missingContact)for(const issuer of issuers)issuer.error='SEC contact identity not configured; source not requested.';
  if(losses){const annual=issuers[0].annual.at(-1);annual.facts.net_income.value=-20e9;
    annual.facts.operating_cash_flow.value=-15e9;annual.facts.capital_expenditures.value=5e9;annual.free_cash_flow=-20e9;}
  if(missingRevenue)issuers[0].annual.at(-1).facts.revenue=null;
  if(malformed)issuers[0].source_url='https://example.invalid/fake';
  if(late)issuers.find(c=>c.ticker==='AMD').annual.splice(-2);
  if(missingCapex){
    issuers[0].annual.at(-1).facts.capital_expenditures=null;
    issuers[0].annual.at(-1).free_cash_flow=null;
  }
  await page.route('**/data/releases/'+releaseId+'/company-research.json',route=>route.fulfill({json:{
    schema:1,generated,source:SOURCE,companies:issuers,
  }}));
  // Data Health loads Macro Watch in addition to explicit company research.
  // Supply a same-generation synthetic fixture, never swallow HTTP failures.
  await page.route('**/data/releases/'+releaseId+'/macro-watch.json',route=>route.fulfill({json:{
    schema:1,generated,
    sources:[{id:'test:macro-health',name:'Synthetic Macro Watch source',status:'current',latest_observation:generated.slice(0,10),freshness_budget_days:5}],
    domain_health:{trade:{status:'current',current_sources:1,source_count:1,quorum_met:true,meaning:'Synthetic test source is current.'}},
    watches:{currencies:[],shipping:[],climate:[],sovereign_debt:[],capital_flows:[],trade:[]},series:{}
  }}));
}

test('Company research shows dated SEC cash-flow facts and manual valuations',async ({page})=>{
  await mockCompanies(page);
  await openView(page,'companies','Company research');
  await expect(page.locator('#content .answer-panel')).toContainText('$80.00B');
  await expect(page.getByRole('heading',{name:'Free cash flow history'})).toBeVisible();
  await expect(page.getByRole('link',{name:'10-K filing'}).first()).toHaveAttribute('href',/sec\.gov\/Archives\/edgar\/data\/320193\//);
  const cash=page.getByLabel('Normalized FCFE ($B)',{exact:true});
  const cap=page.getByLabel('Market capitalization ($B)',{exact:true});
  const result=page.locator('#company-results');
  await expect(cash).toHaveValue('');
  await expect(cap).toHaveValue('');
  await expect(result).toContainText('No fair value estimate is available yet');
  await cap.fill('800');
  await expect(result).toContainText('10.0%');
  await expect(result).toContainText('10.0×');
  await cash.fill('100');
  await page.getByLabel('Annual FCFE growth (%)',{exact:true}).fill('0');
  await page.getByLabel('Terminal FCFE growth (%)',{exact:true}).fill('0');
  await page.getByLabel('Shares outstanding (millions, optional)',{exact:true}).fill('5000');
  await expect(result).toContainText('$1,000.00B');
  await expect(result).toContainText('$200.00');
  await expect(result).toContainText('25.0%');
  await expect(result.getByRole('heading',{name:'How sensitive is the model?'})).toBeVisible();
  await page.getByLabel('Terminal FCFE growth (%)',{exact:true}).fill('10');
  await expect(result).toContainText('No fair value estimate is available yet');
  await page.getByRole('button',{name:'Reset assumptions'}).click();
  await expect(cash).toHaveValue('');
  await expect(cap).toHaveValue('');
  await page.getByRole('combobox',{name:'Company',exact:true}).selectOption('MSFT');
  await expect(page.locator('#content .answer-panel')).toContainText('$45.00B');
  await expect(page.getByRole('combobox',{name:'Company',exact:true})).toBeFocused();
  await page.getByRole('combobox',{name:'Company',exact:true}).selectOption('ABBV');
  await expect(page.locator('#content')).toContainText('Latest annual free cash flow is unavailable');
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
});

test('Peer and historical comparisons use only explicit inputs and sector controls',async ({page})=>{
  await mockCompanies(page);
  await openView(page,'companies','Company research');
  await page.getByLabel('Market capitalization ($B)',{exact:true}).fill('800');
  await page.getByText('Compare same-group companies',{exact:true}).click();
  await page.getByLabel('Common market-cap date',{exact:true}).fill(today);
  await page.getByLabel('CRM market cap ($B)',{exact:true}).fill('100');
  await page.getByLabel('CSCO market cap ($B)',{exact:true}).fill('240');
  // Synthetic fixtures use consistent fiscal scope and a subject P/FCF of 10.
  const peers=page.locator('#company-peer-results');
  await expect(peers).toContainText('11.0×');
  await expect(peers).toContainText('-9.1%');
  await page.getByText('Historical P/FCF multiples',{exact:true}).click();
  await page.getByLabel(fiscalYear+'-12-31 cap ($B)',{exact:true}).fill('800');
  await page.getByLabel((fiscalYear-1)+'-12-31 cap ($B)',{exact:true}).fill('790');
  await expect(page.locator('#company-historical-results')).toContainText('10.0×');
  await page.getByRole('combobox',{name:'Cash capex basis',exact:true}).selectOption('Productive assets');
  await expect(page.getByRole('button',{name:'Research AMZN',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Research AAPL',exact:true})).toHaveCount(0);
  await page.getByRole('combobox',{name:'Cash capex basis',exact:true}).selectOption('All');
  await page.getByRole('combobox',{name:'Sector',exact:true}).selectOption('Technology & software');
  await expect(page.getByRole('button',{name:'Research AAPL',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Research ABBV',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Research MSFT',exact:true}).click();
  await expect(page.locator('#content .answer-panel')).toContainText('$45.00B');
});

test('Unavailable latest capex is not silently backfilled from earlier filings',async ({page})=>{
  await mockCompanies(page,{missingCapex:true});
  await openView(page,'companies','Company research');
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
  await expect(page.locator('#content')).toContainText('No earlier period is substituted as the latest figure');
  await expect(page.getByRole('heading',{name:'Free cash flow history'})).toBeVisible();
  const history=page.locator('[aria-label="Annual cash flow history"]');
  await expect(history.locator('tbody tr').first()).toContainText('Unavailable');
  await expect(history.locator('tbody tr').nth(1)).toContainText('$79.00B');
});

test('Offline research is explicitly unavailable but independent scenarios remain usable',async ({page})=>{
  await mockCompanies(page,{offline:true});
  await openView(page,'companies','Company research');
  await expect(page.locator('#content')).toContainText('25 issuers lack complete latest annual FCF');
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
  await expect(page.getByRole('img',{name:'Annual free cash flow, USD billions'})).toHaveCount(0);
  await page.getByLabel('Normalized FCFE ($B)',{exact:true}).fill('100');
  await expect(page.locator('#company-results')).toContainText('How sensitive is the model?');
});

test('Malformed issuer provenance withholds all fundamentals',async ({page})=>{
  await mockCompanies(page,{malformed:true});
  await openView(page,'companies','Company research');
  await expect(page.locator('#content')).toContainText('snapshot is unavailable or could not be verified');
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
  await expect(page.getByRole('link',{name:'10-K filing'})).toHaveCount(0);
  await expect(page.getByText('$80.00B',{exact:true})).toHaveCount(0);
  await openView(page,'health','Data health');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'U.S. company research',exact:true})});
  await expect(panel).toContainText('Company research source context could not be verified');
  await expect(panel.getByText('Latest annual FCF available',{exact:true})).toHaveCount(0);
});

test('Data Health reports unavailable, stale and incomplete company filings',async ({page})=>{
  await mockCompanies(page,{late:true});
  await openView(page,'health','Data health');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'U.S. company research',exact:true})});
  await expect(panel).toContainText('Some annual company filings or history are unavailable or outside the age window.');
  const row=panel.locator('tbody tr').first(),cells=row.locator('td');
  await expect(cells.nth(0)).toHaveText('24 / 25');
  await expect(cells.nth(1)).toHaveText('ABBV');
  await expect(cells.nth(2)).toHaveText('AMD');
  await expect(cells.nth(3)).toHaveText('ABBV, AMD');
});


test('Company financial charts reconcile current signed filing values and export provenance',async ({page})=>{
  await mockCompanies(page);
  await openView(page,'companies','Company research');
  const income=page.locator('[data-company-flow="income"]'),cash=page.locator('[data-company-flow="cash"]');
  await expect(income.getByRole('img',{name:'Revenue to net income, USD billions',exact:true}).locator('.sankey-link')).toHaveCount(3);
  await expect(cash.getByRole('img',{name:'Operating cash flow to free cash flow, USD billions',exact:true}).locator('.sankey-link')).toHaveCount(3);
  await income.locator('summary').click();await cash.locator('summary').click();
  await expect(income.locator('table')).toContainText('240000000000.00');
  await expect(cash.locator('table')).toContainText('80000000000.00');
  const event=page.waitForEvent('download');
  await income.getByRole('button',{name:'Download income reconciliation CSV',exact:true}).click();
  const download=await event,stream=await download.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();
  expect(csv).toContain('240000000000.00');expect(csv).toContain('Calculated: revenue minus net income');expect(csv).toContain('https://www.sec.gov/Archives/edgar/data/320193/');
  await page.getByRole('combobox',{name:'Company',exact:true}).selectOption('MSFT');
  await expect(page.locator('[data-company-flow="income"] .sankey-link')).toHaveCount(3);
  await expect(page.locator('section[aria-labelledby="company-flow-heading"]')).toContainText('MSFT · Fiscal period');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});

test('Loss and negative cash flow do not appear as ordinary positive money flows',async ({page})=>{
  await mockCompanies(page,{losses:true});
  await openView(page,'companies','Company research');
  const income=page.locator('[data-company-flow="income"]'),cash=page.locator('[data-company-flow="cash"]');
  const incomeTrace=await income.getByRole('img',{name:'Revenue to net income, USD billions',exact:true}).evaluate(el=>el.data[0]);
  const cashTrace=await cash.getByRole('img',{name:'Operating cash flow to free cash flow, USD billions',exact:true}).evaluate(el=>el.data[0]);
  expect(incomeTrace.node.label).toContain('Net loss (offset)');expect(cashTrace.node.label).toContain('FCF deficit (offset)');
  expect(incomeTrace.link.value).toEqual([400,20,420]);expect(incomeTrace.link.target).toEqual([0,0,3]);
  expect(cashTrace.link.value).toEqual([15,5,20]);expect(cashTrace.link.source).toEqual([0,0,3]);
  await income.locator('summary').click();await cash.locator('summary').click();
  await expect(income.locator('table')).toContainText('-20000000000.00');await expect(cash.locator('table')).toContainText('-15000000000.00');
});

test('Company diagrams withhold unavailable or stale facts without substituting another annual period',async ({page})=>{
  await mockCompanies(page,{missingRevenue:true,missingCapex:true,late:true});
  await openView(page,'companies','Company research');
  for(const panel of [page.locator('[data-company-flow="income"]'),page.locator('[data-company-flow="cash"]')]){
    await expect(panel).toContainText('Diagram unavailable');await expect(panel.locator('.sankey-link')).toHaveCount(0);
  }
  await page.getByRole('combobox',{name:'Company',exact:true}).selectOption('AMD');
  await expect(page.locator('section[aria-labelledby="company-flow-heading"]')).toContainText('Company financial diagrams are withheld');
  await expect(page.locator('[data-company-flow]')).toHaveCount(0);
});

test('Unconfigured SEC administrative contact reports zero verified diagrams in company view and data health',async ({page})=>{
  await mockCompanies(page,{missingContact:true});
  await openView(page,'companies','Company research');
  await expect(page.locator('#content')).toContainText('0 / 25 issuers have current verified financial diagrams.');
  await expect(page.locator('#content')).toContainText('SEC contact identity is not configured; no source request was made.');
  await expect(page.locator('[data-company-flow]')).toHaveCount(0);
  await openView(page,'health','Data health');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'U.S. company research',exact:true})});
  await expect(panel).toContainText('0 / 25 issuers have current verified financial diagrams.');
  await expect(panel).toContainText('SEC contact identity is not configured; no source request was made.');
});
