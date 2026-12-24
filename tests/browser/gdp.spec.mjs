import {test,expect,openView} from './fixtures.mjs';

const quarter={date:'2026-01-01',1:2.5,2:.49,8:1.07,14:.18,15:-.04,22:.80,11:9};
const q3={date:'2026-07-01',1:4.3,2:2.64,8:1.98,14:1.82,15:-3.14,22:.95};
const incomplete={...q3,8:null};
for(const [label,points,expected,rate] of [
  ['growth',[q3],'Consumer spending added 2.64 percentage points','grew at an annual rate of 4.3%'],
  ['a different leader and a partial latest quarter',[quarter,incomplete],'Fixed investment added 1.07 percentage points','grew at an annual rate of 2.5%'],
  ['contraction',[{...quarter,1:-1.5,15:-4.04}],'Net exports subtracted 4.04 percentage points','fell at an annual rate of 1.5%'],
  ['a tie',[{...quarter,1:3.1,2:1.07}],'Consumer spending and Fixed investment added 1.07 percentage points each','grew'],
  ['no movement',[{...quarter,1:0,2:0,8:0,14:0,15:0,22:0}],'','was unchanged'],
  ['missing data',[incomplete],'','']
]){
  test('GDP headline and chart agree for '+label,async({page})=>{
    await page.route(url=>url.pathname.endsWith('/macro.json'),async route=>{
      const response=await route.fetch(),data=await response.json();
      data.gdp.points=points;
      await route.fulfill({response,json:data});
    });
    await openView(page,'gdp','GDP & components');
    const answer=page.locator('#content .answer-panel');
    const title=page.locator('#content .panel h2').first();
    if(rate)await expect(answer).toContainText(rate);
    else await expect(answer).toHaveCount(0);
    if(expected){
      await expect(answer).toContainText(expected);
      await expect(title).toContainText(expected);
    }else await expect(title).toHaveText('Contributions to real GDP growth');
    if(points.length===2){
      await expect(page.locator('#content')).toContainText('latest quarter is incomplete');
      await expect(title).toContainText('2026 Q1');
    }
    await expect(page.locator('#content')).not.toContainText('— percentage');
  });
}
