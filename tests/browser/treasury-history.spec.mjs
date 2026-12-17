import {createHash} from 'node:crypto';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {test,expect,openView} from './fixtures.mjs';

async function historyFixture(page,{missing=false,mixedOnce=false,regimes=false}={}){
  const now=new Date(),generated=now.toISOString(),ids=['DGS10','DFII10'],releaseId=createHash('sha256').update(generated).digest('hex');
  let mixed=mixedOnce;
  function weekdayOnOrBefore(d){
    const x=new Date(d);while([0,6].includes(x.getUTCDay()))x.setUTCDate(x.getUTCDate()-1);
    return x.toISOString().slice(0,10);
  }
  const latest=weekdayOnOrBefore(now),month=latest.slice(0,7);
  const rows=[];
  for(let d=new Date('2003-01-01');d.toISOString().slice(0,7)<month;d.setUTCMonth(d.getUTCMonth()+1)){
    rows.push(weekdayOnOrBefore(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0))));
  }
  const expected=rows.length,paths=[];
  page.on('request',r=>paths.push(new URL(r.url()).pathname));
  const current=regimes?-1:1,values=rows.map((_,j)=>regimes?[-1,0,1][j%3]:1);
  const counts={negative:values.filter(v=>v<0).length,zero:values.filter(v=>v===0).length,positive:values.filter(v=>v>0).length};
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.release_id=releaseId;syntheticContextMarkers(data);
    data.generated=generated;data.expires=new Date(now.getTime()+3600000).toISOString();
    for(const i of data.indicators.filter(i=>ids.includes(i.series_id))){
      i.live_ok=true;i.observation={...i.observation,observed_at:latest,status:'fresh',value:i.series_id==='DGS10'?4:current};
    }
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/^\/data\/releases\/[a-f0-9]{64}\/series\/[^/]+\.json$/.test(url.pathname),async route=>{
    const url=new URL(route.request().url()),id=url.pathname.split('/').at(-1).replace('.json','');
    if(ids.includes(id)){
      const points=rows.map((date,j)=>({date,[id]:id==='DGS10'?3:values[j]}));
      if(missing&&id==='DFII10')points[0][id]=null;
      points.push({date:latest,[id]:id==='DGS10'?4:current});
      const generation=mixed&&id==='DFII10'?'2020-01-01T00:00:00Z':generated;
      if(id==='DFII10')mixed=false;
      await route.fulfill({json:{series_id:id,generated:generation,points}});
    }else{
      const response=await route.fetch({url:new URL('/data/series/'+id+'.json',url).href}),data=await response.json();
      data.generated=generated;await route.fulfill({response,json:data});
    }
  });
  return {expected,paths,releaseId,counts};
}

test('Treasury history shows paired sample dates, medians, percentile ranks and sources',async ({page},testInfo)=>{
  const {expected}=await historyFixture(page);
  await openView(page,'rates','Interest rates');
  const panel=page.getByRole('region',{name:'Historical Treasury yield context'});
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(expected+' paired monthly observations');
  await expect(panel.getByRole('row').filter({hasText:'Nominal Treasury yield'})).toContainText('100.0%');
  await expect(panel.getByRole('row').filter({hasText:'TIPS real yield'})).toContainText('50.0%');
  await expect(panel.getByRole('link',{name:'10-year nominal yield (DGS10)'})).toBeVisible();
  await panel.getByText('Comparison method',{exact:true}).click();
  await expect(panel).toContainText('Missing months, stale readings or unmatched dates invalidate the comparison');
  await page.screenshot({path:testInfo.outputPath('treasury-history.png'),fullPage:true});
});

test('Missing paired month warns and removes percentile table',async ({page})=>{
  const {expected}=await historyFixture(page,{missing:true});
  await openView(page,'rates','Interest rates');
  const panel=page.getByRole('region',{name:'Historical Treasury yield context'});
  await expect(panel.locator('.notice')).toContainText((expected-1)+' of '+expected+' expected paired months');
  await expect(panel.getByRole('table')).toHaveCount(0);
  await expect(panel.getByRole('heading',{name:'How often were 10-year real yields negative?'})).toHaveCount(0);
  await expect(panel.locator('h2 + .notice')).toBeVisible();
});

test('real yield regime shares are fixed to the paired benchmark and accessible on desktop/mobile',async({page},testInfo)=>{
  const {expected,paths,releaseId,counts}=await historyFixture(page,{regimes:true});
  await openView(page,'rates','Interest rates');
  const panel=page.getByRole('region',{name:'Historical Treasury yield context'});
  await expect(panel.getByRole('heading',{name:'How often were 10-year real yields negative?'})).toBeVisible();
  await expect(panel).toContainText('The latest 10-year TIPS real yield is negative.');
  const entries=[['Negative','negative'],['Zero','zero'],['Positive','positive']].map(([label,k])=>label+': '+counts[k]+' ('+(100*counts[k]/expected).toFixed(1)+'%)');
  await expect(panel.getByRole('listitem')).toHaveText(entries);
  await expect(panel).toContainText('not continuous time in each regime or future probabilities');
  await expect(panel).toContainText('liquidity and term premiums matter');
  for(const id of ['DGS10','DFII10']){
    await expect(panel.getByRole('link',{name:new RegExp(id)})).toHaveAttribute('href','https://fred.stlouisfed.org/series/'+id);
    expect(paths).toContain('/data/releases/'+releaseId+'/series/'+id+'.json');
    expect(paths).not.toContain('/data/series/'+id+'.json');
  }
  await panel.getByText('Comparison method',{exact:true}).click();
  await expect(panel).toContainText('regardless of the history dropdown');
  await expect(panel).toContainText('exact same-calendar-date prior-year real yields');
  const prior=await panel.elementHandle(),before=await panel.getByRole('table').locator('th,td').allTextContents();
  await page.locator('#history').selectOption('1');
  await expect(page).toHaveURL(/years=1/);
  await expect.poll(()=>prior.evaluate(el=>el.isConnected)).toBe(false);
  await expect(panel.getByRole('table').locator('th,td')).toHaveText(before);
  await expect(panel.getByRole('listitem')).toHaveText(entries);
  const size=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(size[0]).toBeLessThanOrEqual(size[1]+2);
  await panel.screenshot({path:testInfo.outputPath('real-yield-regimes.png')});
});

test('mixed real-yield generation retries the whole view before displaying historical context',async({page})=>{
  const {expected,paths,releaseId}=await historyFixture(page,{mixedOnce:true});
  await page.goto('/?view=rates');
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  const panel=page.getByRole('region',{name:'Historical Treasury yield context'});
  await expect(panel).toHaveCount(0);
  await expect(page.locator('#content .chart')).toHaveCount(0);
  await expect(panel).toContainText(expected+' paired monthly observations');
  expect(paths.filter(p=>p==='/data/catalog.json')).toHaveLength(2);
  expect(paths.filter(p=>p==='/data/releases/'+releaseId+'/series/DFII10.json')).toHaveLength(2);
  await expect(page.getByRole('button',{name:'Try again',exact:true})).toHaveCount(0);
});
