import {test, expect, openView} from './fixtures.mjs';
import {jstAuditFixture} from '../fixtures/jst-audit.mjs';

test('JST guide preserves publisher links, citations, license and all variable groups', async ({page}, testInfo) => {
  await openView(page, 'jst', 'JST Macrohistory');
  await expect(page.getByRole('heading', {name: 'Jordà–Schularick–Taylor Macrohistory Database'})).toBeVisible();
  for (const name of ['Real economy', 'International', 'Government', 'Money, prices, and interest rates',
    'Credit data', 'House prices', 'Crisis dates', 'Rates of return', 'Peg data', 'Bank balance-sheet ratios']) {
    await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
  }
  const source = page.getByRole('link', {name: 'Open the JST Macrohistory Database, downloads, and documentation'});
  await expect(source).toHaveAttribute('href', 'https://www.macrohistory.net/database/');
  await expect(source).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.getByRole('link', {name: 'Read Release 6 documentation'})).toHaveAttribute('href', /JST_documentationR6\.pdf/);
  await expect(page.getByRole('link', {name: 'Read the license terms'})).toHaveAttribute('href', 'https://www.macrohistory.net/database/licence-terms/');
  await expect(page.getByText('CC BY-NC-SA 4.0', {exact: false})).toBeVisible();
  await expect(page.getByText('corporate debt', {exact: false})).toBeVisible();
  await expect(page.getByText('dividend return', {exact: false})).toBeVisible();
  for (const citation of ['Macrofinancial History and the New Business Cycle Facts',
    'The Rate of Return on Everything', 'Bank capital redux']) {
    await expect(page.locator('.source-notes').filter({hasText: 'Citations'})).toContainText(citation);
  }
  await expect(page.getByText('No cycle tests have run.', {exact: false})).toBeVisible();
  await expect(page.locator('#snapshot-status')).toBeEmpty();
  await expect(page.locator('#history-control')).toBeHidden();
  await expect(page.getByRole('link', {name: 'Cycles & waves (experimental)', exact: true}).last()).toHaveAttribute('href', '?view=cycles');
  await page.screenshot({path: testInfo.outputPath('jst-guide.png'), fullPage: true, animations: 'disabled'});
});

for (const [label, payload, warning] of [
  ['unavailable', null, 'coverage audit is unavailable'],
  ['partial', {country_count:18, jst_variable_count:48}, 'does not match the pinned Release 6'],
  ['hash mismatch', {...jstAuditFixture(), sha256:'0'.repeat(64)}, 'does not match the pinned Release 6'],
  ['valid with uneven variable coverage', jstAuditFixture(), 'Uneven coverage: 1 of 48'],
]) {
  test('Cycles research: ' + label, async ({page}, testInfo) => {
    // Intercept the public aggregate endpoint; do not download or publish raw JST data.
    await page.route('**/data/cycles-source-audit.json', route => route.fulfill({
      contentType: 'application/json', body: JSON.stringify(payload),
    }));
    await openView(page, 'cycles', 'Cycles & waves (experimental)');
    const alerts = page.getByRole('region', {name: 'JST data warnings'});
    await expect(alerts).toContainText(warning);
    const summary = page.locator('.cycles-summary');
    await expect(summary).toContainText('0 of 7 tests run');
    if (label.startsWith('valid')) {
      await expect(summary).toContainText('1870–2020');
      await expect(summary).toContainText('sample is verified');
    } else {
      await expect(summary).toContainText('Unavailable');
      await expect(page.locator('#content')).not.toContainText('1870–2020');
      await expect(page.locator('#content')).not.toContainText('sample is verified');
    }
    await expect(page.locator('#history-control')).toBeHidden();
    await expect(page.locator('#snapshot-status')).toBeEmpty();
    const order = await page.evaluate(() => Boolean(document.querySelector('.data-alerts')
      .compareDocumentPosition(document.querySelector('.cycles-summary')) & Node.DOCUMENT_POSITION_FOLLOWING));
    expect(order).toBeTruthy();
    const questions=page.locator('.cycle-questions summary');
    await expect(questions).toHaveCount(7);
    await expect(questions.filter({hasText:'Pending'})).toHaveCount(7);
    await questions.first().click();
    await expect(summary.getByText(/Replicate the published/)).toBeVisible();
    await expect(page.locator('#cycle-topic')).toHaveCount(label.startsWith('valid') ? 1 : 0);
    await expect(page.locator('#panic-result')).toContainText('0 of 2 dates matched');
    await expect(page.locator('#content')).not.toContainText('The source version and coverage are verified');
    await page.getByText('Source coverage and build verification', {exact: true}).click();
    const width = await page.evaluate(() => ({content: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth}));
    expect(width.content).toBeLessThanOrEqual(width.viewport + 2);
    await page.screenshot({path: testInfo.outputPath('cycles.png'), fullPage: true, animations: 'disabled'});
  });
}

test('Benner comparisons respond independently and preserve keyboard focus',async({page})=>{
  const audit=jstAuditFixture();
  audit.coverage_by_variable[0].variable='tbus';
  audit.coverage_by_variable[1].variable='hpnom';
  await page.route('**/data/cycles-source-audit.json',route=>route.fulfill({json:audit}));
  await openView(page,'cycles','Cycles & waves (experimental)');
  const result=page.locator('#panic-result'),performance=page.locator('#cycle-performance');
  await expect(result).toContainText('1893, 1907');
  const base=await performance.innerText();
  await page.locator('#panic-window').selectOption('2');
  await expect(result).toContainText('1893 · Nationwide panic');
  await page.locator('#panic-scope').focus();
  await page.locator('#panic-scope').selectOption('all');
  await expect(page.locator('#panic-scope')).toBeFocused();
  await expect(result).toContainText('1890 · Regional panic');
  expect(await performance.innerText()).toBe(base);
  await page.getByText('See the three calendars and sources').click();
  await expect(page.locator('.cycle-line')).toHaveCount(3);
  await page.locator('#cycle-calendar').selectOption('low');
  await page.locator('#cycle-asset').selectOption('treasuries');
  await page.locator('#cycle-years').selectOption('10');
  await expect(performance).toContainText('1932–1941');
  await expect(performance).toContainText('10-year Treasuries');
  await expect(result).toContainText('1890 · Regional panic');
  await page.locator('.cycle-coverage summary').click();
  await expect(page.locator('#cycle-coverage')).toContainText('Business loans');
  await page.locator('#cycle-topic').selectOption('returns');
  await expect(page.locator('#cycle-coverage')).toContainText('House prices');
  await page.locator('#cycle-topic').selectOption('all');
  await expect(page.locator('#cycle-coverage progress')).toHaveCount(48);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});

test('invalid return history leaves the historical comparison available',async({page})=>{
  await page.route('**/data/cycles-source-audit.json',route=>route.fulfill({json:jstAuditFixture()}));
  await page.route('**/data/portfolio.json',route=>route.fulfill({json:{returns:[]}}));
  await openView(page,'cycles','Cycles & waves (experimental)');
  await expect(page.locator('#cycle-performance')).toContainText('unavailable');
  await expect(page.locator('#panic-result')).toContainText('0 of 2 dates matched');
});
