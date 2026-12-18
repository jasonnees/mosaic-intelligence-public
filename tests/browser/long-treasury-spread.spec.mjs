import {test,expect,openView} from './fixtures.mjs';
import {createHash} from 'node:crypto';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';

async function mockSpread(page,{missing=false}={}){
  const now=new Date(),generated=now.toISOString(),ids=['DGS5','DGS30'];
  const releaseId=createHash('sha256').update(generated).digest('hex'),paths=[];
  page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/data/'))paths.push(path);});
  function weekday(d){const x=new Date(d);while([0,6].includes(x.getUTCDay()))x.setUTCDate(x.getUTCDate()-1);return x.toISOString().slice(0,10);}
  const latest=weekday(now),month=latest.slice(0,7),rows=[];
  for(let d=new Date('2006-03-01');d.toISOString().slice(0,7)<month;d.setUTCMonth(d.getUTCMonth()+1))
    rows.push(weekday(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0))));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.release_id=releaseId;syntheticContextMarkers(data);
    data.generated=generated;data.expires=new Date(now.getTime()+3600000).toISOString();
    for(const i of data.indicators.filter(i=>ids.includes(i.series_id))){
      i.live_ok=true;i.observation={...i.observation,observed_at:latest,status:'fresh',value:i.series_id==='DGS5'?4:4.6};
    }
    await route.fulfill({response,json:data});
  });
  await page.route('**/data/releases/'+releaseId+'/series/*.json',async route=>{
    const id=new URL(route.request().url()).pathname.split('/').at(-1).replace('.json','');
    if(ids.includes(id)){
      const points=rows.map(date=>({date,[id]:id==='DGS5'?4:5}));
      if(missing&&id==='DGS30')points[0][id]=null;
      points.unshift({date:'2004-01-02',[id]:id==='DGS5'?4:99});
      points.push({date:latest,[id]:id==='DGS5'?4:4.6});
      await route.fulfill({json:{series_id:id,generated,points}});
    }else{
      const response=await route.fetch({url:new URL('/data/series/'+id+'.json',route.request().url()).href}),data=await response.json();
      data.generated=generated;await route.fulfill({response,json:data});
    }
  });
  return {n:rows.length,releaseId,paths};
}

test('long-term Treasury slope shows dated yield, median, percentile, methodology and source',async({page},testInfo)=>{
  const {n,releaseId,paths}=await mockSpread(page);
  await openView(page,'rates','Interest rates');
  const panel=page.getByRole('region',{name:'Long-term Treasury yield comparison'});
  await expect(panel).toBeVisible();
  await expect(panel.locator('.notice').first()).toContainText('unresolved source coverage');
  expect(await panel.locator('.notice').first().evaluate(w=>!!(w.compareDocumentPosition(w.parentElement.querySelector('.metrics'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(panel).toContainText('5-year 4.00%');
  await expect(panel).toContainText('30-year 4.60%');
  await expect(panel.locator('.metric').filter({hasText:'30-year minus 5-year'})).toContainText('+60 bps');
  await expect(panel.locator('.metric').filter({hasText:'Historical median'})).toContainText('+100 bps');
  await expect(panel.locator('.metric').filter({hasText:'Historical percentile'})).toContainText('0.0%');
  await expect(panel).toContainText(n+' matched monthly observations');
  await expect(panel).toContainText('not an estimated term premium');
  await expect(panel.getByRole('link',{name:'30-year (DGS30)'})).toHaveAttribute('href','https://fred.stlouisfed.org/series/DGS30');
  await panel.getByText('Long-term yield comparison method',{exact:true}).click();
  await expect(panel).toContainText('documented February 18, 2002–February 8, 2006 cessation interval');
  expect(paths).toContain('/data/releases/'+releaseId+'/series/DGS30.json');
  expect(paths).toContain('/data/releases/'+releaseId+'/series/DGS5.json');
  expect(paths.filter(p=>p.startsWith('/data/series/'))).toEqual([]);
  await page.screenshot({path:testInfo.outputPath('long-treasury-spread.png'),fullPage:true});
});

test('missing common monthly observation warns and suppresses all slope comparisons',async({page})=>{
  const {n,releaseId,paths}=await mockSpread(page,{missing:true});
  await openView(page,'rates','Interest rates');
  const panel=page.getByRole('region',{name:'Long-term Treasury yield comparison'});
  await expect(panel.locator('.notice').first()).toContainText('unresolved source coverage');
  await expect(panel.locator('.notice').nth(1)).toContainText((n-1)+' of '+n+' expected matched months');
  expect(paths).toContain('/data/releases/'+releaseId+'/series/DGS30.json');
  expect(paths.filter(p=>p.startsWith('/data/series/'))).toEqual([]);
  await expect(panel.locator('.metric')).toHaveCount(0);
});

test('DGS30 detail warns before its historical readings and keeps generation-addressed transport',async({page})=>{
  const {releaseId,paths}=await mockSpread(page);
  const response=await page.goto('/?view=rates&series=DGS30',{waitUntil:'domcontentloaded'});
  expect(response?.ok()).toBeTruthy();
  const detail=page.locator('#indicator-detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('DGS30');
  await expect(detail.locator('.notice').first()).toContainText('unresolved source coverage');
  expect(await detail.locator('.notice').first().evaluate(w=>!!(w.compareDocumentPosition(w.parentElement.querySelector('.grid-two'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  expect(paths).toContain('/data/releases/'+releaseId+'/series/DGS30.json');
  expect(paths.filter(p=>p.startsWith('/data/series/'))).toEqual([]);
});
