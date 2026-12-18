import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {createHash} from 'node:crypto';
import {TWSE_METADATA,TWSE_LISTINGS} from '../../web/js/twse-valuation.js';

async function mockTwse(page,{missing=false,late=false,mismatch=false,malformed=false,invalidRetrieved=false,spoofed=false}={}){
  const generated=new Date().toISOString(),session=new Date(Date.now()+(late?-20:-1)*86400000);
  while([0,6].includes(session.getUTCDay()))session.setUTCDate(session.getUTCDate()-1);
  const releaseId=createHash('sha256').update(generated).digest('hex');
  const trading=session.toISOString().slice(0,10),retrieved=invalidRetrieved?new Date(Date.now()+2*86400000).toISOString():generated;
  await page.route('**/data/catalog.json',async route=>{
    const res=await route.fetch(),catalog=await res.json();
    catalog.release_id=releaseId;catalog.generated=generated;catalog.expires=new Date(Date.now()+3600000).toISOString();syntheticContextMarkers(catalog,{twse_valuation_schema:1});
    await route.fulfill({response:res,json:catalog});
  });
  await page.route('**/data/releases/'+releaseId+'/twse-valuation.json',route=>route.fulfill({json:{
    schema:1,generated:mismatch?new Date(Date.now()-86400000).toISOString():generated,...TWSE_METADATA,
    trading_date:trading,source_row_count:3,source_sha256:'a'.repeat(64),error:null,retrieved,
    listings:TWSE_LISTINGS.map((identity,i)=>({...identity,name:spoofed&&i===0?'Fake issuer':identity.name,listed:true,
      close_twd:[200,20,30][i],pe:malformed&&i===0?-1:missing&&i===0?null:[10,12,20][i],pb:2,yield_pct:1.23,dividend_year:2025,report_quarter:'2026Q3'}))
  }}));
  // Data Health also loads Macro Watch from this release. The checked-in static
  // preview has no macro-watch.json, so supply only the explicit same-generation
  // fixture; do not suppress diagnostics for missing or failing requests.
  await page.route('**/data/releases/'+releaseId+'/macro-watch.json',route=>route.fulfill({json:{
    schema:1,generated,
    sources:[{id:'test:macro-health',name:'Synthetic Macro Watch source',status:'current',latest_observation:generated.slice(0,10),freshness_budget_days:5}],
    domain_health:{trade:{status:'current',current_sources:1,source_count:1,quorum_met:true,meaning:'Synthetic test source is current.'}},
    watches:{currencies:[],shipping:[],climate:[],sovereign_debt:[],capital_flows:[],trade:[]},series:{}
  }}));
  return {trading,retrieved};
}
test('Listed-stock valuation shows local listing and correct date, units and report quarter',async ({page},testInfo)=>{
  await mockTwse(page);
  await openView(page,'stocks','Listed-stock valuation');
  const row=page.locator('tr').filter({hasText:'TWSE:2330'});
  await expect(row).toContainText('200.00');
  await expect(row).toContainText('10.00');
  await expect(row).toContainText('1.23%');
  await expect(row).toContainText('2026Q3');
  await expect(page.getByText('Reported close (TWD)',{exact:true})).toBeVisible();
  await expect(page.getByText('Reported close in TWD per share may be a rule-determined substitute', {exact:false})).toBeVisible();
  await expect(page.locator('.answer-panel')).toContainText('not calendar-verified');
  await expect(page.getByLabel('History',{exact:true})).toBeHidden();
  await page.screenshot({path:testInfo.outputPath('twse-valuation.png'),fullPage:true});
});
test('Missing and old readings are prominently disclosed rather than passed off as current',async ({page})=>{
  await mockTwse(page,{missing:true});
  await openView(page,'stocks','Listed-stock valuation');
  await expect(page.locator('#content .notice').first()).toContainText('unavailable');
  await expect(page.locator('tr').filter({hasText:'TWSE:2330'})).toContainText('Unavailable');
  await page.unrouteAll({behavior:'wait'});
  const {trading,retrieved}=await mockTwse(page,{late:true});
  await openView(page,'stocks','Listed-stock valuation');
  await expect(page.locator('#content .notice').first()).toContainText('Past age or snapshot window');
  const source=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Source and methodology'})});
  await expect(source).toContainText(trading);
  await expect(source).toContainText(retrieved);
  await expect(page.locator('tr').filter({hasText:'TWSE:2330'})).toContainText('200.00');
});
test('Mixed snapshots cannot disclose readings',async ({page})=>{
  await mockTwse(page,{mismatch:true});
  await page.goto('/?view=stocks');
  await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();
  await expect(page.locator('#content .notice')).toContainText('different snapshot releases');
  await expect(page.locator('tr').filter({hasText:'TWSE:2330'})).toHaveCount(0);
});

test('Same-generation invalid values cannot be displayed or declared healthy',async ({page})=>{
  await mockTwse(page,{malformed:true});
  await openView(page,'stocks','Listed-stock valuation');
  await expect(page.locator('#content .notice')).toContainText('could not be verified');
  await expect(page.locator('tr').filter({hasText:'TWSE:2330'})).toHaveCount(0);
});

test('Rejected provenance timestamps stay unavailable on valuation and health views',async ({page})=>{
  const {trading,retrieved}=await mockTwse(page,{invalidRetrieved:true});
  await openView(page,'stocks','Listed-stock valuation');
  await expect(page.locator('#content .notice').first()).toContainText('could not be verified');
  const source=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Source and methodology'})});
  await expect(source).not.toContainText(trading);
  await expect(source).not.toContainText(retrieved);
  await expect(source).toContainText('Unavailable');
  const row=page.locator('tr').filter({hasText:'TWSE:2330'});
  await expect(row).toContainText('Unavailable');
  await expect(row).not.toContainText('200.00');
  const healthPaths=[];page.on('request',request=>healthPaths.push(new URL(request.url()).pathname));
  await openView(page,'health','Data health');
  await expect(page.getByRole('heading',{name:'Global Macro Watch feeds',exact:true})).toBeVisible();
  await expect(page.getByText('No additional source warnings outside the shipping pause.',{exact:true})).toBeVisible();
  await expect(page.locator('[data-portwatch-hold]')).toContainText('Shipping data paused.');
  const health=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Taiwan-listed stock valuation'})});
  await expect(health).toContainText('Unavailable');
  await expect(health).not.toContainText(trading);
  await expect(health).not.toContainText(retrieved);
  expect(healthPaths.some(path=>/\/(?:household-stress|global-sovereign|treasury-curve|corporate-valuation|implied-erp|wdi-equity-size)\.json$/.test(path))).toBe(false);
});

test('Spoofed issuer identity is never rendered as official',async ({page})=>{
  await mockTwse(page,{spoofed:true});
  await openView(page,'stocks','Listed-stock valuation');
  await expect(page.locator('#content .notice')).toContainText('could not be verified');
  await expect(page.getByText('Fake issuer',{exact:false})).toHaveCount(0);
  await expect(page.locator('tr').filter({hasText:'TWSE:2330'})).toHaveCount(0);
});
