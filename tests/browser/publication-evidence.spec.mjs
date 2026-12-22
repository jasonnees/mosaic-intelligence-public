import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';

test('Household publisher evidence explains age and flags a separate period mismatch',async ({page},testInfo)=>{
  const generated=new Date().toISOString();
  const last=new Date();last.setUTCMonth(last.getUTCMonth()-13,0);
  const observed=last.toISOString().slice(0,10);
  const now=new Date(generated), reported=now.toISOString().slice(0,10);
  const row=(id,name,coverage_status,status='current')=>({
    id,name,unit:'%',denominator:'Synthetic browser fixture',status,
    publisher:'FHFA NMDB',source_url:'https://www.fhfa.gov/data/nmdb',retrieved:generated,
    latest_observation:observed,freshness_budget_days:210,
    points:[{date:observed,value:4}],
    release_evidence:{source_page:'https://www.fhfa.gov/data/nmdb',page_sha256:'a'.repeat(64),coverage_status,published:reported,precision:'day',
      reported_through:coverage_status==='mismatch'?reported:observed,checked_at:generated}
  });
  const cfpb={...row('delinquency_30_89','Mortgages 30–89 days delinquent','matched','late'),publisher:'CFPB',freshness_budget_days:180};
  cfpb.release_evidence={...cfpb.release_evidence,source_page:'https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/',published:reported.slice(0,7),precision:'month'};
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    delete data.release_id;data.generated=generated;data.expires=new Date(Date.now()+3600000).toISOString();
    syntheticContextMarkers(data,{research_context_schema:1});
    await route.fulfill({response,json:data});
  });
  await page.route('**/data/household-stress.json',route=>route.fulfill({json:{
    schema:1,generated,method:'Synthetic browser fixture, not live source data.',
    metrics:[row('arm_count_share','Outstanding ARM share','mismatch'),
      row('arm_balance_share','Outstanding ARM balance share','matched'),
      row('arm_origination_share','ARM share of new originations','matched','late'),
      row('refinance_share','Refinance share of new originations','matched','late'),
      cfpb,{...cfpb,id:'delinquency_90_plus',name:'Mortgages 90+ days delinquent'}]
  }}));
  await page.route('**/data/global-sovereign.json',route=>route.fulfill({json:{schema:1,generated,metrics:[]}}));
  await page.route('**/data/macro-watch.json',route=>route.fulfill({json:{schema:1,generated,sources:[],watches:{},series:{},domain_health:{}}}));
  await openView(page,'household','Household financial stress');
  const checkCoverage=async root=>{
    const groups=root.locator('.dated-coverage li');
    await expect(groups).toHaveCount(2);
    await expect(groups.first()).toContainText('ARM share of new loans and refinancing share');
    await expect(groups.first()).toContainText('Published '+now.toLocaleDateString('en-US',{month:'short',year:'numeric',day:'numeric',timeZone:'UTC'})+'.');
    await expect(groups.last()).toContainText('30–89 days delinquent and 90+ days delinquent');
    await expect(groups.last()).toContainText('Published '+now.toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})+'.');
    await expect(root.locator('.notice').filter({hasText:'differs from the downloaded archive'})).toBeVisible();
    await expect(root.locator('.notice:not(.dated-coverage)').filter({hasText:'ARM share of new originations'})).toHaveCount(0);
  };
  await checkCoverage(page.locator('#content'));
  await expect(page.locator('.answer-panel')).toContainText('Current national ARM exposure cannot be verified');
  await page.getByText('Source dates, interpretation and coverage',{exact:true}).click();
  await expect(page.getByText('Publisher/file period mismatch',{exact:true})).toBeVisible();
  await expect(page.getByText('Matched publisher-listed period at retrieval',{exact:true}).first()).toBeVisible();
  const width=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(width[0]).toBeLessThanOrEqual(width[1]+2);
  await page.screenshot({path:testInfo.outputPath('publication-evidence.png'),fullPage:true});
  await openView(page,'health','Data health');
  const health=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Household financial stress',exact:true})});
  await checkCoverage(health);
  await page.screenshot({path:testInfo.outputPath('publication-evidence-health.png'),fullPage:true});
});
