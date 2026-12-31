import {createHash} from 'node:crypto';
import {test,expect,openView} from './fixtures.mjs';
import {syntheticBudget} from '../fixtures/treasury-budget.mjs';
import {flowFixture} from '../fixtures/flow-atlas.mjs';

test('Treasury diagram switches periods and shows signed detail and export',async({page})=>{
  let data;
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json(),now=new Date();
    // The preview catalog may be weeks old. Use a genuinely fresh synthetic
    // generation and preserve release addressing instead of relaxing freshness.
    const generated=now.toISOString(),fx=flowFixture(now,generated);
    const addressed=Object.hasOwn(catalog,'release_id')?{release_id:createHash('sha256').update(generated).digest('hex')}:{};
    data={...fx.data,treasury_budget:syntheticBudget(generated)};
    await route.fulfill({response,json:{...catalog,...fx.catalog,...addressed,mode:'scheduled'}});
  });
  await page.route(url=>/\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname),
    route=>route.fulfill({json:data}));
  await openView(page,'flows','Flow atlas');
  const panel=page.locator('[data-flow=budget]');
  await expect(panel.locator('.sankey-link').first()).toBeAttached();
  await expect(panel.locator('.flow-stat')).toContainText('Deficit');
  await page.getByLabel('Budget period').selectOption('fytd');
  await expect(panel.locator('.flow-stat')).toContainText('Surplus');
  await expect(panel.locator('.sankey-link').first()).toBeAttached();
  await panel.locator('summary').click();
  await expect(panel.locator('table')).toContainText('-1.000');
  await expect(panel.getByRole('button',{name:'Download diagram data'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});
