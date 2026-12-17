import {effectiveObservation} from './model.js';

export const COMPENSATION_IDS=Object.freeze(['T5YIE','T10YIE','T5YIFR']);
const FIRST='2003-01',DAY=86400000,WINDOW=36*3600000;
const unavailable=reason=>({status:'unavailable',reason});
function day(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z?)?$/.test(value))return null;
  const d=value.slice(0,10),t=Date.parse(d);
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d?d:null;
}
function timestamp(value){
  if(typeof value!=='string')return NaN;
  const m=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
  if(!m||!day(m[1])||Number(m[2])>23||Number(m[3])>59||Number(m[4])>59||
    (m[5]!==undefined&&(Number(m[5])>23||Number(m[6])>59)))return NaN;
  return Date.parse(value);
}
const validValue=v=>Number.isFinite(v)&&Math.abs(v)<=100;
function metrics(values,current){
  const sorted=[...values].sort((a,b)=>a-b),n=sorted.length,mid=Math.floor(n/2);
  return {current,median:n%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2,
    percentile:100*(sorted.filter(v=>v<current).length+0.5*sorted.filter(v=>v===current).length)/n};
}

/**
 * Compare three official daily inflation-compensation levels using a fixed
 * common-date benchmark. Each month before the latest matched reading month
 * contributes its last joint actual observation, at most seven days before
 * month end. Missing months invalidate the comparison; nothing is imputed.
 */
export function inflationCompensationHistory(catalog,payloads,now=new Date()){
  const time=now instanceof Date?now.getTime():NaN,generated=timestamp(catalog?.generated),expires=timestamp(catalog?.expires);
  if(!Number.isFinite(time)||!Number.isFinite(generated)||!Number.isFinite(expires)||
    generated>time+300000||expires<=generated||expires-generated>WINDOW||expires<time||time-generated>WINDOW)
    return unavailable('The data release is expired or unverified.');
  if(!Array.isArray(catalog.indicators)||!Array.isArray(payloads)||payloads.length!==COMPENSATION_IDS.length)
    return unavailable('The three inflation-compensation histories are unavailable.');
  const today=now.toISOString().slice(0,10),cutoff=new Date(Math.min(generated,time)).toISOString().slice(0,10),series=[];
  for(const [i,id] of COMPENSATION_IDS.entries()){
    const matches=catalog.indicators.filter(x=>x?.series_id===id),item=matches[0],payload=payloads[i];
    if(matches.length!==1||item.source!=='fred'||item.source_url!=='https://fred.stlouisfed.org/series/'+id||
      item.reliability!=='official'||item.frequency!=='daily'||item.raw_unit!=='%'||item.unit!=='%'||
      item.transform!=='level'||item.live_ok!==true||item.max_age_days!==10||
      payload?.generated!==catalog.generated||payload.series_id!==id||!Array.isArray(payload.points))
      return unavailable('The official series metadata or data release does not match.');
    const current=effectiveObservation(item,catalog,now),currentDay=day(current.observed_at);
    if(current.status!=='fresh'||!currentDay||currentDay>cutoff||!validValue(current.value)||
      (Date.parse(today)-Date.parse(currentDay))/DAY>item.max_age_days)
      return unavailable('A current verified reading is missing or past its update window.');
    const points=new Map();
    let previous=null,latest=null;
    for(const row of payload.points){
      const d=day(row?.date),value=row?.[id];
      if(!d||d>cutoff||(previous&&d<=previous)||[0,6].includes(new Date(d).getUTCDay())||
        (value!==null&&!validValue(value)))return unavailable('A historical observation is malformed or unverified.');
      previous=d;
      if(value===null)continue;
      points.set(d,value);latest=d;
    }
    if(latest!==currentDay||points.get(currentDay)!==current.value||latest!==previous)
      return unavailable('A current reading does not match its dated series history.');
    series.push({points,currentDay,current:current.value});
  }
  const latestDate=series[0].currentDay,latestMonth=latestDate.slice(0,7);
  if(series.some(s=>s.currentDay!==latestDate))
    return unavailable('The three latest readings are not observed on the same date.');
  const joint=new Map();
  for(const [d] of series[0].points){
    const month=d.slice(0,7);
    if(month>=FIRST&&month<latestMonth&&series.every(s=>s.points.has(d)))
      joint.set(month,{d,values:series.map(s=>s.points.get(d))});
  }
  const sample=[];
  let expected=0;
  for(let cursor=new Date(FIRST+'-01');cursor.toISOString().slice(0,7)<latestMonth;cursor.setUTCMonth(cursor.getUTCMonth()+1)){
    expected++;
    const row=joint.get(cursor.toISOString().slice(0,7)),end=Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,0);
    if(row&&(end-Date.parse(row.d))/DAY<=7)sample.push(row);
  }
  if(!expected||sample.length!==expected)
    return unavailable('Historical benchmark incomplete: '+sample.length+' of '+expected+' expected matched months since January 2003. No gaps are filled.');
  return {status:'current',latestDate,benchmarkStart:sample[0].d,benchmarkEnd:sample.at(-1).d,n:sample.length,
    readings:COMPENSATION_IDS.map((id,i)=>({id,...metrics(sample.map(r=>r.values[i]),series[i].current)}))};
}
