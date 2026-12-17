import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';

test('CPI breadth preserves missing base periods, ignores approximations and follows the selected interval',async({page})=>{
  const current=new Date();
  const mk=offset=>new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()+offset,1)).toISOString();
  const base=mk(-14),previous=mk(-2),latest=mk(-1);
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    delete catalog.release_id;syntheticContextMarkers(catalog);catalog.generated=current.toISOString();
    catalog.expires=new Date(current.getTime()+36*3600000).toISOString();
    await route.fulfill({response,json:catalog});
  });
  await page.route('**/data/macro.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    const ids=Object.keys(data.cpi.groups);
    const series=['Headline CPI','Core CPI','Shelter','Energy',...Object.values(data.cpi.groups)];
    const indexes=(date,values)=>({date,...Object.fromEntries(ids.map((id,i)=>[id,values[i]]))});
    const rates=(date,v)=>({date,...Object.fromEntries(series.map(name=>[name,v]))});
    data.generated=current.toISOString();
    data.expires=new Date(current.getTime()+36*3600000).toISOString();
    data.cpi.retrieved=current.toISOString();
    data.cpi.errors=[];
    // The previous annual comparison has eight rising groups. Latest annual
    // base (-13) is absent, but latest monthly comparison is complete.
    data.cpi.indexes=[
      indexes(base,Array(8).fill(90)),
      indexes(previous,Array(8).fill(100)),
      indexes(latest,[101,102,100,103,99,100,104,105]),
    ];
    data.cpi.periods={
      '12':{rates:[rates(previous,1),rates(latest,null)],effects:[]},
      '1':{rates:[rates(previous,null),rates(latest,1)],effects:[]},
    };
    data.cpi.approximation={
      source:'https://www.bls.gov/cpi/factsheets/approximating-missing-data.htm',indexes:[{date:mk(-13)}],
      periods:{'12':{rates:[rates(previous,1),{...rates(latest,3),'Unofficial estimate':series.join('; ')}],effects:[]}},
    };
    await route.fulfill({response,json:data});
  });
  await openView(page,'cpi','CPI & components');
  const panel=page.locator('[data-cpi-breadth]');
  await expect(panel).toContainText('Inflation breadth is unavailable');
  await expect(panel).toContainText('0 of 8 major groups');
  await expect(panel.locator('svg.main-svg').first()).toBeAttached();
  const line=await panel.locator('.chart').evaluate(el=>el.data[0].y);
  expect(line).toContain(8);
  expect(line.at(-1)).toBeNull();
  const toggle=page.getByLabel('Include unofficial estimates for the October 2025 gap');
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(panel).toContainText('0 of 8 major groups');
  const downloadEvent=page.waitForEvent('download');
  await panel.getByRole('button',{name:'Download observed breadth history'}).click();
  const downloaded=await downloadEvent;
  const stream=await downloaded.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();
  expect(csv).toContain(latest.slice(0,10)+','+mk(-13).slice(0,10)+',0,,,,');
  await page.getByRole('button',{name:'1-month change',exact:true}).click();
  await expect(panel).toContainText('5 of 8 major CPI groups had higher prices');
  await expect(panel).toContainText('5 rising · 2 unchanged · 1 falling');
  const width=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(width[0]).toBeLessThanOrEqual(width[1]+2);
  await expect.poll(()=>panel.locator('.chart').evaluate(el=>el.data[0].y.at(-1))).toBe(5);
});
