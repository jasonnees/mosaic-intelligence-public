const DAY=86400000;
const SOURCE={
  publisher:'U.S. Energy Information Administration (EIA)',series_id:'WCESTUS1',
  url:'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WCESTUS1&f=W',unit:'thousand barrels',frequency:'weekly (Friday ending)',
  method_url:'https://www.eia.gov/petroleum/supply/weekly/pdf/wpsr-methodology.pdf',
  definition_url:'https://www.eia.gov/TODAYinEnergy/detail.php?id=28292',reuse_url:'https://www.eia.gov/about/copyrights_reuse.php',
  comparable_from:'2016-10-07',seasonal_offsets_weeks:[52,104,157,209,261],freshness_budget_days:13
};
const OFFSETS=SOURCE.seasonal_offsets_weeks;
function day(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Invalid inventory date');
  const n=Date.parse(value);
  if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==value)throw Error('Invalid inventory date');
  return n;
}
function stamp(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))throw Error('Invalid source timestamp');
  day(value.slice(0,10));
  const n=Date.parse(value);
  if(!Number.isFinite(n))throw Error('Invalid source timestamp');
  return n;
}
function publisherDay(value){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value);
  const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return day(`${p.year}-${p.month}-${p.day}`);
}
function sourceMatches(source){
  return !!source&&Object.keys(source).length===Object.keys(SOURCE).length&&Object.entries(SOURCE).every(([k,v])=>Array.isArray(v)?Array.isArray(source[k])&&source[k].length===v.length&&source[k].every((x,i)=>x===v[i]):source[k]===v);
}
// Validate snapshot timing independently; invalid expiry must not imply that
// the latest publisher reading is current.
export function inventorySnapshotStatus(catalog,now=new Date()){
  try{
    const generated=stamp(catalog.generated),expires=stamp(catalog.expires),current=now.getTime(),hour=3600000;
    if(!Number.isFinite(current)||generated>current+5*60000||expires<=generated||expires>generated+36*hour+60000)return 'unverified';
    return current>expires||current-generated>36*hour?'expired':'within-window';
  }catch(e){return 'unverified';}
}
export function inventorySummary(data,now=new Date()){
  if(data?.schema!==1||!sourceMatches(data.source)||!Array.isArray(data.points)||data.points.length>2500)throw Error('Unverified source');
  const generation=stamp(data.generated),checkedNow=now.getTime();
  if(generation>checkedNow+5*60000)throw Error('Invalid inventory generation');
  const points=data.points;
  if(!points.length){
    if(!['Offline preview; source not fetched.','Official EIA source unavailable or not verified.'].includes(data.error)||['published','next_release','retrieved','sha256','seasonal'].some(k=>data[k]!==null))throw Error('Unverified observations');
    return {status:'unavailable',latest:null,reference:null,historyIncomplete:true,missingReference:true};
  }
  const retrieved=stamp(data.retrieved);
  if(data.error!==null||typeof data.sha256!=='string'||!/^[a-f0-9]{64}$/.test(data.sha256)||data.sha256.length!==64||retrieved<generation||retrieved>checkedNow+5*60000)throw Error('Unverified source evidence');
  for(let i=0;i<points.length;i++){
    const p=points[i],n=day(p.date);
    if(new Date(n).getUTCDay()!==5||p.date<SOURCE.comparable_from||(i&&n-day(points[i-1].date)!==7*DAY)||!(p.value===null||(Number.isSafeInteger(p.value)&&p.value>=0)))throw Error('Invalid inventory history');
  }
  const latest=points.at(-1), observed=day(latest.date), published=day(data.published),next=day(data.next_release);
  const today=publisherDay(now);
  if(!(observed<published&&published<=publisherDay(generation)&&published<next))throw Error('Invalid inventory publication');
  const values=new Map(points.map(p=>[p.date,p.value]));
  const sample=OFFSETS.map(w=>{const date=new Date(observed-w*7*DAY).toISOString().slice(0,10);return {date,value:values.get(date)??null};});
  const numbers=sample.map(x=>x.value),missingReference=numbers.some(v=>v===null);
  const mean=missingReference?null:numbers.reduce((a,b)=>a+b,0)/5;
  const reference={reference:sample,mean,min:mean===null?null:Math.min(...numbers),max:mean===null?null:Math.max(...numbers),difference:mean===null||latest.value===null?null:latest.value-mean};
  const saved=data.seasonal;
  if(!saved||!Array.isArray(saved.reference)||saved.reference.length!==5||sample.some((p,i)=>p.date!==saved.reference[i]?.date||p.value!==saved.reference[i]?.value)||['mean','min','max','difference'].some(k=>saved[k]!==reference[k]))throw Error('Invalid inventory arithmetic');
  const status=today-observed>SOURCE.freshness_budget_days*DAY||today>next||published-observed>9*DAY?'late':today===next?'due':latest.value===null?'partial':'current';
  return {status,latest,reference,missingReference,historyIncomplete:points.length<262||points.slice(-262).some(p=>p.value===null)};
}
