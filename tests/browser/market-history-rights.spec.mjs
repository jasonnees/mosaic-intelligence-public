import {test,expect} from './fixtures.mjs';
import {readFile} from 'node:fs/promises';

const source='https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html';
const historyPath=path=>/^\/data\/(?:releases\/[a-f0-9]{64}\/)?history\.json$/.test(path);

async function assertHold(page,{invalid=false}={}){
  const figure=page.locator('.case-figure');
  if(!invalid){
    await expect(figure).toBeVisible();
    await expect(figure.getByRole('link',{name:'Kenneth French Data Library',exact:true})).toHaveAttribute('href',source);
    await expect.poll(()=>figure.locator('img').evaluate(i=>i.naturalWidth)).toBeGreaterThan(1000);
  }
  await expect(page.getByRole('button',{name:'Download daily market history'})).toHaveCount(0);
  await expect(page.locator('#content')).not.toContainText('Daily total-return benchmark rebased to 100');
  await expect(page.getByRole('heading',{name:'Through the market cycle',exact:true})).toHaveCount(0);
  if(invalid){
    await expect(page.locator('#content .notice').filter({hasText:'Historical economic evidence is unavailable because its publication-hold release could not be verified'})).toBeVisible();
    await expect(figure).toHaveCount(0);
    await expect(page.getByLabel('Historical period',{exact:true})).toHaveCount(0);
    await expect(page.locator('#content .chart')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Download evidence'})).toHaveCount(0);
  }
}

test('History switches case figures without publishing daily observations',async({page})=>{
  await page.goto('/?view=history&regime=volcker');
  await assertHold(page);
  await expect(page.getByLabel('Historical period',{exact:true})).toHaveValue('volcker');
  const dff=page.locator('#content section.panel').filter({has:page.getByRole('heading',{name:'Effective federal funds rate',exact:true})});
  await expect(dff.locator('.chart svg.main-svg').first()).toBeAttached();
  await expect(dff.locator('.reference-rate-notices')).toContainText('Effective Federal Funds Rate (EFFR) is subject to the Terms of Use');
  expect(await page.evaluate(()=>{
    const heading=[...document.querySelectorAll('#content h2')].find(h=>h.textContent==='US equity returns and drawdowns'),chart=document.querySelector('#content .chart');
    return Boolean(heading&&chart&&(heading.compareDocumentPosition(chart)&Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBeTruthy();
  await expect(page.locator('.case-figure img')).toHaveAttribute('src',/volcker-full-/);
  const pre=page.getByLabel('Show pre-stress reference periods only',{exact:true});
  await pre.check();await expect(pre).toBeChecked();
  await expect(dff.locator('.chart svg.main-svg').first()).toBeAttached();
  await assertHold(page);
  await expect(page.locator('.case-figure img')).toHaveAttribute('src',/volcker-pre-/);
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download evidence'}).click();
  const csv=await readFile(await (await pending).path(),'utf8');
  expect(csv).toContain('Effective Federal Funds Rate (EFFR) is subject to the Terms of Use');
  expect(csv.split(/\r?\n/)[0]).not.toMatch(/index_100|drawdown_pct|return_pct|wealth/);
  const [width,viewport]=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(width).toBeLessThanOrEqual(viewport+2);
});

test('An old or unmarked catalog cannot request the daily market history bundle',async({page})=>{
  const paths=[];page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    delete catalog.market_history_publication_hold;
    await route.fulfill({response,json:catalog});
  });
  await page.goto('/?view=history');
  await assertHold(page,{invalid:true});
  expect(paths.filter(historyPath)).toHaveLength(0);
});

for(const defect of ['missing marker','nonempty unselected variant'])test('Rejected history '+defect+' is not rendered or cached for later navigation',async({page})=>{
  let poisoned=true,requests=0;
  await page.route(url=>historyPath(url.pathname),async route=>{
    requests++;
    const response=await route.fetch(),data=await response.json();
    if(poisoned){
      if(defect==='missing marker')delete data.market_history_publication_hold;
      else data.cases.at(-1).variants.pre.market=[{date:'2026-12-01',index_100:987654321,drawdown_pct:-987654321}];
    }
    await route.fulfill({response,json:data});
  });
  await page.goto('/?view=history&regime=volcker');
  await assertHold(page,{invalid:true});
  await expect(page.locator('#content')).not.toContainText('987,654,321');
  expect(requests).toBe(1);
  // SPA navigation, not a reload: reject tainted payload before caching it.
  await page.getByRole('link',{name:'Mosaic Income overview',exact:true}).click();
  await expect(page).toHaveTitle('Overview · Mosaic Income');
  poisoned=false;
  await page.goBack();
  await assertHold(page);
  await expect(page.getByLabel('Historical period',{exact:true})).toHaveValue('volcker');
  await expect(page.locator('#content .chart svg.main-svg').first()).toBeAttached();
  expect(requests).toBe(2);
});
