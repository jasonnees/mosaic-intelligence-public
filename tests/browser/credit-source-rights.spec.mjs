import {test,expect} from './fixtures.mjs';
import {readFile} from 'node:fs/promises';

test('credit publication holds are visible first; cached data is not requested or exported',async({page},testInfo)=>{
  const ids=['BAMLC0A0CM','BAMLH0A0HYM2'],paths=[];
  page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    // Synthetic obsolete catalog; do not fetch ICE source data in the test.
    for(const row of data.indicators.filter(i=>ids.includes(i.series_id))){
      row.live_ok=true;row.observation={value:987654321,observed_at:'2026-11-28',status:'fresh',watch:'Not triggered'};
      row.direction={change:987654321,label:'Rising'};row.retrieved=data.generated;
    }
    await route.fulfill({response,json:data});
  });
  await page.goto('/?view=credit&series=BAMLC0A0CM');
  await expect(page.getByRole('heading',{name:'What is changing in credit stress?'})).toBeVisible();
  const alerts=page.locator('.data-alerts'),detail=page.locator('#indicator-detail');
  await expect(alerts).toContainText('Publication withheld');
  const first=await page.evaluate(()=>Boolean(document.querySelector('.data-alerts').compareDocumentPosition(document.querySelector('#content .metrics'))&Node.DOCUMENT_POSITION_FOLLOWING));
  expect(first).toBeTruthy();
  for(const sid of ids){
    if(sid!==ids[0])await page.locator(`button[data-series="${sid}"]`).click();
    await expect(detail.locator('.notice')).toContainText('No permission has been verified');
    await expect(detail.getByRole('link',{name:'View source and redistribution terms'})).toHaveAttribute('href','https://fred.stlouisfed.org/series/'+sid);
    await expect(detail.getByRole('button',{name:'Download history'})).toHaveCount(0);
    await expect(detail.locator('.chart')).toHaveCount(0);
    await expect(page.locator(`tr[data-series="${sid}"]`)).toContainText('Publication withheld');
    await expect(page.locator('#content')).not.toContainText('987,654,321');
  }
  expect(paths.some(path=>ids.some(id=>path.endsWith('/'+id+'.json')))).toBe(false);
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export readings',exact:true}).click();
  const download=await pending;
  const exported=await readFile(await download.path(),'utf8');
  expect(exported).not.toContain('987654321');
  for(const id of ids)expect(exported.split(/\r?\n/).find(line=>line.includes(','+id+','))).toContain('rights-withheld');
  const size=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(size[0]).toBeLessThanOrEqual(size[1]+2);
  await detail.screenshot({path:testInfo.outputPath('credit-publication-hold.png')});
});
