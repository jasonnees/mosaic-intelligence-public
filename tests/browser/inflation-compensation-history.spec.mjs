import {createHash} from 'node:crypto';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {test,expect,openView} from './fixtures.mjs';

const ids=['T5YIE','T10YIE','T5YIFR'];
async function mockCompensation(page,{missing=false,mixedOnce=false}={}){
  const now=new Date(),generated=now.toISOString(),releaseId=createHash('sha256').update(generated).digest('hex');
  const values=[2,3,4],current=[3,3,2];
  let mixed=mixedOnce;
  function weekdayOnOrBefore(day){
    const d=new Date(day);
    while([0,6].includes(d.getUTCDay()))d.setUTCDate(d.getUTCDate()-1);
    return d.toISOString().slice(0,10);
  }
  const latest=weekdayOnOrBefore(now),month=latest.slice(0,7),rows=[];
  for(let d=new Date('2003-01-01');d.toISOString().slice(0,7)<month;d.setUTCMonth(d.getUTCMonth()+1))
    rows.push(weekdayOnOrBefore(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0))));
  const paths=[];
  page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.generated=generated;data.expires=new Date(now.getTime()+3600000).toISOString();data.release_id=releaseId;
    // Keep unmocked optional contexts out of the synthetic release.
    syntheticContextMarkers(data);
    for(const item of data.indicators.filter(i=>ids.includes(i.series_id))){
      item.live_ok=true;item.observation={...item.observation,observed_at:latest,status:'fresh',value:current[ids.indexOf(item.series_id)]};
    }
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/^\/data\/releases\/[a-f0-9]{64}\/series\/[^/]+\.json$/.test(url.pathname),async route=>{
    const url=new URL(route.request().url()),id=url.pathname.split('/').at(-1).replace('.json',''),i=ids.indexOf(id);
    if(i>=0){
      const points=rows.map(date=>({date,[id]:values[i]}));
      if(missing&&id===ids[2])points[0][id]=null;
      points.push({date:latest,[id]:current[i]});
      const generation=mixed&&id===ids[2]?'2020-01-01T00:00:00Z':generated;
      if(id===ids[2])mixed=false;
      await route.fulfill({json:{series_id:id,generated:generation,points}});
    }else{
      // Other indicator details still render with a matching generation.
      const response=await route.fetch({url:new URL('/data/series/'+id+'.json',url).href}),data=await response.json();
      data.generated=generated;await route.fulfill({response,json:data});
    }
  });
  return {n:rows.length,latest,releaseId,paths};
}

test('matched compensation ranks, horizon meanings and fixed benchmark fit desktop and mobile',async({page},testInfo)=>{
  const {n,releaseId,paths}=await mockCompensation(page);
  await openView(page,'inflation','Inflation risk');
  const panel=page.getByRole('region',{name:'Historical inflation compensation',exact:true});
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(n+' matched monthly observations');
  await expect(panel).toContainText('Latest matched observation');
  await expect(panel.getByRole('columnheader',{name:'Latest (%)'})).toBeVisible();
  await expect(panel.getByRole('columnheader',{name:'Median (%)'})).toBeVisible();
  const row=label=>panel.getByRole('row').filter({has:page.getByRole('rowheader',{name:label,exact:true})});
  await expect(row('5-year average').getByRole('cell')).toHaveText(['3.00','2.00','100.0']);
  await expect(row('10-year average').getByRole('cell')).toHaveText(['3.00','3.00','50.0']);
  await expect(row('5-year average, starting in 5 years').getByRole('cell')).toHaveText(['2.00','4.00','0.0']);
  await expect(panel).toContainText('inflation risk and liquidity premiums');
  await expect(panel).toContainText('not realized CPI, pure inflation forecasts or investment returns');
  for(const id of ids){
    await expect(panel.getByRole('link',{name:new RegExp(id)})).toHaveAttribute('href','https://fred.stlouisfed.org/series/'+id);
    expect(paths).toContain('/data/releases/'+releaseId+'/series/'+id+'.json');
    expect(paths).not.toContain('/data/series/'+id+'.json');
  }
  await panel.getByRole('region',{name:'Inflation compensation comparison'}).focus();
  await expect(panel.getByRole('region',{name:'Inflation compensation comparison'})).toBeFocused();
  await panel.getByText('Comparison method',{exact:true}).click();
  await expect(panel).toContainText('regardless of the history dropdown');
  await expect(panel).toContainText('no observations are carried forward');
  const prior=await panel.elementHandle(),before=await panel.getByRole('table').locator('th,td').allTextContents();
  await page.locator('#history').selectOption('1');
  await expect(page).toHaveURL(/years=1/);
  await expect.poll(()=>prior.evaluate(el=>el.isConnected)).toBe(false);
  await expect(panel).toContainText(n+' matched monthly observations');
  await expect(panel.getByRole('table').locator('th,td')).toHaveText(before);
  const size=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(size[0]).toBeLessThanOrEqual(size[1]+2);
  await panel.screenshot({path:testInfo.outputPath('inflation-compensation.png')});
});

test('missing matched month warns before source details and suppresses every rank; other inflation indicators remain',async({page})=>{
  const {n}=await mockCompensation(page,{missing:true});
  await openView(page,'inflation','Inflation risk');
  const panel=page.getByRole('region',{name:'Historical inflation compensation',exact:true});
  await expect(panel.locator('.notice')).toContainText((n-1)+' of '+n+' expected matched months');
  await expect(panel.locator('h2 + .notice')).toBeVisible();
  await expect(panel.getByRole('table')).toHaveCount(0);
  await expect(panel).not.toContainText('Latest matched observation');
  await expect(panel.getByRole('link',{name:/T5YIFR/})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Domain indicators',exact:true})).toBeVisible();
});

test('mixed generation retries the whole view before publishing any historical comparisons',async({page})=>{
  const {n,releaseId,paths}=await mockCompensation(page,{mixedOnce:true});
  await page.goto('/?view=inflation');
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  const panel=page.getByRole('region',{name:'Historical inflation compensation',exact:true});
  await expect(panel).toHaveCount(0);
  await expect(page.locator('#content .chart')).toHaveCount(0);
  await expect(panel).toContainText(n+' matched monthly observations');
  expect(paths.filter(p=>p==='/data/catalog.json')).toHaveLength(2);
  expect(paths.filter(p=>p==='/data/releases/'+releaseId+'/series/T5YIFR.json')).toHaveLength(2);
  await expect(page.getByRole('button',{name:'Try again',exact:true})).toHaveCount(0);
});
