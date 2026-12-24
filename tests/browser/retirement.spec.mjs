import {test,expect,openView} from './fixtures.mjs';

async function enter(page,id,value){
  const input=page.locator('#income-'+id);
  await input.fill(String(value));
  await input.press('Tab');
  await expect(input).toHaveValue(String(value));
}

async function save(page,name){
  await page.getByRole('button',{name:'Save this plan'}).click();
  await expect(page.locator('#plan-name')).toBeFocused();
  await page.locator('#plan-name').fill(name);
  await page.locator('[data-plan="save"]').click();
  await expect(page.locator('#scenarios')).toContainText(name);
}

test('retirement comparisons keep the saved baseline fixed across edits and exports',async({page},testInfo)=>{
  await openView(page,'income','Retirement Income Stress Lab');
  const start=Number(await page.locator('#income-start').inputValue());
  const name='A <test> & "baseline"';
  await save(page,name);
  await page.locator('#income-rule').selectOption('nominal');
  await page.locator('#plan-baseline').selectOption({label:name});
  const panel=page.locator('#plan-comparison');
  await expect(panel).toBeFocused();
  await expect(panel.locator('h2')).toContainText(name);
  await expect(panel.locator('test')).toHaveCount(0);
  await expect(panel).toContainText('Fixed dollars');
  await expect(panel).toContainText('Inflation-linked');
  await expect(panel.locator('.paired-counts strong')).toHaveText(['0','0','65','4']);
  await expect(panel.locator('tbody').last().locator('tr').first().locator('td')).toHaveText(['Years below essentials','27','4']);
  await panel.screenshot({path:testInfo.outputPath('saved-comparison.png')});
  const download=page.waitForEvent('download');
  await panel.getByRole('button',{name:'Download matched periods'}).click();
  const csv=await download;
  const rows=(await (await csv.createReadStream()).toArray()).join('').trim().split(/\r?\n/);
  expect(rows).toHaveLength(70);
  expect(rows[1]).toContain('1928,1957');
  expect(rows.at(-1)).toContain('1996,2025');
  expect(rows.join('')).not.toContain(name);
  await enter(page,'end',start+19);
  await expect(panel).toContainText('Different retirement lengths');
  await expect(panel.locator('.paired-counts')).toHaveCount(0);
  await page.locator('[data-plan="stop"]').click();
  await expect(panel).toHaveCount(0);
  await page.locator('[data-plan="load"]').click();
  await expect(page.locator('#income-end')).toHaveValue(String(start+29));
  await expect(page.locator('#income-rule')).toHaveValue('real');
  await page.locator('[data-plan="compare"]').click();
  await expect(panel).toContainText('same assumptions');
  await enter(page,'ss',4000);
  await expect(panel.locator('.paired-counts strong')).toHaveText(['65','4','0','0']);
  await page.locator('[data-plan="delete"]').click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('#plan-baseline')).toHaveCount(0);
  expect(page.url()).not.toMatch(/baseline|4000/);
});

test('retirement spending cuts distinguish depleted funds from lower planned spending',async({page})=>{
  await openView(page,'income','Retirement Income Stress Lab');
  const cuts=page.locator('.spending-cuts');
  await expect(cuts).toContainText('insufficient savings');
  await page.locator('#income-rule').selectOption('nominal');
  await expect(cuts).toContainText('Fixed payments bought less');
  await expect(cuts).not.toContainText('insufficient savings');
  await enter(page,'ss',4000);
  await expect(cuts).toHaveCount(0);
  await expect(page.locator('.income-result')).toContainText('30 of 30 years');
});

test('retirement printout includes only the active household and selected comparison',async({page},testInfo)=>{
  await openView(page,'income','Retirement Income Stress Lab');
  await save(page,'Private alternate');
  await save(page,'Original plan');
  await enter(page,'ss',2000);
  await page.locator('#plan-baseline').selectOption({label:'Original plan'});
  const report=page.locator('#income-print');
  await expect(report).toBeHidden();
  await expect(page.locator('[data-print-income]')).toBeVisible();
  await page.emulateMedia({media:'print'});
  await expect(report).toBeVisible();
  await expect(report).toContainText('Original plan');
  await expect(report).not.toContainText('Private alternate');
  await expect(report).toContainText('$2,000 per year');
  await expect(report).toContainText('65 of 69 starts');
  await expect(page.locator('#scenarios')).toBeHidden();
  await expect(page.locator('#sidebar')).toBeHidden();
  await expect(page.locator('#household')).toBeHidden();
  if(testInfo.project.name==='desktop-chromium'){
    await page.pdf({path:testInfo.outputPath('retirement-summary.pdf'),format:'Letter',margin:{top:'.45in',bottom:'.45in',left:'.45in',right:'.45in'}});
  }
});

test('the plan uses inclusive calendar years independently of comparison history',async({page},testInfo)=>{
  await openView(page,'income','Retirement Income Stress Lab');
  const start=page.getByLabel('Retirement start year',{exact:true});
  const end=page.getByLabel('Plan end year',{exact:true});
  const duration=page.locator('#income-duration');
  const next=await page.evaluate(()=>new Date().getFullYear()+1);
  await expect(start).toHaveValue(String(next));
  await expect(end).toHaveValue(String(next+29));
  await expect(duration).toContainText('30 years');
  await expect(page.locator('main')).not.toContainText('Last start year');
  await page.screenshot({path:testInfo.outputPath('plan-dates.png')});
  await enter(page,'start',1966);
  await enter(page,'end',1995);
  await enter(page,'start',1996);
  await expect(end).toBeFocused();
  await expect(duration).toContainText('in or after');
  await expect(page.locator('#experiments')).toHaveCount(0);
  await enter(page,'end',2025);
  await expect(duration).toContainText('30 years');
  await expect(page.locator('#income-summary')).toContainText('1996–2025');
  await expect(page.locator('#experiment-output')).toContainText('69 periods tested');
  await enter(page,'start','');
  await expect(page.locator('#experiments')).toHaveCount(0);
  await enter(page,'start',2025);
  await expect(duration).toContainText('1 year of spending.');
  await expect(page.locator('#experiment-output')).toContainText('98 periods tested');
  await enter(page,'end',2025.5);
  await expect(page.locator('#experiments')).toHaveCount(0);
  await enter(page,'end',2025);
  await expect(page.locator('#income-summary')).toContainText('2025–2025');
});

test('future plan dates survive market changes, CSV, printing and reopening',async({page},testInfo)=>{
  await openView(page,'income','Retirement Income Stress Lab');
  await enter(page,'start',2035);
  await enter(page,'end',2064);
  const market=page.getByRole('combobox',{name:'Historical market period',exact:true});
  const summary=page.locator('#income-summary');
  await expect(market).toHaveValue('1966');
  await expect(summary).toContainText('Plan 2035–2064 · Markets 1966–1995');
  await expect(summary).toContainText('would exhaust the portfolio in 2061');
  await expect(summary).toContainText('65 of 69 historical periods');
  await expect(page.locator('.spending-cuts')).toContainText('2061–2064');
  await page.screenshot({path:testInfo.outputPath('future.png')});
  const path=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download yearly paths'}).click();
  const csv=(await (await (await path).createReadStream()).toArray()).join('').trim().split(/\r?\n/);
  const header=csv[0].split(',');
  expect(csv).toHaveLength(121);
  for(const [n,year,history] of [[1,2035,1966],[30,2064,1995],[120,2064,1995]]){
    const row=csv[n].split(',');
    expect(row[header.indexOf('year')]).toBe(String(year));
    expect(row[header.indexOf('marketYear')]).toBe(String(history));
  }
  await save(page,'Future');
  await market.selectOption('1973');
  await expect(summary).toContainText('Plan 2035–2064 · Markets 1973–2002');
  await page.locator('#plan-baseline').selectOption({label:'Future'});
  await expect(page.locator('#plan-comparison')).toContainText('Different historical markets');
  await expect(page.locator('#income-print')).toContainText('2035–2064');
  await expect(page.locator('#income-print')).toContainText('1966–1995');
  await expect(page.locator('#income-print')).toContainText('1973–2002');
  await page.reload();
  await page.locator('[data-plan="load"]').click();
  await expect(summary).toContainText('Plan 2035–2064 · Markets 1966–1995');
  await enter(page,'end',2100);
  await expect(market).toHaveValue('');
  await expect(summary).toContainText('Choose a historical market period');
  await expect(page.locator('#experiments')).toHaveCount(0);
  await market.selectOption('1960');
  await expect(summary).toContainText('Plan 2035–2100 · Markets 1960–2025');
  expect(page.url()).not.toMatch(/2035|2100|1960|Future/);
});
