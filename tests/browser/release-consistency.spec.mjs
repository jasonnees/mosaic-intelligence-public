import {test,expect} from './fixtures.mjs';

test('CPI refuses a mixed release and succeeds after an exact-generation retry',async ({page})=>{
  let mismatch=true;
  await page.route(url=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?macro\.json$/.test(url.pathname),async route=>{
    const response=await route.fetch(),data=await response.json();
    if(mismatch)data.generated='2020-01-01T00:00:00Z';
    await route.fulfill({response,json:data});
  });
  await page.goto('/?view=cpi');
  await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toBeVisible();
  await expect(page.locator('#content .chart')).toHaveCount(0);
  mismatch=false;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await expect(page).toHaveTitle('CPI & components · Mosaic Income');
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
});


test('production Macro Watch loads the real published snapshot without a mocked generation',async ({page,baseURL})=>{
  test.skip(new URL(baseURL).hostname==='127.0.0.1' || new URL(baseURL).hostname==='localhost' || new URL(baseURL).hostname==='[::1]','Checked-in preview has no live Macro Watch snapshot; production smoke verifies actual release.');
  await page.goto('/?view=macro');
  await expect(page.getByRole('heading',{name:'What global pressures stand out today?',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Current signals',exact:true})).toBeVisible();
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
    currentId=id(data.generated);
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
  stale=false;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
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
    data.release_id=invalid?'0'.repeat(64):createHash('sha256').update(data.generated).digest('hex');
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/^\/data\/releases\/[a-f0-9]{64}\/macro\.json$/.test(url.pathname),async route=>{
    const response=await route.fetch({url:new URL('/data/macro.json',route.request().url()).href});
    await route.fulfill({response});
  });
  await page.goto('/?view=cpi');
  await expect(page.getByText('Data files are from different snapshot releases.',{exact:false})).toBeVisible();
  expect(paths).toEqual(['/data/catalog.json']);
  invalid=false;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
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
    data.release_id=invalid?'0'.repeat(64):createHash('sha256').update(data.generated).digest('hex');
    data.mode='scheduled';data.expires=new Date(Date.now()+3600000).toISOString();
    await route.fulfill({response,json:data});
  });
  await page.route(url=>/^\/data\/releases\/[a-f0-9]{64}\/.*\.json$/.test(url.pathname),async route=>{
    const child=new URL(route.request().url()).pathname.replace(/^\/data\/releases\/[a-f0-9]{64}\//,'/data/');
    if(child==='/data/series/SP500.json'&&!delayed){delayed=true;await delay;}
    const response=await route.fetch({url:new URL(child,route.request().url()).href});
    await route.fulfill({response});
  });
  await page.goto('/?view=cpi');
  await expect(page.locator('#content .chart').first().locator('svg.main-svg').first()).toBeAttached();
  const pending=page.waitForRequest(request=>/\/releases\/[a-f0-9]{64}\/series\/SP500\.json$/.test(new URL(request.url()).pathname));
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
    await page.getByRole('button',{name:'Try again',exact:true}).click();
    await expect(page.getByRole('heading',{name:'What stands out in the latest market data?'})).toBeVisible();
    expect(paths.filter(path=>!path.includes('/releases/')&&path!=='/data/catalog.json')).toEqual([]);
  }finally{releaseDelay();}
});
