import {createHash} from 'node:crypto';
import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {sovereignMapFixture} from '../fixtures/sovereign-map.mjs';

async function installFixture(page,expired=false){
  const f=sovereignMapFixture(new Date());
  await page.clock.setFixedTime(f.now);
  if(expired){
    f.catalog.generated=new Date(+f.now-48*3600000).toISOString();
    f.catalog.expires=new Date(+f.now-12*3600000).toISOString();f.data.generated=f.catalog.generated;
  }
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    syntheticContextMarkers(catalog,{research_context_schema:1});
    const addressed=Object.hasOwn(catalog,'release_id')?{release_id:createHash('sha256').update(f.catalog.generated).digest('hex')}:{};
    await route.fulfill({response,json:{...catalog,...f.catalog,...addressed}});
  });
  await page.route(url=>/\/data\/(?:releases\/[a-f0-9]{64}\/)?global-sovereign\.json$/.test(url.pathname),route=>route.fulfill({json:f.data}));
  return f;
}
test('Sovereign schematic map labels same-quarter coverage, exact numbers, bands and missing data',async({page})=>{
  const f=await installFixture(page);
  await openView(page,'sovereign','Global sovereign debt');
  const map=page.locator('[data-sovereign-map]');
  await expect(map).toContainText('6 of 8 selected economies · quarter ending '+f.latest);
  await expect(map).toContainText('not geographic boundaries');
  await expect(map.getByRole('heading',{name:'North America'})).toBeVisible();
  await expect(map.getByRole('heading',{name:'Europe'})).toBeVisible();
  await expect(map.getByRole('heading',{name:'Asia-Pacific'})).toBeVisible();
  const tile=code=>map.locator('[data-country="'+code+'"]');
  await expect(tile('CA')).toHaveAttribute('data-band','under50');
  await expect(tile('CA')).toContainText('0%');
  await expect(tile('FR')).toHaveAttribute('data-band','under200');
  await expect(tile('CN')).toHaveAttribute('data-band','over200');
  await expect(tile('JP')).toHaveAttribute('data-band','missing');
  await expect(tile('JP')).toContainText('Different latest quarter');
  await expect(tile('AU')).toContainText('Not current');
  await map.locator('summary').click();
  await expect(map.locator('tbody tr')).toHaveCount(8);
  await expect(map.locator('table')).toContainText(f.prior);
  const [file]=await Promise.all([page.waitForEvent('download'),map.getByRole('button',{name:'Export sovereign debt map values'}).click()]);
  expect(file.suggestedFilename()).toBe('sovereign-debt-map.csv');
  const stream=await file.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();
  expect(csv).toContain('Bank for International Settlements');expect(csv).toContain(f.latest);expect(csv).toContain(f.prior);
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect(map).toContainText('6 of 8 selected economies · quarter ending '+f.latest);
  await expect(tile('JP')).toHaveAttribute('data-band','missing');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});
test('Expired BIS snapshot never colors a country as comparable',async({page})=>{
  await installFixture(page,true);
  await openView(page,'sovereign','Global sovereign debt');
  const map=page.locator('[data-sovereign-map]');
  await expect(map).toContainText('No current, comparable country observations are verified');
  await expect(map.locator('[data-country][data-band="missing"]')).toHaveCount(8);
  await map.locator('summary').click();
  await expect(map.locator('table')).toContainText('Snapshot or source unverified or expired');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>innerWidth)+2);
});
