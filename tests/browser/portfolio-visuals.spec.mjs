import {test,expect,openView} from './fixtures.mjs';

const chart=(page,label)=>page.locator('.chart[aria-label="'+label+'"]');
const traces=node=>node.evaluate(el=>el.data?.map(t=>({name:t.name,type:t.type,mode:t.mode,
  x:t.x?Array.from(t.x):[],y:t.y?Array.from(t.y):[],fill:t.fill,link:t.link,node:t.node})));
async function fits(page){
  const widths=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  expect(widths[0]).toBeLessThanOrEqual(widths[1]+2);
}
async function csv(page,name,filename){
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name,exact:true}).click();
  const result=await pending;
  expect(result.suggestedFilename()).toBe(filename);
  const stream=await result.createReadStream();
  let contents='';
  for await(const chunk of stream)contents+=chunk.toString('utf8');
  return contents;
}
test('portfolio allocation and signed stress exhibits use the same current model inputs',async({page})=>{
  await openView(page,'portfolio','Portfolio Stress Lab');
  const mix=chart(page,'Modeled target allocation shares');
  const dollars=chart(page,'Dollar gain or loss by historical stress window');
  const percent=chart(page,'Compound percentage gain or loss by historical stress window');
  await expect.poll(async()=> (await traces(mix))?.map(t=>t.x[0])).toEqual([60,30,10]);
  await expect.poll(async()=> (await traces(dollars))?.[0].x.length).toBe(7);
  const start=Number(await page.locator('#balance').inputValue());
  const check=async balance=>{
    const changes=(await traces(dollars))[0].x,rates=(await traces(percent))[0].x;
    expect(changes.length).toBe(rates.length);
    for(const [i,change] of changes.entries())expect(rates[i]).toBeCloseTo(change/balance*100,8);
    return changes;
  };
  const original=await check(start);
  expect(original.some(v=>v<0)).toBeTruthy();
  expect(original.some(v=>v>0)).toBeTruthy();
  await page.locator('#real').check();
  await expect(page.locator('#portfolio-stress-change')).toContainText('Starting-year dollars (inflation-adjusted)');
  await expect.poll(async()=> (await traces(dollars))?.[0].x).not.toEqual(original);
  await check(start);
  await page.getByText('View stress values and dates',{exact:true}).click();
  await expect(page.locator('#portfolio-stress-change table')).toBeVisible();
  await expect(page.locator('#portfolio-stress-change table tbody tr')).toHaveCount(7);
  const exported=await csv(page,'Download stress changes','portfolio-stress-changes.csv');
  expect(exported).toContain('Change ($)');
  expect(exported).toContain('Period return (%)');
  expect(exported).toContain('Source updated');
  expect(exported).toContain('Starting-year dollars (inflation-adjusted)');
  await fits(page);
});
test('allocation comparison changes the exhibited target shares with the highlight choice',async({page})=>{
  await openView(page,'compare','Allocation comparison');
  const mix=chart(page,'Modeled target allocation shares');
  await page.locator('#highlight').selectOption('80/20');
  await expect.poll(async()=> (await traces(mix))?.map(t=>t.x[0])).toEqual([80,20,0]);
  await expect(page.locator('#portfolio-target-mix')).toContainText('not actual holdings');
  await expect(page.locator('#portfolio-target-mix table tbody tr')).toHaveCount(3);
  const exported=await csv(page,'Download modeled target allocation','portfolio-target-mix.csv');
  expect(exported).toContain('Target share (%)');
  expect(exported).toContain('Starting dollars ($)');
  await fits(page);
});
test('retirement shows actual historical paths and conserves modeled spending; supports a one-year plan',async({page})=>{
  await openView(page,'income','Retirement Income Stress Lab');
  const fan=chart(page,'Historical distribution of real year-end retirement balances');
  await expect(page.locator('#retirement-distribution')).toContainText('cannot estimate future probabilities');
  const period=Number(await page.locator('#income-end').inputValue())-Number(await page.locator('#income-start').inputValue())+1;
  const initial=await traces(fan);
  expect(initial.map(t=>t.name)).toEqual(['10th percentile','90th percentile','25th percentile','75th percentile','Median','Selected replay']);
  expect(initial[1].fill).toBe('tonexty');
  expect(initial[3].fill).toBe('tonexty');
  expect(initial.at(-1).x.length).toBe(period);
  for(let i=0;i<period;i++){
    const bounds=[initial[0].y[i],initial[2].y[i],initial[4].y[i],initial[3].y[i],initial[1].y[i]];
    expect(bounds.every(Number.isFinite)).toBeTruthy();
    expect(bounds).toEqual([...bounds].sort((a,b)=>a-b));
  }
  await page.getByText('View real year-end balance values',{exact:true}).click();
  await expect(page.locator('#retirement-distribution table:visible tbody tr')).toHaveCount(period);
  const exported=await csv(page,'Download real year-end balance paths','retirement-balance-distribution.csv');
  expect(exported).toContain('Historical starts');
  expect(exported).toContain('Selected market start');
  expect(exported).toContain('Source updated');
  await page.getByText('Show historical annual spending fan',{exact:true}).click();
  const spending=chart(page,'Historical distribution of real annual retirement spending');
  await expect(spending.locator('svg.main-svg').first()).toBeAttached();
  expect((await traces(spending)).at(-1).x.length).toBe(period);
  await page.getByText('Show household spending flow and values',{exact:true}).click();
  const flow=chart(page,'Reconciled modeled benefits and withdrawals funding essential and other spending');
  await expect(flow.locator('.sankey-link').first()).toBeAttached();
  const [{node,link}]=await traces(flow),hub=node.label.indexOf('Total spending');
  const inputs=link.value.reduce((sum,v,i)=>sum+(link.target[i]===hub?v:0),0);
  const outputs=link.value.reduce((sum,v,i)=>sum+(link.source[i]===hub?v:0),0);
  expect(inputs).toBeGreaterThan(0);
  expect(inputs).toBeCloseTo(outputs,8);
  expect(node.label.join(' ')).not.toContain('Unfunded');
  const flowCSV=await csv(page,'Download reconciled spending flows','retirement-spending-flows.csv');
  expect(flowCSV).toContain('Essential spending not funded (not a flow)');
  expect(flowCSV).toContain('Market start');
  await fits(page);
  // A one-year plan cannot have a filled time-series polygon. Confirm the
  // exhibits preserve actual bounds as vertical ranges and a selected point.
  const start=await page.locator('#income-start').inputValue();
  await page.locator('#income-end').fill(start);
  await page.locator('#income-end').press('Tab');
  await expect.poll(async()=> (await traces(fan))?.at(-1).x.length).toBe(1);
  const singleYear=await traces(fan);
  expect(singleYear[0].mode).toBe('lines+markers');
  expect(singleYear[0].x).toEqual([Number(start),Number(start)]);
  expect(singleYear.at(-1).mode).toBe('markers');
  await expect(page.locator('#retirement-distribution')).toContainText('vertical spans');
  await fits(page);
});
