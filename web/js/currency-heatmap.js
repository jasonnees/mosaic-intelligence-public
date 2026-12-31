// Release 4 heatmap derives from the governed Macro Watch snapshot only.
// Source watches and their exact published comparison dates are cross-checked
// against the already-released USD-normalized histories; missing is never zero.
import {assessPublication,isEcbBusinessDay} from './ecb-calendar.js';

export const CURRENCY_HEATMAP_CODES=Object.freeze(['USD','JPY','GBP','CHF','CNY','AUD','TRY','BRL','ZAR','INR','MXN','KRW']);
const HORIZONS=[30,90];
const DAY=86400000;
const ECB='https://data-api.ecb.europa.eu/service/data/EXR/D.';
const day=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value&&isEcbBusinessDay(date)?+date:null;
};
function stamp(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
  const d=new Date(value.slice(0,10)+'T00:00:00Z'),instant=Date.parse(value);
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===value.slice(0,10)&&Number.isFinite(instant)?instant:null;
}
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
function unique(items,key,value){
  const matches=Array.isArray(items)?items.filter(item=>item?.[key]===value):[];
  return matches.length===1?matches[0]:null;
}
function history(points,observed){
  if(!Array.isArray(points)||!points.length)return null;
  let last=-Infinity;
  for(const p of points){
    const when=day(p?.date);
    if(when===null||when<=last||!Number.isFinite(p.value)||p.value<=0)return null;
    last=when;
  }
  return points.at(-1).date===observed?points:null;
}
const emptyCell=(h,status)=>({h,value:null,from:null,to:null,status});
export function currencyHeatmap(data,catalog,sources,signals,now=new Date()){
  const current=+new Date(now),generated=stamp(catalog?.generated),expires=stamp(catalog?.expires);
  const snapshotValid=catalog?.mode==='scheduled'&&data?.generated===catalog.generated&&generated!==null&&expires!==null&&
    Number.isFinite(current)&&generated<=current+300000&&expires>=current&&expires>generated&&expires-generated<=36*3600000;
  const rows=CURRENCY_HEATMAP_CODES.map(code=>{
    const quote=code==='USD'?'EUR per USD':code+' per USD';
    const sourceUrl=ECB+code+'.EUR.SP00.A';
    const row={code,quote,sourceUrl,cells:HORIZONS.map(h=>emptyCell(h,'Current source unavailable'))};
    if(!snapshotValid){row.cells=HORIZONS.map(h=>emptyCell(h,'Snapshot unverified or expired'));return row;}
    const source=unique(sources,'id','currency:'+code),signal=unique(signals,'id',code);
    if(source?.status!=='current'||source.retrieval_status!=='success'||source.publisher!=='European Central Bank'||
      source.source_url!==sourceUrl||source.freshness_budget_days!==5||signal?.data_status!=='current'||
      signal.source_id!==source.id||signal.quote!==quote||signal.observed_at!==source.latest_observation)return row;
    const observed=day(signal.observed_at);
    const publication=assessPublication(source,new Date(current));
    const age=observed===null?Infinity:Math.floor((current-observed)/DAY);
    if(publication.publication_status!=='current'||observed===null||age<0||age>5)return row;
    const points=history(data.series?.currencies?.[code],signal.observed_at);
    if(!points||!near(signal.latest,points.at(-1).value)){
      row.cells=HORIZONS.map(h=>emptyCell(h,'Comparison history unverified'));return row;
    }
    row.cells=HORIZONS.map(h=>{
      const target=observed-h*DAY;
      const prior=points.findLast(p=>day(p.date)<=target);
      if(!prior||target-day(prior.date)>5*DAY||signal.comparison_dates?.[String(h)]!==prior.date)
        return emptyCell(h,'Comparison unavailable');
      const value=(points.at(-1).value/prior.value-1)*100;
      if(!Number.isFinite(value)||!near(value,signal['change_'+h+'d_pct']))return emptyCell(h,'Comparison unverified');
      return {h,value:Object.is(value,-0)?0:value,from:prior.date,to:signal.observed_at,status:'Verified'};
    });
    return row;
  });
  const observed=rows.flatMap(r=>r.cells).filter(c=>c.value!==null);
  return {rows,available:observed.length,total:CURRENCY_HEATMAP_CODES.length*HORIZONS.length,
    magnitude:Math.max(1,...observed.map(c=>Math.abs(c.value)))};
}

export function currencyHeatmapRows(model){
  return model.rows.flatMap(row=>row.cells.map(cell=>({
    Currency:row.code,Quote:row.quote,'Target horizon (days)':cell.h,'Change (%)':cell.value,
    'Comparison date':cell.from,'Observation date':cell.to,Status:cell.status,
    Publisher:'European Central Bank',Source:row.sourceUrl,
  })));
}
