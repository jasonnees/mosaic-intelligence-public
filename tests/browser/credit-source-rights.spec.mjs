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
  await expect(alerts).toContainText('available at the source only');
  const first=await page.evaluate(()=>Boolean(document.querySelector('.data-alerts').compareDocumentPosition(document.querySelector('#content .metrics'))&Node.DOCUMENT_POSITION_FOLLOWING));
  expect(first).toBeTruthy();
  for(const sid of ids){
    if(sid!==ids[0])await page.locator(`button[data-series="${sid}"]`).click();
    await expect(detail.locator('.notice')).toContainText('No permission has been verified');
    await expect(detail.getByRole('link',{name:'View source and redistribution terms'})).toHaveAttribute('href','https://fred.stlouisfed.org/series/'+sid);
    await expect(detail.getByRole('button',{name:'Download history'})).toHaveCount(0);
    await expect(detail.locator('.chart')).toHaveCount(0);
    await expect(page.locator(`tr[data-series="${sid}"] a`)).toHaveAttribute('href','https://fred.stlouisfed.org/series/'+sid);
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

test('held equity and housing series remain visible without values, requests, or downloadable histories',async({page})=>{
  const equityIds=['SP500','DJIA','NASDAQCOM','VIXCLS'],housingIds=['CSUSHPINSA'],ids=[...equityIds,...housingIds],paths=[];
  page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    // Old cached catalog with synthetic sentinel values and active watch.
    for(const row of data.indicators.filter(i=>ids.includes(i.series_id))){
      row.live_ok=true;row.observation={value:987654321,observed_at:'2026-11-28',status:'fresh',watch:'Watch'};
      row.direction={change:987654321,label:'Rising'};row.retrieved=data.generated;
      if(row.series_id==='VIXCLS'){
        row.unit='Synthetic wrong unit';row.raw_unit='Synthetic wrong unit';
        row.estimate={value:987654321};row.rule=['gt',987654321,'Synthetic rule'];
      }
    }
    await route.fulfill({response,json:data});
  });
  await page.goto('/?view=overview');
  await expect(page.locator('.overview-metrics')).not.toContainText('S&P 500 index level');
  await expect(page.locator('.overview-metrics')).toContainText('Housing starts');
  await expect(page.locator('tr[data-series="SP500"]')).toHaveCount(0);
  const equityCard=page.locator('.domain-card').filter({has:page.locator('a[href="?view=equity"]')});
  await expect(equityCard.locator('.badge')).toHaveText(/^(Annual context|Source links)$/);
  await expect(equityCard).toContainText('Daily watches are unavailable');
  await expect(equityCard).not.toContainText('Within threshold');
  await expect(equityCard.locator('.chart')).toHaveCount(0);
  await expect(equityCard).not.toContainText('987,654,321');
  for(const [view,viewIds] of [['equity',equityIds],['housing',housingIds]]){
    await page.goto('/?view='+view+'&series='+viewIds[0]);
    const detail=page.locator('#indicator-detail');
    if(view==='equity'){
      await expect(page.locator('.answer-panel')).toContainText('Current watch status is unknown');
      await expect(page.locator('.answer-panel')).not.toContainText('Latest relevant reading');
    }
    for(const sid of viewIds){
      if(sid!==viewIds[0])await page.locator(`button[data-series="${sid}"]`).click();
      await expect(detail.locator('.notice')).toContainText(sid==='VIXCLS'?'FRED cites copyrighted Cboe data reprinted with permission':'No permission has been verified');
      await expect(detail.getByRole('link',{name:'View source and redistribution terms'})).toHaveAttribute('href','https://fred.stlouisfed.org/series/'+sid);
      if(sid==='VIXCLS'){
        await expect(detail.locator('.notice')).toContainText('The VIX watch is not evaluated');
        await expect(detail.getByRole('link',{name:'Cboe content and licensing policy'})).toHaveAttribute('href','https://www.cboe.com/use-of-content');
      }
      await expect(detail.getByRole('button',{name:'Download history'})).toHaveCount(0);
      await expect(detail.locator('.chart')).toHaveCount(0);
      const row=page.locator(`tr[data-series="${sid}"]`);
      await expect(row).toContainText('Source only');
      await expect(row).toContainText('Watch unavailable');
      await expect(row.locator('.number')).toContainText('—');
      if(sid==='VIXCLS'){
        await expect(detail.locator('.notice')).toContainText('The VIX watch is not evaluated');
        await expect(detail.getByRole('link',{name:'Cboe content and licensing policy'})).toHaveAttribute('href','https://www.cboe.com/use-of-content');
        await expect(row.locator('.number')).toContainText('index');
        await expect(row).not.toContainText('Synthetic wrong unit');
      }
    }
    await expect(page.locator('#content')).not.toContainText('987,654,321');
    const pending=page.waitForEvent('download');
    await page.getByRole('button',{name:'Export readings',exact:true}).click();
    const exported=await readFile(await (await pending).path(),'utf8');
    expect(exported).not.toContain('987654321');
    for(const id of viewIds){
      const row=exported.split(/\r?\n/).find(line=>line.includes(','+id+','));
      expect(row).toContain('rights-withheld');
      if(id==='VIXCLS')expect(row.split(',').slice(1,9)).toEqual([id,'','index','','rights-withheld','Unavailable','Not evaluated','Publication withheld']);
    }
  }
  expect(paths.some(path=>ids.some(id=>path.endsWith('/'+id+'.json')))).toBe(false);
  // Generic chart and download behavior still work for an independent public-agency series.
  await page.goto('/?view=rates&series=DGS10');
  await expect(page.locator('#indicator-detail .chart svg.main-svg').first()).toBeAttached();
  await expect(page.locator('#indicator-detail').getByRole('button',{name:'Download history'})).toBeVisible();
});

test('licensed energy spot-price holds retain units and provenance without leaking cached values, derived signals, or exports',async({page})=>{
  const ids=['DCOILWTICO','DCOILBRENTEU','DHHNGSP'],paths=[];
  const units={DCOILWTICO:'dollars per barrel',DCOILBRENTEU:'dollars per barrel',DHHNGSP:'dollars per million BTU'};
  const evidence={
    DCOILWTICO:'https://www.eia.gov/analysis/handbook/pdf/STEO_Crude_Oil_Price.pdf',
    DCOILBRENTEU:'https://www.eia.gov/analysis/handbook/pdf/STEO_Crude_Oil_Price.pdf',
    DHHNGSP:'https://www.eia.gov/dnav/ng/TblDefs/ng_pri_fut_tbldef2.asp'
  };
  const sentinel=987654321;
  let inflationCount=0,generated,gasPoints;
  page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    generated=data.generated;
    inflationCount=data.indicators.filter(i=>i.domain==='inflation').length;
    // Synthetic obsolete catalog: exercise the browser's independent guard,
    // not a real spot-price retrieval. Deliberately contaminate metadata as
    // well as derived observations, estimates, direction and watch fields.
    for(const row of data.indicators.filter(i=>ids.includes(i.series_id))){
      row.live_ok=true;row.observation={value:sentinel,observed_at:'2026-11-28',status:'fresh',watch:'Watch'};
      row.direction={change:sentinel,label:'Rising'};row.retrieved=generated;
      row.estimate={value:sentinel};row.rule=['gt',sentinel,'Synthetic rule'];
      row.unit='Synthetic wrong unit';row.raw_unit='Synthetic wrong unit';
      row.reliability='official';
    }
    // Separately sourced retail gasoline must remain available. Use test-only
    // values and the catalog's actual generation; no publisher request.
    const last=new Date(generated),first=new Date(last);
    first.setUTCDate(first.getUTCDate()-7);
    gasPoints=[{date:first.toISOString().slice(0,10),GASREGW:3},{date:last.toISOString().slice(0,10),GASREGW:4}];
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/\/data\/(?:releases\/[a-f0-9]{64}\/)?series\/GASREGW\.json$/.test(url.pathname),
    route=>route.fulfill({json:{series_id:'GASREGW',generated,points:gasPoints}}));

  await page.goto('/?view=overview');
  const inflation=page.locator('.domain-card').filter({has:page.locator('a[href="?view=inflation"]')});
  await expect(inflation.locator('.badge')).toHaveText(/^(Needs an update|Watch active|Selected reading)$/);
  await expect(inflation).toContainText((inflationCount-3)+' of '+inflationCount+' series tracked here · 3 at source only');
  await expect(page.locator('#content')).not.toContainText('987,654,321');

  await page.goto('/?view=inflation&series='+ids[0]);
  const alerts=page.locator('.data-alerts'),detail=page.locator('#indicator-detail');
  await expect(alerts).toContainText('available at the source only');
  expect(await page.evaluate(()=>{
    const warnings=document.querySelector('.data-alerts'),metrics=document.querySelector('#content .metrics');
    return Boolean(warnings&&metrics&&(warnings.compareDocumentPosition(metrics)&Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBe(true);
  for(const sid of ids){
    if(sid!==ids[0])await page.locator(`button[data-series="${sid}"]`).click();
    await expect(detail.locator('.notice')).toContainText('upstream EIA source notes identify licensed private-provider spot prices');
    await expect(detail.locator('.notice')).toContainText('Downstream redistribution permission has not been verified');
    await expect(detail).toContainText('No new publisher retrieval is attempted while this hold is active');
    await expect(detail.getByRole('link',{name:'View source and redistribution terms'})).toHaveAttribute('href','https://fred.stlouisfed.org/series/'+sid);
    await expect(detail.getByRole('link',{name:'EIA upstream source documentation'})).toHaveAttribute('href',evidence[sid]);
    await expect(detail.getByRole('link',{name:'EIA reuse policy'})).toHaveAttribute('href','https://www.eia.gov/about/copyrights_reuse.php');
    await expect(detail.locator('.chart')).toHaveCount(0);
    await expect(detail.getByRole('button',{name:'Download history'})).toHaveCount(0);
    const row=page.locator(`tr[data-series="${sid}"]`);
    await expect(row).toContainText('Source only');
    await expect(row).toContainText('Watch unavailable');
    await expect(row).toContainText('Not evaluated');
    await expect(row.locator('.number')).toContainText('—');
    await expect(row.locator('.number')).toContainText(units[sid]);
    await expect(row).not.toContainText('Synthetic wrong unit');
  }
  await expect(page.locator('#content')).not.toContainText('987,654,321');
  expect(paths.some(path=>ids.some(id=>path.endsWith('/'+id+'.json')))).toBe(false);

  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export readings',exact:true}).click();
  const exported=await readFile(await (await pending).path(),'utf8');
  expect(exported).not.toContain(String(sentinel));
  expect(exported).not.toContain('Synthetic wrong unit');
  for(const sid of ids){
    const row=exported.split(/\r?\n/).find(line=>line.includes(','+sid+','));
    expect(row).toBeDefined();
    expect(row.split(',').slice(1,9)).toEqual([sid,'',units[sid],'','rights-withheld','Unavailable','Not evaluated','Publication withheld']);
  }

  await page.goto('/?view=inflation&series=GASREGW');
  await expect(detail.getByRole('heading')).toContainText('Regular gasoline retail price');
  await expect(detail.locator('.chart svg.main-svg').first()).toBeAttached();
  await expect(detail.getByRole('button',{name:'Download history'})).toBeVisible();
  expect(paths.some(path=>path.endsWith('/GASREGW.json'))).toBe(true);
  expect(paths.some(path=>ids.some(id=>path.endsWith('/'+id+'.json')))).toBe(false);
  const size=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(size[0]).toBeLessThanOrEqual(size[1]+2);
});

test('Freddie Mac mortgage-rate holds suppress stale cached readings across Housing, Household and exports without replacing them',async({page})=>{
  const ids=['MORTGAGE30US','MORTGAGE15US'],names=['Thirty-year fixed mortgage rate','Fifteen-year fixed mortgage rate'];
  const sentinel=987654321,paths=[];
  const terms='https://www.freddiemac.com/terms/linking';
  let generated,housingCount=0;
  page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    generated=data.generated;housingCount=data.indicators.filter(i=>i.domain==='housing').length;
    for(const row of data.indicators.filter(i=>ids.includes(i.series_id))){
      // Simulate obsolete cached publisher metadata and derived signals, never actual PMMS observations.
      row.live_ok=true;row.observation={value:sentinel,observed_at:'2026-11-28',status:'fresh',watch:'Watch'};
      row.direction={change:sentinel,label:'Rising'};row.retrieved=generated;
      row.estimate={value:sentinel};row.rule=['gt',sentinel,'Synthetic rule'];row.unit='Synthetic wrong unit';row.raw_unit='Synthetic wrong unit';
    }
    await route.fulfill({response,json:data});
  });
  // The local checked-in preview has no live household context companion.
  // Match the actual catalog generation with an explicitly empty test fixture;
  // retain production's real household requests and all network diagnostics.
  if(process.env.LOCAL_PREVIEW==='true')await page.route('**/data/household-stress.json',route=>route.fulfill({json:{
    schema:1,generated,method:'Synthetic browser fixture, not live source data.',metrics:[]
  }}));
  await page.goto('/?view=overview');
  const housing=page.locator('.domain-card').filter({has:page.locator('a[href="?view=housing"]')});
  await expect(housing.locator('.badge')).toHaveText(/^(Needs an update|Watch active|Selected reading)$/);
  await expect(housing).toContainText((housingCount-3)+' of '+housingCount+' series tracked here · 3 at source only');
  await expect(housing.locator('.domain-driver')).toHaveText('Housing starts');
  await expect(housing).not.toContainText('Within threshold');
  await expect(page.locator('#content')).not.toContainText('987,654,321');

  await page.goto('/?view=housing&series='+ids[0]);
  const detail=page.locator('#indicator-detail');
  await expect(page.locator('.data-alerts')).toContainText('available at the source only');
  expect(await page.evaluate(()=>{
    const warnings=document.querySelector('.data-alerts'),metrics=document.querySelector('#content .metrics');
    return Boolean(warnings&&metrics&&(warnings.compareDocumentPosition(metrics)&Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBe(true);
  for(const sid of ids){
    if(sid!==ids[0])await page.locator(`button[data-series="${sid}"]`).click();
    await expect(detail.locator('.notice')).toContainText('Freddie Mac offers limited website publication terms');
    await expect(detail.locator('.notice')).toContainText('full-history redistribution and CSV downloads, and compliance with those syndication terms, have not been verified');
    await expect(detail).toContainText('No new publisher retrieval is attempted while this hold is active');
    await expect(detail.getByRole('link',{name:'View source and redistribution terms'})).toHaveAttribute('href','https://fred.stlouisfed.org/series/'+sid);
    await expect(detail.getByRole('link',{name:'Freddie Mac content use and syndication terms'})).toHaveAttribute('href',terms);
    await expect(detail.getByRole('button',{name:'Download history'})).toHaveCount(0);
    await expect(detail.locator('.chart')).toHaveCount(0);
    const row=page.locator(`tr[data-series="${sid}"]`);
    await expect(row).toContainText('Source only');
    await expect(row).toContainText('Watch unavailable');
    await expect(row).toContainText('Not evaluated');
    await expect(row.locator('.number')).toContainText('—');
    await expect(row.locator('.number')).toContainText('%');
    await expect(row).not.toContainText('Synthetic wrong unit');
  }
  await expect(page.locator('#content')).not.toContainText('987,654,321');
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export readings',exact:true}).click();
  const csv=await readFile(await (await pending).path(),'utf8');
  expect(csv).not.toContain(String(sentinel));expect(csv).not.toContain('Synthetic wrong unit');
  for(const sid of ids){
    const row=csv.split(/\r?\n/).find(line=>line.includes(','+sid+','));
    expect(row.split(',').slice(1,9)).toEqual([sid,'','%','','rights-withheld','Unavailable','Not evaluated','Publication withheld']);
  }

  // Household context preserves both related series' missingness and clear rights notice.
  await page.goto('/?view=household');
  const baseline=page.locator('#content section.panel').filter({has:page.getByRole('heading',{name:'Household borrowing and housing conditions',exact:true})});
  await baseline.getByText('Mortgage rates are available at the source only').click();
  await expect(baseline.locator('.notice')).toContainText('Freddie Mac offers limited website publication terms');
  await expect(baseline.getByRole('link',{name:'Freddie Mac content use and syndication terms'})).toHaveAttribute('href',terms);
  await expect(baseline.locator('.reference-rate-notices')).toContainText('Secured Overnight Financing Rate (SOFR) is subject to the Terms of Use');
  expect(await baseline.evaluate(el=>Boolean(el.querySelector('.notice').compareDocumentPosition(el.querySelector('table'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  for(const name of names){
    const row=baseline.getByRole('row').filter({has:page.getByRole('cell',{name,exact:true})});
    await expect(row.getByRole('cell')).toHaveText([name,'—','%','—','Source only']);
  }
  await expect(page.locator('#content')).not.toContainText('987,654,321');

  // Unrelated official histories remain available and are not replacement mortgage rates.
  for(const [view,sid,name] of [['housing','HOUST','Housing starts'],['rates','SOFR','Secured overnight financing rate']]){
    await page.goto('/?view='+view+'&series='+sid);
    await expect(detail.getByRole('heading',{name,exact:true})).toBeVisible();
    await expect(detail.locator('.chart svg.main-svg').first()).toBeAttached();
    await expect(detail.getByRole('button',{name:'Download history'})).toBeVisible();
    if(sid==='SOFR')await expect(detail.locator('.reference-rate-notices')).toContainText('Secured Overnight Financing Rate (SOFR) is subject to the Terms of Use');
  }
  expect(paths.some(path=>ids.some(sid=>path.endsWith('/'+sid+'.json')))).toBe(false);
  const [width,viewport]=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(width).toBeLessThanOrEqual(viewport+2);
});
