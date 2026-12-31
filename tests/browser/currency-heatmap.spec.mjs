import {createHash} from 'node:crypto';
import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {currencyHeatmapFixture} from '../fixtures/currency-heatmap.mjs';

async function installFixture(page,expired=false){
  const f=currencyHeatmapFixture(new Date());
  await page.clock.setFixedTime(f.now);
  if(expired){f.catalog.generated=new Date(+f.now-48*3600000).toISOString();f.data.generated=f.catalog.generated;f.catalog.expires=new Date(+f.now-12*3600000).toISOString();}
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    syntheticContextMarkers(catalog);
    const addressed=Object.hasOwn(catalog,'release_id')?{release_id:createHash('sha256').update(f.catalog.generated).digest('hex')}:{};
    await route.fulfill({response,json:{...catalog,...f.catalog,...addressed}});
  });
  await page.route(url=>/\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname),route=>route.fulfill({json:f.data}));
  return f;
}

test('Global Macro Watch heatmap preserves signed values, zero, comparison dates and missing cells',async({page})=>{
  const f=await installFixture(page);
  await openView(page,'macro','Global Macro Watch');
  const panel=page.locator('[data-currency-heatmap]');
  await expect(panel).toContainText('7 of 24 comparisons verified');
  const chart=panel.getByRole('img',{name:'Signed currency reference-rate changes, 30 and 90 days'});
  await expect(chart.locator('svg.main-svg').first()).toBeAttached();
  const trace=()=>chart.evaluate(el=>({type:el.data[0].type,x:el.data[0].x,y:el.data[0].y,z:el.data[0].z}));
  const before=await trace();
  expect(before.type).toBe('heatmap');expect(before.x).toEqual(['30 days','90 days']);
  expect(before.z[before.y.indexOf('GBP')][0]).toBeCloseTo(-10,8);
  expect(before.z[before.y.indexOf('GBP')][1]).toBeCloseTo(12.5,8);
  expect(before.z[before.y.indexOf('JPY')][0]).toBe(0);
  expect(before.z[before.y.indexOf('CHF')][1]).toBeNull();
  expect(before.z[before.y.indexOf('AUD')]).toEqual([null,null]);
  await panel.locator('summary').click();
  await expect(panel.locator('tbody tr')).toHaveCount(24);
  await expect(panel.locator('table')).toContainText(f.data.watches.currencies[1].comparison_dates[90]);
  await expect(panel.locator('table')).toContainText('Comparison unavailable');
  const [file]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'Export currency heatmap values'}).click()]);
  expect(file.suggestedFilename()).toBe('currency-heatmap.csv');
  const stream=await file.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();
  expect(csv).toContain('European Central Bank');expect(csv).toContain('Comparison date');expect(csv).toContain(f.data.watches.currencies[1].comparison_dates[90]);
  await page.getByLabel('History',{exact:true}).selectOption('5');
  await expect.poll(trace).toEqual(before);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});

test('Expired global release withholds the heatmap rather than coloring old data as current',async({page})=>{
  await installFixture(page,true);
  await openView(page,'macro','Global Macro Watch');
  const panel=page.locator('[data-currency-heatmap]');
  await expect(panel).toContainText('No current, verified currency comparisons are available');
  await expect(panel.locator('.chart')).toHaveCount(0);
  await panel.locator('summary').click();
  await expect(panel.locator('table')).toContainText('Snapshot unverified or expired');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});
