import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
const source={publisher:'U.S. Energy Information Administration (EIA)',url:'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WCESTUS1&f=W',series_id:'WCESTUS1',unit:'thousand barrels',frequency:'weekly (Friday ending)',method_url:'https://www.eia.gov/petroleum/supply/weekly/pdf/wpsr-methodology.pdf',definition_url:'https://www.eia.gov/TODAYinEnergy/detail.php?id=28292',reuse_url:'https://www.eia.gov/about/copyrights_reuse.php',comparable_from:'2016-10-07',seasonal_offsets_weeks:[52,104,157,209,261],freshness_budget_days:13};

async function mockInventory(page,{missing=false,late=false,mismatch=false,missingEvidence=false,malformedExpiry=false}={}){
  const now=new Date(),et=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const parts=Object.fromEntries(et.map(p=>[p.type,p.value]));
  const today=new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  const wednesday=new Date(today);wednesday.setUTCDate(wednesday.getUTCDate()-((wednesday.getUTCDay()+4)%7)-7*(late?4:0));
  const friday=new Date(wednesday);friday.setUTCDate(friday.getUTCDate()-5);
  const day=v=>v.toISOString().slice(0,10),week=7*86400000;
  const points=Array.from({length:262},(_,i)=>({date:day(new Date(friday-(261-i)*week)),value:missing&&i===52?null:400000+i}));
  const reference=[52,104,157,209,261].map(i=>points[261-i]);
  const mean=missing?null:reference.reduce((s,p)=>s+p.value,0)/5;
  const generated=now.toISOString();
  await page.route('**/data/catalog.json',async route=>{
    const r=await route.fetch(),data=await r.json();data.generated=generated;
    delete data.release_id;data.expires=malformedExpiry?'not-a-timestamp':new Date(Date.now()+3600000).toISOString();syntheticContextMarkers(data,{commodity_inventory_schema:1});
    // Use the same synthetic generation for other legacy data assets.
    await route.fulfill({response:r,json:data});
  });
  await page.route('**/data/series/*.json',async route=>{
    const r=await route.fetch(),data=await r.json();data.generated=generated;
    await route.fulfill({response:r,json:data});
  });
  await page.route('**/data/commodity-inventory.json',route=>route.fulfill({json:{
    schema:1,generated:mismatch?'2020-01-01T00:00:00Z':generated,
    source,retrieved:generated,sha256:missingEvidence?null:'a'.repeat(64),error:null,
    points,published:day(new Date(friday.getTime()+5*86400000)),next_release:day(new Date(friday.getTime()+12*86400000)),
    seasonal:{reference,mean,min:missing?null:400000,max:missing?null:400209,difference:missing?null:400261-mean}
  }}));
  await page.route('**/data/macro-watch.json',route=>route.fulfill({json:{schema:1,generated,sources:[],watches:{},series:{},domain_health:{}}}));
}

test('Crude inventory shows dated readings, exact seasonal inputs and limitations',async({page},testInfo)=>{
  await mockInventory(page);
  await openView(page,'inflation','Inflation risk');
  const panel=page.locator('.commodity-inventory');
  await expect(panel).toContainText('Week ending');
  await expect(panel).toContainText('Publisher release');
  await expect(panel).toContainText('not oil prices, fair value, or return forecasts');
  await expect(panel).toContainText('400.26 million barrels');
  await expect(panel).toContainText('Latest observed week');
  await expect(panel.locator('.notice')).toHaveCount(0);
  await expect(panel.locator('.chart')).toHaveAttribute('aria-label',/Historical weekly/);
  await panel.getByText('Five exact reference weeks',{exact:true}).click();
  await expect(panel.locator('tbody tr')).toHaveCount(5);
  await page.screenshot({path:testInfo.outputPath('commodity-inventory.png'),fullPage:true});
});

test('Crude inventory remains a fixed 52-week dated exhibit across history changes',async({page})=>{
  await mockInventory(page);
  await openView(page,'inflation','Inflation risk');
  const panel=page.locator('.commodity-inventory');
  await expect(panel).toContainText('Most recent 52 reported weekly periods');
  const chart=panel.getByRole('img',{name:'Historical weekly U.S. commercial crude inventories (million barrels)',exact:true});
  await expect(chart).toHaveCount(1);
  const snapshot=()=>chart.evaluate(el=>({
    type:el.layout?.xaxis?.type,autorange:el.layout?.xaxis?.autorange,
    dates:Array.from(el.data?.[0]?.x||[]),values:Array.from(el.data?.[0]?.y||[]),
  }));
  const original=await snapshot();
  expect(original.type).toBe('date');expect(original.autorange).toBe(true);
  expect(original.dates).toHaveLength(52);expect(original.values).toHaveLength(52);
  expect(original.dates.every((d,i)=>Number.isFinite(Date.parse(d))&&(!i||Date.parse(d)>Date.parse(original.dates[i-1])))).toBe(true);
  const control=page.getByLabel('History',{exact:true});
  async function check(years){
    await control.selectOption(String(years));
    await expect(page).toHaveURL(new RegExp(`years=${years}`));
    await expect(chart.locator('svg.main-svg').first()).toBeAttached();
    await expect.poll(async()=>await snapshot()).toEqual(original);
  }
  await check(1);await check(10);await check(0);
  await control.selectOption('2');await control.selectOption('20');await check(5);
});

test('Crude inventory warnings precede historical readings and missing exact comparison',async({page})=>{
  await mockInventory(page,{late:true,missing:true});
  await openView(page,'inflation','Inflation risk');
  const panel=page.locator('.commodity-inventory');
  await expect(panel.locator('.notice').first()).toContainText('Past update window');
  await expect(panel).toContainText('Five-year seasonal comparison unavailable');
  await expect(panel).toContainText('Historical / not current');
  await expect(panel.locator('.metric').filter({hasText:'Five-year seasonal mean'})).toContainText('—');
});

test('Crude inventory does not display a mixed release',async({page})=>{
  await mockInventory(page,{mismatch:true});
  await page.goto('/?view=inflation');
  await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();
  await expect(page.locator('#content .notice')).toContainText('different snapshot releases');
  await expect(page.locator('.commodity-inventory')).toHaveCount(0);
});

test('Crude inventory with absent source evidence fails closed',async({page})=>{
  await mockInventory(page,{missingEvidence:true});
  await openView(page,'inflation','Inflation risk');
  const panel=page.locator('.commodity-inventory');
  await expect(panel.locator('.notice')).toContainText('unavailable');
  await expect(panel.locator('.metric')).toHaveCount(0);
});

test('Malformed catalog expiry warns and retains historical stock readings',async({page})=>{await mockInventory(page,{malformedExpiry:true});await openView(page,'inflation','Inflation risk');const panel=page.locator('.commodity-inventory');await expect(panel.locator('.notice').first()).toContainText('Snapshot expiry cannot be verified; historical readings are not current');await expect(panel).toContainText('Historical / not current');await expect(panel).toContainText('400.26 million barrels');});

test('Commodity health shows overdue source and missing exact references without unrelated synthetic requests',async({page})=>{
  await mockInventory(page,{late:true,missing:true});const healthPaths=[];page.on('request',request=>healthPaths.push(new URL(request.url()).pathname));
  await openView(page,'health','Data health');const panel=page.locator('.commodity-inventory');
  await expect(panel.locator('.notice').first()).toContainText('Past update window');await expect(panel).toContainText('Five-year seasonal comparison unavailable');
  await expect(panel.getByRole('link',{name:'Open crude oil inventory context'})).toBeVisible();
  expect(healthPaths.some(path=>/\/(?:household-stress|global-sovereign|treasury-curve|corporate-valuation|implied-erp|twse-valuation|wdi-equity-size)\.json$/.test(path))).toBe(false);
});
