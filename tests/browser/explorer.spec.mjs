import {test, expect, openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {assessPublication} from '../../web/js/ecb-calendar.js';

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
  ['jst', 'JST Macrohistory'],
  ['history', 'Market history'],
  ['portfolio', 'Portfolio Stress Lab'],
  ['compare', 'Allocation comparison'],
  ['catalog', 'Data catalog'],
  ['health', 'Data health'],
  ['method', 'Sources & methodology'],
];

async function fulfillMacro(route, options){
  const response=await route.fetch({url:new URL('/data/catalog.json',route.request().url()).toString()});
  const catalog=await response.json();
  return route.fulfill({...options,json:{...options.json,generated:catalog.generated}});
}

test('CPI opens with a 20-year history and reports partial component coverage without truncating it', async ({page}) => {
  await openView(page, 'cpi', 'CPI & components');
  await expect(page.getByLabel('History', {exact: true})).toHaveValue('20');
  await expect(page.locator('[data-cpi-coverage]')).toBeVisible();
  await expect(page.locator('#content .chart').first()).toBeVisible();
});

test('CPI contributions keep the full headline history when basket coverage is shorter', async ({page}) => {
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro\.json$/.test(url.pathname), async route => {
    const response=await route.fetch(), data=await response.json(), now=new Date();
    const dates=Array.from({length:239},(_,i)=>
      new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-239+i,1)).toISOString());
    const period=data.cpi.periods[12];
    period.rates=dates.map(date=>({date,'Headline CPI':2,Shelter:1}));
    const shares=Object.fromEntries(Object.values(data.cpi.groups).map(name=>[name,0.25]));
    period.effects=dates.slice(-12).map(date=>({date,...shares,'Unallocated difference':0}));
    delete data.cpi.approximation;
    await route.fulfill({response,json:data});
  });
  await openView(page,'cpi','CPI & components');
  const panel=page.locator('[data-cpi-contributions]');
  await expect(panel.locator('[data-effect-coverage]')).toContainText('12 monthly estimates');
  const lengths=()=>panel.locator('.chart').evaluate(el=>el.data?.map(t=>t.x.length));
  await expect.poll(lengths).toEqual([...Array(9).fill(12),239]);
  await page.locator('#history').selectOption('5');
  await expect(page.locator('[data-cpi-coverage]')).toContainText('5-year window');
  await expect.poll(lengths).toEqual([...Array(9).fill(12),59]);
});

test('CPI coverage notice detects a month omitted from every component row', async ({page}) => {
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro\.json$/.test(url.pathname), async route => {
    const response = await route.fetch(), data = await response.json();
    const ids = Object.keys({...data.cpi.groups, ...data.cpi.detail});
    data.cpi.indexes = ['2024-01-01', '2024-03-01'].map((date, index) => ({date, ...Object.fromEntries(ids.map(id => [id, 100 + index]))}));
    await route.fulfill({response, json: data});
  });
  await openView(page, 'cpi', 'CPI & components');
  await expect(page.locator('[data-cpi-coverage]')).toContainText('1 missing month(s) between Jan 2024 and Mar 2024');
});

test('data alerts appear before all-clear metrics on the overview', async ({page}) => {
  await openView(page, 'overview', 'Overview');
  const order = await page.evaluate(() => {
    const alert = document.querySelector('.data-alerts');
    const metrics = document.querySelector('#content .metrics');
    return Boolean(alert && metrics && (alert.compareDocumentPosition(metrics) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(order).toBeTruthy();
});

for (const [view, title] of routes) {
  test(`${title} route renders without browser errors`, async ({page}, testInfo) => {
    if(view==='health') await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname),route=>fulfillMacro(route,{json:{schema:1,sources:[{id:'test',name:'Test source',status:'current',latest_observation:new Date().toISOString().slice(0,10),freshness_budget_days:5}],domain_health:{trade:{status:'current',current_sources:1,source_count:1,quorum_met:true,meaning:'Test source is current.'}},watches:{currencies:[],shipping:[],climate:[],sovereign_debt:[],capital_flows:[],trade:[]},series:{}}}));
    await openView(page, view, title);
    if(['overview','equity','growth','inflation','rates','credit','housing','catalog','health'].includes(view)){
      const anchor=view==='health'?'#content .metrics':view==='equity'?'.answer-panel':'#indicator-detail';
      const order=await page.evaluate(selector=>{
        const insight=document.querySelector(selector),watch=document.querySelector('#watchlist');
        return Boolean(insight&&watch&&(insight.compareDocumentPosition(watch)&Node.DOCUMENT_POSITION_FOLLOWING));
      },anchor);
      expect(order).toBeTruthy();
      await expect(page.locator('.coverage-line')).not.toContainText('Active watch ·');
    }
    await expect(page.getByRole('link', {name: 'Mosaic Income overview', exact: true})).toBeVisible();
    if(view==='health'){
      await expect(page.getByRole('heading',{name:'Global Macro Watch feeds'})).toBeVisible();
      await expect(page.locator('[data-portwatch-hold]')).toContainText('Shipping data paused.');
      await page.getByText('Domain health and source coverage (1)',{exact:true}).click();
      await expect(page.getByRole('row').filter({has:page.getByRole('cell',{name:'trade',exact:true})})).toContainText('Met');
    }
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
  await page.getByText('Reference', {exact:true}).click();
  await page.locator('#sidebar').getByRole('link', {name: 'Data catalog', exact: true}).click();
  await expect(page).toHaveTitle('Data catalog · Mosaic Income');
  await expect(page.locator('main h1')).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('Global Macro Watch shows ranked currency moves and responsive charts', async ({page}) => {
  // Freeze a single fixture/browser instant so the ECB deadline cannot roll over.
  const now = new Date();
  await page.clock.setFixedTime(now);
  const today = now.toISOString().slice(0, 10);
  const yesterday = assessPublication({latest_observation: '2000-01-03', retrieved: now.toISOString()}, now).expected_observation_date;
  await page.route('**/data/catalog.json', async route => {
    const response = await route.fetch();
    const catalog = await response.json();
    syntheticContextMarkers(catalog);
    catalog.expires = new Date(+now + 86_400_000).toISOString();
    await route.fulfill({response, json: catalog});
  });
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname), route => fulfillMacro(route,{json: {
    schema: 1,
    generated: now.toISOString(),
    sources: [
      {id: 'currency:USD', name: 'ECB daily euro reference rates', status: 'current', latest_observation: yesterday, freshness_budget_days: 5, retrieved: now.toISOString(), cadence: 'Working days', note: 'Reference rate'},
      {id: 'portwatch:chokepoint1', name: 'IMF PortWatch daily chokepoint activity', status: 'current', latest_observation: yesterday, freshness_budget_days: 14, retrieved: now.toISOString(), cadence: 'Daily', note: 'AIS transit calls'},
      {id: 'climate:global', name: 'Copernicus Climate Pulse global air-temperature anomaly', status: 'current', latest_observation: yesterday, freshness_budget_days: 7, retrieved: now.toISOString(), cadence: 'Daily', note: 'Global anomaly'},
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
  await expect(page.getByRole('heading', {name: 'Current signals', exact: true})).toBeVisible();
  await expect(page.locator('#content .chart:visible')).toHaveCount(3);
  await expect(page.locator('[data-portwatch-hold]')).toContainText('All eight routes');
  await expect(page.locator('[aria-label="Global data alerts"]')).not.toContainText('IMF PortWatch');
  await expect(page.locator('[data-portwatch-hold]')).toContainText('explicit permission for automated bulk acquisition has not been verified');
  expect(await page.locator('[data-portwatch-hold]').evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('.answer-panel')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(page.getByRole('heading',{name:'Shipping rerouting assessment paused',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Possible route shift',exact:true})).toHaveCount(0);
  await expect(page.getByText('18 transits/day · 27.0% below the same-week average')).toHaveCount(0);
  await expect(page.locator('.shipping-card')).toHaveCount(0);
  await expect(page.locator('#content .chart').first().evaluate(el=>el.layout.title.text)).resolves.toContain('Largest 30-day moves');
  expect(await page.locator('#content .chart').first().evaluate(el=>el.data[0].type)).toBe('bar');
  const climatePanel = page.locator('#content .panel').filter({
    has: page.getByRole('heading', {name: 'Global temperature anomaly stays within its seasonal range', exact: true}),
  });
  expect(await climatePanel.evaluate(panel=>Boolean(panel.compareDocumentPosition(document.querySelector('#watchlist')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(page.locator('[aria-label="Global data alerts"]')).not.toContainText('Active watch ·');
  const climateChart = climatePanel.locator('.chart');
  await expect(climateChart.locator('svg.main-svg').first()).toBeAttached();
  const climateTrace = await climateChart.evaluate(el => ({x: el.data[0].x, y: el.data[0].y}));
  expect(climateTrace).toEqual({x: [yesterday, today], y: [0.8, 0.9]});
  for (const years of [1, 10, 0]) {
    await page.getByLabel('History', {exact:true}).selectOption(String(years));
    await expect.poll(async()=>page.locator('#content .chart:visible').evaluateAll((els,years)=>{
      const dates=els.filter(el=>el.data?.[0]?.type==='scatter');
      const bars=els.filter(el=>el.data?.[0]?.type==='bar');
      return dates.length===1 && bars.length===2 && bars.every(el=>el.layout.xaxis.autorange===true) &&
        dates.every(el=>years===0 ? el.layout.xaxis.autorange===true :
          el.layout.xaxis.autorange===false &&
          Math.abs((Date.parse(el.layout.xaxis.range[1])-Date.parse(el.layout.xaxis.range[0]))/86400000-years*365.25)<2);
    },years)).toBe(true);
  }
  await page.getByText(/See all watch areas and rules/).click();
  await expect(page.locator('.macro-signal-card[data-signal-id="chokepoint1"]')).toContainText('Acquisition and publication paused');
  for (const chart of await page.locator('#content .chart').all()) {
    await expect(chart.locator('svg.main-svg').first()).toBeAttached();
  }
});

test('Global Macro Watch renders governed debt, flow and trade panels independently', async ({page}) => {
  const observed = new Date().toISOString().slice(0, 10);
  const tradeMonth = new Date(Date.UTC(+observed.slice(0,4), +observed.slice(5,7)-2, 1)).toISOString().slice(0,10);
  await page.route('**/data/catalog.json', async route => {
    const response = await route.fetch(), catalog = await response.json();
    syntheticContextMarkers(catalog);
    catalog.expires = new Date(Date.now() + 86_400_000).toISOString();
    await route.fulfill({response, json: catalog});
  });
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname), route => fulfillMacro(route,{json: {
    schema: 2, generated: new Date().toISOString(),
    sources: [
      {id: 'debt:auctions', name: 'U.S. Treasury marketable securities auction results', domain: 'sovereign_debt', publisher: 'U.S. Treasury Fiscal Data', status: 'current', latest_observation: observed, freshness_budget_days: 7, cadence: 'Several auctions per week', retrieved: new Date().toISOString()},
      {id: 'debt:us', name: 'U.S. public debt outstanding', domain: 'sovereign_debt', publisher: 'U.S. Treasury Fiscal Data', status: 'current', latest_observation: observed, freshness_budget_days: 5, cadence: 'Daily business days', retrieved: new Date().toISOString()},
      {id: 'flows:tic', name: 'Treasury TIC cross-border portfolio flows', domain: 'capital_flows', publisher: 'U.S. Treasury TIC', status: 'current', latest_observation: observed, freshness_budget_days: 120, cadence: 'Monthly release', retrieved: new Date().toISOString()},
      {id: 'trade:exports', name: 'U.S. exports of goods and services', domain: 'trade', publisher: 'BEA via FRED', status: 'current', latest_observation: tradeMonth, freshness_budget_days: 120, cadence: 'Monthly', retrieved: new Date().toISOString()},
      {id: 'trade:imports', name: 'U.S. imports of goods and services', domain: 'trade', publisher: 'BEA via FRED', status: 'current', latest_observation: tradeMonth, freshness_budget_days: 120, cadence: 'Monthly', retrieved: new Date().toISOString()},
    ],
    source_registry: {
      'debt:auctions': {domain: 'sovereign_debt', publisher: 'U.S. Treasury Fiscal Data', cadence: 'Several auctions per week', expected_lag_days: 1, freshness_budget_days: 7, revision_policy: 'Treasury may correct published auction records.', reuse_status: 'Public data.'},
      'debt:us': {domain: 'sovereign_debt', publisher: 'U.S. Treasury Fiscal Data', cadence: 'Daily business days', expected_lag_days: 1, freshness_budget_days: 5, revision_policy: 'Latest official observations.', reuse_status: 'Public data.'},
      'flows:tic': {domain: 'capital_flows', publisher: 'U.S. Treasury TIC', cadence: 'Monthly release', expected_lag_days: 45, freshness_budget_days: 120, revision_policy: 'May be revised.', reuse_status: 'Public data.'},
      'trade:exports': {domain: 'trade', publisher: 'BEA via FRED', cadence: 'Monthly', expected_lag_days: 45, freshness_budget_days: 120, revision_policy: 'May be revised.', reuse_status: 'Public data.'},
      'trade:imports': {domain: 'trade', publisher: 'BEA via FRED', cadence: 'Monthly', expected_lag_days: 45, freshness_budget_days: 120, revision_policy: 'May be revised.', reuse_status: 'Public data.'},
    },
    domain_health: {
      sovereign_debt: {status: 'current', current_sources: 2, source_count: 2, minimum_current: 1, quorum_met: true, meaning: 'At least one of the U.S. debt-stock and auction sources is current.'},
      capital_flows: {status: 'current', current_sources: 1, source_count: 1, minimum_current: 1, quorum_met: true, meaning: 'TIC flow source is current.'},
      trade: {status: 'current', current_sources: 2, source_count: 2, minimum_current: 2, quorum_met: true, meaning: 'Exports and imports sources are both current.'},
    },
    watches: {
      currencies: [], shipping: [], climate: [],
      sovereign_debt: [{id: 'treasury_auction_results', source_id: 'debt:auctions', name: 'U.S. Treasury auction results', observed_at: observed, data_status: 'current', status: 'context', latest_high_yield_pct: 4.3, latest_bid_to_cover_ratio: 2.8, rule: 'Context series only.'}, {id: 'us_federal_debt', source_id: 'debt:us', name: 'U.S. federal debt', observed_at: observed, data_status: 'current', status: 'context', total_public_debt: 38e12, debt_held_by_public: 30e12, change_1y_pct: 4.2, rule: 'Context series only.'}],
      capital_flows: [{id: 'us_tic_flows', source_id: 'flows:tic', name: 'U.S. cross-border portfolio flows', observed_at: observed, data_status: 'current', status: 'context', total_net_inflows_millions: 155318, private_net_inflows_millions: 266964, official_net_inflows_millions: -5958, rule: 'Excludes direct investment.'}],
      trade: [
        {id: 'us_exports', source_id: 'trade:exports', name: 'U.S. exports of goods and services', observed_at: tradeMonth, data_status: 'current', status: 'context', value_millions: 331355, rule: 'U.S. monthly data.'},
        {id: 'us_imports', source_id: 'trade:imports', name: 'U.S. imports of goods and services', observed_at: tradeMonth, data_status: 'current', status: 'context', value_millions: 369573, same_month_trade_balance_millions: -38218, rule: 'U.S. monthly data.'},
      ],
    },
    series: {
      currencies: {}, shipping: {}, climate: [],
      sovereign_debt: [{date: observed, total_public_debt: 38e12, debt_held_by_public: 30e12}],
      treasury_auctions: [{date: observed, security_type: 'Note', security_term: '10-Year', high_yield_pct: 4.3, bid_to_cover_ratio: 2.8}],
      capital_flows: [{date: observed, total_net_inflows_millions: 155318, private_net_inflows_millions: 266964, official_net_inflows_millions: -5958}],
      trade: {exports: [{date: tradeMonth, value_millions: 331355}], imports: [{date: tradeMonth, value_millions: 369573}]},
    },
    method_note: 'Context data are not calibrated alerts.',
  }}));
  await openView(page, 'macro', 'Global Macro Watch');
  await page.getByText('U.S. debt, auction, capital-flow, and trade context',{exact:true}).click();
  for (const title of ['U.S. federal debt is $38.00 trillion', 'Recent auction demand by security type', 'U.S. portfolio inflows reached $155.3 billion', 'U.S. goods and services imports exceed exports · '+tradeMonth.slice(0,7)]) {
    await expect(page.getByRole('heading', {name: title, exact: true})).toBeVisible();
  }
  await expect(page.locator('#content .chart:visible')).toHaveCount(5);
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect.poll(async()=>page.locator('.macro-us-context').evaluate(el=>el.querySelectorAll('.chart').length)).toBe(5);
  const context=page.locator('.macro-us-context');
  if(!await context.evaluate(el=>el.open))await context.locator('summary').click();
  await expect.poll(async()=>context.locator('.chart').evaluateAll(els=>els.length===5&&els.every(el=>
    el.layout?.xaxis?.autorange===false &&
    Math.abs((Date.parse(el.layout.xaxis.range[1])-Date.parse(el.layout.xaxis.range[0]))/86400000-365.25)<2))).toBe(true);
  for(const chart of await page.locator('#content .chart:visible').all()) await expect(chart.locator('svg.main-svg').first()).toBeAttached();
  await expect(page.locator('.status-line a').filter({hasText:'Data health'})).toBeVisible();
  const governance=page.locator('#content details').filter({hasText:'Source governance'});
  await governance.locator('summary').click();
  await expect(governance.getByText('U.S. Treasury Fiscal Data',{exact:true}).first()).toBeVisible();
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
    // Derive observation, retrieval and expiry from the frozen browser instant.
    const now = new Date();
    await page.clock.setFixedTime(now);
    const observed = ageDays > 5 ? new Date(+now - ageDays * 86_400_000).toISOString().slice(0, 10) : assessPublication({latest_observation: '2000-01-03', retrieved: now.toISOString()}, now).expected_observation_date;
    await page.route('**/data/catalog.json', async route => {
      const response = await route.fetch();
      const catalog = await response.json();
      syntheticContextMarkers(catalog);
      catalog.expires = new Date(+now + 86_400_000).toISOString();
      await route.fulfill({response, json: catalog});
    });
    await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname), route => fulfillMacro(route,{json: {
      schema: 1,
      generated: now.toISOString(),
      sources: [{id: 'currency:USD', name: 'ECB daily euro reference rates', status: 'current',
        latest_observation: observed, freshness_budget_days: 5, retrieved: now.toISOString()}],
      watches: {currencies: [{id: 'USD', source_id: 'currency:USD', name: 'US dollar',
        quote: 'USD per EUR', latest: 1.08, observed_at: observed, status,
        change_30d_pct: status === 'watch' ? 4.2 : 1, change_90d_pct: status === 'no signal' ? 1 : null, rule: 'Currency change screen'}], shipping: [], climate: []},
      series: {currencies: {}, shipping: {}, climate: []},
    }}));
    await openView(page, 'macro', 'Global Macro Watch');
    await page.locator('.all-signals summary').first().click();
    const card=page.locator('.macro-signal-card[data-signal-id="USD"]:visible').last();
    await expect(card.locator('.badge')).toHaveText(expected==='watch'?'Watch active':expected==='no signal'?'No threshold crossed':'Needs an update');
    await expect(card).toContainText(ageDays>5?'source needs an update':'source current');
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
      syntheticContextMarkers(catalog);
      catalog.expires='2026-12-16T00:00:00Z';
      await route.fulfill({response,json:catalog});
    });
    await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname), route => fulfillMacro(route,{json:{
      sources:[{id:'currency:USD',name:'ECB daily euro reference rates',status:'current',
        latest_observation:observed,retrieved,retrieval_status:'success',freshness_budget_days:5}],
      watches:{currencies:[{id:'USD',source_id:'currency:USD',name:'US dollar',status:'watch',
        observed_at:observed,latest:1.08,quote:'USD per EUR',change_30d_pct:4.2,change_90d_pct:5.1,rule:'Currency change screen'}],shipping:[],climate:[]},
      series:{currencies:{},shipping:{},climate:[]},
    }}));
    await openView(page,'macro','Global Macro Watch');
    await page.locator('.all-signals summary').first().click();
    const signal=page.locator('.macro-signal-card[data-signal-id="USD"]:visible').last();
    await expect(signal.locator('.badge')).toHaveText(expectedSignal==='watch'?'Watch active':expectedSignal==='no signal'?'No threshold crossed':'Needs an update');
    await page.locator('#content details').filter({hasText:'Source freshness'}).locator('summary').click();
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
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro\.json$/.test(url.pathname),async route=>{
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
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro\.json$/.test(url.pathname),async route=>{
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
    // The three explicitly named snapshot exhibits are not historical date series:
    // crude inventories show 52 reported weeks; CPI shows one applicable basket;
    // GDP shows one complete quarter. Preserve their exact values across range changes.
    const fixedSelector={
      inflation:'.commodity-inventory .chart[aria-label="Historical weekly U.S. commercial crude inventories (million barrels)"]',
      cpi:'[data-cpi-composition] .chart[aria-label^="December "][aria-label$="CPI-U relative importance by major expenditure group"]',
      gdp:'[data-gdp-bridge] .chart[aria-label^="Signed GDP contribution waterfall for "]'
    }[view];
    const fixedCharts=await page.locator(fixedSelector).evaluateAll(els=>els.map(el=>({
      type:el.layout?.xaxis?.type,yType:el.layout?.yaxis?.type,autorange:el.layout?.xaxis?.autorange,
      trace:el.data?.[0]?.type,orientation:el.data?.[0]?.orientation,label:el.getAttribute('aria-label'),
      dates:Array.from(el.data?.[0]?.x||[]),values:Array.from(el.data?.[0]?.y||[]),
      measure:Array.from(el.data?.[0]?.measure||[])
    })));
    expect(fixedCharts.length).toBeLessThanOrEqual(1);
    if(view!=='inflation')expect(fixedCharts).toHaveLength(1);
    for(const chart of fixedCharts){
      if(view==='inflation'){
        expect(chart.type).toBe('date');expect(chart.autorange).toBe(true);
        expect(chart.dates.length).toBeGreaterThan(0);expect(chart.dates.length).toBeLessThanOrEqual(52);
        expect(chart.values).toHaveLength(chart.dates.length);
        expect(chart.dates.every((d,i)=>Number.isFinite(Date.parse(d))&&(!i||Date.parse(d)>Date.parse(chart.dates[i-1])))).toBe(true);
      }else if(view==='cpi'){
        expect(chart.trace).toBe('bar');expect(chart.orientation).toBe('h');expect(chart.yType).toBe('category');
        expect(chart.dates).toHaveLength(8);expect(chart.values).toHaveLength(8);
        expect(chart.dates.every(v=>Number.isFinite(v)&&v>=0)).toBe(true);
        expect(Math.abs(chart.dates.reduce((sum,v)=>sum+v,0)-100)).toBeLessThanOrEqual(.004001);
      }else{
        expect(chart.trace).toBe('waterfall');expect(chart.type).toBe('category');
        expect(chart.dates).toHaveLength(7);expect(chart.values).toHaveLength(7);
        expect(chart.measure).toEqual(['relative','relative','relative','relative','relative','relative','total']);
        expect(chart.values.every(Number.isFinite)).toBe(true);
      }
    }
    async function check(years){
      await control.selectOption(String(years));
      await expect(page).toHaveURL(new RegExp(`years=${years}`));
      await expect.poll(async()=>page.locator('.chart').evaluateAll((els,{years,fixedSelector,fixedCharts})=>{
        const fixed=[], controlled=[];
        for(const el of els)(fixedSelector&&el.matches(fixedSelector)?fixed:controlled).push(el);
        // No generic auto-range exclusions. Check the documented fixed chart
        // (if shown) independently and retain the range assertion for all others.
        const fixedUnchanged=fixed.length===fixedCharts.length&&fixed.every((el,i)=>{
          const axis=el.layout?.xaxis,dates=Array.from(el.data?.[0]?.x||[]),values=Array.from(el.data?.[0]?.y||[]);
          const expected=fixedCharts[i];
          return axis?.type===expected.type&&el.layout?.yaxis?.type===expected.yType&&axis.autorange===expected.autorange&&
            el.data?.[0]?.type===expected.trace&&el.data?.[0]?.orientation===expected.orientation&&el.getAttribute('aria-label')===expected.label&&
            JSON.stringify(dates)===JSON.stringify(expected.dates)&&JSON.stringify(values)===JSON.stringify(expected.values)&&
            JSON.stringify(Array.from(el.data?.[0]?.measure||[]))===JSON.stringify(expected.measure);
        });
        return fixedUnchanged&&controlled.length>0&&controlled.every(el=>{
          const axis=el.layout?.xaxis;
          if(!axis)return false;
          if(!years)return axis.autorange===true;
          const span=(Date.parse(axis.range?.[1])-Date.parse(axis.range?.[0]))/86400000;
          return axis.autorange===false&&Math.abs(span-years*365.25)<2;
        });
      },{years,fixedSelector,fixedCharts})).toBe(true);
    }
    await check(1);await check(10);await check(0);
    await control.selectOption('2');await control.selectOption('20');await check(5);
  });
}

for (const scenario of ['current', 'late', 'unavailable', 'expired']) {
  test(`TIC holdings displays ${scenario} positions safely`, async ({page}, testInfo) => {
    // Synthetic data, including noncurrent payloads that still contain old values.
    const now = new Date();
    const observed = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (scenario==='late'?4:0), 0)).toISOString().slice(0,10);
    const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (scenario==='late'?5:1), 0)).toISOString().slice(0,10);
    const positions = [{country:'Example A', holdings_billions:600}, {country:'Example B', holdings_billions:200}];
    const point = {date:observed, grand_total_billions:1000, all_other_billions:200, foreign_official_billions:300, countries:positions};
    await page.route('**/data/catalog.json', async route => {
      const response = await route.fetch(), catalog = await response.json();
      syntheticContextMarkers(catalog);
      catalog.expires = new Date(Date.now() + (scenario==='expired'?-1:1)*86400000).toISOString();
      await route.fulfill({response, json:catalog});
    });
    await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname), route => fulfillMacro(route,{json:{
      schema:2, generated:now.toISOString(),
      sources:[{id:'flows:tic_holdings',name:'Treasury TIC major foreign holdings',domain:'capital_flows',
        status:scenario==='unavailable'?'unavailable':'current',retrieved:now.toISOString(),
        latest_observation:observed,freshness_budget_days:85}],
      watches:{capital_flows:[{id:'us_tic_country_holdings',source_id:'flows:tic_holdings',
        name:'Foreign holdings of U.S. Treasury securities',status:'context',data_status:'current',
        observed_at:observed,grand_total_billions:1000,all_other_billions:200,foreign_official_billions:300,top_country_holdings:positions}]},
      series:{treasury_holdings:[{...point,date:previous}, point]},
    }}));
    await openView(page,'macro','Global Macro Watch');
    const panel=page.locator('[data-tic-holdings]');
    await expect(panel.getByRole('heading',{name:'Who holds U.S. Treasury securities abroad?'})).toBeVisible();
    if(scenario==='current'){
      await expect(panel.getByText('$1.00T',{exact:true})).toBeVisible();
      await expect(panel.getByRole('cell',{name:'Example A',exact:true})).toBeVisible();
      await expect(panel.getByText('Changes in positions are not net purchases or sales.',{exact:false})).toBeVisible();
      await expect(panel.locator('svg.main-svg').first()).toBeAttached();
      // The rolling Table 5 chart must not be compressed into the page’s five-year history window.
      await expect.poll(()=>panel.locator('.chart').evaluate(el=>el.layout?.xaxis?.autorange)).toBe(true);
      const path=testInfo.outputPath('tic-holdings-visual-review.png');
      await page.screenshot({path,fullPage:true,animations:'disabled'});
      await testInfo.attach('TIC holdings visual review',{path,contentType:'image/png'});
    }else{
      await expect(panel.getByText('No current total or ranking is shown.',{exact:false})).toBeVisible();
      await expect(panel.getByText('Historical foreign holdings (not a current reading)',{exact:true})).toBeVisible();
      await expect(panel.getByText('Example A',{exact:true})).toHaveCount(0);
      await expect(page.locator('[data-signal-id="us_tic_country_holdings"]').first()).toContainText('Current holdings unavailable');
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  });
}

test('Methodology keeps its about text without a published direct email',async ({page})=>{
  await openView(page,'method','Sources & methodology');
  const content=page.locator('#content');
  await expect(content.getByRole('heading',{name:'About Mosaic Income'})).toBeVisible();
  await expect(content).toContainText('no personalized recommendations');
  // Return a Boolean rather than an address if direct contact ever reappears.
  const publishesEmail=await content.evaluate(el=>Boolean(el.querySelector('a[href^="mailto:" i]'))||/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(el.textContent));
  expect(publishesEmail).toBe(false);
});
