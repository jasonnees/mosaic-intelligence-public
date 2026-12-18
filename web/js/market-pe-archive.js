// Securities and Futures Bureau, Financial Supervisory Commission, Executive Yuan, R.O.C.
// 2026 · 各國證券市場本益比比較t36 · https://data.gov.tw/dataset/103937
// Public reuse subject to the Open Government Data License, version 1.0
// https://data.gov.tw/license · Mosaic translates and transposes the table for display.
export const MARKET_PE_SOURCE=Object.freeze({
  agency:'Securities and Futures Bureau, Financial Supervisory Commission, Executive Yuan, R.O.C.',
  title:'各國證券市場本益比比較t36',dataset:'https://data.gov.tw/dataset/103937',
  csv:'https://stat.fsc.gov.tw/api/v1/public/datasets/103937/export',
  license:'https://data.gov.tw/license',english:'https://data.gov.tw/en/license',
  announcement:'2026-06-22',retrieved:'2026-12-18',bytes:325,
  sha256:'4072279f758a2dc46481272e4705379415cf513ff7701a60ed268710ec41e583'
});

// Fixed UTF-8 export, including BOM and final LF. A new release needs a
// fresh source, field and rights review. Do not follow the rolling URL here.
export const MARKET_PE_CSV='\uFEFF'+`上海,倫敦,公告日期,年月,新加坡,日本,深圳,紐約,臺灣,那斯達克,韓國,香港
17.09,17.72,20260622,202602,15.25,21.8,34.42,27.46,27.46,24.73,26.04,15.61
16.1,16.67,20260622,202603,14.95,19.2,30.32,26.24,24.18,21.86,21.01,13.36
16.97,16.51,20260622,202604,15.69,20.4,32.68,27.56,29.25,15.56,27.36,13.3
`;
const labels=Object.freeze({
  上海:'Shanghai',倫敦:'London',新加坡:'Singapore',日本:'Japan',深圳:'Shenzhen',
  紐約:'New York',臺灣:'Taiwan',那斯達克:'Nasdaq',韓國:'Korea',香港:'Hong Kong'
});

export async function marketPeArchive(csv=MARKET_PE_CSV){
  // Only parse the precise reviewed bytes. No general CSV import.
  try{
    if(typeof csv!=='string')return null;
    const bytes=new TextEncoder().encode(csv);
    if(bytes.length!==MARKET_PE_SOURCE.bytes)return null;
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
    if(hex!==MARKET_PE_SOURCE.sha256)return null;
    const [header,...data]=csv.trim().split('\n').map(line=>line.split(','));
    const markets=header.filter(field=>Object.hasOwn(labels,field));
    if(markets.length!==10||data.length!==3||data.some((row,i)=>
      row[header.indexOf('公告日期')]!==MARKET_PE_SOURCE.announcement.replaceAll('-','')||
      row[header.indexOf('年月')]!==['202602','202603','202604'][i]))return null;
    return markets.map(field=>({market:labels[field],values:data.map(row=>Number(row[header.indexOf(field)]))}));
  }catch{return null;}
}
