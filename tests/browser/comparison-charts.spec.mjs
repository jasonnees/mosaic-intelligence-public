import {jstAuditFixture} from '../fixtures/jst-audit.mjs';
import {test,expect,openView} from './fixtures.mjs';

test('risk chart follows the highlighted mix and withholds one-year volatility',async({page})=>{
  await openView(page,'compare','Allocation comparison');
  const plot=page.getByRole('img',{name:/Annual volatility versus annualized return/});
  await expect(plot.locator('svg.main-svg').first()).toBeAttached();
  await page.locator('#highlight').selectOption({label:'90/10'});
  await expect.poll(()=>plot.evaluateAll(els=>els[0]?.data?.[1]?.text?.[0]??'')).toContain('90/10');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
  const end=await page.locator('#end').inputValue();
  await page.locator('#start').fill(end);
  await page.locator('#start').press('Tab');
  await expect(page.getByText('Select at least two calendar years to compare annual volatility.')).toBeVisible();
  await expect(plot).toHaveCount(0);
});

test('Benner calendar distinguishes observations from calls as the scope changes',async({page})=>{
  await page.route('**/data/cycles-source-audit.json',route=>route.fulfill({json:jstAuditFixture()}));
  await openView(page,'cycles','Cycles & waves (experimental)');
  const strip=page.locator('#panic-result .panic-timeline');
  await expect(strip.locator('.call')).toHaveCount(2);
  await expect(strip.locator('.observed')).toHaveCount(2);
  await page.locator('#panic-window').selectOption('2');
  await expect(strip.locator('.matched')).toHaveCount(1);
  await expect(strip.locator('.window')).toHaveCount(8);
  await page.locator('#panic-scope').selectOption('all');
  await expect(strip.locator('.observed,.matched')).toHaveCount(10);
  await expect(strip).toHaveAttribute('aria-label',/1890/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});
