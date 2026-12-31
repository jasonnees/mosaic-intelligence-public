// Schematic regional map of already released BIS WS_TC 2.0 observations.
// Compare the newest qualified current quarter only, never a mixed vintage.
import {contextMetricStatus} from './household.js';

export const SOVEREIGN_REGIONS=[
  {name:'North America',countries:[['CA','Canada'],['US','United States']]},
  {name:'Europe',countries:[['GB','United Kingdom'],['DE','Germany'],['FR','France']]},
  {name:'Asia-Pacific',countries:[['CN','China'],['JP','Japan'],['AU','Australia']]},
];
export const SOVEREIGN_BANDS=[
  {id:'under50',label:'Under 50%'},
  {id:'under100',label:'50 to <100%'},
  {id:'under150',label:'100 to <150%'},
  {id:'under200',label:'150 to <200%'},
  {id:'over200',label:'200% and above'},
  {id:'missing',label:'Not comparable'},
];
const COUNTRIES=SOVEREIGN_REGIONS.flatMap(r=>r.countries.map(([code,name])=>({region:r.name,code,name})));
const PUBLISHER='Bank for International Settlements (BIS)';
const sourceUrl=code=>'https://data.bis.org/topics/TOTAL_CREDIT/BIS%2CWS_TC%2C2.0/Q.'+code+'.G.A.N.770.A';
const HOUR=3600000;
function stamp(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
  const day=new Date(value.slice(0,10)+'T00:00:00Z'),instant=Date.parse(value);
  return Number.isFinite(+day)&&day.toISOString().slice(0,10)===value.slice(0,10)&&Number.isFinite(instant)?instant:null;
}
function quarterEnd(value){
  if(typeof value!=='string'||!/^\d{4}-(?:03-31|06-30|09-30|12-31)$/.test(value))return false;
  const d=new Date(value+'T00:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===value;
}
function band(value){
  if(value===null)return 'missing';
  return value<50?'under50':value<100?'under100':value<150?'under150':value<200?'under200':'over200';
}
export function sovereignMap(data,catalog,now=new Date()){
  const clock=+new Date(now),generated=stamp(catalog?.generated),expires=stamp(catalog?.expires);
  const validSnapshot=catalog?.mode==='scheduled'&&data?.schema===1&&data.generated===catalog.generated&&
    ['BIS API v2','BIS compact bulk'].includes(data.transport)&&
    Number.isFinite(clock)&&generated!==null&&expires!==null&&generated<=clock+300000&&
    expires>=clock&&expires>generated&&expires-generated<=36*HOUR;
  const metrics=Array.isArray(data?.metrics)?data.metrics:[];
  const rows=COUNTRIES.map(country=>{
    const row={...country,source:sourceUrl(country.code),value:null,date:null,status:'No verified current reading',band:'missing'};
    if(!validSnapshot)return {...row,status:'Snapshot or source unverified or expired'};
    const matches=metrics.filter(m=>m?.id===country.code);
    if(matches.length!==1)return {...row,status:matches.length?'Duplicate source record':'Country unavailable'};
    const m=matches[0],retrieved=stamp(m.retrieved);
    if(m.name!==country.name||m.publisher!==PUBLISHER||m.source_url!==row.source||
      m.unit!=='% of GDP'||m.denominator!=='General government gross core debt / GDP'||m.cadence!=='Quarterly'||
      m.freshness_budget_days!==210||m.error||!(/^[a-f0-9]{64}$/).test(m.source_sha256||'')||
      retrieved===null||retrieved<generated||retrieved>clock+300000)return row;
    if(m.status!=='current'||contextMetricStatus(m,catalog.generated,new Date(clock))!=='current')
      return {...row,status:'Not current'};
    const last=Array.isArray(m.points)?m.points.at(-1):null;
    if(!quarterEnd(m.latest_observation)||last?.date!==m.latest_observation||!Number.isFinite(last.value)||last.value<0||
      Date.parse(last.date+'T00:00:00Z')>generated)return {...row,status:'Final quarter unverified'};
    let prior=null;
    for(const p of m.points){
      if(!quarterEnd(p?.date)||prior&&p.date<=prior||p.value!==null&&(!Number.isFinite(p.value)||p.value<0))
        return {...row,status:'Quarter history unverified'};
      if(prior){
        const month=d=>12*Number(d.slice(0,4))+Number(d.slice(5,7));
        if(month(p.date)-month(prior)!==3)return {...row,status:'Quarter history unverified'};
      }
      prior=p.date;
    }
    return {...row,value:last.value,date:last.date,status:'Verified',digest:m.source_sha256,retrieved:m.retrieved};
  });
  const candidates=rows.filter(r=>r.status==='Verified');
  // One governed release uses one response/archive and retrieval. Never combine
  // observations claiming different capture identities into one exhibit.
  const coherent=new Set(candidates.map(r=>r.digest+'|'+r.retrieved)).size<=1;
  const date=coherent&&candidates.length?candidates.map(r=>r.date).sort().at(-1):null;
  const tiles=rows.map(({digest,retrieved,...row})=>{
    if(row.status!=='Verified')return row;
    if(!coherent)return {...row,date:null,value:null,status:'Source capture mismatch'};
    if(row.date!==date)return {...row,value:null,status:'Different latest quarter'};
    return {...row,band:band(row.value)};
  });
  return {date,tiles,available:tiles.filter(r=>r.value!==null).length,total:COUNTRIES.length,transport:validSnapshot?data.transport:null};
}

export function sovereignMapRows(model){
  return model.tiles.map(r=>({
    Region:r.region,Economy:r.name,Country:r.code,'Debt / GDP (%)':r.value,
    'Map quarter end':model.date,'Latest verified quarter end':r.date,Status:r.status,
    Publisher:PUBLISHER,Dataset:'WS_TC 2.0 · Q.'+r.code+'.G.A.N.770.A',
    Transport:model.transport,Source:r.source,
  }));
}
