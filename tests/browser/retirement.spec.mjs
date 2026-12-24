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
  await enter(page,'end',1985);
  await expect(panel).toContainText('Different retirement lengths');
  await expect(panel.locator('.paired-counts')).toHaveCount(0);
  await page.locator('[data-plan="stop"]').click();
  await expect(panel).toHaveCount(0);
  await page.locator('[data-plan="load"]').click();
  await expect(page.locator('#income-end')).toHaveValue('1995');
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
  await expect(start).toHaveValue('1966');
  await expect(end).toHaveValue('1995');
  await expect(duration).toContainText('30 years');
  await expect(page.locator('main')).not.toContainText('Last start year');
  await page.locator('#household').screenshot({path:testInfo.outputPath('plan-dates.png')});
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
  await expect(duration).toHaveText('1 year of spending.');
  await expect(page.locator('#experiment-output')).toContainText('98 periods tested');
  await enter(page,'end',2025.5);
  await expect(page.locator('#experiments')).toHaveCount(0);
  await enter(page,'end',2025);
  await expect(page.locator('#income-summary')).toContainText('2025–2025');
});
