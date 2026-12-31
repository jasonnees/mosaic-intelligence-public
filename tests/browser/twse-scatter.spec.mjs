import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {twseScatterFixture} from '../fixtures/twse-scatter.mjs';

async function installFixture(page,missing=false){
  const f=twseScatterFixture(new Date());
  await page.clock.setFixedTime(f.now);
  if(missing)f.data.listings[1].pb=null;
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    syntheticContextMarkers(catalog,{twse_valuation_schema:1});
    await route.fulfill({response,json:{...catalog,...f.catalog}});
  });
  await page.route('**/data/releases/'+f.catalog.release_id+'/twse-valuation.json',route=>route.fulfill({json:f.data}));
  return f;
}
test('TWSE descriptive scatter shows exact paired multiples and common dates, excludes unlike report quarter',async({page})=>{
  const f=await installFixture(page);
  await openView(page,'stocks','Listed-stock valuation');
  const panel=page.locator('[data-twse-scatter]');
  await expect(panel).toContainText('2 of 3 selected listings · TWSE trading date '+f.trading+' · financial report '+f.latest);
  await expect(panel).toContainText('not a representative market');
  const chart=panel.getByRole('img',{name:'Same-session Taiwan listing price-to-earnings versus price-to-book multiples'});
  await expect(chart.locator('svg.main-svg').first()).toBeAttached();
  const trace=await chart.evaluate(el=>({type:el.data[0].type,mode:el.data[0].mode,x:el.data[0].x,y:el.data[0].y,text:el.data[0].text,
    noImage:el._context.modeBarButtonsToRemove.includes('toImage')}));
  expect(trace).toEqual({type:'scatter',mode:'markers+text',x:[10,24],y:[2,8],text:['2330','2317'],noImage:true});
  await panel.locator('summary').click();
  await expect(panel.locator('tbody tr')).toHaveCount(3);
  await expect(panel.locator('table')).toContainText('Different report quarter');
  await expect(panel.locator('table')).toContainText(f.prior);
  const [file]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'Export attributed TWSE scatter values'}).click()]);
  expect(file.suggestedFilename()).toBe('twse-valuation-scatter.csv');
  const stream=await file.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();
  expect(csv).toContain('Open Government Data License');expect(csv).toContain(f.trading);expect(csv).toContain(f.latest);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});
test('Fewer than two paired values for the newest quarter do not produce a scatterplot',async({page})=>{
  await installFixture(page,true);
  await openView(page,'stocks','Listed-stock valuation');
  const panel=page.locator('[data-twse-scatter]');
  await expect(panel).toContainText('At least two current, same-report-quarter paired multiples are needed');
  await expect(panel.locator('.chart')).toHaveCount(0);
  await panel.locator('summary').click();
  await expect(panel.locator('table')).toContainText('Paired multiples unavailable');
  await expect(panel.locator('table')).toContainText('Different report quarter');
});
