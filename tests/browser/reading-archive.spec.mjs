import {createHash} from 'node:crypto';
import {test,expect,openView} from './fixtures.mjs';
import {syntheticContextMarkers} from './synthetic-catalog.mjs';
import {REAL_DOLLAR_SOURCE} from '../../web/js/real-dollar-index.js';

test('Outage keeps earlier observations distinct from failed live feeds',async({page})=>{
  const generated=new Date().toISOString(),release_id=createHash('sha256').update(generated).digest('hex');
  const ids=['NCBCEPNW','NCBCMDPNWMV','NCBCMDPMVCE','RTWEXBGS','BOPTEXP','BOPTIMP'];
  const captured='2020-08-31T12:00:00Z';
  const reading_archive=Object.fromEntries(ids.map((id,i)=>[id,{value:100+i,generated:captured,retrieved:captured,
    observed:i<3?'2020-06-30':'2020-07-01',payload_sha256:'b'.repeat(64)}]));
  await page.route('**/data/catalog.json',async route=>{
    const response=await route.fetch(),catalog=await response.json();
    syntheticContextMarkers(catalog,{corporate_valuation_schema:1,real_dollar_schema:1});
    Object.assign(catalog,{generated,mode:'scheduled',release_id,reading_archive,expires:new Date(Date.now()+3600000).toISOString()});
    await route.fulfill({response,json:catalog});
  });
  const mock=(name,payload)=>page.route('**/data/releases/'+release_id+'/'+name+'.json',r=>r.fulfill({json:{generated,schema:1,...payload}}));
  await mock('corporate-valuation',{metrics:ids.slice(0,3).map(id=>({id,name:id,status:'unavailable',error:'Unavailable',points:[]}))});
  await mock('real-dollar-index',{points:[],source:REAL_DOLLAR_SOURCE,error:'Official FRED source unavailable or not verified.',retrieved:null,sha256:null});
  await mock('macro-watch',{sources:['imports','exports'].map(kind=>({name:kind,id:'trade:'+kind,status:'unavailable',
    freshness_budget_days:120,error:'Unavailable'})),watches:{},series:{trade:{exports:[],imports:[]}},domain_health:{}});
  await openView(page,'macro','Global Macro Watch');
  await expect(page.locator('.fred-notice')).toBeVisible();
  await expect(page.locator('.reading-archive')).toHaveCount(2);
  await expect(page.locator('.reading-archive').first()).toContainText('104 million USD');
  await expect(page.locator('.reading-archive').first()).toContainText('105 million USD');
  await expect(page.locator('.reading-archive').last()).toContainText('103.00');
  await expect(page.locator('.reading-archive').last()).toContainText('2020-07-01 · retrieved 2020-08-31');
  await expect(page.locator('h2').filter({hasText:'exceed'})).toHaveCount(0);
  await openView(page,'valuation','Corporate valuation');
  await expect(page.locator('.reading-archive a')).toHaveCount(3);
  await expect(page.locator('.reading-archive')).toContainText('excluded from current signals');
  await expect(page.locator('.answer-panel').first()).toContainText('Current corporate valuation cannot be verified');
  await expect(page.locator('#content .chart')).toHaveCount(0);
});
