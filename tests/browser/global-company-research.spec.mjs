import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {createHash} from 'node:crypto';
import {globalReleaseFixture} from '../fixtures/global-company-release.mjs';

async function mockGlobal(page,{offline=false,malformed=false,wrongMode=false}={}){
  // Exercise the reviewed sample at its original observation window rather
  // than relying on the date of a future CI rerun.
  const generated='2026-12-27T01:00:00Z',fixtureTime=Date.parse(generated);
  await page.clock.setFixedTime(new Date(fixtureTime));
  const releaseId=createHash('sha256').update(generated).digest('hex');
  await page.route('**/data/catalog.json',async route=>{
    const res=await route.fetch(),catalog=await res.json();
    catalog.mode=offline?'offline':'scheduled';
    if(wrongMode)catalog.mode=offline?'scheduled':'offline';
    catalog.release_id=releaseId;catalog.generated=generated;catalog.expires=new Date(fixtureTime+3600000).toISOString();
    syntheticContextMarkers(catalog,{global_company_research_schema:1});
    await route.fulfill({response:res,json:catalog});
  });
  const data=globalReleaseFixture(generated,{offline});
  if(malformed)data.companies.at(-1).currency='USD';
  await page.route('**/data/releases/'+releaseId+'/global-company-research.json',route=>route.fulfill({json:data}));
  // Source health also needs an explicit same-release Macro Watch fixture.
  await page.route('**/data/releases/'+releaseId+'/macro-watch.json',route=>route.fulfill({json:{
    schema:1,generated,sources:[{id:'test:macro-health',name:'Synthetic Macro Watch source',status:'current',latest_observation:generated.slice(0,10),freshness_budget_days:5}],
    domain_health:{trade:{status:'current',current_sources:1,source_count:1,quorum_met:true,meaning:'Synthetic test source is current.'}},
    watches:{currencies:[],shipping:[],climate:[],sovereign_debt:[],capital_flows:[],trade:[]},series:{}
  }}));
  return data;
}
test('Reported annual cash flow and entered equity scenarios remain in the selected native currency',async ({page})=>{
  await mockGlobal(page);
  await openView(page,'global-companies','International company research');
  await expect(page.locator('#content .answer-panel')).toContainText('EUR 11.08B');
  await expect(page.getByRole('link',{name:'20-F filing'}).first()).toHaveAttribute('href',/sec\.gov\/Archives\/edgar\/data\/937966\//);
  await expect(page.getByRole('img',{name:'Annual free cash flow proxy, EUR billions'})).toBeVisible();
  const issuer=page.getByRole('combobox',{name:'International company',exact:true});
  await issuer.selectOption('NVO');
  await expect(page.locator('#content .answer-panel')).toContainText('DKK 58.96B');
  await expect(issuer).toBeFocused();
  const cash=page.getByLabel('Normalized FCFE (DKK B)',{exact:true}),cap=page.getByLabel('Market capitalization (DKK B)',{exact:true});
  await expect(cash).toHaveValue('');
  await expect(cap).toHaveValue('');
  await cash.fill('100');
  await cap.fill('800');
  await page.getByLabel('Annual FCFE growth (%)',{exact:true}).fill('0');
  await page.getByLabel('Terminal FCFE growth (%)',{exact:true}).fill('0');
  await expect(page.locator('#global-results')).toContainText('DKK 1,000.00B');
  await expect(page.locator('#global-results')).toContainText('25.0%');
  await expect(page.getByRole('heading',{name:'Valuation sensitivity',exact:true})).toBeVisible();
  await page.getByLabel('Terminal FCFE growth (%)',{exact:true}).fill('10');
  await expect(page.locator('#global-results')).toContainText('No valuation is supplied automatically');
  await issuer.selectOption('SAP');
  await expect(page.locator('#content .answer-panel')).toContainText('EUR 8.42B');
  await expect(page.getByLabel('Normalized FCFE (EUR B)',{exact:true})).toHaveValue('');
  await expect(page.getByText('At least one period uses broader capital/noncurrent asset outlays rather than cash PPE only.',{exact:false})).toBeVisible();
});
test('Stale Taiwan cash flow and incomplete Toyota observations are not filled or treated as market quotes',async ({page})=>{
  await mockGlobal(page);
  await openView(page,'global-companies','International company research');
  const issuer=page.getByRole('combobox',{name:'International company',exact:true});
  await issuer.selectOption('TSM');
  const warning=page.locator('#content .notice').filter({hasText:'outside the 460-day annual-period age window'});
  await expect(warning).toBeVisible();
  await expect(page.locator('#content .answer-panel')).toContainText('TWD 870.17B');
  const warningBeforeFacts=await page.evaluate(()=>{
    const fact=document.querySelector('#content .answer-panel');
    const warning=[...document.querySelectorAll('#content .notice')].find(x=>x.textContent.includes('outside the 460-day annual-period age window'));
    return Boolean(warning.compareDocumentPosition(fact)&Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(warningBeforeFacts).toBe(true);
  await page.getByLabel('Market capitalization (TWD B)',{exact:true}).fill('2000');
  await expect(page.locator('#global-results')).toContainText('Annual FCF yield and multiples are withheld');
  await issuer.selectOption('TM');
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
  await expect(page.locator('#content')).toContainText('No older period, alternate reporting currency or taxonomy is substituted');
  await expect(page.getByLabel('Normalized FCFE (JPY B)',{exact:true})).toHaveValue('');
  const coverage=page.locator('#global-company-coverage');
  await expect(coverage).toContainText('nominal cash flows and implied values are not ranked across currencies');
  const labels=await coverage.locator('tbody button').allTextContents();
  expect(labels).toEqual(['ASML','NVO','SAP','TM','TSM']);
  await expect(coverage).not.toContainText('870.17');
  await coverage.getByRole('button',{name:'Research TSM',exact:true}).click();
  await expect(page.locator('#content .answer-panel')).toContainText('TWD 870.17B');
});
test('Offline or spoofed currency releases withhold fundamentals while independent model stays usable',async ({page})=>{
  await mockGlobal(page,{offline:true});
  await openView(page,'global-companies','International company research');
  await expect(page.locator('#content .notice').first()).toContainText('5 issuers lack complete latest annual FCF');
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
  await page.getByLabel('Normalized FCFE (EUR B)',{exact:true}).fill('100');
  await expect(page.getByRole('heading',{name:'Valuation sensitivity',exact:true})).toBeVisible();
  await page.unrouteAll({behavior:'wait'});
  await mockGlobal(page,{malformed:true});
  await openView(page,'global-companies','International company research');
  await expect(page.locator('#content')).toContainText('snapshot is unavailable or could not be verified');
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
  await expect(page.getByRole('link',{name:'20-F filing'})).toHaveCount(0);
});
test('International source health separates incomplete latest FCF from stale or unverified data',async ({page})=>{
  await mockGlobal(page);
  await openView(page,'health','Data health');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'International company research',exact:true})});
  await expect(panel).toContainText('Some annual 20-F sources');
  const cells=panel.locator('tbody tr').first().locator('td');
  await expect(cells.nth(0)).toHaveText('4 / 5');
  await expect(cells.nth(1)).toHaveText('None');
  await expect(cells.nth(2)).toHaveText('TM');
  await expect(cells.nth(3)).toHaveText('TM, TSM');
  await expect(cells.nth(4)).toHaveText('ASML, NVO, TM, TSM');
  await page.unrouteAll({behavior:'wait'});
  await mockGlobal(page,{malformed:true});
  await openView(page,'health','Data health');
  await expect(panel).toContainText('International company research source context could not be verified');
  await expect(panel.getByText('Latest annual FCF available',{exact:true})).toHaveCount(0);
});

test('Live international facts are withheld when catalog mode is offline',async ({page})=>{
  await mockGlobal(page,{wrongMode:true});
  await openView(page,'global-companies','International company research');
  await expect(page.locator('#content')).toContainText('snapshot is unavailable or could not be verified');
  await expect(page.locator('#content .answer-panel')).toHaveCount(0);
});
