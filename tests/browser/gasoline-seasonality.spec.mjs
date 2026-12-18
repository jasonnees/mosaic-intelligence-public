import {createHash} from 'node:crypto';
import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';

async function mockGasoline(page,missing=false){
  const now=new Date(),generated=now.toISOString();
  const id=createHash('sha256').update(generated).digest('hex'),paths=[];
  const monday=now.getTime()-((now.getUTCDay()+6)%7+7)*86400000;
  const day=w=>new Date(monday-w*7*86400000).toISOString().slice(0,10);
  const points=[261,209,157,156,104,52,0].map((w,i)=>({
    date:day(w),GASREGW:missing&&w===157?null:[2,2.5,3,9,3.5,4,2.75][i]
  }));
  page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=syntheticContextMarkers(await response.json());
    Object.assign(catalog,{generated,release_id:id,expires:new Date(now.getTime()+3600000).toISOString()});
    const item=catalog.indicators.find(row=>row.series_id==='GASREGW');
    item.live_ok=true;
    item.observation={...item.observation,status:'fresh',observed_at:day(0),value:2.75};
    await route.fulfill({response,json:catalog});
  });
  await page.route('**/data/releases/'+id+'/series/*.json',async route=>{
    const url=new URL(route.request().url()),file=url.pathname.split('/').at(-1);
    if(file==='GASREGW.json')return route.fulfill({json:{generated,series_id:'GASREGW',points}});
    const response=await route.fetch({url:new URL('/data/series/'+file,url).href}),series=await response.json();
    await route.fulfill({response,json:{...series,generated}});
  });
  return {id,paths,day};
}

test('weekly retail gasoline comparison shows survey dates, nominal range and price difference',async({page})=>{
  const {id,paths,day}=await mockGasoline(page);
  await openView(page,'inflation','Inflation risk');
  const panel=page.getByRole('region',{name:'Regular gasoline seasonality'});
  await expect(panel.locator('.metric-value')).toHaveText(['$2.750','$3.000','25.00¢ below','$2.000–$4.000']);
  const label=weeks=>new Date(day(weeks)).toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
  await expect(panel).toContainText(label(0));
  await expect(panel.getByRole('link',{name:'FRED, GASREGW'})).toHaveAttribute('href','https://fred.stlouisfed.org/series/GASREGW');
  await panel.getByText('See the five survey dates and method').click();
  await expect(panel.locator('tbody td:first-child')).toHaveText([52,104,157,209,261].map(label));
  await expect(panel.locator('tbody td:last-child')).toHaveText(['$4.000','$3.500','$3.000','$2.500','$2.000']);
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect(page).toHaveURL(/years=1/);
  await expect(panel.locator('.metric-value')).toHaveText(['$2.750','$3.000','25.00¢ below','$2.000–$4.000']);
  expect(paths.filter(p=>p.endsWith('/GASREGW.json'))).toEqual(['/data/releases/'+id+'/series/GASREGW.json']);
});

test('gasoline comparison identifies a missing Monday and never substitutes the next survey',async({page})=>{
  const {day}=await mockGasoline(page,true);
  await openView(page,'inflation','Inflation risk');
  const panel=page.getByRole('region',{name:'Regular gasoline seasonality'});
  await expect(panel.locator('.notice')).toContainText('Missing reference weeks ('+day(157)+')');
  await expect(panel.locator('.metric')).toHaveCount(0);
  await expect(panel.locator('table')).toHaveCount(0);
});
