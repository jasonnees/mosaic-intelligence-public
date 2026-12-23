import {test,expect,openView} from './fixtures.mjs';

test('personal overview separates revised values from new reports and keeps saved amounts closed',async({page})=>{
  let visit=0;
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    const day=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10);
    catalog.expires=new Date(Date.now()+3600000).toISOString();
    catalog.mode='live';
    for(const i of catalog.indicators.filter(i=>['UNRATE','HOUST'].includes(i.series_id))){
      i.live_ok=true;
      i.timing={};
      i.max_age_days=100;
      i.observation={observed_at:day(i.series_id==='HOUST'?2-visit:2),status:'fresh',watch:'Unavailable',value:4+visit};
    }
    await route.fulfill({response,json:catalog});
  });
  await openView(page,'overview','Overview');
  const brief=page.locator('.visit-brief');
  await expect(brief).toContainText('Your next visit');
  visit++;
  await page.reload();
  await expect(brief).toContainText('Revised');
  await expect(brief).toContainText('New observation');
  await page.locator('[data-spotlight=UNRATE]').click();
  await expect(brief).toContainText('Revised');
  await page.locator('[data-plan-impact]').click();
  await expect(page.locator('#plan-impact')).toContainText('Save a plan');
});

test('historical follow-up opens the exact completed window and keeps mix, balance and inflation basis',async({page})=>{
  await openView(page,'compare','Allocation comparison');
  await page.locator('#highlight').selectOption('70/30');
  await page.locator('#real').check();
  await page.locator('#balance').fill('253432');
  await page.locator('#balance').press('Tab');
  await page.locator('#navigation a[href="?view=lookalikes"]').evaluate(el=>el.click());
  const link=page.locator('[data-window-start]').first();
  await expect(link).toBeVisible();
  const start=await link.getAttribute('data-window-start'),end=await link.getAttribute('data-window-end');
  const rate=await link.innerText();
  await link.click();
  await expect(page.locator('#start')).toHaveValue(start);
  await expect(page.locator('#end')).toHaveValue(end);
  await expect(page.locator('#highlight')).toHaveValue('70/30');
  await expect(page.locator('#balance')).toHaveValue('253432');
  await expect(page.locator('#real')).toBeChecked();
  await expect(page.locator('.answer-panel').first()).toContainText(rate);
  expect(page.url()).not.toContain('253432');
});
