import {test, expect, openView} from './fixtures.mjs';

test('data warning review opens the requested indicator and preserves a chosen history across reload and Back',async ({page})=>{
  // Force one explicitly synthetic, non-default warning. This is independent
  // of whether production currently has zero, one, or many real warnings.
  const series='DGS10',name='0 Test-only Treasury yield warning';
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    const target=catalog.indicators.find(i=>i.series_id===series);
    expect(target?.domain).toBe('rates');
    expect(catalog.indicators.find(i=>i.domain==='rates')?.series_id).not.toBe(series);
    Object.assign(target,{name,live_ok:false,observation:{...target.observation,status:'unavailable',value:null,watch:'Unavailable',detail:'Synthetic test-only source failure'}});
    await route.fulfill({response,json:catalog});
  });
  await openView(page,'overview','Overview');
  await page.getByLabel('History',{exact:true}).selectOption('2');
  await expect(page).toHaveURL(/years=2/);
  const link=page.locator('.data-alerts').getByRole('link',{name:'Review '+name,exact:true});
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/series=DGS10/);
  await expect(page.getByLabel('History',{exact:true})).toHaveValue('2');
  const detail=page.locator('#indicator-detail h2');
  await expect(detail).toHaveText(name);
  await expect(detail).toBeFocused();
  await expect(page.locator('#indicator-detail .caption').first()).toContainText(series);
  await page.reload();
  await expect(detail).toHaveText(name);
  await expect(page.getByLabel('History',{exact:true})).toHaveValue('2');
  await page.goBack();
  await expect(page).toHaveTitle('Overview · Mosaic Income');
  await expect(page.getByLabel('History',{exact:true})).toHaveValue('2');
  await page.goForward();
  await expect(detail).toHaveText(name);
  await expect(page.getByLabel('History',{exact:true})).toHaveValue('2');
  // Tables can scroll internally; opening a deep link must not widen the page.
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(()=>window.innerWidth)+2);
});

test('obsolete indicator link clearly reports unavailable rather than showing unrelated indicator details',async ({page})=>{
  await page.goto('/?view=rates&series=DOES_NOT_EXIST');
  await expect(page).toHaveTitle('Interest rates · Mosaic Income');
  await expect(page.getByText('The linked indicator is not available in this view.',{exact:false})).toBeVisible();
  await expect(page.locator('#indicator-detail')).toHaveCount(0);
  const indicator=page.locator('button[data-series]').first();
  const name=await indicator.textContent();
  await indicator.click();
  await expect(page.locator('#indicator-detail h2')).toHaveText(name);
  await expect(page.locator('#indicator-detail h2')).toBeFocused();
});

test('mobile menu focuses the current link, closes on Escape and keeps background controls inactive',async ({page,isMobile})=>{
  test.skip(!isMobile,'Mobile menu is tested in the emulated mobile viewport.');
  await openView(page,'overview','Overview');
  const menu=page.getByRole('button',{name:'Menu',exact:true});
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('#navigation [aria-current="page"]')).toBeFocused();
  await expect(page.locator('#main')).toHaveAttribute('inert','');
  await expect(page.locator('#menu-backdrop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded','false');
  await expect(page.locator('#main')).not.toHaveAttribute('inert','');
  await menu.click();
  await page.locator('#menu-backdrop').click({position:{x:360,y:50}});
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded','false');
  await menu.click();
  await page.locator('#navigation').getByRole('link',{name:'Data catalog',exact:true}).click();
  await expect(page).toHaveTitle('Data catalog · Mosaic Income');
  await expect(page.locator('#content h1')).toBeFocused();
  await page.setViewportSize({width:320,height:740});
  await expect(menu).toBeVisible();
  const menuBounds=await menu.boundingBox();
  expect(menuBounds.x+menuBounds.width).toBeLessThanOrEqual(320);
  await expect(page.locator('label[for="history"]')).toBeVisible();
});

test('filtering a linked indicator keeps the shared URL consistent with the detail',async ({page})=>{
  await page.goto('/?view=rates&series=DGS10&years=2');
  await expect(page.locator('#indicator-detail .caption').first()).toContainText('DGS10');
  const search=page.getByRole('searchbox',{name:'Search indicators'});
  await search.fill('SOFR');
  await search.press('Tab');
  await expect(page.locator('#indicator-detail .caption').first()).toContainText('SOFR');
  await expect(page).toHaveURL(/series=SOFR/);
  await expect(page).toHaveURL(/years=2/);
  await search.fill('nonexistent-series-test-only');
  await search.press('Tab');
  await expect(page.getByText('No indicators match this filter.',{exact:false})).toBeVisible();
  await expect(page.locator('#indicator-detail')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('series')).toBe(false);
  await expect(page).toHaveURL(/years=2/);
});


test('sovereign debt has an aligned decorative navigation icon',async ({page,isMobile})=>{
  await openView(page,'overview','Overview');
  if(isMobile)await page.getByRole('button',{name:'Menu',exact:true}).click();
  const nav=page.locator('#navigation');
  const sovereign=nav.getByRole('link',{name:'Global sovereign debt',exact:true});
  const icon=sovereign.locator('.nav-icon');
  await expect(icon).toBeVisible();
  await expect(icon).toHaveText('¤');
  await expect(icon).toHaveAttribute('aria-hidden','true');
  const reference=nav.getByRole('link',{name:'Overview',exact:true}).locator('.nav-icon');
  const [actual,expected]=await Promise.all([icon.boundingBox(),reference.boundingBox()]);
  expect(actual.x).toBeCloseTo(expected.x,0);
  expect(actual.width).toBeCloseTo(expected.width,0);
});
