import {test,expect,openView} from './fixtures.mjs';
import {publicationHeld} from '../../web/js/source-rights.js';

test('publication holds and failed feeds do not crowd out active watch links',async({page})=>{
  let holdCount;
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    // Keep actual hold enforcement and release addressing. Only mock the
    // catalog statuses to reproduce the alert mix even on expired previews.
    const today=new Date().toISOString().slice(0,10);
    catalog.expires=new Date(Date.now()+3600000).toISOString();
    holdCount=catalog.indicators.filter(i=>publicationHeld(i.series_id)).length;
    const available=catalog.indicators.filter(i=>!publicationHeld(i.series_id));
    let failures=0;
    for(const i of available){
      const watch=['PCEPI','UNRATE'].includes(i.series_id),gap=i.series_id==='CPIAUCSL';
      const failed=!watch&&!gap&&failures<13;
      if(failed)failures++;
      i.live_ok=!failed;
      i.timing={};
      i.observation={observed_at:today,status:failed?'unavailable':gap?'insufficient history':'fresh',
        value:failed||gap?null:3,watch:watch?'Watch':'Unavailable',known_limitation:gap,
        detail:failed?'Synthetic retrieval failure':gap?'Synthetic comparison gap':''};
    }
    await route.fulfill({response,json:catalog});
  });
  for(const [view,title] of [['overview','Overview'],['catalog','Data catalog']]){
    await openView(page,view,title);
    const alerts=page.getByRole('region',{name:'Data alerts'});
    const summary=alerts.locator('summary').filter({hasText:'available at the source only'});
    expect(holdCount).toBeGreaterThan(0);
    await expect(summary).toBeVisible();
    await expect(summary).toContainText(holdCount+' indicators available at the source only');
    await expect(alerts).toContainText('13 data issues · 2 active watches · 1 known gap');
    const watches=alerts.getByRole('listitem').filter({hasText:'Active watch'});
    await expect(watches).toHaveCount(2);
    for(const path of ['inflation&series=PCEPI','growth&series=UNRATE'])
      await expect(watches.locator('a[href="?view='+path+'"]')).toBeVisible();
    await expect(alerts.getByText('Synthetic comparison gap',{exact:true})).toBeVisible();
    await expect(alerts.getByText('Synthetic retrieval failure',{exact:true})).toHaveCount(13);
    await alerts.getByText('Show 1 more data issue',{exact:true}).click();
    await expect(alerts.getByText('Synthetic retrieval failure',{exact:true}).last()).toBeVisible();
    await summary.click();
    await expect(alerts.locator('details.source-access').locator('a[href^="https://fred.stlouisfed.org/series/"]')).toHaveCount(holdCount);
    await expect(alerts.locator('a[href="?view=equity&series=SP500"]')).toBeVisible();
  }
});


test('source-only links are separate from retrieval failures and tracked credit series',async({page})=>{
  await openView(page,'credit','Credit stress');
  const held=page.locator('tr[data-series="BAMLC0A0CM"]');
  await expect(held).toHaveCount(0);
  await expect(page.locator('.source-access')).not.toHaveAttribute('open','');
  await page.locator('button[data-filter="Source links"]').click();
  await expect(held.locator('a')).toHaveAttribute('href','https://fred.stlouisfed.org/series/BAMLC0A0CM');
  await expect(page.locator('#indicator-detail')).toHaveCount(0);
  await page.locator('button[data-filter="Needs attention"]').click();
  await expect(held).toHaveCount(0);
  await page.locator('button[data-filter="All"]').click();
  await expect(page.locator('tr[data-series="NFCI"]')).toBeVisible();
  await expect(held).toHaveCount(0);
});

test('overview leads with dated changes, keeps indicator selection and places watches after details',async({page},testInfo)=>{
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),snapshot=await response.json();
    snapshot.expires=new Date(Date.now()+3600000).toISOString();
    const today=new Date().toISOString().slice(0,10);
    const prior=new Date(Date.now()-90*86400000).toISOString().slice(0,10);
    for(const [id,value,change,explanation] of [
      ['PCEPI',3.75,0.25,'PCE inflation accelerated'],['UNRATE',4.1,-0.1,'The unemployment share decreased'],
      ['DGS10',4.32,0.02,'Ten-year Treasury yields increased'],['HOUST',1270,-40,'Housing starts decreased']
    ]){
      const i=snapshot.indicators.find(row=>row.series_id===id);
      i.live_ok=true;i.timing={};
      i.observation={status:'fresh',observed_at:today,value,watch:id==='PCEPI'?'Watch':'Not triggered'};
      i.direction={current_date:today,prior_date:prior,change,explanation,label:change>0?'Rising':'Falling'};
    }
    await route.fulfill({response,json:snapshot});
  });
  await openView(page,'overview','Overview');
  const brief=page.locator('#insight'),watchlist=page.locator('#watchlist');
  await expect(brief).toContainText('PCE inflation accelerated');
  await expect(brief).toContainText('Up 0.25 percentage points');
  await expect(page.locator('.overview-brief')).not.toContainText(/watch active|threshold crossed/i);
  await expect(watchlist).toContainText('Active watch · PCE price inflation');
  await expect(page.locator('#watchlist a[href="?view=inflation&series=PCEPI"]')).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('overview-insights.png'),animations:'disabled'});
  const choice=page.locator('[data-spotlight="HOUST"]');
  await choice.focus();await choice.press('Enter');
  await expect(choice).toHaveAttribute('aria-pressed','true');
  await expect(choice).toBeFocused();
  await expect(brief).toContainText('Down 40,000 units');
  await expect(brief.locator('.chart')).toHaveAccessibleName(/Housing starts/);
  await page.getByLabel('History',{exact:true}).selectOption('2');
  await expect(brief.locator('.chart svg.main-svg').first()).toBeAttached();
  await expect(choice).toHaveAttribute('aria-pressed','true');
  await expect(brief.getByRole('link')).toHaveAttribute('href','?view=housing&series=HOUST');
  await page.getByRole('button',{name:'Jump to watchlist'}).click();
  await expect(watchlist.locator('h2')).toBeFocused();
  await expect(watchlist.locator('h2')).toBeInViewport();
  await watchlist.locator('a[href="?view=inflation&series=PCEPI"]').click();
  await expect(page.locator('#indicator-detail h2')).toBeFocused();
  await expect(page.locator('.answer-panel')).not.toContainText(/watch threshold/i);
  await expect(page.locator('#indicator-detail .chart')).toHaveAccessibleName(/watch active/i);
});

test('expired observations do not supply current insight or watch entries',async({page})=>{
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    catalog.expires='2020-01-01T00:00:00Z';
    const i=catalog.indicators.find(row=>row.series_id==='PCEPI');
    i.observation={status:'fresh',value:5,observed_at:'2019-12-01',watch:'Watch'};
    i.direction={change:1,current_date:'2019-12-01',prior_date:'2019-09-01',explanation:'Obsolete trend'};
    await route.fulfill({response,json:catalog});
  });
  await openView(page,'overview','Overview');
  await expect(page.locator('#insight')).toContainText('Historical reading');
  await expect(page.locator('#insight')).not.toContainText('Obsolete trend');
  await expect(page.locator('#watchlist')).not.toContainText('Active watch ·');
});
