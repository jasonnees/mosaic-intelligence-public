export const COUNTRIES={USA:'United States',WLD:'World',JPN:'Japan',DEU:'Germany',GBR:'United Kingdom',CHN:'China',IND:'India'};
const START=1975;
export const SOURCE={publisher:'World Bank World Development Indicators (WDI)',original_source:'World Federation of Exchanges (WFE)',indicator:'CM.MKT.LCAP.GD.ZS',name:'Market capitalization of listed domestic companies (% of GDP)',unit:'% of GDP',frequency:'annual',url:'https://api.worldbank.org/v2/country/USA;WLD;JPN;DEU;GBR;CHN;IND/indicator/CM.MKT.LCAP.GD.ZS?format=json&per_page=500',metadata_url:'https://databank.worldbank.org/metadataglossary/world-development-indicators/series/CM.MKT.LCAP.GD.ZS',license:'CC BY 4.0',license_url:'https://datacatalog.worldbank.org/public-licenses#cc-by',terms_url:'https://www.worldbank.org/ext/en/legal/terms-conditions/datasets',countries:COUNTRIES,first_year:START};
const ERROR='Official WDI source unavailable or not verified.',OFFLINE='Offline preview; source not fetched.';
const same=(a,b)=>b&&typeof b==='object'?a&&typeof a==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.entries(b).every(([k,v])=>same(a[k],v)):a===b;
function day(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw Error('Invalid source date');return Date.parse(v);}
function stamp(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Invalid source timestamp');day(v.slice(0,10));return Date.parse(v);}
// Keep annual historical values visible, but never silently accept unknown or
// inconsistent catalog expiry as a verified current snapshot.
export function equitySizeSnapshotStatus(catalog,now=new Date()){
  try{
    const generated=stamp(catalog.generated),expires=stamp(catalog.expires),current=now.getTime(),hour=3600000;
    if(!Number.isFinite(current)||generated>current+5*60000||expires<=generated||expires>generated+36*hour+60000)return 'unverified';
    return current>expires||current-generated>36*hour?'expired':'within-window';
  }catch(e){return 'unverified';}
}
export function equitySizeSummary(data,now=new Date()){
  if(data?.schema!==1||!same(data.source,SOURCE)||!Array.isArray(data.points))throw Error('Invalid WDI source');
  const generation=stamp(data.generated),current=now.getTime(),expected=now.getUTCFullYear()-1;
  if(generation>current+5*60000)throw Error('Invalid WDI generation');
  const points=data.points,codes=Object.keys(COUNTRIES);
  if(!points.length){if(![ERROR,OFFLINE].includes(data.error)||['retrieved','source_collection_updated','sha256'].some(k=>data[k]!==null))throw Error('Unverified source evidence');return {expected,unavailable:true,rows:[]};}
  const checked=stamp(data.retrieved);
  if(data.error!==null||typeof data.sha256!=='string'||!/^[a-f0-9]{64}$/.test(data.sha256)||checked<generation||checked>current+5*60000||day(data.source_collection_updated)>day(data.generated.slice(0,10)))throw Error('Invalid WDI source evidence');
  if(points.length!==Number(data.generated.slice(0,4))-START||points.some((p,i)=>p.year!==START+i||Object.keys(p).length!==codes.length+1||codes.some(c=>p[c]!==null&&!(typeof p[c]==='number'&&Number.isFinite(p[c])&&p[c]>=0))))throw Error('Invalid WDI years or values');
  const common=points.find(p=>p.year===expected);
  const rows=codes.map(cid=>{
    const latest=points.findLast(p=>p[cid]!==null);
    // Only explicit trailing nulls in the verified response are missing years.
    // A calendar rollover can make the expected year newer than this snapshot.
    const trailingMissing=points.filter(p=>p[cid]===null && (!latest||p.year>latest.year));
    return {cid,name:COUNTRIES[cid],common:common?.[cid]??null,latestYear:latest?.year??null,latestValue:latest?.[cid]??null,
      missingFrom:trailingMissing[0]?.year??null,missingThrough:trailingMissing.at(-1)?.year??null};
  });
  return {expected,unavailable:false,rows,snapshotThrough:points.at(-1).year};
}
