import {publicationHeld,heldObservation} from './source-rights.js';
// Deterministic browser calculations, checked against the retained Python engine.
export const ASSETS = ['stocks', 'treasuries', 'cash'];
export const PRESETS = Array.from({length: 9}, (_, i) => {
  const stocks = 90 - i * 10;
  return {label: `${stocks}/${100-stocks}`, weights: {stocks, treasuries: 100-stocks, cash: 0}};
});
export function simulate(data, weights, start, end, balance=100000, real=false) {
  if (Object.keys(weights).length !== 3 || ASSETS.some(a => !Number.isFinite(weights[a]) || weights[a]<0 || weights[a]>100) || Math.abs(ASSETS.reduce((s,a)=>s+weights[a],0)-100)>1e-8)
    throw new Error('Allocation must total 100%, with each asset between 0% and 100%.');
  if (!Number.isFinite(balance) || balance<=0 || !Number.isInteger(start) || !Number.isInteger(end) || end<start)
    throw new Error('Enter a positive starting balance and a valid year window.');
  const rows=data.filter(r=>r.year>=start).sort((a,b)=>a.year-b.year);
  if (!rows.length || rows[0].year!==start || !rows.some(r=>r.year===end)) throw new Error('Missing annual observations for this period.');
  let wealth=balance, peakValue=balance, peakYear=start-1, drawdown=0, peak=null, trough=null, recovery=null;
  let worstYear=Infinity, worstYearDate=null, endingValue=null;
  const path=[{year:start-1,value:balance,drawdown:0}], annual=[];
  rows.forEach((r,i)=>{
    if(r.year!==start+i || ASSETS.some(a=>weights[a]>0 && (!Number.isFinite(r[a]) || r[a]<=-1)) || (real && (!Number.isFinite(r.inflation)||r.inflation<=-1)))
      throw new Error('Missing or invalid annual observations.');
    const contributions=Object.fromEntries(ASSETS.map(a=>[a,weights[a] ? r[a]*weights[a]/100 : 0]));
    const nominal=Object.values(contributions).reduce((a,b)=>a+b,0);
    const ret=real ? (1+nominal)/(1+r.inflation)-1 : nominal;
    if(!Number.isFinite(ret)||ret<=-1) throw new Error('Invalid portfolio return.');
    wealth*=1+ret;
    if(wealth>peakValue){peakValue=wealth;peakYear=r.year;}
    const dd=wealth/peakValue-1;
    path.push({year:r.year,value:wealth,drawdown:dd});
    annual.push({year:r.year,return:ret,nominal,inflation:r.inflation,...contributions});
    if(r.year<=end){
      if(dd<drawdown-1e-12){drawdown=dd;peak=peakYear;trough=r.year;}
      if(ret<worstYear){worstYear=ret;worstYearDate=r.year;}
      if(r.year===end) endingValue=wealth;
    }
  });
  if(trough!==null){const target=path.find(p=>p.year===peak).value; recovery=path.find(p=>p.year>trough && p.value>=target-1e-8)?.year ?? null;}
  const selected=annual.filter(r=>r.year<=end), mean=selected.reduce((s,r)=>s+r.return,0)/selected.length;
  const volatility=selected.length>1 ? Math.sqrt(selected.reduce((s,r)=>s+(r.return-mean)**2,0)/(selected.length-1)) : null;
  return {path,annual,periodReturn:endingValue/balance-1,drawdown,peak,trough,recovery,worstYear,worstYearDate,endingValue,
    annualized:(endingValue/balance)**(1/selected.length)-1,volatility};
}
export function effectiveObservation(item, snapshot, now=new Date()) {
  if(publicationHeld(item.series_id))return heldObservation(item.series_id);
  const o={...item.observation};
  const expired=!Number.isFinite(Date.parse(snapshot.expires)) || now.getTime()>Date.parse(snapshot.expires) || (snapshot.generated && Date.parse(snapshot.generated)>now.getTime()+300000);
  if(o.observed_at) o.age_days=Math.floor((Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())-Date.parse(o.observed_at))/86400000);
  const stale=item.timing?.deadline ? now.toISOString().slice(0,10)>item.timing.deadline : o.age_days>item.max_age_days;
  if(o.age_days<0){o.status='invalid';o.watch='Unavailable';o.value=null;o.detail='Future-dated observation; reading withheld.';return o;}
  if(o.status==='fresh' && (expired||stale)) {
    o.status=stale ? 'stale' : 'unverified'; o.watch='Unavailable';
    o.detail=stale ? 'This observation has passed its publication or age budget.' : 'The scheduled update is overdue. Current conditions cannot be verified.';
  }
  return o;
}
export function effectiveEstimate(item, snapshot, now=new Date()) {
  if(publicationHeld(item.series_id))return null;
  const e=item.estimate,o=item.observation,time=now.getTime();
  if(!e||!Number.isFinite(e.value)||item.live_ok!==true||o.status!=='insufficient history'||!o.known_limitation||
     e.observed_at!==o.observed_at||!Number.isFinite(Date.parse(snapshot.expires))||time>Date.parse(snapshot.expires)||
     !Number.isFinite(Date.parse(snapshot.generated))||Date.parse(snapshot.generated)>time+300000)return null;
  const age=(time-Date.parse(e.observed_at))/86400000;
  if(!Number.isFinite(age)||age<0||(item.timing?.deadline?now.toISOString().slice(0,10)>item.timing.deadline:age>item.max_age_days+1))return null;
  return e;
}
export function clip(points, years, now=new Date()) {
  if(!years) return points;
  const cutoff=new Date(now);cutoff.setUTCFullYear(cutoff.getUTCFullYear()-years);
  return points.filter(p=>Date.parse(p.date)>=cutoff.getTime());
}
export function toCSV(rows) {
  if(!rows.length) return '';
  const keys=[...new Set(rows.flatMap(Object.keys))];
  const cell=v=>{
    if(v==null)return '';
    const str=typeof v==='object'?JSON.stringify(v):String(v);
    const safe=typeof v==='string' && /^[=+@\-\t\r]/.test(str)?`'${str}`:str;
    return /[",\n\r]/.test(safe)?`"${safe.replaceAll('"','""')}"`:safe;
  };
  return [keys.map(cell).join(','),...rows.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n');
}

// Select an observed value for a summary tile without filling gaps in the series.
export function latestAvailableReading(points, key, now=new Date()) {
  let latest=null;
  for(const point of points) {
    const time=Date.parse(point.date);
    if(!Number.isFinite(time)||time>now.getTime()||!Number.isFinite(point[key]))continue;
    if(!latest||time>Date.parse(latest.date))latest={date:point.date,value:point[key]};
  }
  return latest;
}
