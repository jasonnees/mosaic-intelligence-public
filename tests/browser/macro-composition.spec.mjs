import {test,expect,openView} from './fixtures.mjs';

test('CPI composition shows eight published weights, source year and accessible export',async({page})=>{
  await page.route(url=>url.pathname.endsWith('/macro.json'),async route=>{
    const response=await route.fetch(),data=await response.json();
    const rates=(data.cpi.approximation?.periods?.[12]||data.cpi.periods[12]).rates;
    const year=Number(rates.at(-1).date.slice(0,4))-1;
    // Test-only controlled shares; no production fixture or live value changes.
    data.cpi.weights[year]=Object.fromEntries(Object.keys(data.cpi.groups).map((key,i)=>[key,[15,42,3,16,9,5,7,3][i]]));
    await route.fulfill({response,json:data});
  });
  await openView(page,'cpi','CPI & components');
  const panel=page.locator('[data-cpi-composition]');
  await expect(panel).toContainText('published index weights, not dollar flows');
  await expect(panel.getByRole('img',{name:/December \d{4} CPI-U relative importance/})).toHaveAttribute('aria-label',/December \d{4} CPI-U relative importance/);
  await expect(panel.locator('svg.main-svg').first()).toBeAttached();
  await panel.locator('summary').click();
  await expect(panel.locator('tbody tr')).toHaveCount(8);
  await expect(panel.getByRole('button',{name:'Download basket weights'})).toBeVisible();
  await expect(panel.getByRole('link',{name:'BLS relative importance source'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});

test('GDP waterfall reconciles signed components, residual, and headline in one quarter',async({page})=>{
  await page.route(url=>url.pathname.endsWith('/macro.json'),async route=>{
    const response=await route.fetch(),data=await response.json();
    data.gdp.points=[{date:'2026-07-01',1:4.3,2:2.64,8:1.98,14:1.82,15:-3.14,22:.95,11:100}];
    await route.fulfill({response,json:data});
  });
  await openView(page,'gdp','GDP & components');
  const panel=page.locator('[data-gdp-bridge]'),chart=panel.getByRole('img',{name:'Signed GDP contribution waterfall for 2026 Q3',exact:true});
  await expect(chart).toHaveAttribute('aria-label','Signed GDP contribution waterfall for 2026 Q3');
  await expect(chart.locator('svg.main-svg').first()).toBeAttached();
  await expect.poll(()=>chart.evaluateAll(els=>els[0]?.data?.[0]?.measure)).toEqual(['relative','relative','relative','relative','relative','relative','total']);
  await panel.locator('summary').click();
  await expect(panel.locator('tbody tr')).toHaveCount(7);
  await expect(panel.locator('table')).toContainText('-3.14');
  await expect(panel.locator('table')).toContainText('0.05');
  await expect(panel.locator('table')).toContainText('4.30');
  await expect(panel.getByRole('button',{name:'Download GDP bridge'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});

test('GDP waterfall withholds a material reconciliation error without suppressing existing warning',async({page})=>{
  await page.route(url=>url.pathname.endsWith('/macro.json'),async route=>{
    const response=await route.fetch(),data=await response.json();
    data.gdp.points=[{date:'2026-07-01',1:4.9,2:2.64,8:1.98,14:1.82,15:-3.14,22:.95}];
    await route.fulfill({response,json:data});
  });
  await openView(page,'gdp','GDP & components');
  const panel=page.locator('[data-gdp-bridge]');
  await expect(panel).toContainText('materially differs');
  await expect(panel.locator('.chart')).toHaveCount(0);
  await expect(page.locator('#content')).toContainText('Verify the source before interpreting');
});
