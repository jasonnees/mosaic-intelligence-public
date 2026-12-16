import {test,expect,openView} from './fixtures.mjs';

async function mockRegimes(page,{missing=false,mixedOnce=false}={}){
  let mixed=mixedOnce;
  const now=new Date(),generated=now.toISOString(),ids=['DGS10','DGS2','DGS3MO'];
  function weekdayOnOrBefore(d){
    const x=new Date(d);
    while([0,6].includes(x.getUTCDay()))x.setUTCDate(x.getUTCDate()-1);
    return x.toISOString().slice(0,10);
  }
  const latest=weekdayOnOrBefore(now),month=latest.slice(0,7),rows=[];
  for(let d=new Date('1982-01-01');d.toISOString().slice(0,7)<month;d.setUTCMonth(d.getUTCMonth()+1))
    rows.push(weekdayOnOrBefore(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0))));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    delete data.release_id;
    for(const key of ['treasury_curve_schema','research_context_schema','corporate_valuation_schema','twse_valuation_schema','implied_erp_schema','wdi_equity_size_schema','commodity_inventory_schema'])delete data[key];
    data.generated=generated;data.expires=new Date(now.getTime()+3600000).toISOString();
    for(const i of data.indicators.filter(i=>ids.includes(i.series_id))){
      i.live_ok=true;i.observation={...i.observation,observed_at:latest,status:'fresh',value:i.series_id==='DGS10'?4:i.series_id==='DGS2'?4.25:3.5};
    }
    await route.fulfill({response,json:data});
  });
  await page.route('**/data/series/*.json',async route=>{
    const id=new URL(route.request().url()).pathname.split('/').at(-1).replace('.json','');
    if(ids.includes(id)){
      const points=rows.map((date,index)=>({date,[id]:id==='DGS10'?3:id==='DGS2'?4:3}));
      if(missing&&id==='DGS3MO')points[0][id]=null;
      points.push({date:latest,[id]:id==='DGS10'?4:id==='DGS2'?4.25:3.5});
      const generation=mixed&&id==='DGS3MO'?'2020-01-01T00:00:00Z':generated;
      if(id==='DGS3MO')mixed=false;
      await route.fulfill({json:{series_id:id,generated:generation,points}});
    }else{
      const response=await route.fetch(),data=await response.json();
      data.generated=generated;await route.fulfill({response,json:data});
    }
  });
  return rows.length;
}

test('Treasury curve regimes display exact counts, current slope, sample dates and source with mobile-safe table',async({page},testInfo)=>{
  const n=await mockRegimes(page);
  await openView(page,'rates','Interest rates');
  const panel=page.getByRole('region',{name:'Historical Treasury curve regimes'});
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(n+' matched monthly observations');
  await expect(panel).toContainText('Latest matched observation');
  await expect(panel.getByRole('row').filter({hasText:'10-year minus 2-year'})).toContainText('-25 bps');
  await expect(panel.getByRole('row').filter({hasText:'10-year minus 2-year'})).toContainText(n+' (100.0%)');
  await expect(panel.getByRole('row').filter({hasText:'10-year minus 3-month'})).toContainText('+50 bps');
  await expect(panel.getByRole('row').filter({hasText:'10-year minus 3-month'})).toContainText('0 (0.0%)');
  await expect(panel.getByText('not time spent inverted',{exact:false})).toBeVisible();
  await expect(panel.getByRole('link',{name:'3-month (DGS3MO)'})).toHaveAttribute('href','https://fred.stlouisfed.org/series/DGS3MO');
  await panel.getByText('Curve history method',{exact:true}).click();
  await expect(panel).toContainText('no observations are carried forward');
  await page.screenshot({path:testInfo.outputPath('treasury-curve-regimes.png'),fullPage:true});
});

test('A missing common month warns before explaining sources and removes all historical counts',async({page})=>{
  const n=await mockRegimes(page,{missing:true});
  await openView(page,'rates','Interest rates');
  const panel=page.getByRole('region',{name:'Historical Treasury curve regimes'});
  await expect(panel.locator('.notice')).toContainText((n-1)+' of '+n+' expected matched months');
  await expect(panel.getByRole('table')).toHaveCount(0);
});


test('A mixed curve release retries the whole view before drawing any historical context',async({page})=>{
  const n=await mockRegimes(page,{mixedOnce:true});
  const paths=[];page.on('request',req=>paths.push(new URL(req.url()).pathname));
  await page.goto('/?view=rates');
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  await expect(page.getByRole('region',{name:'Historical Treasury curve regimes'})).toHaveCount(0);
  await expect(page.locator('#content .chart')).toHaveCount(0);
  const panel=page.getByRole('region',{name:'Historical Treasury curve regimes'});
  await expect(panel).toContainText(n+' matched monthly observations');
  expect(paths.filter(path=>path==='/data/catalog.json')).toHaveLength(2);
  expect(paths.filter(path=>path==='/data/series/DGS3MO.json')).toHaveLength(2);
  await expect(page.getByRole('button',{name:'Try again',exact:true})).toHaveCount(0);
});
