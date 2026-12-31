// Descriptive same-session, same-report-quarter ratios from the already
// qualified fixed TWSE selection. No model, fitted line, ranking or forecast.
import {twseStatus,TWSE_METADATA,TWSE_LISTINGS} from './twse-valuation.js';

const emptyRows=status=>TWSE_LISTINGS.map(r=>({code:r.code,name:r.name,pe:null,pb:null,quarter:null,status}));
export function twseScatter(data,catalog,now=Date.now()){
  const withheld=status=>({trading:null,quarter:null,available:0,total:TWSE_LISTINGS.length,rows:emptyRows(status),points:[]});
  if(catalog?.mode!=='scheduled'||catalog.twse_valuation_schema!==1||!(/^[a-f0-9]{64}$/).test(catalog.release_id||'')||
    data?.generated!==catalog.generated)return withheld('Release unverified');
  let proof;
  try{proof=twseStatus(data,now,catalog.expires);}catch{return withheld('Source unverified');}
  if(!['within_window','partial'].includes(proof.status))return withheld(proof.status==='late'?'Outside update window':'Source unavailable');
  const valid=data.listings.filter(row=>row.listed&&Number.isFinite(row.pe)&&Number.isFinite(row.pb)&&row.report_quarter!==null);
  const quarter=valid.length?valid.map(row=>row.report_quarter).sort().at(-1):null;
  const rows=data.listings.map(r=>{
    const row={code:r.code,name:r.name,pe:null,pb:null,quarter:r.listed?r.report_quarter:null,status:'Paired multiples unavailable'};
    if(!r.listed)return {...row,status:'Listing unavailable'};
    if(!valid.includes(r))return row;
    if(r.report_quarter!==quarter)return {...row,status:'Different report quarter'};
    return {...row,pe:r.pe,pb:r.pb,status:'Comparable'};
  });
  const accepted=rows.filter(r=>r.status==='Comparable');
  // Coincident coordinates share one label, not three indistinguishable markers.
  const grouped=new Map();
  for(const r of accepted){
    const key=JSON.stringify([r.pe,r.pb]);
    if(!grouped.has(key))grouped.set(key,{pe:r.pe,pb:r.pb,codes:[],names:[]});
    const p=grouped.get(key);p.codes.push(r.code);p.names.push(r.name);
  }
  return {trading:data.trading_date,quarter,available:accepted.length,total:rows.length,rows,
    points:accepted.length>=2?[...grouped.values()]:[]};
}

export function twseScatterRows(model){
  return model.rows.map(r=>({
    'TWSE code':r.code,Issuer:r.name,'P/E (times)':r.pe,'P/B (times)':r.pb,
    'Trading date':model.trading,'Report quarter':r.quarter,'Scatter report quarter':model.quarter,
    Status:r.status,Source:TWSE_METADATA.source_url,Dataset:TWSE_METADATA.dataset_url,
    License:TWSE_METADATA.license_url,Attribution:TWSE_METADATA.attribution,
  }));
}
