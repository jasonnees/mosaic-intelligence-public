import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';

async function curveFixture(page,failed=false){
  const now=new Date(),year=now.getUTCFullYear(),generated=now.toISOString();
  // Use weekday rows and an actual observation at or before the 30-day target.
  // These are synthetic weekdays, not assertions about the official holiday calendar.
  function weekdayOnOrBefore(d){
    const x=new Date(d);while([0,6].includes(x.getUTCDay()))x.setUTCDate(x.getUTCDate()-1);
    return x.toISOString().slice(0,10);
  }
  const latest=weekdayOnOrBefore(now);
  const prior=weekdayOnOrBefore(new Date(Date.parse(latest+'T00:00:00Z')-30*86400000));
  const sources=[];
  for(const [kind,count] of [['nominal',14],['real',5]]){
    for(const y of [year-1,year]){
      const rows=[];
      if(Number(prior.slice(0,4))===y)rows.push({date:prior,values:Array(count).fill(3)});
      if(Number(latest.slice(0,4))===y)rows.push({date:latest,values:Array(count).fill(4)});
      if(y===year-1&&rows.length===0)rows.push({date:weekdayOnOrBefore(new Date((year-1)+'-12-31T00:00:00Z')),values:Array(count).fill(3)});
      sources.push({kind,year:y,rows:failed&&kind==='nominal'&&y===year?[]:rows,error:failed&&kind==='nominal'&&y===year?'Source unavailable':null});
    }
  }
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    delete data.release_id;data.generated=generated;data.expires=new Date(now.getTime()+3600000).toISOString();syntheticContextMarkers(data,{treasury_curve_schema:1});
    await route.fulfill({response,json:data});
  });
  await page.route('**/data/series/*.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.generated=generated;await route.fulfill({response,json:data});
  });
  await page.route('**/data/treasury-curve.json',route=>route.fulfill({json:{schema:1,generated,sources}}));
  // Data Health also loads Macro Watch; the isolated preview has no live export.
  // Supply a synthetic fixture from the same release without suppressing HTTP diagnostics.
  await page.route('**/data/macro-watch.json',route=>route.fulfill({json:{
    schema:1,generated,
    sources:[{id:'test:macro-health',name:'Synthetic Macro Watch source',status:'current',latest_observation:latest,freshness_budget_days:5}],
    domain_health:{trade:{status:'current',current_sources:1,source_count:1,quorum_met:true,meaning:'Synthetic test source is current.'}},
    watches:{currencies:[],shipping:[],climate:[],sovereign_debt:[],capital_flows:[],trade:[]},series:{}
  }}));
}

test('Treasury curve shows separate dated nominal and TIPS observations',async ({page},testInfo)=>{
  await curveFixture(page);
  await openView(page,'rates','Interest rates');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Where are Treasury yields along the maturity curve?',exact:true})});
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading',{name:'Nominal Treasury par yields'})).toBeVisible();
  await expect(panel.getByRole('heading',{name:'TIPS real par yields'})).toBeVisible();
  await expect(panel.locator('.metric').filter({hasText:'10-year yield'})).toHaveCount(2);
  await expect(panel.getByRole('img',{name:'Nominal Treasury par yields'})).toBeVisible();
  await expect(panel.getByRole('img',{name:'TIPS real par yields'})).toBeVisible();
  await expect.poll(()=>panel.getByRole('img',{name:'Nominal Treasury par yields'}).evaluate(el=>el.data?.[0]?.x.length)).toBe(14);
  await expect.poll(()=>panel.getByRole('img',{name:'TIPS real par yields'}).evaluate(el=>el.data?.[0]?.x.length)).toBe(5);
  await page.screenshot({path:testInfo.outputPath('treasury-curve.png'),fullPage:true});
});

test('Missing current nominal curve warns and withholds current spread without suppressing real context',async ({page})=>{
  await curveFixture(page,true);
  await openView(page,'rates','Interest rates');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Where are Treasury yields along the maturity curve?',exact:true})});
  await expect(panel.locator('.notice').filter({hasText:'Nominal Treasury curve: current observations unavailable'})).toBeVisible();
  await expect(panel.locator('.metric').filter({hasText:'10-year minus 2-year'})).toHaveCount(0);
  await expect(panel.locator('.metric').filter({hasText:'10-year yield'})).toHaveCount(1);
});

test('Data Health exposes missing nominal Treasury data without hiding real curve',async ({page})=>{
  await curveFixture(page,true);
  await openView(page,'health','Data health');
  await expect(page.getByText('No additional source warnings outside the shipping pause.',{exact:true})).toBeVisible();
  await expect(page.locator('[data-portwatch-hold]')).toContainText('Shipping data paused.');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Treasury yield curves',exact:true})});
  await expect(panel.locator('.notice').filter({hasText:'Nominal Treasury curve: current observations unavailable'})).toBeVisible();
  await expect(panel.getByRole('row').filter({hasText:'TIPS real Treasury'})).toContainText('current');
});
