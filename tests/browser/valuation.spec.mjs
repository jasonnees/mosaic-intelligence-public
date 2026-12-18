import {createHash} from 'node:crypto';
import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {ERP_METADATA} from '../../web/js/implied-erp.js';

const ids=['NCBCEPNW','NCBCMDPNWMV','NCBCMDPMVCE'];
async function mockValuation(page,{status='current',empty=false,mismatch=false,complete=false,gap=false,erp=null,addressed=false,malformed=false}={}){
  const generated=new Date().toISOString();
  const releaseId=addressed?createHash('sha256').update(generated).digest('hex'):null;
  const recent=new Date();recent.setUTCDate(recent.getUTCDate()-30);
  const historical=new Date(recent);historical.setUTCFullYear(historical.getUTCFullYear()-2);
  const quarterEnd=new Date(Date.UTC(recent.getUTCFullYear(),Math.floor(recent.getUTCMonth()/3)*3,0));
  const index=quarterEnd.getUTCFullYear()*4+Math.floor(quarterEnd.getUTCMonth()/3);
  const period=i=>`${Math.floor(i/4)}-${['03-31','06-30','09-30','12-31'][i%4]}`;
  const latest=complete?period(index):recent.toISOString().slice(0,10),older=historical.toISOString().slice(0,10);
  const series=i=>complete?Array.from({length:81},(_,j)=>({date:period(index-80+j),value:gap&&i===0&&j===20?null:[j===80?250:100+j,50,20][i]})):[{date:older,value:[200,40,20][i]},{date:latest,value:[250,50,20][i]}];
  await page.route('**/data/catalog.json',async route=>{
    const res=await route.fetch(),catalog=await res.json();
    delete catalog.release_id;catalog.generated=generated;catalog.expires=new Date(Date.now()+3600000).toISOString();
    if(addressed)catalog.release_id=releaseId;
    syntheticContextMarkers(catalog,{corporate_valuation_schema:1,...(erp?{implied_erp_schema:1}:{})});
    await route.fulfill({response:res,json:catalog});
  });
  if(erp){
    await page.route('**/data/macro-watch.json',route=>route.fulfill({json:{schema:1,generated,sources:[],watches:{},series:{},domain_health:{}}}));
    const clock=new Date(),end=new Date(Date.UTC(clock.getUTCFullYear(),clock.getUTCMonth()-(erp==='late'?3:0),1)),points=[];
    for(let d=new Date('2008-09-01');d<=end;d.setUTCMonth(d.getUTCMonth()+1)){
      const date=d.toISOString().slice(0,10);
      points.push({date,value:date<'2016-01-01'||(erp==='gap'&&date==='2020-01-01')?null:d.getTime()===end.getTime()?5:4});
    }
    await page.route('**/data/implied-erp.json',route=>route.fulfill({json:{
      schema:1,generated:erp==='mismatch'?new Date(Date.now()-86400000).toISOString():generated,...ERP_METADATA,
      points,retrieved:generated,source_sha256:'a'.repeat(64),error:null
    }}));
  }
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?corporate-valuation\.json$/.test(url.pathname),route=>route.fulfill({json:{
    schema:malformed?2:1,generated:mismatch?new Date(Date.now()-86400000).toISOString():generated,
    method:'Synthetic browser fixture. Not a public-stock P/E.',
    metrics:ids.map((id,i)=>({id,name:['Market equity / net worth','Debt / net worth','Debt / market equity'][i],
      unit:i===2?'% of market equity':'% of net worth',denominator:'Synthetic only',publisher:'Fixture',
      status:empty?'unavailable':i===0?status:'current',latest_observation:empty?null:latest,freshness_budget_days:210,
      points:empty?[]:series(i),retrieved:generated}))
  }}));
  return releaseId;
}
test('Corporate valuation shows dated balance-sheet ratios and honors history',async ({page},testInfo)=>{
  await mockValuation(page);
  await openView(page,'valuation','Corporate valuation');
  await expect(page.locator('.answer-panel')).toContainText('2.50 times net worth');
  await expect(page.locator('#content .notice').first()).toContainText('20-year historical comparison unavailable');
  await expect(page.getByText('Historical percentile',{exact:true})).toHaveCount(0);
  await expect(page.locator('.answer-panel')).toContainText('not a market-wide P/E');
  await expect(page.locator('.answer-panel')).toContainText('Latest relevant reading');
  await expect(page.locator('.metric').filter({hasText:'Market equity / net worth'})).toContainText('250.0% of net worth');
  await expect(page.locator('#sidebar a[aria-current="page"]')).toHaveText('Corporate valuation');
  await expect(page.locator('#content .chart')).toHaveCount(3);
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect.poll(()=>page.locator('.chart').first().evaluate(el=>el.data?.[0]?.x.length)).toBe(1);
  await page.screenshot({path:testInfo.outputPath('valuation.png'),fullPage:true});
});
test('Stale corporate valuation retains history but never asserts a current value',async ({page})=>{
  await mockValuation(page,{status:'late'});
  await openView(page,'valuation','Corporate valuation');
  await expect(page.locator('#content .notice').first()).toContainText('Past update window');
  await expect(page.locator('.answer-panel')).toContainText('Current corporate valuation cannot be verified');
  await expect(page.locator('#content .chart')).toHaveCount(3);
  await expect(page.locator('.metric').filter({hasText:'Market equity / net worth'})).toContainText('Historical / not current');
});
test('Unavailable and mismatched snapshots do not invent ratios',async ({page})=>{
  await mockValuation(page,{empty:true});
  await openView(page,'valuation','Corporate valuation');
  await expect(page.locator('.answer-panel')).toContainText('Current corporate valuation cannot be verified');
  await expect(page.locator('#content .chart')).toHaveCount(0);
  await expect(page.locator('#content .metric-value')).toHaveText(['—','—','—']);
  await expect(page.locator('#content .metric-note')).toHaveText(Array(3).fill('Historical / not current · Unavailable'));
  const archive=page.getByRole('region',{name:'Archived U.S. aggregate earnings valuation'});
  await expect(archive.locator('.notice')).toContainText('not a current market valuation');
  await expect(archive.getByRole('row').filter({hasText:'Jan 5, 2026'})).toContainText('34.22');
  await expect(page.getByRole('region',{name:'Historical market P/E ratios'})).toContainText('Historical data only');
  await page.unrouteAll({behavior:'wait'});
  const paths=[];
  page.on('request',request=>{
    const path=new URL(request.url()).pathname;
    if(path.startsWith('/data/'))paths.push(path);
  });
  const releaseId=await mockValuation(page,{mismatch:true,addressed:true});
  await page.goto('/?view=valuation');
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();
  await expect(page.locator('#content .notice')).toContainText('different snapshot releases');
  await expect(page.locator('#content .chart')).toHaveCount(0);
  await expect(page.locator('#content .metric')).toHaveCount(0);
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
  await expect(archive).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Historical market P/E ratios'})).toHaveCount(0);
  expect(paths.filter(path=>path==='/data/catalog.json')).toHaveLength(2);
  expect(paths.filter(path=>path.endsWith('/corporate-valuation.json'))).toEqual(Array(2).fill('/data/releases/'+releaseId+'/corporate-valuation.json'));
});

test('Ordinary corporate schema failure preserves the two fixed historical exhibits',async ({page})=>{
  // A valid-generation but unsupported schema is not a retryable generation mismatch.
  // Return HTTP 200 so browser diagnostics remain strict about actual HTTP failures.
  await mockValuation(page,{addressed:true,malformed:true});
  await openView(page,'valuation','Corporate valuation');
  await expect(page.locator('#content .notice').first()).toHaveText('The corporate valuation snapshot could not be loaded or belongs to a different release.');
  await expect(page.locator('#content .chart')).toHaveCount(0);
  await expect(page.locator('#content .metric')).toHaveCount(0);
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
  const archive=page.getByRole('region',{name:'Archived U.S. aggregate earnings valuation'});
  await expect(archive).toBeVisible();
  await expect(archive.locator('.notice')).toContainText('not a current market valuation');
  await expect(archive.getByRole('row').filter({hasText:'Jan 5, 2026'})).toContainText('34.22');
  await expect(page.getByRole('region',{name:'Historical market P/E ratios'})).toContainText('Historical data only');
});

test('Corporate valuation fixed reference remains unchanged when chart history changes',async ({page})=>{
  await mockValuation(page,{complete:true});
  await openView(page,'valuation','Corporate valuation');
  await expect(page.locator('.metric').filter({hasText:'Historical percentile'})).toContainText('100.00%');
  await expect(page.locator('.metric').filter({hasText:'Prior 20-year median'})).toContainText('139.50% of net worth');
  await expect(page.locator('.metric').filter({hasText:'Prior 20-year median'})).toContainText('80 observed quarters');
  await expect(page.getByText('Federal Reserve Z.1, revised historical data',{exact:false})).toContainText('not a market-wide P/E, fair value estimate or return forecast');
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect(page.locator('.metric').filter({hasText:'Historical percentile'})).toContainText('100.00%');
  await expect(page.locator('.metric').filter({hasText:'Prior 20-year median'})).toContainText('139.50% of net worth');
});
test('A missing reference quarter suppresses percentile without hiding current ratio',async ({page})=>{
  await mockValuation(page,{complete:true,gap:true});
  await openView(page,'valuation','Corporate valuation');
  await expect(page.locator('#content .notice').first()).toContainText('20-year historical comparison unavailable');
  await expect(page.getByText('Historical percentile',{exact:true})).toHaveCount(0);
  await expect(page.locator('.answer-panel')).toContainText('2.50 times net worth');
});


test('Implied ERP distinguishes the model estimate, prior reference and known leading blanks',async ({page},testInfo)=>{
  await mockValuation(page,{erp:'current'});
  await openView(page,'valuation','Corporate valuation');
  const panel=page.getByRole('region',{name:'Implied equity risk premium'});
  await expect(panel.getByText('Latest monthly model estimate')).toBeVisible();
  await expect(panel.getByText('5.00%',{exact:true})).toBeVisible();
  await expect(panel.getByText('Prior monthly median')).toBeVisible();
  await expect(panel.getByText('100.0%',{exact:true})).toBeVisible();
  await expect(panel).toContainText('earlier calendar entries are intentionally blank');
  await expect(panel).toContainText('Not a realized excess return');
  await expect(panel.getByRole('link',{name:'Author’s reuse statement'})).toBeVisible();
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect(panel.getByText('100.0%',{exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('erp-valuation.png'),fullPage:true});
});

test('ERP gap, stale model and mismatched release never show a current comparison',async ({page})=>{
  for(const scenario of ['gap','late','mismatch']){
    await mockValuation(page,{erp:scenario});
    if(scenario==='mismatch'){
      await page.goto('/?view=valuation');await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();
      await expect(page.locator('#content .notice')).toContainText('different snapshot releases');
      await expect(page.getByRole('region',{name:'Implied equity risk premium'})).toHaveCount(0);
    }else{
      await openView(page,'valuation','Corporate valuation');
      const panel=page.getByRole('region',{name:'Implied equity risk premium'});
      await expect(panel.locator('.notice')).toContainText(scenario==='gap'?'historical percentile withheld':'historical, not current');
      await expect(panel.getByText('Latest monthly model estimate')).toHaveCount(0);
      await expect(panel.getByText('Historical percentile',{exact:true})).toHaveCount(0);
    }
    await page.unrouteAll({behavior:'wait'});
  }
});


test('ERP source health exposes missing model months',async ({page})=>{
  await mockValuation(page,{erp:'gap'});
  const healthPaths=[];page.on('request',request=>healthPaths.push(new URL(request.url()).pathname));
  await openView(page,'health','Data health');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Implied equity risk premium',exact:true})});
  await expect(panel.locator('.notice')).toContainText('1 missing month(s)');
  await expect(panel.getByRole('link',{name:'Open implied risk premium history and method'})).toBeVisible();
  expect(healthPaths.some(path=>/\/(?:household-stress|global-sovereign|treasury-curve|twse-valuation|wdi-equity-size)\.json$/.test(path))).toBe(false);
});

test('Frozen annual cap-to-net-income exhibit is dated and distinct from market index or current valuations',async ({page})=>{
  await mockValuation(page,{empty:true});
  await openView(page,'valuation','Corporate valuation');
  const archive=page.getByRole('region',{name:'Archived U.S. aggregate earnings valuation'});
  await expect(archive.locator('.notice').first()).toContainText('not a current market valuation');
  const latest=archive.getByRole('row').filter({hasText:'Jan 5, 2026'});
  await expect(latest).toContainText('5,994');
  await expect(latest).toContainText('34.22');
  await expect(archive.getByRole('row').filter({hasText:'Jan 5, 2023'})).toContainText('7,165');
  await expect(archive).toContainText('including loss-makers');
  await expect(archive).toContainText('not a fixed-universe comparison');
  await expect(archive).toContainText('No historical rank is calculated');
  await archive.getByText('Sources, archive dates and integrity',{exact:true}).click();
  await expect(archive.getByRole('link',{name:'2026-01-05 source workbook'})).toHaveAttribute('href','https://pages.stern.nyu.edu/~adamodar/pc/archives/pedata25.xls');
  await expect(archive).toContainText('c861bae87c6c5292165661731dcc9c67ade3dc6468d18cdd93e4392fbfc3ffdc');
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect(archive.getByRole('row').filter({hasText:'Jan 5, 2023'})).toContainText('19.86');
});
