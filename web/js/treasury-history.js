import {effectiveObservation} from './model.js';

const IDS=['DGS10','DFII10'];
const START='2003-01';
const DAY=86400000,WINDOW=36*3600000;
const unavailable=reason=>({status:'unavailable',reason});
const isoDay=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z?)?$/.test(value))return null;
  const day=value.slice(0,10),t=Date.parse(day);
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===day?day:null;
};
function timestamp(value){
  if(typeof value!=='string')return NaN;
  const m=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
  if(!m||!isoDay(m[1])||Number(m[2])>23||Number(m[3])>59||Number(m[4])>59||
    (m[5]!==undefined&&(Number(m[5])>23||Number(m[6])>59)))return NaN;
  return Date.parse(value);
}
// H.15 constant-maturity yields are published in annual percentage points to one basis point.
const yieldValue=value=>Number.isFinite(value)&&Math.abs(value)<=100&&Math.abs(value*100-Math.round(value*100))<=1e-8;
const regime=value=>value<0?'negative':value>0?'positive':'zero';
const monthEnd=date=>new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).toISOString().slice(0,10);

function metrics(values,current){
  const sorted=[...values].sort((a,b)=>a-b),n=sorted.length,mid=Math.floor(n/2);
  return {current,median:n%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2,
    percentile:100*(sorted.filter(v=>v<current).length+0.5*sorted.filter(v=>v===current).length)/n};
}

/**
 * Compare the current matched daily readings to each prior completed month's
 * last real joint observation (within seven calendar days of the month end).
 * Both distributions therefore share exactly the same historical dates.
 */
export function treasuryHistory(snapshot,payloads,now=new Date()){
  const generated=timestamp(snapshot?.generated),expires=timestamp(snapshot?.expires),time=now instanceof Date?now.getTime():NaN;
  if(!Number.isFinite(time)||!Number.isFinite(generated)||!Number.isFinite(expires)||generated>time+300000||
    expires<=generated||expires-generated>WINDOW||expires<time||time-generated>WINDOW)
    return unavailable('The data release is expired or unverified.');
  if(!Array.isArray(snapshot.indicators)||!Array.isArray(payloads)||payloads.length!==IDS.length)
    return unavailable('The two yield series are not available.');
  const releaseDay=new Date(Math.min(generated,time)).toISOString().slice(0,10),today=now.toISOString().slice(0,10);
  const series=[];
  for(const [i,id] of IDS.entries()){
    const matches=snapshot.indicators.filter(x=>x?.series_id===id),item=matches[0],payload=payloads[i];
    if(matches.length!==1||item.source!=='fred'||item.source_url!=='https://fred.stlouisfed.org/series/'+id||item.reliability!=='official'||item.frequency!=='daily'||
      item.unit!=='%'||item.raw_unit!=='%'||item.transform!=='level'||item.live_ok!==true||
      item.max_age_days!==10||
      payload?.series_id!==id||payload.generated!==snapshot.generated||!Array.isArray(payload.points))
      return unavailable('The series metadata or data release does not match.');
    const current=effectiveObservation(item,snapshot,now),currentDay=isoDay(current.observed_at);
    if(current.status!=='fresh'||!currentDay||!yieldValue(current.value)||currentDay>releaseDay||
      (Date.parse(today)-Date.parse(currentDay))/DAY>item.max_age_days)
      return unavailable('A current verified reading is missing or past its update window.');
    const points=new Map();
    let previous=null,latest=null;
    for(const row of payload.points){
      const day=isoDay(row?.date),value=row?.[id];
      if(!day||day>releaseDay||(previous&&day<=previous)||[0,6].includes(new Date(day).getUTCDay())||
         (value!==null&&!yieldValue(value)))return unavailable('A historical observation is malformed or unverified.');
      previous=day;
      if(value===null)continue;
      points.set(day,value);latest=day;
    }
    if(latest!==currentDay||latest!==previous||points.get(currentDay)!==current.value)
      return unavailable('A current reading does not match its dated series history.');
    series.push({points,currentDay,current:current.value});
  }
  if(series[0].currentDay!==series[1].currentDay)
    return unavailable('The two current yields are not observed on the same date.');
  const latestDate=series[0].currentDay,latestMonth=latestDate.slice(0,7);
  const joint=new Map();
  for(const [day,nominal] of series[0].points){
    const month=day.slice(0,7);
    if(month>=START&&month<latestMonth&&series[1].points.has(day))
      joint.set(month,{day,nominal,real:series[1].points.get(day)});
  }
  const sample=[];
  let expected=0;
  for(let cursor=new Date(START+'-01');cursor.toISOString().slice(0,7)<latestMonth;cursor.setUTCMonth(cursor.getUTCMonth()+1)){
    expected++;
    const row=joint.get(cursor.toISOString().slice(0,7));
    if(row&&(Date.parse(monthEnd(cursor))-Date.parse(row.day))/DAY<=7)sample.push(row);
  }
  // Suppress a misleading short or selectively incomplete benchmark rather than
  // publishing ranks that would be systematically sensitive to missing months.
  if(!expected||sample.length!==expected)
    return unavailable('Historical benchmark incomplete: '+sample.length+' of '+expected+' expected paired months since January 2003. No gaps are filled.');
  const counts={negative:0,zero:0,positive:0};
  for(const row of sample)counts[regime(row.real)]++;
  // Only the exact same calendar date in the previous year is eligible.
  // No nearest-trading-day substitution, including leap day and weekends.
  const priorDate=String(Number(latestDate.slice(0,4))-1).padStart(4,'0')+latestDate.slice(4);
  const priorYear=isoDay(priorDate)&&series.every(s=>s.points.has(priorDate))?{
    date:priorDate,value:series[1].points.get(priorDate),
    changeBps:Math.round(series[1].current*100)-Math.round(series[1].points.get(priorDate)*100)
  }:null;
  return {status:'current',latestDate,benchmarkStart:sample[0].day,benchmarkEnd:sample.at(-1).day,
    n:sample.length,expected,nominal:metrics(sample.map(r=>r.nominal),series[0].current),
    real:metrics(sample.map(r=>r.real),series[1].current),
    realRegime:{current:regime(series[1].current),counts,priorYear}};
}
