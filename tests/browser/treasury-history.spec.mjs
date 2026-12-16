import {test,expect,openView} from './fixtures.mjs';

async function historyFixture(page,missing=false){
  const now=new Date(),generated=now.toISOString(),ids=['DGS10','DFII10'];
  function weekdayOnOrBefore(d){
    const x=new Date(d);while([0,6].includes(x.getUTCDay()))x.setUTCDate(x.getUTCDate()-1);
    return x.toISOString().slice(0,10);
  }
  const latest=weekdayOnOrBefore(now),month=latest.slice(0,7);
  const rows=[];
  for(let d=new Date('2003-01-01');d.toISOString().slice(0,7)<month;d.setUTCMonth(d.getUTCMonth()+1)){
    rows.push(weekdayOnOrBefore(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0))));
  }
  const expected=rows.length;
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    delete data.release_id;delete data.treasury_curve_schema;
    data.generated=generated;data.expires=new Date(now.getTime()+3600000).toISOString();
    for(const i of data.indicators.filter(i=>ids.includes(i.series_id))){
      i.live_ok=true;i.observation={...i.observation,observed_at:latest,status:'fresh',value:i.series_id==='DGS10'?4:1};
    }
    await route.fulfill({response,json:data});
  });
  await page.route('**/data/series/*.json',async route=>{
    const id=new URL(route.request().url()).pathname.split('/').at(-1).replace('.json','');
    if(ids.includes(id)){
      const historical=missing&&id==='DFII10'?rows.slice(1):rows;
      const points=historical.map(date=>({date,[id]:id==='DGS10'?3:1}));
      points.push({date:latest,[id]:id==='DGS10'?4:1});
      await route.fulfill({json:{series_id:id,generated,points}});
    }else{
      const response=await route.fetch(),data=await response.json();
      data.generated=generated;await route.fulfill({response,json:data});
    }
  });
  return expected;
}

test('Treasury history shows paired sample dates, medians, percentile ranks and sources',async ({page},testInfo)=>{
  const expected=await historyFixture(page);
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
  const expected=await historyFixture(page,true);
  await openView(page,'rates','Interest rates');
  const panel=page.getByRole('region',{name:'Historical Treasury yield context'});
  await expect(panel.locator('.notice')).toContainText((expected-1)+' of '+expected+' expected paired months');
  await expect(panel.getByRole('table')).toHaveCount(0);
});
