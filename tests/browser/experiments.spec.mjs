import {test,expect,openView} from './fixtures.mjs';

test('retirement scenarios preserve the active plan and test complete windows',async({page},testInfo)=>{
  await openView(page,'income','Retirement Income Stress Lab');
  const start=Number(await page.locator('#income-start').inputValue());
  await page.locator('[data-jump-trial]').click();
  const topic=page.locator('#trial-topic'),out=page.locator('#experiment-output');
  const calculate=page.locator('#experiment-form button');
  await expect(topic).toBeFocused();
  await expect(out).toContainText('65 of 69');
  await expect(out).toContainText('69 periods tested, from 1928–1957 through 1996–2025');
  await expect(page.locator('#trial-to')).toHaveValue('2025');
  await page.locator('#trial-from').fill('1966');
  await page.locator('#trial-to').fill('1995');
  await calculate.click();
  await expect(out).toContainText('0 of 1');
  await expect(out).toContainText('One period tested, 1966–1995');
  await page.locator('#trial-to').fill('1996');
  await calculate.click();
  await expect(out).toContainText('2 periods tested, from 1966–1995 through 1967–1996');
  await page.locator('#trial-to').fill('1994');
  await calculate.click();
  await expect(out).toContainText('at least 30 consecutive calendar years');
  await topic.selectOption('work');
  await page.locator('#trial-contribution').fill('5000');
  await calculate.click();
  await expect(out.locator('tbody tr')).toHaveCount(4);
  await expect(out).toContainText(String(start+5));
  await topic.selectOption('benefit');
  await page.locator('#trial-delay').fill('3');
  await page.locator('#trial-amount').fill('4000');
  await calculate.click();
  await expect(out).toContainText(String(start+3));
  await expect(out).toContainText('69 of 69');
  await topic.selectOption('sequence');
  await expect(out).toContainText('Reversed');
  await expect(out).toContainText('Weakest starts');
  await topic.selectOption('prices');
  await expect(out).toContainText('2 pp');
  await page.locator('#trial-extra').fill('5');
  await calculate.click();
  await expect(out).toContainText('5 pp');
  await topic.selectOption('life');
  await expect(out.locator('tbody tr')).toHaveCount(4);
  await expect(out).toContainText('of 49');
  await page.locator('#experiments').screenshot({path:testInfo.outputPath('longevity.png')});
  await expect(page.locator('#income-start')).toHaveValue(String(start));
  await expect(page.locator('#income-ss')).toHaveValue('0');
  await expect(page.locator('#income-end')).toHaveValue(String(start+29));
  expect(page.url()).not.toMatch(/5000|4000/);
});

test('household resilience links the reset and transfers only the chosen expenses',async({page},testInfo)=>{
  // The checked-in preview lacks the deployment's live household companion.
  if(process.env.LOCAL_PREVIEW==='true'){
    const {generated}=await (await page.request.get('/data/catalog.json')).json();
    await page.route('**/data/household-stress.json',route=>route.fulfill({json:{
      schema:1,generated,metrics:[],method:'Empty historical context fixture for the local budget test.'
    }}));
  }
  await openView(page,'household','Household financial stress');
  const panel=page.locator('#household-budget');
  const result=page.locator('#household-result');
  await page.locator('[data-house=loss]').fill('50');
  await expect(result).toContainText('$1,290 a month');
  await page.locator('[data-house=linked]').check();
  await expect(result).toContainText('Linked principal and interest');
  await page.locator('[data-reset=balance]').fill('-3');
  await expect(result.locator('[data-use-household]')).toHaveCount(0);
  await page.locator('[data-house=linked]').uncheck();
  await expect(result).toContainText('$1,290 a month');
  await panel.screenshot({path:testInfo.outputPath('budget.png')});
  await page.locator('[data-use-household]').click();
  await expect(page.locator('#income-essentials')).toHaveValue('51480');
  await expect(page.locator('#income-flexible')).toHaveValue('10800');
  await expect(page.locator('#income-balance')).toHaveValue('100000');
  expect(page.url()).not.toContain('51480');
});
