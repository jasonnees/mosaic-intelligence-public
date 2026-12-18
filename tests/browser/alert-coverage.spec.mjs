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
    await expect(alerts.locator('details').first().locator('a[href^="https://fred.stlouisfed.org/series/"]')).toHaveCount(holdCount);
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
