export const REAL_DOLLAR_SOURCE=Object.freeze({
  publisher:'Board of Governors of the Federal Reserve System (US)',
  distributor:'FRED, Federal Reserve Bank of St. Louis',
  series_id:'RTWEXBGS',url:'https://fred.stlouisfed.org/series/RTWEXBGS',
  csv_url:'https://fred.stlouisfed.org/graph/fredgraph.csv?id=RTWEXBGS',
  unit:'Index Jan 2006=100',frequency:'monthly',seasonal_adjustment:'not seasonally adjusted',
  method_url:'https://www.federalreserve.gov/releases/H10/summary/default.htm',
  reuse:'Public Domain: Citation Requested',history_from:'2006-01-01',freshness_budget_days:70
});
const SOURCE=REAL_DOLLAR_SOURCE,DAY=86400000,HOUR=3600000,MAX_MONTHS=1200;
const {csv_url,...commonSource}=SOURCE;
const API_SOURCE=Object.freeze({...commonSource,api_url:'https://api.stlouisfed.org/fred/series/observations'});
function day(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw Error('Invalid date');
  return Date.parse(v);
}
function stamp(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Invalid timestamp');
  day(v.slice(0,10));return Date.parse(v);
}
function publisherDay(v){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(v);
  const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;
}
function sourceMatches(source){
  return !!source&&[SOURCE,API_SOURCE].some(expected=>Object.keys(source).length===Object.keys(expected).length
    &&Object.entries(expected).every(([k,v])=>source[k]===v));
}
function period(i){return new Date(Date.UTC(2006, i, 1)).toISOString().slice(0,10);}
const unavailable=reason=>({status:'unavailable',reason,latest:null,age:null,missing:null,benchmark:null,yearChange:null,prior:null});
function snapshotStatus(catalog,now){
  try{
    const generation=stamp(catalog.generated),expires=stamp(catalog.expires),current=now.getTime();
    if(!Number.isFinite(current)||generation>current+300000||expires<=generation||expires-generation>36*HOUR+60000)return 'unverified';
    return current>expires||current-generation>36*HOUR?'expired':'within-window';
  }catch(e){return 'unverified';}
}
/** Prior monthly levels use every period from January 2006 through the month
 * before the most recently returned reference month. Missing months invalidate
 * the rank; the exact twelve-month base is never substituted. */
export function realDollarSummary(data,catalog,now=new Date()){
  try{
    const generation=stamp(data.generated),current=now.getTime();
    if(Object.keys(data).length!==7||!['schema','generated','source','retrieved','sha256','error','points'].every(k=>Object.hasOwn(data,k))||data.schema!==1||data.generated!==catalog?.generated||!sourceMatches(data.source)||
       !Number.isFinite(current)||generation>current+300000||!Array.isArray(data.points)||data.points.length>MAX_MONTHS)throw Error('Invalid source or release');
    const points=data.points,snapshot=snapshotStatus(catalog,now);
    if(!points.length){
      if(!['Offline preview; source not fetched.','Official FRED source unavailable or not verified.'].includes(data.error)||
          data.retrieved!==null||data.sha256!==null)throw Error('Unverified observations');
      return {...unavailable('Official real dollar observations unavailable or unverified.'),snapshot};
    }
    const checked=stamp(data.retrieved);
    if(data.error!==null||typeof data.sha256!=='string'||!/^[0-9a-f]{64}$/.test(data.sha256)||checked<generation||checked>current+300000)throw Error('Invalid source evidence');
    const completedBefore=publisherDay(generation).slice(0,7)+'-01';
    if(points.some((p,i)=>!p||Object.keys(p).length!==2||p.date!==period(i)||p.date>=completedBefore||
       !(p.value===null||(Number.isFinite(p.value)&&p.value>0)))||!points.some(p=>p.value!==null))throw Error('Invalid monthly series');
    const latest=points.at(-1),latestActual=points.findLast(p=>p.value!==null),today=day(publisherDay(current));
    const age=(today-day(latestActual.date))/DAY,referenceAge=(today-day(latest.date))/DAY;
    const missing=points.filter(p=>p.value===null).length,prior=points.length>=13?points.at(-13):null;
    const exactChange=latest.value!==null&&prior?.value!=null?100*(latest.value/prior.value-1):null;
    if(exactChange!==null&&!Number.isFinite(exactChange))throw Error('Invalid annual change');
    const status=age>SOURCE.freshness_budget_days?'late':missing||points.length<13?'partial':'within_window';
    const fresh=snapshot==='within-window'&&status!=='late';
    let benchmark=null,yearChange=null;
    if(fresh&&status==='within_window'){
      const values=points.slice(0,-1).map(p=>p.value).sort((a,b)=>a-b),n=values.length,mid=Math.floor(n/2);
      benchmark={n,start:points[0].date,end:points.at(-2).date,
        median:n%2?values[mid]:values[mid-1]/2+values[mid]/2,
        percentile:100*(values.filter(v=>v<latest.value).length+0.5*values.filter(v=>v===latest.value).length)/n};
    }
    if(fresh)yearChange=exactChange;
    return {status,snapshot,latest,latestActual,age,referenceAge,missing,benchmark,yearChange,prior};
  }catch(e){return unavailable('Official real dollar observations or source evidence could not be verified.');}
}
