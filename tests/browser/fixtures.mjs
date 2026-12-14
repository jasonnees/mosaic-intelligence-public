import {test as base, expect} from '@playwright/test';

/** Every test keeps machine evidence. A real screenshot is attempted only when
 * a page exists and a test/diagnostic fails; failures before launch have CI logs. */
export const test = base.extend({
  browserDiagnostics: [async ({page, baseURL}, use, testInfo) => {
    const evidence = {pageErrors: [], consoleErrors: [], requestFailures: [], httpFailures: [], warnings: []};
    const origin = new URL(baseURL).origin;
    page.on('pageerror', error => evidence.pageErrors.push({message: error.message, stack: error.stack}));
    page.on('console', message => {
      const detail = {message: message.text(), location: message.location()};
      if (message.type() === 'error') evidence.consoleErrors.push(detail);
      else if (message.type() === 'warning') evidence.warnings.push(detail);
    });
    page.on('requestfailed', request => evidence.requestFailures.push({
      url: request.url(), method: request.method(), error: request.failure()?.errorText || 'Unknown request failure',
    }));
    page.on('response', response => {
      if (new URL(response.url()).origin === origin && response.status() >= 400) {
        evidence.httpFailures.push({url: response.url(), status: response.status()});
      }
    });
    await use(evidence);
    const unexpectedRequests = evidence.requestFailures.filter(item => item.error !== 'net::ERR_ABORTED');
    const failures = [
      ...evidence.pageErrors.map(item => `JavaScript: ${item.message}`),
      ...evidence.consoleErrors.map(item => `Console: ${item.message}`),
      ...unexpectedRequests.map(item => `Network: ${item.error} (${item.url})`),
      ...evidence.httpFailures.map(item => `HTTP ${item.status}: ${item.url}`),
    ];
    evidence.testStatus = testInfo.status;
    evidence.diagnosticFailures = failures;
    if (testInfo.status !== testInfo.expectedStatus || failures.length) {
      try {
        if (page.isClosed()) throw new Error('Page closed before failure screenshot could be taken.');
        const screenshot = testInfo.outputPath('failure-page.png');
        await page.screenshot({path: screenshot, fullPage: true, timeout: 10_000});
        await testInfo.attach('failure-page', {path: screenshot, contentType: 'image/png'});
        evidence.screenshot = 'failure-page.png';
      } catch (error) {
        evidence.screenshotUnavailable = error.message;
      }
    }
    await testInfo.attach('browser-diagnostics', {body: JSON.stringify(evidence, null, 2), contentType: 'application/json'});
    expect(failures, 'Unexpected browser errors; inspect diagnostics, screenshot, and trace attachments.').toEqual([]);
  }, {auto: true}],
});

export {expect};

export async function openView(page, view, title) {
  const response = await page.goto(`/?view=${encodeURIComponent(view)}`, {waitUntil: 'domcontentloaded'});
  expect(response?.ok(), 'The route must return a successful document response.').toBeTruthy();
  await expect(page).toHaveTitle(`${title} · Mosaic Income`);
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.getByText('The explorer could not load its data.', {exact: false})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Try again', exact: true})).toHaveCount(0);
  // Each chart present in the rendered page must finish creating its SVG.
  for (const chart of await page.locator('#content .chart:visible').all()) {
    await expect(chart.locator('svg.main-svg').first()).toBeAttached();
  }
  const width = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(width.content, 'The page must fit the viewport; data tables may scroll inside their containers.').toBeLessThanOrEqual(width.viewport + 2);
}
