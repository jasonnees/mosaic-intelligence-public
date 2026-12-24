import {test,expect,openView} from './fixtures.mjs';

async function set(page,id,value){
  const input=page.locator('#'+id);
  await input.fill(String(value));
  await input.press('Tab');
  await expect(input).toHaveValue(String(value));
}

test('a custom one-year stress survives Compare, saving and reopening',async({page})=>{
  await openView(page,'portfolio','Portfolio Stress Lab');
  await set(page,'balance',234567);
  await page.getByRole('button',{name:/Inflation & rate shock/}).click();
  await page.locator('#real').check();
  await page.locator('.pill-nav a[href="?view=compare"]').click();
  await expect(page.locator('#highlight')).toHaveValue('Custom');
  await expect(page.locator('#balance')).toHaveValue('234567');
  for(const id of ['start','end'])await expect(page.locator('#'+id)).toHaveValue('2022');
  await expect(page.locator('#real')).toBeChecked();
  await expect(page.locator('#content')).not.toContainText('Annual volatility');
  await expect(page.locator('#content')).toContainText('10% cash');
  await page.locator('#plan-name').fill('Private test');
  await page.locator('[data-plan="save"]').click();
  await expect(page.locator('#scenarios')).toContainText('Private test');
  await page.reload();
  await page.locator('[data-plan="load"]').click();
  await expect(page.locator('#balance')).toHaveValue('234567');
  expect(page.url()).not.toMatch(/234567|2022|Private/);
  await page.locator('[data-plan="delete"]').click();
  await expect(page.locator('#scenarios')).not.toContainText('Private test');
  await page.locator('[data-all-years]').click();
  await expect(page.locator('#content')).toContainText('Annual volatility');
  await expect(page.locator('#content')).toContainText('30 years');
});

test('retirement reports consumption as well as survival',async({page},testInfo)=>{
  await openView(page,'income','Retirement Income Stress Lab');
  await expect(page.locator('#content')).toContainText('69 retirements');
  await page.screenshot({path:testInfo.outputPath('retirement.png'),animations:'disabled'});
  await page.locator('#income-rule').selectOption('bands');
  await set(page,'income-start',1966);
  await set(page,'income-end',1966);
  await page.locator('#historical-cpi').uncheck();
  await set(page,'income-inflation',0);
  await expect(page.locator('.answer-panel')).toContainText('Spending guardrails');
  await set(page,'income-flexible',96400);
  await expect(page.locator('.answer-panel')).toContainText('would exhaust the portfolio in 1966');
  await set(page,'income-end',2065);
  await expect(page.locator('#content')).toContainText('up to 98 years');
  await expect(page.locator('#content .chart')).toHaveCount(0);
});

test('watchlist pins stay local and follow the main insight',async({page})=>{
  await page.goto('/?view=catalog&series=UNRATE');
  await page.locator('#indicator-detail [data-pin=UNRATE]').click();
  await expect(page.locator('#personal')).toBeVisible();
  await openView(page,'overview','Overview');
  await expect(page.locator('#personal a')).toHaveAttribute('href',/series=UNRATE/);
  expect(await page.locator('#personal').evaluate(node=>Boolean(document.querySelector('.overview-brief').compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await page.locator('#personal button').click();
  await expect(page.locator('#personal')).toHaveCount(0);
});

for(const [id,title] of [['regimes','Economic Regime Explorer'],['lookalikes','Historical Lookalikes'],['fiscal','Debt & diversification']]){
  test(title+' opens a matching single year',async({page},testInfo)=>{
    await openView(page,id,title);
    await expect(page.locator('.answer-panel')).toBeVisible();
    if(id==='lookalikes'){
      await page.locator('[data-study=omit]').selectOption('UNRATE');
      await expect(page.locator('.answer-panel')).toContainText('every factor included');
    }
    await page.screenshot({path:testInfo.outputPath(id+'.png'),animations:'disabled'});
    const button=page.locator('button[data-replay]').first();
    const year=await button.getAttribute('data-replay');
    if(id==='regimes')await page.locator('#content details summary').first().click();
    await button.click();
    await expect(page.locator('#start')).toHaveValue(year);
    await expect(page.locator('#end')).toHaveValue(year);
  });
}

test('retirement plan restores independently of portfolio inputs',async({page})=>{
  await openView(page,'income','Retirement Income Stress Lab');
  await set(page,'income-end',1995);
  await set(page,'income-start',1970);
  await page.locator('#income-rule').selectOption('share');
  await page.locator('#plan-name').fill('Retirement example');
  await page.locator('[data-plan="save"]').click();
  await expect(page.locator('#scenarios')).toContainText('Retirement example');
  await openView(page,'portfolio','Portfolio Stress Lab');
  await page.locator('[data-plan="load"]').click();
  await expect(page.locator('#income-start')).toHaveValue('1970');
  await expect(page.locator('#income-end')).toHaveValue('1995');
  await expect(page.locator('#income-duration')).toContainText('26 years');
  await expect(page.locator('#income-rule')).toHaveValue('share');
  await page.locator('[data-plan="delete"]').click();
  await expect(page.locator('#scenarios')).not.toContainText('Retirement example');
});

test('damaged storage does not block calculations or inject markup',async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('mosaic.scenarios.v1',JSON.stringify([{name:'<img src=x>',view:'portfolio',plan:{}}]));
    localStorage.setItem('mosaic.watchlist.v1','invalid JSON');
  });
  await openView(page,'income','Retirement Income Stress Lab');
  await expect(page.locator('#content')).toContainText('Saved scenarios are inaccessible');
  await expect(page.locator('.answer-panel')).toBeVisible();
  await openView(page,'overview','Overview');
  await expect(page.locator('#content')).toContainText('saved indicators could not be read');
});

test('household benefits, shortfalls and comparison years follow the saved plan',async({page},testInfo)=>{
  await openView(page,'income','Retirement Income Stress Lab');
  const start=Number(await page.locator('#income-start').inputValue());
  const result=page.locator('.income-result');
  await expect(result).toContainText('26 of 30 years');
  await expect(result).toContainText('$300');
  await set(page,'income-essentials',3000);
  await expect(page.locator('#income-flexible')).toBeFocused();
  await set(page,'income-flexible',1000);
  await set(page,'income-ss',2500);
  await set(page,'income-ssDelay',2);
  await set(page,'income-pension',500);
  await page.locator('#income-pensionIndexed').check();
  await page.locator('[data-income-result]').click();
  await expect(page.locator('#income-summary')).toBeFocused();
  await expect(result).toContainText('30 of 30 years');
  const sources=page.locator('#income-sources');
  await expect(sources).toContainText('First portfolio withdrawal $3,500');
  await sources.locator('summary').click();
  await expect(sources.locator('tbody tr').nth(2).locator('td')).toHaveText([String(start+2),'1968','$3,000','$1,000','$4,000','$0','$0','$0',/\$/]);
  await sources.locator('summary').click();
  await sources.screenshot({path:testInfo.outputPath('funding.png')});
  await page.locator('#income-compareStart').selectOption({label:'1973'});
  const comparison=page.locator('#income-compare');
  await expect(comparison).toContainText('1973–2002');
  await comparison.screenshot({path:testInfo.outputPath('comparison.png')});
  await page.locator('#plan-name').fill('Household');
  await page.locator('[data-plan="save"]').click();
  await expect(page.locator('#scenarios')).toContainText('Household');
  await page.reload();
  await page.locator('[data-plan="load"]').click();
  await expect(page.locator('#income-ssDelay')).toHaveValue('2');
  await expect(page.locator('#income-flexible')).toHaveValue('1000');
  await expect(page.locator('#income-pensionIndexed')).toBeChecked();
  await expect(comparison).toContainText('1973–2002');
  await comparison.getByRole('button').click();
  await expect(page.locator('#income-market')).toHaveValue('1973');
  await expect(page.locator('#income-start')).toHaveValue(String(start));
  await expect(page.locator('#income-end')).toHaveValue(String(start+29));
  await expect(page.locator('#income-compareStart')).toHaveValue('1966');
  await expect(page.locator('#income-ss')).toHaveValue('2500');
  expect(page.url()).not.toMatch(/2500|3000|1973|Household/);
  await set(page,'income-ssDelay',-1);
  await expect(page.locator('#content')).toContainText('whole years of delay');
  await expect(page.locator('.chart')).toHaveCount(0);
  await expect(page.locator('[data-plan="save"]')).toHaveCount(0);
});

test('retirement plans saved before household budgets keep their original target',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('mosaic.scenarios.v1',JSON.stringify([{
    name:'Old plan',view:'income',plan:{start:1966,years:30,spend:5000,reserve:0,flex:20,inflation:null,
      rule:'nominal',weights:{stocks:60,treasuries:30,cash:10},balance:100000}
  }])));
  await openView(page,'income','Retirement Income Stress Lab');
  await page.locator('[data-plan="load"]').click();
  await expect(page.locator('#income-start')).toHaveValue('1966');
  await expect(page.locator('#income-end')).toHaveValue('1995');
  await expect(page.locator('#income-market')).toHaveValue('1966');
  await expect(page.locator('#income-essentials')).toHaveValue('4500');
  await expect(page.locator('#income-flexible')).toHaveValue('500');
  await expect(page.locator('#income-sources')).toContainText('First portfolio withdrawal $5,000');
});
