import {test,expect,openView} from './fixtures.mjs';

test('Household publisher evidence explains age and flags a separate period mismatch',async ({page},testInfo)=>{
  const generated=new Date().toISOString();
  const last=new Date();last.setUTCDate(last.getUTCDate()-30);
  const observed=last.toISOString().slice(0,10);
  const now=new Date(generated), reported=now.toISOString().slice(0,10);
  const row=(id,name,coverage_status,status='current')=>({
    id,name,unit:'%',denominator:'Synthetic browser fixture',status,
    publisher:'FHFA NMDB',source_url:'https://www.fhfa.gov/data/nmdb',retrieved:generated,
    latest_observation:observed,freshness_budget_days:210,
    points:[{date:observed,value:4}],
    release_evidence:{coverage_status,published:reported,precision:'day',
      reported_through:coverage_status==='mismatch'?reported:observed,checked_at:generated}
  });
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    delete data.release_id;data.generated=generated;data.expires=new Date(Date.now()+3600000).toISOString();
    await route.fulfill({response,json:data});
  });
  await page.route('**/data/household-stress.json',route=>route.fulfill({json:{
    schema:1,generated,method:'Synthetic browser fixture, not live source data.',
    metrics:[row('arm_count_share','Outstanding ARM share','mismatch'),
      row('arm_balance_share','Outstanding ARM balance share','matched'),
      row('arm_origination_share','ARM share of new originations','matched','late')]
  }}));
  await openView(page,'household','Household financial stress');
  await expect(page.locator('#content .notice').first()).toContainText('Past update window');
  await expect(page.locator('#content .notice').first()).toContainText('publisher-listed period matched at retrieval');
  await expect(page.locator('#content .notice').first()).toContainText('differs from the downloaded archive');
  await expect(page.locator('.answer-panel')).toContainText('Current national ARM exposure cannot be verified');
  await page.getByText('Source dates, interpretation and coverage',{exact:true}).click();
  await expect(page.getByText('Publisher/file period mismatch',{exact:true})).toBeVisible();
  await expect(page.getByText('Matched publisher-listed period at retrieval',{exact:true}).first()).toBeVisible();
  const width=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(width[0]).toBeLessThanOrEqual(width[1]+2);
  await page.screenshot({path:testInfo.outputPath('publication-evidence.png'),fullPage:true});
});
