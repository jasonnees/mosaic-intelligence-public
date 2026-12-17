import {createHash} from 'node:crypto';
import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {REAL_DOLLAR_SOURCE} from '../../web/js/real-dollar-index.js';

async function mockDollar(page,{missing=false,late=false,mixedOnce=false,malformed=false,pointerless=false}={}){
  const now=new Date(),generated=now.toISOString(),releaseId=createHash('sha256').update(generated).digest('hex');
  const zoned=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit'}).formatToParts(now);
  const parts=Object.fromEntries(zoned.map(p=>[p.type,p.value]));
  const last=new Date(Date.UTC(+parts.year,+parts.month-2-(late?3:0),1));
  const points=[];
  for(let d=new Date('2006-01-01');d<=last;d.setUTCMonth(d.getUTCMonth()+1))
    points.push({date:d.toISOString().slice(0,10),value:100});
  points.at(-1).value=120;
  if(missing)points.at(-13).value=null;
  let mixed=mixedOnce;
  const paths=[];page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.generated=generated;data.expires=new Date(now.getTime()+3600000).toISOString();
    if(pointerless)delete data.release_id;else data.release_id=releaseId;
    syntheticContextMarkers(data,{real_dollar_schema:1});
    await route.fulfill({response,json:data});
  });
  await page.route('**/data/releases/'+releaseId+'/macro-watch.json',route=>route.fulfill({json:{
    schema:1,generated,sources:[],watches:{},series:{},domain_health:{}}}));
  await page.route('**/data/releases/'+releaseId+'/real-dollar-index.json',async route=>{
    const g=mixed?'2020-01-01T00:00:00Z':generated;mixed=false;
    await route.fulfill({json:{schema:1,generated:g,source:REAL_DOLLAR_SOURCE,retrieved:generated,
      sha256:malformed?null:'a'.repeat(64),error:null,points}});
  });
  return {n:points.length-1,releaseId,paths};
}

test('Real dollar historical reference is fixed, chart follows History and correct addressed source fits both viewports',async({page},testInfo)=>{
  const {n,releaseId,paths}=await mockDollar(page);
  await openView(page,'macro','Global Macro Watch');
  const panel=page.getByRole('region',{name:'Real broad U.S. dollar history'});
  await expect(panel).toContainText(n+' monthly observations');
  const metrics=panel.locator('.metric');
  await expect(metrics.filter({hasText:'Real broad dollar index'})).toContainText('120.00');
  await expect(metrics.filter({hasText:'Prior-months median'})).toContainText('100.00');
  await expect(metrics.filter({hasText:'Historical percentile'})).toContainText('100.0');
  await expect(metrics.filter({hasText:'12-month change'})).toContainText('20.00%');
  await expect(panel).toContainText('not a fair-value, purchasing-power parity, or return forecast');
  await expect(panel.getByRole('link',{name:/RTWEXBGS/})).toHaveAttribute('href','https://fred.stlouisfed.org/series/RTWEXBGS');
  expect(paths).toContain('/data/releases/'+releaseId+'/real-dollar-index.json');
  expect(paths).not.toContain('/data/real-dollar-index.json');
  await expect(panel.getByRole('img',{name:'Monthly real broad U.S. dollar index history'})).toBeVisible();
  await panel.getByText('Comparison method',{exact:true}).click();
  await expect(panel).toContainText('regardless of the history dropdown');
  const prior=await panel.elementHandle(),before=await metrics.locator('.metric-value').allTextContents();
  await page.locator('#history').selectOption('1');
  await expect(page).toHaveURL(/years=1/);
  await expect.poll(()=>prior.evaluate(el=>el.isConnected)).toBe(false);
  await expect(panel.locator('.metric-value')).toHaveText(before);
  await expect(panel.getByRole('img',{name:'Monthly real broad U.S. dollar index history'}).locator('svg.main-svg').first()).toBeAttached();
  const size=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(size[0]).toBeLessThanOrEqual(size[1]+2);
  await panel.screenshot({path:testInfo.outputPath('real-dollar-index.png')});
});

test('Old and missing exact historical observations warn before readings and withhold ranks',async({page})=>{
  await mockDollar(page,{late:true,missing:true});
  await openView(page,'macro','Global Macro Watch');
  const panel=page.getByRole('region',{name:'Real broad U.S. dollar history'});
  await expect(panel.locator('h2 + .notice')).toContainText('Past update window');
  await expect(panel).toContainText('Historical benchmark incomplete');
  await expect(panel).toContainText('exact twelve-month comparison month is unavailable');
  await expect(panel.locator('.metric').filter({hasText:'Historical percentile'})).toContainText('—');
  await expect(panel.locator('.metric').filter({hasText:'12-month change'})).toContainText('—');
  await expect(panel).toContainText('Historical / not current');
});

test('Missing source evidence warns without showing any values and appears on Data health',async({page})=>{
  await mockDollar(page,{malformed:true});
  await openView(page,'health','Data health');
  const panel=page.getByRole('region',{name:'Real broad U.S. dollar history'});
  await expect(panel.locator('h2 + .notice')).toContainText('could not be verified');
  await expect(panel.locator('.metric')).toHaveCount(0);
});

test('Mixed generation retries the release transaction before showing historical values',async({page})=>{
  const {n,releaseId,paths}=await mockDollar(page,{mixedOnce:true});
  await page.goto('/?view=macro');
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  const panel=page.getByRole('region',{name:'Real broad U.S. dollar history'});
  await expect(panel).toHaveCount(0);
  await expect(panel).toContainText(n+' monthly observations');
  expect(paths.filter(p=>p==='/data/catalog.json')).toHaveLength(2);
  expect(paths.filter(p=>p==='/data/releases/'+releaseId+'/real-dollar-index.json')).toHaveLength(2);
});

test('A new context marker cannot open a pointerless legacy release',async({page})=>{
  const {paths}=await mockDollar(page,{pointerless:true});
  await page.goto('/?view=macro');
  await expect(page.locator('#content .notice')).toContainText('real dollar context requires its supported schema and verified release address');
  await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Real broad U.S. dollar history'})).toHaveCount(0);
  expect(paths.some(p=>p.endsWith('/real-dollar-index.json'))).toBe(false);
  expect(paths.some(p=>p.endsWith('/macro-watch.json'))).toBe(false);
});
