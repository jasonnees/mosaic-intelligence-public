import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {SOURCE,COUNTRIES} from '../../web/js/wdi-equity-size.js';
async function mockSize(page,{bad=false,malformedExpiry=false}={}){
  const now=new Date(),generated=now.toISOString(),expected=now.getUTCFullYear()-1;
  const points=Array.from({length:expected-1975+1},(_,i)=>({year:1975+i,...Object.fromEntries(Object.keys(COUNTRIES).map(cid=>[cid,cid==='GBR'&&1975+i>expected-3?null:100+i]))}));
  await page.route('**/data/catalog.json',async route=>{const r=await route.fetch(),c=await r.json();delete c.release_id;c.generated=generated;c.expires=malformedExpiry?'not-a-timestamp':new Date(Date.now()+3600000).toISOString();syntheticContextMarkers(c,{wdi_equity_size_schema:1});await route.fulfill({response:r,json:c});});
  await page.route('**/data/series/*.json',async route=>{const r=await route.fetch(),d=await r.json();d.generated=generated;await route.fulfill({response:r,json:d});});
  await page.route('**/data/wdi-equity-size.json',route=>route.fulfill({json:{schema:1,source:SOURCE,generated,retrieved:generated,source_collection_updated:generated.slice(0,10),sha256:bad?null:'a'.repeat(64),error:null,points}}));
  await page.route('**/data/macro-watch.json',route=>route.fulfill({json:{schema:1,generated,sources:[],watches:{},series:{},domain_health:{}}}));
  return expected;
}
test('Listed equity size uses common year and displays historical gaps first',async({page},testInfo)=>{
  const expected=await mockSize(page);await openView(page,'equity','Equity risk');const panel=page.locator('.wdi-equity-size');
  await expect(panel.locator('.notice').first()).toContainText(`No ${expected} observation for United Kingdom`);
  await expect(panel.locator('.notice li')).toHaveText(`United Kingdom: last available year ${expected-3}; ${expected-2}–${expected} missing in the WDI response.`);
  await expect(panel).toContainText('not earnings yield, P/E');await expect(panel).toContainText('not the observation date');
  await expect(panel.locator('tbody tr')).toHaveCount(7);const uk=panel.locator('tbody tr').filter({hasText:'United Kingdom'});
  await expect(uk.locator('td').nth(1)).toHaveText('—');await expect(uk.locator('td').nth(2)).toHaveText(String(expected-3));
  await expect(panel.locator('.chart')).toHaveAttribute('aria-label',/Annual listed equity/);await page.getByLabel('History',{exact:true}).selectOption('10');await expect.poll(()=>panel.locator('.chart').evaluate(el=>el.data?.[0]?.x.length)).toBe(10);await page.getByLabel('History',{exact:true}).selectOption('5');await expect.poll(()=>panel.locator('.chart').evaluate(el=>el.data?.[0]?.x.length)).toBe(5);await page.screenshot({path:testInfo.outputPath('wdi-equity-size.png'),fullPage:true});
});
test('Unverified WDI evidence refuses values',async({page})=>{await mockSize(page,{bad:true});await openView(page,'equity','Equity risk');const panel=page.locator('.wdi-equity-size');await expect(panel.locator('.notice')).toContainText('unverified');await expect(panel.locator('table')).toHaveCount(0);});

test('Malformed catalog expiry explicitly warns before historical readings',async({page})=>{await mockSize(page,{malformedExpiry:true});await openView(page,'equity','Equity risk');const panel=page.locator('.wdi-equity-size');await expect(panel.locator('.notice').first()).toContainText('Snapshot expiry cannot be verified; observations are historical only');await expect(panel.locator('tbody tr')).toHaveCount(7);});

test('WDI health warns about the missing common year without unrelated synthetic context requests',async({page})=>{
  const expected=await mockSize(page);const healthPaths=[];page.on('request',request=>healthPaths.push(new URL(request.url()).pathname));
  await openView(page,'health','Data health');const panel=page.locator('.wdi-equity-size');
  await expect(panel.locator('.notice')).toContainText(`No ${expected} observation for United Kingdom`);
  await expect(panel.locator('.notice li')).toHaveText(`United Kingdom: last available year ${expected-3}; ${expected-2}–${expected} missing in the WDI response.`);
  await expect(panel.getByRole('link',{name:'Open listed equity size context'})).toBeVisible();
  expect(healthPaths.some(path=>/\/(?:household-stress|global-sovereign|treasury-curve|corporate-valuation|implied-erp|twse-valuation)\.json$/.test(path))).toBe(false);
});

test('Overview separates verified annual size from unavailable daily equity watches',async({page})=>{
  const year=await mockSize(page);
  await openView(page,'overview','Overview');
  const card=page.locator('.domain-card').filter({has:page.locator('a[href="?view=equity"]')});
  await expect(card).toContainText('Daily watches are unavailable');
  await expect(card).toContainText(year+' · World Bank WDI / WFE');
  await expect(card.locator('.domain-reading')).toContainText('% of GDP');
  await mockSize(page,{bad:true});
  await page.reload();
  await expect(card).toContainText('Source links');
  await expect(card.locator('.domain-reading')).toHaveCount(0);
});
