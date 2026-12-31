import {test,expect,openView} from './fixtures.mjs';
import {flowFixture} from '../fixtures/flow-atlas.mjs';

async function synthetic(page,change=()=>{}){
  const now=new Date();
  let fixture;
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    fixture=flowFixture(now,catalog.generated);
    change(fixture);
    Object.assign(catalog,{expires:fixture.catalog.expires,mode:'live'});
    await route.fulfill({response,json:catalog});
  });
  await page.route(url=>/\/data\/(?:releases\/[a-f0-9]{64}\/)?macro-watch\.json$/.test(url.pathname),async route=>{
    // The isolated preview intentionally lacks a live Macro Watch file.
    // Match the intercepted catalog generation without requesting that file.
    if(!fixture)throw Error('Flow fixture requested before catalog');
    await route.fulfill({status:200,json:fixture.data});
  });
}

test('Flow atlas displays verified synthetic diagrams, signed data, and source references',async({page,isMobile})=>{
  await synthetic(page);
  await openView(page,'flows','Flow atlas');
  for(const id of ['tic','trade','holdings']){
    const section=page.locator('[data-flow='+id+']');
    await expect(section.locator('.sankey-link').first()).toBeAttached();
    await expect(section.locator('.flow-source a').first()).toBeVisible();
    await section.locator('summary').click();
    await expect(section.locator('table')).toBeVisible();
    await expect(section.getByRole('button',{name:'Download diagram data'})).toBeVisible();
  }
  await expect(page.locator('[data-flow=tic]')).toContainText('-20.000');
  await expect(page.locator('[data-flow=trade]')).toContainText('Trade deficit');
  await expect(page.locator('[data-flow=holdings]')).toContainText('not a flow');
  if(isMobile)await expect(page.locator('.flow-chart-scroll').first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});

test('unreconciled or asynchronous data withholds only the affected exhibit',async({page})=>{
  await synthetic(page,f=>{
    const p=f.data.series.capital_flows[0];
    p.total_net_inflows_millions+=500;
    f.data.watches.capital_flows[0].total_net_inflows_millions=p.total_net_inflows_millions;
  });
  await openView(page,'flows','Flow atlas');
  await expect(page.locator('[data-flow=tic]')).toContainText('No verified current diagram');
  await expect(page.locator('[data-flow=tic] .chart')).toHaveCount(0);
  await expect(page.locator('[data-flow=trade] .sankey-link').first()).toBeAttached();
});
