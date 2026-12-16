const FIRST='2008-09-01',MODEL_FIRST='2016-01-01',DAY=86400000,SNAPSHOT_WINDOW=36*3600000;
export const ERP_METADATA=Object.freeze({
  source_url:'https://pages.stern.nyu.edu/~adamodar/New_Home_Page/home.htm',
  download_url:'https://pages.stern.nyu.edu/~adamodar/pc/implprem/ERPbymonth.xlsx',
  rights_url:'https://aswathdamodaran.blogspot.com/2026/01/data-update-1-for-2026-push-and-pull-of.html',
  usage_url:'https://pages.stern.nyu.edu/adamodar/New_Home_Page/datahistory.html',
  attribution:'Aswath Damodaran, NYU Stern School of Business; published monthly implied equity risk premium estimates.',
  reuse:'Author states in his January 9, 2026 data update that his data are public domain and permission is not needed; only his calculated sustainable-payout ERP values are published here, not the underlying vendor data or workbook.',
  method:'S&P 500 implied equity risk premium from the author’s trailing-12-month sustainable-payout method. The estimate uses a discounted future cash-flow model incorporating dividends, buybacks, assumed growth and a Treasury risk-free rate. It is a model-implied excess required return, not an observed investment return, guaranteed premium, trading signal, or Mosaic return forecast. No alternative ERP methods are spliced.',
  cadence:'Monthly, start-of-month estimate; publication time not verified',unit:'%',age_budget_days:40
});
function nextMonth(day){
  const d=new Date(day);d.setUTCMonth(d.getUTCMonth()+1);return d.toISOString().slice(0,10);
}
function timestamp(value){
  if(typeof value!=='string')return NaN;
  const m=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
  if(!m||Number(m[2])>23||Number(m[3])>59||Number(m[4])>59||(m[5]!==undefined&&(Number(m[5])>23||Number(m[6])>59)))return NaN;
  const day=Date.parse(m[1]+'T00:00:00Z');
  if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==m[1])return NaN;
  return Date.parse(value);
}
const invalid=()=>{throw new Error('Unverified implied ERP model history');};
export function erpSummary(payload,catalog,now=new Date()){
  const time=now instanceof Date?now.getTime():NaN,generated=timestamp(payload?.generated),expires=timestamp(catalog?.expires);
  const fields=['schema','generated',...Object.keys(ERP_METADATA),'points','retrieved','source_sha256','error'];
  if(!payload||Object.keys(payload).length!==fields.length||fields.some(k=>!Object.hasOwn(payload,k))||
    payload.schema!==1||payload.generated!==catalog?.generated||!Number.isFinite(time)||!Number.isFinite(generated)||generated>time+300000||
    Object.entries(ERP_METADATA).some(([k,v])=>payload[k]!==v)||!Array.isArray(payload.points))return invalid();
  if(payload.error!==null){
    if(typeof payload.error!=='string'||!payload.error.trim()||payload.points.length||payload.retrieved!==null||payload.source_sha256!==null)return invalid();
    return {status:'unavailable',latest:null,missing:0,reference:null};
  }
  const retrieved=timestamp(payload.retrieved);
  if(!Number.isFinite(retrieved)||retrieved<generated||retrieved>time+120000||
    typeof payload.source_sha256!=='string'||!/^[a-f0-9]{64}$/.test(payload.source_sha256)||!payload.points.length||payload.points.length>2000)return invalid();
  let expected=FIRST,missing=0;
  const values=[];
  const cutoff=new Date(Math.min(generated,time)).toISOString().slice(0,10);
  for(const p of payload.points){
    if(!p||Object.keys(p).length!==2||p.date!==expected||p.date>cutoff||!Object.hasOwn(p,'value')||
      (p.value!==null&&(!Number.isFinite(p.value)||Math.abs(p.value)>100||p.date<MODEL_FIRST)))return invalid();
    if(p.value!==null)values.push(p);
    else if(p.date>=MODEL_FIRST)missing++;
    expected=nextMonth(expected);
  }
  if(!values.length)return invalid();
  const latest=values.at(-1),today=now.toISOString().slice(0,10),age=(Date.parse(today)-Date.parse(latest.date))/DAY;
  if(!Number.isFinite(expires)||expires<=generated||expires-generated>SNAPSHOT_WINDOW||expires<time||time-generated>SNAPSHOT_WINDOW||age>ERP_METADATA.age_budget_days)
    return {status:'late',latest,missing,reference:null};
  if(missing)return {status:'partial',latest,missing,reference:null};
  const past=values.slice(0,-1),sorted=past.map(p=>p.value).sort((a,b)=>a-b),n=sorted.length;
  const reference=n?{n,first:past[0].date,last:past.at(-1).date,median:n%2?sorted[(n-1)/2]:(sorted[n/2-1]+sorted[n/2])/2,
    percentile:100*(sorted.filter(v=>v<latest.value).length+.5*sorted.filter(v=>v===latest.value).length)/n}:null;
  return {status:'within_window',latest,missing,reference};
}
