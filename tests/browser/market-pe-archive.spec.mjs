import {test,expect,openView} from './fixtures.mjs';

test('fixed P/E archive keeps limitations, source order, attribution and license in view',async({page},testInfo)=>{
  const external=[];
  page.on('request',request=>{if(new URL(request.url()).hostname.endsWith('.gov.tw'))external.push(request.url());});
  await openView(page,'valuation','Corporate valuation');
  const panel=page.getByRole('region',{name:'Historical market P/E ratios'});
  await expect(panel.getByRole('heading')).toContainText('February–April 2026');
  await expect(panel.locator('.notice')).toContainText('Historical data only');
  await expect(panel.locator('.notice')).toContainText('weighting method or earnings period');
  expect(await panel.evaluate(el=>!!(el.querySelector('.notice').compareDocumentPosition(el.querySelector('table'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(panel.getByRole('columnheader')).toHaveText(['Market','Feb','Mar','Apr']);
  await expect(panel.getByRole('rowheader')).toHaveText(['Shanghai','London','Singapore','Japan','Shenzhen','New York','Taiwan','Nasdaq','Korea','Hong Kong']);
  const taiwan=panel.getByRole('row').filter({hasText:'Taiwan'});
  await expect(taiwan.getByRole('cell')).toHaveText(['27.46×','24.18×','29.25×']);
  await expect(panel.getByRole('row').filter({hasText:'Hong Kong'}).getByRole('cell')).toHaveText(['15.61×','13.36×','13.30×']);
  await expect(panel).toContainText('Securities and Futures Bureau, Financial Supervisory Commission, Executive Yuan, R.O.C. (2026)');
  await expect(panel).toContainText('dataset 103937, first listed in 2019');
  await expect(panel).toContainText('announced Jun 22, 2026');
  await expect(panel).toContainText('Mosaic translated the labels');
  for(const [name,href] of [['各國證券市場本益比比較t36','https://data.gov.tw/dataset/103937'],
    ['Open Government Data License, version 1.0','https://data.gov.tw/license'],['English terms','https://data.gov.tw/en/license']]){
    const link=panel.getByRole('link',{name,exact:true});
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href',href);
  }
  await page.screenshot({path:testInfo.outputPath('market-pe.png'),fullPage:true});
  await panel.getByText('Archive and source file',{exact:true}).click();
  await expect(panel).toContainText('4072279f758a2dc46481272e4705379415cf513ff7701a60ed268710ec41e583');
  await expect(panel.getByRole('link',{name:'agency CSV'})).toHaveAttribute('href','https://stat.fsc.gov.tw/api/v1/public/datasets/103937/export');
  await page.getByLabel('History',{exact:true}).selectOption('1');
  await expect(page).toHaveURL(/years=1/);
  await expect(taiwan.getByRole('cell')).toHaveText(['27.46×','24.18×','29.25×']);
  expect(external).toEqual([]);
});

test('a modified archived multiple suppresses the entire market table',async({page})=>{
  await page.route('**/js/market-pe-archive.js',async route=>{
    const response=await route.fetch(),body=await response.text();
    await route.fulfill({response,body:body.replace('15.56','15.57')});
  });
  await openView(page,'valuation','Corporate valuation');
  const panel=page.getByRole('region',{name:'Historical market P/E ratios'});
  await expect(panel.locator('.notice')).toContainText('could not be verified');
  await expect(panel.getByRole('table')).toHaveCount(0);
  await expect(panel.getByRole('link',{name:'English terms'})).toBeVisible();
});
