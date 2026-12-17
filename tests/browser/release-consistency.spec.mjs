import {test,expect} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';

test('CPI refuses a mixed release and automatically retries an exact-generation catalog',async ({page})=>{
  let mismatch=true;
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro\.json$/.test(url.pathname),async route=>{
    const response=await route.fetch(),data=await response.json();
    if(mismatch)data.generated='2020-01-01T00:00:00Z';
    await route.fulfill({response,json:data});
  });
  await page.goto('/?view=cpi');
  await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toBeVisible();
  await expect(page.locator('#content .chart')).toHaveCount(0);
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  mismatch=false;
  await expect(page).toHaveTitle('CPI & components · Mosaic Income');
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
});


test('production Macro Watch loads the real published snapshot without a mocked generation',async ({page,baseURL})=>{
  test.skip(new URL(baseURL).hostname==='127.0.0.1' || new URL(baseURL).hostname==='localhost' || new URL(baseURL).hostname==='[::1]','Checked-in preview has no live Macro Watch snapshot; production smoke verifies actual release.');
  await page.goto('/?view=macro');
  await expect(page.getByRole('heading',{name:'What global pressures stand out today?',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Current signals',exact:true})).toBeVisible();
  await expect(page.locator('[data-portwatch-hold]')).toContainText('Shipping data paused.');
  await expect(page.locator('.shipping-card')).toHaveCount(0);
  await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toHaveCount(0);
});

for(const failure of ['missing','wrong generation'])test(`addressed stale catalog (${failure}) cannot fall back to mutable data; retry resolves a new release`,async ({page})=>{
  const {createHash}=await import('node:crypto');
  const id=generated=>createHash('sha256').update(generated).digest('hex');
  const old='2020-01-01T00:00:00Z',oldId=id(old);
  let stale=true,currentId;
  const paths=[];
  page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/data/'))paths.push(path);});
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    syntheticContextMarkers(data);currentId=id(data.generated);
    if(stale)data.generated=old;
    data.release_id=id(data.generated);
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/^\/data\/releases\/[a-f0-9]{64}\/macro\.json$/.test(url.pathname),async route=>{
    if(failure==='missing'&&new URL(route.request().url()).pathname.includes(oldId)){
      // A disappeared release can receive a successful SPA fallback instead of JSON.
      return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Fixture fallback</title>'});
    }
    const response=await route.fetch({url:new URL('/data/macro.json',route.request().url()).href});
    await route.fulfill({response});
  });
  await page.goto('/?view=cpi');
  await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toBeVisible();
  expect(paths).toContain(`/data/releases/${oldId}/macro.json`);
  expect(paths).not.toContain('/data/macro.json');
  await expect(page.locator('#content .chart')).toHaveCount(0);
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  stale=false;
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  expect(paths).toContain(`/data/releases/${currentId}/macro.json`);
  expect(paths).not.toContain('/data/macro.json');
  await page.goto('/?view=portfolio');
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  expect(paths).toContain('/data/portfolio.json');
  expect(paths.some(path=>path.includes('/releases/')&&path.endsWith('/portfolio.json'))).toBe(false);
});

test('malformed or inconsistent release pointer refuses all child paths until corrected',async ({page})=>{
  let invalid=true;
  const {createHash}=await import('node:crypto');
  const paths=[];
  page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/data/'))paths.push(path);});
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    syntheticContextMarkers(data);data.release_id=invalid?'0'.repeat(64):createHash('sha256').update(data.generated).digest('hex');
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/^\/data\/releases\/[a-f0-9]{64}\/macro\.json$/.test(url.pathname),async route=>{
    const response=await route.fetch({url:new URL('/data/macro.json',route.request().url()).href});
    await route.fulfill({response});
  });
  await page.goto('/?view=cpi');
  await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toBeVisible();
  expect(paths).toEqual(['/data/catalog.json']);
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  invalid=false;
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  expect(paths.some(path=>/^\/data\/releases\/[a-f0-9]{64}\/macro\.json$/.test(path))).toBe(true);
  expect(paths).not.toContain('/data/macro.json');
});

test('invalid refresh blocks later dependent requests from a delayed old render',async ({page})=>{
  const {createHash}=await import('node:crypto');
  let invalid=false,delayed=false,releaseDelay;
  const delay=new Promise(resolve=>{releaseDelay=resolve;});
  const paths=[];
  page.on('request',request=>{const path=new URL(request.url()).pathname;if(path.startsWith('/data/'))paths.push(path);});
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),data=await response.json();
    syntheticContextMarkers(data);data.release_id=invalid?'0'.repeat(64):createHash('sha256').update(data.generated).digest('hex');
    data.mode='scheduled';data.expires=new Date(Date.now()+3600000).toISOString();
    // This synthetic fixture must select a known unheld domain history; the
    // entire equity domain is on publication hold. Prevent unrelated active
    // inflation watches from replacing the PCEPI driver in this fixture only.
    for(const item of data.indicators.filter(i=>i.domain==='inflation'))if(item.observation?.watch==='Watch')item.observation.watch='Not triggered';
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/^\/data\/releases\/[a-f0-9]{64}\/.*\.json$/.test(url.pathname),async route=>{
    const child=new URL(route.request().url()).pathname.replace(/^\/data\/releases\/[a-f0-9]{64}\//,'/data/');
    if(child==='/data/series/PCEPI.json'&&!delayed){delayed=true;await delay;}
    const response=await route.fetch({url:new URL(child,route.request().url()).href});
    await route.fulfill({response});
  });
  await page.goto('/?view=cpi');
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  const pending=page.waitForRequest(request=>/\/releases\/[a-f0-9]{64}\/series\/PCEPI\.json$/.test(new URL(request.url()).pathname));
  // Keep the preceding snapshot's refresh button while the next view is loading.
  await page.locator('#navigation a[href="?view=overview"]').evaluate(link=>link.click());
  const oldRequest=await pending;
  try{
    invalid=true;
    await page.getByRole('button',{name:'Check for update'}).click();
    await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toBeVisible();
    const response=page.waitForResponse(item=>item.url()===oldRequest.url());
    releaseDelay();await response;
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    expect(paths.filter(path=>!path.includes('/releases/')&&path!=='/data/catalog.json')).toEqual([]);
    await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toBeVisible();
    invalid=false;
    await expect(page.getByRole('heading',{name:'What stands out in the latest market data?'})).toBeVisible();
    expect(paths.filter(path=>!path.includes('/releases/')&&path!=='/data/catalog.json')).toEqual([]);
  }finally{releaseDelay();}
});

async function retryFixture(page,{shellCount=0,holdFirst=false,failRefresh=false}={}){
  const {createHash}=await import('node:crypto');
  const generations=Array.from({length:5},(_,i)=>new Date(Date.now()-(5-i)*3600000).toISOString());
  const ids=generations.map(value=>createHash('sha256').update(value).digest('hex'));
  const paths=[];let catalogs=0,children=0,release;
  const delay=new Promise(resolve=>{release=resolve;});
  page.on('request',request=>{const u=new URL(request.url());if(u.pathname.startsWith('/data/'))paths.push(u.pathname);});
  await page.route('**/data/catalog.json',async route=>{
    const i=catalogs++;
    if(failRefresh&&i===1)return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Catalog unavailable</title>'});
    const response=await route.fetch(),data=await response.json();
    syntheticContextMarkers(data);data.generated=generations[i];data.release_id=ids[i];
    data.mode='scheduled';data.expires=new Date(Date.now()+3600000).toISOString();
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/^\/data\/releases\/[a-f0-9]{64}\/macro\.json$/.test(url.pathname),async route=>{
    const n=++children;
    if(holdFirst&&n===1)await delay;
    if(n<=shellCount)return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Alias HTML fixture</title>'});
    const path=new URL(route.request().url()).pathname, i=ids.indexOf(path.split('/')[3]);
    const response=await route.fetch({url:new URL('/data/macro.json',route.request().url()).href}),data=await response.json();
    data.generated=generations[i];await route.fulfill({response,json:data});
  });
  return {paths,ids,release,catalogs:()=>catalogs,children:()=>children};
}

test('persistent alias HTML failure stops after one retry and recovers only on explicit manual retry',async ({page})=>{
  const f=await retryFixture(page,{shellCount:2});
  await page.goto('/?view=cpi');
  await expect(page.getByText('The addressed data file returned a webpage instead of JSON.',{exact:false})).toBeVisible();
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();
  await expect(page.locator('#content .chart')).toHaveCount(0);
  expect(f.catalogs()).toBe(2);expect(f.children()).toBe(2);
  await page.waitForTimeout(2700);
  expect(f.catalogs()).toBe(2);expect(f.children()).toBe(2);
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  expect(f.catalogs()).toBe(3);expect(f.children()).toBe(3);
  expect(f.paths).not.toContain('/data/macro.json');
  for(const id of f.ids.slice(0,3))expect(f.paths).toContain('/data/releases/'+id+'/macro.json');
});

test('navigation during automatic retry renders only the latest requested view',async ({page})=>{
  const f=await retryFixture(page,{shellCount:1});
  await page.goto('/?view=cpi');
  await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toBeVisible();
  await page.locator('#navigation a[href="?view=portfolio"]').evaluate(link=>link.click());
  await expect(page).toHaveTitle('Portfolio Stress Lab · Mosaic Income');
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  expect(f.catalogs()).toBe(2);expect(f.children()).toBe(1);
  expect(f.paths).toContain('/data/portfolio.json');
  expect(f.paths).not.toContain('/data/releases/'+f.ids[1]+'/macro.json');
});

test('obsolete delayed alias HTML must not start a refresh for a newer navigation',async ({page})=>{
  const f=await retryFixture(page,{holdFirst:true,shellCount:1});
  const pending=page.waitForRequest(req=>new URL(req.url()).pathname.includes('/data/releases/'+f.ids[0]+'/macro.json'));
  await page.goto('/?view=cpi');
  await pending;
  try{
    await page.locator('#navigation a[href="?view=portfolio"]').evaluate(link=>link.click());
    f.release();
    await expect(page).toHaveTitle('Portfolio Stress Lab · Mosaic Income');
    await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
    expect(f.catalogs()).toBe(1);expect(f.children()).toBe(1);
    await expect(page.getByText('Checking the latest release once in a moment.',{exact:false})).toHaveCount(0);
  }finally{f.release();}
});

test('manual catalog refresh failure withholds the previous exact snapshot and reports its date',async ({page})=>{
  const f=await retryFixture(page,{failRefresh:true});
  await page.goto('/?view=cpi');
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  await page.getByRole('button',{name:'Check for update'}).click();
  await expect(page.getByText('Update verification failed. The last verified catalog was retrieved',{exact:false})).toBeVisible();
  await expect(page.getByText('The latest release is unverified.',{exact:false})).toBeVisible();
  await expect(page.getByText('Previous readings are withheld',{exact:false})).toBeVisible();
  await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();
  await expect(page.locator('#content .chart')).toHaveCount(0);
  expect(f.catalogs()).toBe(2);expect(f.children()).toBe(1);
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  expect(f.catalogs()).toBe(3);expect(f.children()).toBe(2);
  expect(f.paths.filter(path=>path.endsWith('/macro.json'))).toEqual([0,2].map(i=>'/data/releases/'+f.ids[i]+'/macro.json'));
});
