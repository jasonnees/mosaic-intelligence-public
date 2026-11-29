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
