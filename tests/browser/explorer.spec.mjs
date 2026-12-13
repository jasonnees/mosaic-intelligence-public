import {test, expect, openView} from './fixtures.mjs';
import {assessPublication} from '../../web/js/ecb-calendar.js';

const routes = [
  ['overview', 'Overview'],
  ['equity', 'Equity risk'],
  ['growth', 'Recession & growth'],
  ['inflation', 'Inflation risk'],
  ['rates', 'Interest rates'],
  ['credit', 'Credit stress'],
  ['housing', 'Housing conditions'],
  ['macro', 'Global Macro Watch'],
  ['jst', 'JST Macrohistory'],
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
    if (view === 'macro') await page.route('**/data/macro-watch.json', route => route.fulfill({json:{schema:1,generated:new Date().toISOString(),sources:[],watches:{currencies:[],shipping:[],climate:[],sovereign_debt:[],capital_flows:[],trade:[]},domain_health:{},series:{},method_note:'Offline route smoke fixture.'}}));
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

test('JST Macrohistory page presents the source, variables, license and citations',async({page})=>{
  await openView(page,'jst','JST Macrohistory');
  for(const heading of ['What this database adds','Variables in the database','How we can use it to test cycle claims','Source, license and citations'])
    await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  for(const category of ['Real economy','International','Government','Money, prices & interest rates','Credit data','House prices','Crisis dates','Rates of return','Peg data','Bank balance-sheet ratios'])
    await expect(page.getByRole('heading',{name:category,exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Open official database and downloads'})).toHaveAttribute('href','https://www.macrohistory.net/database/');
  await expect(page.getByText('CC BY-NC-SA 4.0',{exact:false})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
});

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

test('Global Macro Watch renders feed freshness and all three responsive charts', async ({page}) => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = assessPublication({latest_observation: '2000-01-03', retrieved: new Date().toISOString()}, new Date()).expected_observation_date;
  await page.route('**/data/catalog.json', async route => {
    const response = await route.fetch();
    const catalog = await response.json();
    catalog.expires = new Date(Date.now() + 86_400_000).toISOString();
    await route.fulfill({response, json: catalog});
  });
  await page.route('**/data/macro-watch.json', route => route.fulfill({json: {
    schema: 1,
    generated: new Date().toISOString(),
    sources: [
      {id: 'currency:USD', name: 'ECB daily euro reference rates', status: 'current', latest_observation: yesterday, freshness_budget_days: 5, retrieved: new Date().toISOString(), cadence: 'Working days', note: 'Reference rate'},
      {id: 'portwatch:chokepoint1', name: 'IMF PortWatch daily chokepoint activity', status: 'current', latest_observation: yesterday, freshness_budget_days: 14, retrieved: new Date().toISOString(), cadence: 'Daily', note: 'AIS transit calls'},
      {id: 'climate:global', name: 'Copernicus Climate Pulse global air-temperature anomaly', status: 'current', latest_observation: yesterday, freshness_budget_days: 7, retrieved: new Date().toISOString(), cadence: 'Daily', note: 'Global anomaly'},
      {id: 'trade:exports', name: 'U.S. exports', domain: 'trade', status: 'late', latest_observation: '2026-01-01', freshness_budget_days: 75, retrieved: new Date().toISOString(), cadence: 'Monthly', note: 'Monthly series overdue'},
    ],
    watches: {
      currencies: [{id: 'USD', source_id: 'currency:USD', name: 'US dollar', quote: 'USD per EUR', latest: 1.08, observed_at: yesterday, status: 'watch', change_30d_pct: 4.2, change_90d_pct: 5.1, rule: 'Currency change screen'}],
      shipping: [{id: 'chokepoint1', source_id: 'portwatch:chokepoint1', name: 'Suez Canal', seven_day_average: 18, below_baseline_pct: 27, seasonal_coverage_years: 3, seasonal_candidate_years: 5, seasonal_minimum_years: 3, observed_at: yesterday, status: 'watch', rule: 'Seasonal transit screen'}],
      climate: [{id: 'global_surface_air_temperature', source_id: 'climate:global', name: 'Global surface-air temperature anomaly', seven_day_mean_anomaly_c: 0.8, observed_at: yesterday, status: 'no signal', rule: 'Same-season anomaly screen'}],
    },
    series: {
      currencies: {USD: [{date: yesterday, value: 0.92}, {date: today, value: 0.93}], BRL: [{date: yesterday, value: 5.4}, {date: today, value: 5.5}]},
      shipping: {chokepoint1: [{date: yesterday, value: 18}, {date: today, value: 19}]},
      // Match build_macro_watch: climate history is an array, unlike keyed currencies/shipping.
      climate: [{date: yesterday, value: 0.8}, {date: today, value: 0.9}],
    },
    method_note: 'Exploratory test fixture.',
  }}));
  await openView(page, 'macro', 'Global Macro Watch');
  await expect(page.getByRole('heading', {name: 'Warnings and active watches', exact: true})).toBeVisible();
  await expect(page.locator('#content .panel').first()).toContainText('U.S. exports');
  await expect(page.getByRole('heading', {name: 'Current watch signals', exact: true})).toBeVisible();
  await expect(page.locator('#content .chart')).toHaveCount(3);
  await expect(page.getByText('3/5 complete historical years · minimum 3')).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Currency reference rates', exact: true})).toBeVisible();
  await expect(page.getByText('currency units per U.S. dollar', {exact: false}).first()).toBeVisible();
  const climatePanel = page.locator('#content .panel').filter({
    has: page.getByRole('heading', {name: 'Global surface-air temperature anomaly', exact: true}),
  });
  const climateChart = climatePanel.locator('.chart');
  await expect(climateChart.locator('svg.main-svg').first()).toBeAttached();
  const climateTrace = await climateChart.evaluate(el => ({x: el.data[0].x, y: el.data[0].y}));
  expect(climateTrace).toEqual({x: [yesterday, today], y: [0.8, 0.9]});
  await expect(page.locator('#content').getByText('Suez Canal', {exact: true}).first()).toBeVisible();
  for (const chart of await page.locator('#content .chart').all()) {
    await expect(chart.locator('svg.main-svg').first()).toBeAttached();
  }
});

test('Global Macro Watch renders governed debt, flow and trade panels independently', async ({page}) => {
  const observed = new Date().toISOString().slice(0, 10);
  await page.route('**/data/catalog.json', async route => {
    const response = await route.fetch(), catalog = await response.json();
    catalog.expires = new Date(Date.now() + 86_400_000).toISOString();
    await route.fulfill({response, json: catalog});
  });
  await page.route('**/data/macro-watch.json', route => route.fulfill({json: {
    schema: 2, generated: new Date().toISOString(),
    sources: [
      {id: 'debt:auctions', name: 'U.S. Treasury marketable securities auction results', domain: 'sovereign_debt', publisher: 'U.S. Treasury Fiscal Data', status: 'current', latest_observation: observed, freshness_budget_days: 7, cadence: 'Several auctions per week', retrieved: new Date().toISOString()},
      {id: 'debt:us', name: 'U.S. public debt outstanding', domain: 'sovereign_debt', publisher: 'U.S. Treasury Fiscal Data', status: 'current', latest_observation: observed, freshness_budget_days: 5, cadence: 'Daily business days', retrieved: new Date().toISOString()},
      {id: 'flows:tic', name: 'Treasury TIC cross-border portfolio flows', domain: 'capital_flows', publisher: 'U.S. Treasury TIC', status: 'current', latest_observation: observed, freshness_budget_days: 120, cadence: 'Monthly release', retrieved: new Date().toISOString()},
      {id: 'flows:tic_holdings', name: 'Treasury TIC foreign Treasury holdings by country', domain: 'capital_flows', publisher: 'U.S. Treasury TIC', status: 'current', latest_observation: observed, freshness_budget_days: 120, cadence: 'Monthly', retrieved: new Date().toISOString()},
      {id: 'trade:exports', name: 'U.S. exports of goods and services', domain: 'trade', publisher: 'BEA via FRED', status: 'current', latest_observation: observed, freshness_budget_days: 120, cadence: 'Monthly', retrieved: new Date().toISOString()},
      {id: 'trade:imports', name: 'U.S. imports of goods and services', domain: 'trade', publisher: 'BEA via FRED', status: 'current', latest_observation: observed, freshness_budget_days: 120, cadence: 'Monthly', retrieved: new Date().toISOString()},
    ],
    source_registry: {
      'debt:auctions': {domain: 'sovereign_debt', publisher: 'U.S. Treasury Fiscal Data', cadence: 'Several auctions per week', expected_lag_days: 1, freshness_budget_days: 7, revision_policy: 'Treasury may correct published auction records.', reuse_status: 'Public data.'},
      'debt:us': {domain: 'sovereign_debt', publisher: 'U.S. Treasury Fiscal Data', cadence: 'Daily business days', expected_lag_days: 1, freshness_budget_days: 5, revision_policy: 'Latest official observations.', reuse_status: 'Public data.'},
      'flows:tic': {domain: 'capital_flows', publisher: 'U.S. Treasury TIC', cadence: 'Monthly release', expected_lag_days: 45, freshness_budget_days: 120, revision_policy: 'May be revised.', reuse_status: 'Public data.'},
      'flows:tic_holdings': {domain: 'capital_flows', publisher: 'U.S. Treasury TIC', cadence: 'Monthly', expected_lag_days: 45, freshness_budget_days: 120, revision_policy: 'May be revised; country attribution is imperfect.', reuse_status: 'Public data.'},
      'trade:exports': {domain: 'trade', publisher: 'BEA via FRED', cadence: 'Monthly', expected_lag_days: 45, freshness_budget_days: 120, revision_policy: 'May be revised.', reuse_status: 'Public data.'},
      'trade:imports': {domain: 'trade', publisher: 'BEA via FRED', cadence: 'Monthly', expected_lag_days: 45, freshness_budget_days: 120, revision_policy: 'May be revised.', reuse_status: 'Public data.'},
    },
    domain_health: {
      sovereign_debt: {status: 'current', current_sources: 2, source_count: 2, minimum_current: 1, quorum_met: true, meaning: 'At least one of the U.S. debt-stock and auction sources is current.'},
      capital_flows: {status: 'current', current_sources: 2, source_count: 2, minimum_current: 1, quorum_met: true, meaning: 'At least one Treasury TIC flow or country-holdings source is current.'},
      trade: {status: 'current', current_sources: 2, source_count: 2, minimum_current: 2, quorum_met: true, meaning: 'Exports and imports sources are both current.'},
    },
    watches: {
      currencies: [], shipping: [], climate: [],
      sovereign_debt: [{id: 'treasury_auction_results', source_id: 'debt:auctions', name: 'U.S. Treasury auction results', observed_at: observed, data_status: 'current', status: 'context', latest_high_yield_pct: 4.3, latest_bid_to_cover_ratio: 2.8, rule: 'Context series only.'}, {id: 'us_federal_debt', source_id: 'debt:us', name: 'U.S. federal debt', observed_at: observed, data_status: 'current', status: 'context', total_public_debt: 38e12, debt_held_by_public: 30e12, change_1y_pct: 4.2, rule: 'Context series only.'}],
      capital_flows: [{id: 'us_tic_flows', source_id: 'flows:tic', name: 'U.S. cross-border portfolio flows', observed_at: observed, data_status: 'current', status: 'context', total_net_inflows_millions: 155318, private_net_inflows_millions: 266964, official_net_inflows_millions: -5958, rule: 'Excludes direct investment.'}, {id: 'us_tic_country_holdings', source_id: 'flows:tic_holdings', name: 'Foreign holdings of U.S. Treasury securities by reported country', observed_at: observed, data_status: 'current', status: 'context', grand_total_billions: 9241.2, top_country_holdings: [{country: 'Japan', holdings_billions: 1063.1}], rule: 'Reported custody locations are not necessarily beneficial owners.'}],
      trade: [
        {id: 'us_exports', source_id: 'trade:exports', name: 'U.S. exports of goods and services', observed_at: observed, data_status: 'current', status: 'context', value_millions: 331355, rule: 'U.S. monthly data.'},
        {id: 'us_imports', source_id: 'trade:imports', name: 'U.S. imports of goods and services', observed_at: observed, data_status: 'current', status: 'context', value_millions: 369573, same_month_trade_balance_millions: -38218, rule: 'U.S. monthly data.'},
      ],
    },
    series: {
      currencies: {}, shipping: {}, climate: [],
      sovereign_debt: [{date: observed, total_public_debt: 38e12, debt_held_by_public: 30e12}],
      treasury_auctions: [{date: observed, security_type: 'Note', security_term: '10-Year', high_yield_pct: 4.3, bid_to_cover_ratio: 2.8}],
      capital_flows: [{date: observed, total_net_inflows_millions: 155318, private_net_inflows_millions: 266964, official_net_inflows_millions: -5958}],
      treasury_holdings_by_country: {Japan: [{date: observed, value: 1063.1}]},
      trade: {exports: [{date: observed, value_millions: 331355}], imports: [{date: observed, value_millions: 369573}]},
    },
    method_note: 'Context data are not calibrated alerts.',
  }}));
  await openView(page, 'macro', 'Global Macro Watch');
  for (const title of ['Domain health', 'U.S. federal debt and auctions', 'Recent Treasury auctions', 'U.S. cross-border portfolio flows', 'Foreign Treasury holdings by reported country', 'U.S. trade in goods and services']) {
    await expect(page.getByRole('heading', {name: title, exact: true})).toBeVisible();
  }
  await expect(page.locator('#content .chart')).toHaveCount(6);
  await page.getByText('Source governance', {exact: true}).click();
  await expect(page.getByText('U.S. Treasury Fiscal Data', {exact: true}).last()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});

for (const [label, status, ageDays, expected] of [
  ['partial comparison history', 'not evaluated', 1, 'not evaluated'],
  ['unknown evaluation status', 'unknown', 1, 'not evaluated'],
  ['missing evaluation status', undefined, 1, 'not evaluated'],
  ['current watch', 'watch', 1, 'watch'],
  ['current completed comparison', 'no signal', 1, 'no signal'],
  ['stale watch', 'watch', 30, 'not evaluated'],
]) {
  test(`Global Macro Watch preserves ${label}`, async ({page}) => {
    const observed = ageDays > 5 ? new Date(Date.now() - ageDays * 86_400_000).toISOString().slice(0, 10) : assessPublication({latest_observation: '2000-01-03', retrieved: new Date().toISOString()}, new Date()).expected_observation_date;
    await page.route('**/data/catalog.json', async route => {
      const response = await route.fetch();
      const catalog = await response.json();
      catalog.expires = new Date(Date.now() + 86_400_000).toISOString();
      await route.fulfill({response, json: catalog});
    });
    await page.route('**/data/macro-watch.json', route => route.fulfill({json: {
      schema: 1,
      generated: new Date().toISOString(),
      sources: [{id: 'currency:USD', name: 'ECB daily euro reference rates', status: 'current',
        latest_observation: observed, freshness_budget_days: 5, retrieved: new Date().toISOString()}],
      watches: {currencies: [{id: 'USD', source_id: 'currency:USD', name: 'US dollar',
        quote: 'USD per EUR', latest: 1.08, observed_at: observed, status,
        change_30d_pct: status === 'watch' ? 4.2 : 1, change_90d_pct: status === 'no signal' ? 1 : null, rule: 'Currency change screen'}], shipping: [], climate: []},
      series: {currencies: {}, shipping: {}, climate: []},
    }}));
    await openView(page, 'macro', 'Global Macro Watch');
    const row = page.getByRole('row').filter({has: page.getByRole('cell', {name: 'US dollar', exact: true})});
    await expect(row.getByRole('cell').nth(1)).toHaveText(expected);
    await expect(row.getByRole('cell').nth(4)).toHaveText(ageDays > 5 ? 'late' : 'current');
  });
}


for (const [label, now, retrieved, publication, expectedSignal, observed='2026-12-11', missed=null] of [
  ['predeadline Friday fixing', '2026-12-14T16:59:00Z', '2026-12-14T16:50:00Z', 'current', 'watch'],
  ['missing Monday fixing after successful retrieval', '2026-12-14T17:01:00Z', '2026-12-14T17:00:00Z', 'expected_release_missing', 'not evaluated', '2026-12-11', '2026-12-14'],
  ['retained Monday failure after Tuesday deadline', '2026-12-15T17:01:00Z', '2026-12-14T17:01:00Z', 'expected_release_missing', 'not evaluated', '2026-12-11', '2026-12-14'],
  ['Monday fixing clears fault before Tuesday deadline', '2026-12-15T16:59:00Z', '2026-12-14T17:01:00Z', 'current', 'watch', '2026-12-14'],
  ['Monday fixing cannot establish Tuesday release', '2026-12-15T17:01:00Z', '2026-12-14T17:01:00Z', 'snapshot_behind', 'not evaluated', '2026-12-14'],
  ['snapshot behind Monday deadline', '2026-12-14T17:01:00Z', '2026-12-14T16:50:00Z', 'snapshot_behind', 'not evaluated'],
]) {
  test(`Global Macro Watch ECB calendar: ${label}`, async ({page}) => {
    await page.clock.setFixedTime(new Date(now));
    await page.route('**/data/catalog.json', async route => {
      const response=await route.fetch(), catalog=await response.json();
      catalog.expires='2026-12-16T00:00:00Z';
      await route.fulfill({response,json:catalog});
    });
    await page.route('**/data/macro-watch.json', route => route.fulfill({json:{
      sources:[{id:'currency:USD',name:'ECB daily euro reference rates',status:'current',
        latest_observation:observed,retrieved,retrieval_status:'success',freshness_budget_days:5}],
      watches:{currencies:[{id:'USD',source_id:'currency:USD',name:'US dollar',status:'watch',
        observed_at:observed,latest:1.08,quote:'USD per EUR',change_30d_pct:4.2,change_90d_pct:5.1,rule:'Currency change screen'}],shipping:[],climate:[]},
      series:{currencies:{},shipping:{},climate:[]},
    }}));
    await openView(page,'macro','Global Macro Watch');
    const row=page.getByRole('row').filter({has:page.getByRole('cell',{name:'US dollar',exact:true})});
    await expect(row.getByRole('cell').nth(1)).toHaveText(expectedSignal);
    await expect(row.getByRole('cell').nth(4)).toHaveText(publication === 'expected_release_missing' ? 'Expected fixing missing' : publication === 'snapshot_behind' ? 'Snapshot predates deadline' : publication);
    const source=page.getByRole('row').filter({has:page.getByRole('cell',{name:'ECB daily euro reference rates',exact:true})});
    await expect(source.getByRole('cell').nth(5)).toHaveText(observed);
    await expect(source.getByRole('cell',{name:'success',exact:true})).toBeVisible();
    // Publication status is column10 (zero-based); observation status may also be 'current'.
    await expect(source.getByRole('cell').nth(10)).toHaveText(publication);
    await expect(source.getByRole('cell').nth(13)).toHaveText(missed || '—');
    if (label === 'retained Monday failure after Tuesday deadline') {
      await expect(source.getByRole('cell').nth(11)).toHaveText('2026-12-15');
      await expect(source.getByRole('cell').nth(14)).toHaveText('2026-12-14T17:00:00.000Z');
    }
  });
}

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

test('CPI history keeps valid series when a component is skipped',async({page})=>{
  await page.route('**/data/macro.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    delete data.cpi.approximation;
    const latest=new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth()-1,1)).toISOString();
    data.cpi.indexes=[
      {date:'2007-01-01',CPIAUCNS:200,CPILFENS:180,CUUR0000SAH1:190,CPIENGNS:150},
      {date:latest,CPIAUCNS:330,CPILFENS:290,CUUR0000SAH1:320,CPIENGNS:260},
    ];
    const rates=[
      {date:'2007-01-01','Headline CPI':2,'Core CPI':2,'Shelter':2,'Energy':2},
      {date:latest,'Headline CPI':3,'Core CPI':3,'Shelter':3,'Energy':3},
    ];
    data.cpi.periods={'1':{rates,effects:[]},'12':{rates,effects:[]}};
    await route.fulfill({response,json:data});
  });
  await openView(page,'cpi','CPI & components');
  const history=page.getByLabel('History',{exact:true});
  await history.selectOption('20');
  const headline=page.getByRole('row').filter({has:page.getByRole('cell',{name:'Headline CPI',exact:true})});
  await expect(headline).toContainText('2007-01-01');
  const skipped=page.getByRole('row').filter({has:page.getByRole('cell',{name:'Food & beverages',exact:true})});
  await expect(skipped).toContainText('Skipped · no observations');
  await expect(page.getByLabel('Food & beverages',{exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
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
