import {publicationHeld} from './source-rights.js';

// Keep descriptive history separate from live model and watch inputs.
const series={
  BOPTEXP:['U.S. exports of goods and services','million USD, seasonally adjusted','BEA'],
  BOPTIMP:['U.S. imports of goods and services','million USD, seasonally adjusted','BEA'],
  RTWEXBGS:['Real broad dollar index','Jan 2006 = 100','Federal Reserve Board'],
  NCBCEPNW:['Market equity / net worth','% of net worth','Federal Reserve Board'],
  NCBCMDPNWMV:['Debt / net worth','% of net worth','Federal Reserve Board'],
  NCBCMDPMVCE:['Debt / market equity','% of market equity','Federal Reserve Board']
};
const stamp=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)?Date.parse(s):NaN;

export function historicalReading(catalog,id,now=Date.now()){
  if(catalog?.mode!=='scheduled'||!Object.hasOwn(series,id)||publicationHeld(id))return null;
  const row=catalog.reading_archive?.[id];
  if(!row||Object.keys(row).length!==5||!Number.isFinite(row.value)||row.value<0||
    !/^[a-f0-9]{64}$/.test(row.payload_sha256)||typeof row.observed!=='string')return null;
  const capture=stamp(row.generated),retrieved=stamp(row.retrieved),release=stamp(catalog.generated);
  const observed=Date.parse(row.observed),quarter=id.startsWith('NC');
  if(!(observed<=capture&&capture<release&&capture<=retrieved&&retrieved<=release&&
    retrieved-capture<=3600000&&release<=now+300000)||
    new Date(observed).toISOString().slice(0,10)!==row.observed)return null;
  if(quarter?!/-(03-31|06-30|09-30|12-31)$/.test(row.observed):
    (!row.value||!row.observed.endsWith('-01')||row.observed.slice(0,7)>=row.generated.slice(0,7)))return null;
  const [label,unit,publisher]=series[id];
  return {label,unit,publisher,id,value:row.value,observed:row.observed,retrieved:row.retrieved};
}

export function tradeHeading(trade,sources){
  const neutral='U.S. goods and services trade';
  const [exports,imports]=['exports','imports'].map(kind=>{
    const point=trade?.[kind]?.at(-1),source=sources.find(s=>s.id==='trade:'+kind);
    return source?.status==='current'&&!source.error&&source.latest_observation===point?.date&&
      /^\d{4}-(0[1-9]|1[0-2])-01$/.test(point?.date)&&Number.isFinite(point?.value_millions)?point:null;
  });
  if(!exports||!imports||exports.date!==imports.date)return neutral;
  const relation=exports.value_millions===imports.value_millions?'exports equal imports':
    exports.value_millions<imports.value_millions?'imports exceed exports':'exports exceed imports';
  return 'U.S. goods and services '+relation+' · '+exports.date.slice(0,7);
}
