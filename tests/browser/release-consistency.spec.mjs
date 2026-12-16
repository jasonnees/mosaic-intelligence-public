import {test,expect} from './fixtures.mjs';

test('CPI refuses a mixed release and succeeds after an exact-generation retry',async ({page})=>{
  let mismatch=true;
  await page.route('**/data/macro.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    if(mismatch)data.generated='2020-01-01T00:00:00Z';
    await route.fulfill({response,json:data});
  });
  await page.goto('/?view=cpi');
  await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toBeVisible();
  await expect(page.locator('#content .chart')).toHaveCount(0);
  mismatch=false;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await expect(page).toHaveTitle('CPI & components · Mosaic Income');
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
});
