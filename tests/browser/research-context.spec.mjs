import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';

async function contextFixture(page,file,rows){
  const generated=new Date().toISOString();
  const end=new Date();end.setUTCDate(end.getUTCDate()-30);
  const current=end.toISOString().slice(0,10);
  const previous=new Date(end);previous.setUTCFullYear(previous.getUTCFullYear()-2);
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    delete data.release_id;syntheticContextMarkers(data,{research_context_schema:1});data.generated=generated;data.expires=new Date(Date.now()+3600000).toISOString();await route.fulfill({response,json:data});
  });
  await page.route('**/data/'+file+'.json',route=>route.fulfill({json:{schema:1,generated,method:'Synthetic browser fixture, not live source data.',metrics:rows.map(([id,name,value,status])=>({id,name,unit:file==='global-sovereign'?'% of GDP':'%',denominator:'Fixture only',status:status||'current',publisher:'Fixture',source_url:'https://example.com',retrieved:generated,freshness_budget_days:210,latest_observation:current,points:[{date:previous.toISOString().slice(0,10),value:value-1},{date:current,value}]}))}}));
}

test('Household exposure, historical warning, reset calculation and history control',async ({page},testInfo)=>{
  await contextFixture(page,'household-stress',[
    ['arm_count_share','Outstanding ARM share',4],['arm_balance_share','Outstanding ARM balance share',7],
    ['coupon_under4','Origination coupon below 4%',50],['arm_origination_share','ARM share of new originations',8,'late'],
    ['arm_recent','ARM originated within four years',2],['arm_older','ARM originated more than four years ago',2],
    ['refinance_share','Refinance share of new originations',40],['delinquency_30_89','Mortgages 30–89 days delinquent',2],
    ['delinquency_90_plus','Mortgages 90+ days delinquent',1,'late'],
    ['fhfa_past_due_30_89','FHFA mortgages 30–89 days past due',1.8],['fhfa_past_due_90_plus','FHFA mortgages 90+ days past due',0.9]]);
  await openView(page,'household','Household financial stress');
  await expect(page.locator('.answer-panel')).toContainText('4.0% of outstanding loans');
  await expect(page.locator('#content .notice').first()).toContainText('ARM share of new originations: Past update window');
  await expect(page.getByText('Actual reset dates are not observed.',{exact:false})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Quarterly mortgage performance (FHFA)'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Monthly delinquency history (CFPB)'})).toBeVisible();
  await expect(page.locator('#content .notice').first()).toContainText('Mortgages 90+ days delinquent');
  await page.getByLabel('Index at next reset (%)',{exact:true}).fill('1');
  await page.getByLabel('Index at next reset (%)',{exact:true}).press('Tab');
  await expect(page.locator('.metric').filter({hasText:'Next illustrative rate'})).toContainText('3.50%');
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect.poll(()=>page.locator('.chart').first().evaluate(el=>el.data?.[0]?.x.length)).toBe(1);
  const width=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);expect(width[0]).toBeLessThanOrEqual(width[1]+2);
  await page.screenshot({path:testInfo.outputPath('household-context.png'),fullPage:true});
});

test('Sovereign debt uses dated comparable definitions; no default-risk conclusion',async ({page},testInfo)=>{
  await contextFixture(page,'global-sovereign',[['US','United States',110],['JP','Japan',190],['GB','United Kingdom',100,'late']]);
  await openView(page,'sovereign','Global sovereign debt');
  await expect(page.locator('.notice').filter({hasText:'United Kingdom: Past update window'})).toBeVisible();
  await expect(page.locator('.answer-panel')).toContainText('2 of 3 economies');
  await expect(page.locator('.metric').filter({hasText:'Japan'})).toContainText('190.0% of GDP');
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect.poll(()=>page.locator('.chart').first().evaluate(el=>el.data?.[0]?.x.length)).toBe(1);
  await page.screenshot({path:testInfo.outputPath('sovereign-context.png'),fullPage:true});
});

test('Unavailable household context never claims current exposure',async ({page})=>{
  await contextFixture(page,'household-stress',[]);
  await openView(page,'household','Household financial stress');
  await expect(page.locator('.answer-panel')).toContainText('Current national ARM exposure cannot be verified');
  await expect(page.locator('.chart')).toHaveCount(0);
  await expect(page.getByText('No source observations in this history window.',{exact:true})).toHaveCount(4);
});

test('Reset edits clear stale payments immediately and keep keyboard focus',async ({page})=>{
  await contextFixture(page,'household-stress',[]);
  await openView(page,'household','Household financial stress');
  const months=page.getByLabel('Remaining months',{exact:true});
  const rate=page.locator('.metric').filter({hasText:'Next illustrative rate'});
  await expect(rate).toContainText('5.50%');
  await months.fill('');
  await expect(rate).toHaveCount(0);
  await expect(months).toBeFocused();
  await months.pressSequentially('12.5');
  await expect(rate).toHaveCount(0);
  await months.fill('300');
  await expect(rate).toContainText('5.50%');
  const index=page.getByLabel('Index at next reset (%)',{exact:true});
  await index.fill('1');
  await expect(rate).toContainText('3.50%');
  await index.press('Tab');
  await expect(page.getByLabel('Margin (percentage points)',{exact:true})).toBeFocused();
  await expect(index).toHaveValue('1');
});

test('First and later resets keep independent caps and reject conflicts',async ({page})=>{
  await contextFixture(page,'household-stress',[]);
  await openView(page,'household','Household financial stress');
  const stage=page.getByRole('combobox',{name:'Next adjustment',exact:true});
  const result=page.locator('#reset-result');
  const rate=result.locator('.metric').filter({hasText:'Next illustrative rate'});
  await expect(result).toContainText('$1,251.56');
  await expect(result).toContainText('$1,535.22');
  await expect(result).toContainText('$283.66');
  await page.getByLabel('Initial rate (%)',{exact:true}).fill('3.125');
  await page.getByLabel('First adjustment cap (percentage points)').fill('3');
  await expect(rate).toContainText('6.125%');
  await stage.selectOption('later');
  await page.getByLabel('Current rate (%)',{exact:true}).fill('4');
  await page.getByLabel('Later adjustment cap (percentage points)').fill('0.5');
  await expect(rate).toContainText('4.50%');
  await page.getByLabel('Lifetime increase cap (percentage points)').fill('0.75');
  await expect(rate).toHaveCount(0);
  await expect(result).toContainText('lifetime cap');
  await page.getByLabel('Lifetime increase cap (percentage points)').fill('5');
  await stage.selectOption('first');
  await expect(rate).toContainText('6.125%');
  await stage.selectOption('later');
  await expect(rate).toContainText('4.50%');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
});
