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
