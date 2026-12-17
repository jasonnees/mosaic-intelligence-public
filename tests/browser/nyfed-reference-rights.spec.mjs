import {test,expect} from './fixtures.mjs';
import {readFile} from 'node:fs/promises';
import {referenceRateRights} from '../../web/js/nyfed-reference-rights.js';

const notice=(id)=>referenceRateRights(id).notice;
async function csv(page,button){
  const pending=page.waitForEvent('download');
  await button.click();
  return readFile(await (await pending).path(),'utf8');
}
test('reference-rate detail and exports keep the exact publisher notice even for cached older metadata', async({page})=>{
  // Strip new metadata from synthetic cached catalog; fixed publication
  // notices still apply to historical/cached readings without a source call.
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    for(const row of data.indicators)delete row.reference_rate_rights;
    await route.fulfill({response,json:data});
  });
  await page.goto('/?view=rates&series=SOFR');
  const detail=page.locator('#indicator-detail');
  for(const id of ['SOFR','DFF']){
    if(id==='DFF')await page.locator('button[data-series="DFF"]').click();
    await expect(detail.locator('.reference-rate-notices')).toContainText(notice(id));
    await expect(detail.locator('.reference-rate-notices a').filter({hasText:'Source terms'})).toHaveAttribute('href',referenceRateRights(id).terms_url);
    await expect(detail.locator('.reference-rate-notices a').filter({hasText:'Publisher definition'})).toHaveAttribute('href',referenceRateRights(id).publisher_url);
    const file=await csv(page,detail.getByRole('button',{name:'Download history'}));
    expect(file).toContain('Publisher notice');expect(file).toContain(notice(id));
    await expect(detail.locator('.chart svg.main-svg').first()).toBeAttached();
    await expect(detail.locator('.modebar-btn[data-title="Download plot as a png" i]')).toHaveCount(0);
    await expect(detail.locator('.reference-rate-notices')).toContainText('Chart-only image download is disabled');
  }
  await expect(page.locator('#content > .reference-rate-notices')).toContainText(notice('SOFR'));
  await expect(page.locator('#content > .reference-rate-notices')).toContainText(notice('DFF'));
  const readings=await csv(page,page.getByRole('button',{name:'Export readings',exact:true}));
  expect(readings).toContain(notice('SOFR'));expect(readings).toContain(notice('DFF'));
  // An unrelated current-history download must not claim NY Fed rights.
  await page.locator('button[data-series="DGS10"]').click();
  await expect(detail.locator('.reference-rate-notices')).toHaveCount(0);
  await expect(detail.locator('.chart svg.main-svg').first()).toBeAttached();
  await expect(detail.locator('.modebar-btn[data-title="Download plot as a png" i]')).toHaveCount(1);
  const ordinary=await csv(page,detail.getByRole('button',{name:'Download history'}));
  expect(ordinary).not.toContain('Publisher notice');
});
test('catalog, health, household, and historical DFF presentation keep the notice visible outside collapsed details',async({page})=>{
  // The checked-in isolated preview omits these optional live context feeds.
  // Provide explicit same-generation, empty synthetic context only for that
  // preview. Production uses the real endpoints; browser diagnostics stay strict.
  if(process.env.LOCAL_PREVIEW==='true'){
    const {generated}=JSON.parse(await readFile(new URL('../../web/data/catalog.json',import.meta.url),'utf8'));
    await page.route('**/data/macro-watch.json',route=>route.fulfill({json:{schema:1,generated,sources:[],watches:{},series:{},domain_health:{}}}));
    await page.route('**/data/household-stress.json',route=>route.fulfill({json:{schema:1,generated,method:'Synthetic browser fixture, not live source data.',metrics:[]}}));
  }
  await page.goto('/?view=catalog');
  await expect(page.locator('#content > .reference-rate-notices')).toContainText(notice('SOFR'));
  const definitions=await csv(page,page.getByRole('button',{name:'Export complete definitions'}));
  expect(definitions).toContain(notice('SOFR'));expect(definitions).toContain(notice('DFF'));
  await page.goto('/?view=health');
  await expect(page.locator('#content > .reference-rate-notices')).toContainText(notice('DFF'));
  const health=await csv(page,page.getByRole('button',{name:'Download data health'}));
  expect(health).toContain(notice('SOFR'));expect(health).toContain(notice('DFF'));
  await page.goto('/?view=household');
  const household=page.locator('#content section.panel').filter({has:page.getByRole('heading',{name:'Household borrowing and housing conditions',exact:true})});
  await expect(household.locator('.reference-rate-notices')).toContainText(notice('SOFR'));
  await page.goto('/?view=history');
  await page.getByLabel('Historical period').selectOption('volcker');
  const historical=page.locator('#content section.panel').filter({has:page.getByRole('heading',{name:'Effective federal funds rate',exact:true})});
  await expect(historical.locator('.reference-rate-notices')).toContainText(notice('DFF'));
  await expect(historical.locator('.reference-rate-notices')).toContainText('earlier DFF observations use the volume-weighted mean of brokered trades');
  const evidence=await csv(page,page.getByRole('button',{name:'Download evidence'}));
  expect(evidence).toContain(notice('DFF'));
  const footer=page.locator('.reference-rate-product-notice');
  await expect(footer).toBeVisible();await expect(footer).toContainText(notice('SOFR'));await expect(footer).toContainText(notice('DFF'));
  const [width,viewport]=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(width).toBeLessThanOrEqual(viewport+2);
});
