import {test,expect,openView} from './fixtures.mjs';

const ids=['NCBCEPNW','NCBCMDPNWMV','NCBCMDPMVCE'];
async function mockValuation(page,{status='current',empty=false,mismatch=false,complete=false,gap=false}={}){
  const generated=new Date().toISOString();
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
    catalog.corporate_valuation_schema=1;
    await route.fulfill({response:res,json:catalog});
  });
  await page.route('**/data/corporate-valuation.json',route=>route.fulfill({json:{
    schema:1,generated:mismatch?new Date(Date.now()-86400000).toISOString():generated,
    method:'Synthetic browser fixture. Not a public-stock P/E.',
    metrics:ids.map((id,i)=>({id,name:['Market equity / net worth','Debt / net worth','Debt / market equity'][i],
      unit:i===2?'% of market equity':'% of net worth',denominator:'Synthetic only',publisher:'Fixture',
      status:empty?'unavailable':i===0?status:'current',latest_observation:empty?null:latest,freshness_budget_days:210,
      points:empty?[]:series(i),retrieved:generated}))
  }}));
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
  await page.unrouteAll({behavior:'wait'});
  await mockValuation(page,{mismatch:true});
  await openView(page,'valuation','Corporate valuation');
  await expect(page.locator('#content .notice')).toContainText('belongs to a different release');
  await expect(page.locator('#content .chart')).toHaveCount(0);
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
