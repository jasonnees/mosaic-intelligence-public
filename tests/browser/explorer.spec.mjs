import {test, expect, openView} from './fixtures.mjs';

const routes = [
  ['overview', 'Overview'],
  ['equity', 'Equity risk'],
  ['growth', 'Recession & growth'],
  ['inflation', 'Inflation risk'],
  ['rates', 'Interest rates'],
  ['credit', 'Credit stress'],
  ['housing', 'Housing conditions'],
  ['cpi', 'CPI & components'],
  ['gdp', 'GDP & components'],
  ['history', 'Market history'],
  ['portfolio', 'Portfolio Stress Lab'],
  ['compare', 'Allocation comparison'],
  ['catalog', 'Data catalog'],
  ['health', 'Data health'],
  ['method', 'Sources & methodology'],
];

for (const [view, title] of routes) {
  test(`${title} route renders without browser errors`, async ({page}, testInfo) => {
    await openView(page, view, title);
    await expect(page.getByRole('link', {name: 'Mosaic Income overview', exact: true})).toBeVisible();
    if (['history', 'portfolio', 'compare'].includes(view)) {
      await expect(page.locator('#content .chart').first()).toBeVisible();
    }
    if (['overview', 'cpi', 'portfolio'].includes(view)) {
      // Review evidence is distinct from the failure screenshots in fixtures.
      const screenshotPath = testInfo.outputPath(`visual-review-${view}.png`);
      await page.screenshot({path: screenshotPath, fullPage: true, animations: 'disabled'});
      await testInfo.attach(`Visual review: ${title} (${testInfo.project.name})`, {
        path: screenshotPath,
        contentType: 'image/png',
      });
    }
  });
}

test('invalid portfolio allocation is rejected and recovers after correction', async ({page}) => {
  await openView(page, 'portfolio', 'Portfolio Stress Lab');
  const stocks = page.getByLabel('Stocks (%)', {exact: true});
  await stocks.fill('80');
  await stocks.press('Tab');
  await expect(page.locator('.notice').filter({hasText: 'Allocation must total 100%'})).toBeVisible();
  await expect(page.locator('#content .metrics')).toHaveCount(0);
  await expect(page.locator('#content .chart')).toHaveCount(0);
  await stocks.fill('60');
  await stocks.press('Tab');
  await expect(page.locator('.notice').filter({hasText: 'Allocation must total 100%'})).toHaveCount(0);
  await expect(page.locator('#content .metrics')).toBeVisible();
  await expect(page.locator('#content .chart svg.main-svg').first()).toBeAttached();
});

test('historical pre-stress control updates the selected case', async ({page}) => {
  await openView(page, 'history', 'Market history');
  await page.getByLabel('Historical period', {exact: true}).selectOption('depression');
  await expect(page).toHaveURL(/regime=depression/);
  await expect(page.getByRole('heading', {name: 'The crash and the Depression', exact: true})).toBeVisible();
  const pre = page.getByLabel('Show pre-stress reference periods only', {exact: true});
  await pre.check();
  await expect(pre).toBeChecked();
  await expect(page.locator('#content .chart svg.main-svg').first()).toBeAttached();
});

test('mobile navigation opens, changes route, and closes', async ({page, isMobile}) => {
  test.skip(!isMobile, 'Mobile menu behavior is exercised only in the mobile project.');
  await openView(page, 'overview', 'Overview');
  const menu = page.getByRole('button', {name: 'Menu', exact: true});
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#sidebar').getByRole('link', {name: 'Data catalog', exact: true}).click();
  await expect(page).toHaveTitle('Data catalog · Mosaic Income');
  await expect(page.locator('main h1')).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('CPI tiles show dated prior readings when the latest annual comparison is missing',async({page})=>{
  const current=new Date();
  const previous=new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()-2,1));
  const latest=new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()-1,1));
  const keys=['Headline CPI','Core CPI','Shelter','Energy'];
  await page.route('**/data/macro.json',async route=>{
    const response=await route.fetch();const data=await response.json();
    delete data.cpi.approximation;
    data.cpi.periods['12'].rates=[
      {date:previous.toISOString(),...Object.fromEntries(keys.map((k,n)=>[k,[3.7,2.6,3.2,0][n]]))},
      {date:latest.toISOString(),...Object.fromEntries(keys.map(k=>[k,null]))}
    ];
    await route.fulfill({response,json:data});
  });
  await openView(page,'cpi','CPI & components');
  const tiles=page.locator('#content .metrics .metric');
  await expect(tiles).toHaveCount(4);
  const label=previous.toLocaleDateString('en-US',{year:'numeric',month:'short',timeZone:'UTC'});
  for(let n=0;n<4;n++){
    await expect(tiles.nth(n).locator('.metric-value')).toHaveText(['3.70%','2.60%','3.20%','0.00%'][n]);
    await expect(tiles.nth(n).locator('.metric-note')).toHaveText(`Latest available · ${label} · 12-month change`);
  }
  await expect(page.locator('.notice').filter({hasText:'tiles show the latest available readings'})).toBeVisible();
});

test('CPI approximations stay labeled in tiles, charts and CSV and can be turned off',async({page})=>{
  const keys=['Headline CPI','Core CPI','Shelter','Energy'];
  await page.route('**/data/macro.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    const current=new Date(),latest=new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()-1,1)).toISOString();
    const previous=new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()-2,1)).toISOString();
    const observed=[{date:previous,...Object.fromEntries(keys.map(k=>[k,2]))},{date:latest,...Object.fromEntries(keys.map(k=>[k,null]))}];
    data.cpi.periods['12']={rates:observed,effects:[]};
    data.cpi.approximation={source:'https://www.bls.gov/cpi/factsheets/approximating-missing-data.htm',indexes:[{date:'2025-10-01'}],periods:{'12':{rates:[observed[0],{date:latest,...Object.fromEntries(keys.map(k=>[k,3])),'Unofficial estimate':keys.join('; ')}],effects:[]}}};
    await route.fulfill({response,json:data});
  });
  await openView(page,'cpi','CPI & components');
  const toggle=page.getByLabel('Include unofficial estimates for the October 2025 gap');
  await expect(toggle).toBeChecked();
  await expect(page.locator('.metrics .metric-note').first()).toContainText('Unofficial estimate');
  await expect(page.locator('.metrics .metric-value').first()).toHaveText('3.00%');
  const trace=await page.locator('.chart').first().evaluate(el=>el.data[0]);
  expect(trace.marker.symbol).toBe('diamond');expect(trace.text.at(-1)).toContain('Unofficial estimate');
  const downloadEvent=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export history',exact:true}).click();
  const downloaded=await downloadEvent;
  const stream=await downloaded.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();
  expect(csv).toContain('Unofficial estimate');expect(csv).toContain(keys.join('; '));
  await toggle.uncheck();
  await expect(page.locator('.metrics .metric-value').first()).toHaveText('2.00%');
  await expect(page.locator('.metrics .metric-note').first()).toContainText('Latest available');
  const observed=await page.locator('.chart').first().evaluate(el=>el.data[0]);
  expect(observed.y.at(-1)).toBeNull();
});

for(const [view,title] of [['inflation','Inflation risk'],['cpi','CPI & components'],['gdp','GDP & components']]){
  test(`${title} charts honor the history range, including rapid changes`,async({page})=>{
    await openView(page,view,title);
    const control=page.getByLabel('History',{exact:true});
    async function check(years){
      await control.selectOption(String(years));
      await expect(page).toHaveURL(new RegExp(`years=${years}`));
      await expect.poll(async()=>page.locator('.chart').evaluateAll((els,years)=>els.length>0&&els.every(el=>{
        const axis=el.layout?.xaxis;
        if(!axis)return false;
        if(!years)return axis.autorange===true;
        const span=(Date.parse(axis.range?.[1])-Date.parse(axis.range?.[0]))/86400000;
        return axis.autorange===false&&Math.abs(span-years*365.25)<2;
      }),years)).toBe(true);
    }
    await check(1);await check(10);await check(0);
    await control.selectOption('2');await control.selectOption('20');await check(5);
  });
}
