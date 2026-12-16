// Independently qualified, frozen author-derived aggregates. Not a scheduled
// market feed; no raw workbook, underlying company data, or index series.
export const ANNUAL_SOURCE = Object.freeze({
  attribution:'Aswath Damodaran, NYU Stern',
  archive:'https://pages.stern.nyu.edu/~adamodar/New_Home_Page/dataarchived.html',
  method:'https://pages.stern.nyu.edu/~adamodar/pdfiles/papers/multiples.pdf',
  rights:'https://aswathdamodaran.blogspot.com/2026/01/data-update-1-for-2026-push-and-pull-of.html',
  checked:'2026-12-16',
});
export const ANNUAL_ROWS = Object.freeze([
  {"date":"2023-01-05","firms":7165,"multiple":19.859941551758705,"source":"https://pages.stern.nyu.edu/~adamodar/pc/archives/pedata22.xls","sha256":"879cc6710f4c9d545eb7f5f0c190463f637c8c796d1b3909288925f7c655b296","bytes":62464},
  {"date":"2024-01-05","firms":6481,"multiple":29.340768012728674,"source":"https://pages.stern.nyu.edu/~adamodar/pc/archives/pedata23.xls","sha256":"218bfb8cc2083d47062f868894cb6fb966fa1af9c3e9b92ceb27502f428da263","bytes":62464},
  {"date":"2025-01-05","firms":6062,"multiple":32.70109629763277,"source":"https://pages.stern.nyu.edu/~adamodar/pc/archives/pedata24.xls","sha256":"e4e596e7ec125890c53a5d358a45a37e9f22ae27949b8df1314fd06ca180ab20","bytes":62464},
  {"date":"2026-01-05","firms":5994,"multiple":34.21901693603695,"source":"https://pages.stern.nyu.edu/~adamodar/pc/archives/pedata25.xls","sha256":"c861bae87c6c5292165661731dcc9c67ade3dc6468d18cdd93e4392fbfc3ffdc","bytes":61952},
].map(Object.freeze));

// This fixed subset has exact common row/column definitions. Do not extend the
// archive without requalifying the source scope, dates and workbook headings.
export function annualEarningsArchive(rows=ANNUAL_ROWS) {
  if(!Array.isArray(rows)||rows.length!==4)return null;
  const expectedKeys=['date','firms','multiple','source','sha256','bytes'];
  for(let i=0;i<rows.length;i++){
    const r=rows[i],year=2023+i;
    if(!r||typeof r!=='object'||Object.keys(r).length!==expectedKeys.length||!expectedKeys.every(k=>Object.hasOwn(r,k))
      ||r.date!==year+'-01-05'||!Number.isSafeInteger(r.firms)||r.firms<1
      ||!Number.isFinite(r.multiple)||r.multiple<=0
      ||r.source!=='https://pages.stern.nyu.edu/~adamodar/pc/archives/pedata'+(year-2001)+'.xls'
      ||typeof r.sha256!=='string'||!/^[0-9a-f]{64}$/.test(r.sha256)
      ||!Number.isSafeInteger(r.bytes)||r.bytes<1)return null;
  }
  return rows;
}
