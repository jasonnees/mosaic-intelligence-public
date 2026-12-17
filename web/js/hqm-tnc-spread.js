// Dated, publisher-derived research exhibit. Not an automatically refreshed feed.
// The underlying workbooks and security-level inputs are deliberately not stored.
export const HQM_TNC_SOURCE=Object.freeze({
  checked:'2026-12-16',
  hqm:Object.freeze({url:'https://home.treasury.gov/system/files/226/hqmeom_24_28.xls',sha256:'b87130e49820b895742d21767f9771799c631cc4e92e4504ac5159a564385a01',bytes:73216}),
  tnc:Object.freeze({url:'https://home.treasury.gov/system/files/226/tnceom_23_27.xlsx',sha256:'a0026be23ada7969260119ff8429224bd80ff2dd87bd5c3c456fc252f2df9031',bytes:45419}),
  method:'https://home.treasury.gov/system/files/226/The-XRM-Yield-Curve-Methodology.pdf'
});
export const HQM_TNC_MATURITIES=Object.freeze([5,10,20,30]);
// Month-end date as published (YYYY-MM); four spreads in whole basis points.
export const HQM_TNC_EXHIBIT=Object.freeze({
  latestHQM:Object.freeze([543,588,635,675]),
  latestTNC:Object.freeze([477,493,554,539]),
  rows:Object.freeze([
    ["2024-03",53,99,80,94],
    ["2024-04",50,94,80,97],
    ["2024-05",50,92,78,101],
    ["2024-06",57,99,88,108],
    ["2024-07",59,100,89,109],
    ["2024-08",58,99,87,107],
    ["2024-09",56,93,81,96],
    ["2024-10",50,87,79,95],
    ["2024-11",48,84,77,95],
    ["2024-12",48,78,77,93],
    ["2025-01",49,82,78,97],
    ["2025-02",56,92,85,106],
    ["2025-03",63,96,94,110],
    ["2025-04",72,100,97,114],
    ["2025-05",59,86,84,106],
    ["2025-06",58,82,80,99],
    ["2025-07",52,77,76,93],
    ["2025-08",56,79,73,96],
    ["2025-09",51,74,70,90],
    ["2025-10",54,77,75,100],
    ["2025-11",56,76,74,100],
    ["2025-12",51,74,73,100],
    ["2026-01",47,71,70,96],
    ["2026-02",57,82,82,115],
    ["2026-03",60,81,83,109],
    ["2026-04",53,75,74,107],
    ["2026-05",48,71,66,99],
    ["2026-06",51,77,72,108],
    ["2026-07",55,80,76,125],
    ["2026-08",55,84,75,125],
    ["2026-09",58,84,77,122],
    ["2026-10",65,92,81,136],
    ["2026-11",66,95,81,136]
  ].map(Object.freeze))
});

// The latest monthly row is compared with the prior 32 complete months.
// Both curves publish spot-yield percentages to 2 decimals; convert the
// selected values to integer basis points before subtraction.
export function hqmTncSpread(exhibit=HQM_TNC_EXHIBIT){
  if(!exhibit||Object.keys(exhibit).length!==3||!['latestHQM','latestTNC','rows'].every(k=>Object.hasOwn(exhibit,k)))return null;
  const {latestHQM,latestTNC,rows}=exhibit;
  const validRate=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000;
  const validSpread=v=>Number.isSafeInteger(v)&&Math.abs(v)<=10000;
  if(![latestHQM,latestTNC].every(r=>Array.isArray(r)&&r.length===4&&r.every(validRate))
    ||!Array.isArray(rows)||rows.length!==33)return null;
  for(let i=0;i<rows.length;i++){
    const index=2+i,year=2024+Math.floor(index/12),month=String(index%12+1).padStart(2,'0'),r=rows[i];
    if(!Array.isArray(r)||r.length!==5||r[0]!==year+'-'+month||!r.slice(1).every(validSpread))return null;
  }
  const latest=rows.at(-1);
  if(!latestHQM.every((v,i)=>v-latestTNC[i]===latest[i+1]))return null;
  const prior=rows.slice(0,-1),n=prior.length;
  const readings=HQM_TNC_MATURITIES.map((years,i)=>{
    const sorted=prior.map(r=>r[i+1]).sort((a,b)=>a-b),current=latest[i+1];
    return {years,hqm:latestHQM[i]/100,tnc:latestTNC[i]/100,current,
      median:(sorted[n/2-1]+sorted[n/2])/2,
      percentile:100*(sorted.filter(v=>v<current).length+0.5*sorted.filter(v=>v===current).length)/n};
  });
  return {latestMonth:latest[0],firstMonth:rows[0][0],priorEnd:prior.at(-1)[0],n,coverage:rows.length,readings};
}
