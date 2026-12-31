import {test, expect, openView} from './fixtures.mjs';

test('Boomer experiment is discoverable and shows historical evidence with explicit uncertainty',async({page},testInfo)=>{
  await openView(page,'boomer','Boomer cycle (experimental)');
  await expect(page.getByRole('heading',{name:'Boomer cycle (experimental)',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Boomer research warnings'})).toContainText('do not establish causation');
  await expect(page.getByRole('heading',{name:'Did market behavior change after 2020?'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Does cohort wealth improve a return prediction?'})).toBeVisible();
  await expect(page.getByText('2021–2025',{exact:true}).first()).toBeVisible();
  await expect(page.locator('#history-control')).toBeHidden();
  await expect(page.locator('#snapshot-status')).toBeEmpty();
  await page.getByText('Locked specifications, sources and limitations',{exact:true}).click();
  await expect(page.getByRole('link',{name:'Istari Capital: The Boomer Bubble'})).toHaveAttribute('href',/istari\.capital/);
  await expect(page.getByRole('link',{name:'Poterba: counterevidence on asset returns'})).toBeVisible();
  const width=await page.evaluate(()=>({content:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
  expect(width.content).toBeLessThanOrEqual(width.viewport+2);
  await page.screenshot({path:testInfo.outputPath('boomer-cycle.png'),fullPage:true,animations:'disabled'});
});

test('Boomer experiment renders actual-shaped synthetic cohort data and benchmark without overflow',async({page})=>{
  // Source fixture only; do not mistake it for Federal Reserve evidence.
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    catalog.boomer_cycle_schema=1;
    await route.fulfill({response,json:catalog});
  });
  const points=[];
  for(let key=1989*4+2;key<=2026*4+2;key++){
    points.push({year:Math.floor(key/4),quarter:key%4+1,netWorth:40+8*Math.sin((key-7958)/10),equities:50,realEstate:45});
  }
  await page.route('**/data/boomer-source.json',route=>route.fulfill({json:{schema:1,
    source:'https://www.federalreserve.gov/releases/z1/dataviz/download/dfa-generation-shares.csv',
    status:'available',retrieved:'2026-12-21T00:00:00Z',sha256:'a'.repeat(64),points}}));
  await openView(page,'boomer','Boomer cycle (experimental)');
  await expect(page.getByText('2026 Q3 · Fed DFA',{exact:true})).toBeVisible();
  await expect(page.getByText('Demographic model RMSE',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Download generation-share history'})).toBeVisible();
  await expect(page.locator('#content .chart')).toHaveCount(4);
  const errors=page.getByRole('img',{name:'Absolute annual errors of the demographic model and historical mean'});
  await expect(errors.locator('.barlayer .trace')).toHaveCount(2);
  await page.getByText('Annual errors and training years',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Download annual errors'})).toBeVisible();
  const first=await errors.evaluate(el=>el.data.map(t=>t.x[0]));
  expect(first).toEqual([2015,2015]);
  await expect(page.getByRole('region',{name:'Boomer research warnings'})).not.toContainText('unavailable or unverified');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>window.innerWidth)+2);
});
