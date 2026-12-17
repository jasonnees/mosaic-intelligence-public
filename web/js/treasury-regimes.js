import {effectiveObservation} from './model.js';

const DAY=86400000,WINDOW=36*3600000;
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
// H.15 constant-maturity percentages are published to one basis point.
function basisPoints(value){
  if(!Number.isFinite(value)||Math.abs(value)>100||Math.abs(value*100-Math.round(value*100))>1e-8)return null;
  return Math.round(value*100);
}
function counts(sample,key,current){
  const out={current,inverted:0,flat:0,positive:0};
  for(const row of sample)out[row[key]<0?'inverted':row[key]===0?'flat':'positive']++;
  return out;
}

// Same-date observed nominal H.15 yields and a complete historical calendar.
function matchedYields(catalog,payloads,now,ids,first,firstLabel){
  const quantity=ids.length===3?'three':'two';
  const time=now instanceof Date?now.getTime():NaN,generated=timestamp(catalog?.generated),expires=timestamp(catalog?.expires);
  if(!Number.isFinite(time)||!Number.isFinite(generated)||!Number.isFinite(expires)||
    generated>time+300000||expires<=generated||expires-generated>WINDOW||expires<time||time-generated>WINDOW)
    return unavailable('The data release is expired or unverified.');
  if(!Array.isArray(catalog.indicators)||!Array.isArray(payloads)||payloads.length!==ids.length)
    return unavailable('The required '+quantity+' nominal yield series are unavailable.');
  const cutoff=new Date(Math.min(generated,time)).toISOString().slice(0,10),series=[];
  for(const [i,id] of ids.entries()){
    const items=catalog.indicators.filter(x=>x?.series_id===id),item=items[0],payload=payloads[i];
    if(items.length!==1||item.source!=='fred'||item.source_url!=='https://fred.stlouisfed.org/series/'+id||
      item.reliability!=='official'||item.frequency!=='daily'||item.raw_unit!=='%'||item.unit!=='%'||
      item.transform!=='level'||item.live_ok!==true||item.max_age_days!==10||
      payload?.generated!==catalog.generated||payload.series_id!==id||!Array.isArray(payload.points))
      return unavailable('The official yield series metadata or release does not match.');
    const current=effectiveObservation(item,catalog,now),currentDay=day(current.observed_at),value=basisPoints(current.value);
    if(current.status!=='fresh'||!currentDay||currentDay>cutoff||value===null||
      (Date.parse(now.toISOString().slice(0,10))-Date.parse(currentDay))/DAY>item.max_age_days)
      return unavailable('A current verified yield is missing or past its update window.');
    const points=new Map();
    let previous=null,latest=null;
    for(const row of payload.points){
      const d=day(row?.date),raw=row?.[id],bp=basisPoints(raw);
      if(!d||d>cutoff||(previous&&d<=previous)||[0,6].includes(new Date(d).getUTCDay())||
        (raw!==null&&bp===null))return unavailable('A historical yield observation is malformed or unverified.');
      previous=d;
      if(raw===null)continue;
      points.set(d,bp);latest=d;
    }
    if(latest!==currentDay||points.get(latest)!==value)return unavailable('A current reading does not match its dated series history.');
    series.push({points,currentDay,value});
  }
  const latestDate=series[0].currentDay,latestMonth=latestDate.slice(0,7);
  if(series.some(x=>x.currentDay!==latestDate))return unavailable('The '+quantity+' latest yields are not observed on the same date.');
  const joint=new Map();
  for(const d of series[0].points.keys()){
    const month=d.slice(0,7);
    if(month>=first&&month<latestMonth&&series.every(s=>s.points.has(d)))
      joint.set(month,{d,values:series.map(s=>s.points.get(d))});
  }
  const sample=[];
  let expected=0;
  for(let cursor=new Date(first+'-01');cursor.toISOString().slice(0,7)<latestMonth;cursor.setUTCMonth(cursor.getUTCMonth()+1)){
    expected++;
    const row=joint.get(cursor.toISOString().slice(0,7)),end=Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,0);
    if(row&&(end-Date.parse(row.d))/DAY<=7)sample.push(row);
  }
  if(!expected||sample.length!==expected)
    return unavailable('Historical benchmark incomplete: '+sample.length+' of '+expected+' expected matched months since '+firstLabel+'. No gaps are filled.');
  return {status:'current',latestDate,benchmarkStart:sample[0].d,benchmarkEnd:sample.at(-1).d,n:sample.length,
    sample,current:series.map(s=>s.value)};
}

/** Exclude latest observation month; the two curve slopes use the same dates. */
export function treasuryRegimes(catalog,payloads,now=new Date()){
  const r=matchedYields(catalog,payloads,now,['DGS10','DGS2','DGS3MO'],'1982-01','January 1982');
  if(r.status!=='current')return r;
  const {sample,current,...summary}=r;
  const spreads=sample.map(({values:[long,two,three]})=>({two:long-two,three:long-three}));
  return {...summary,two:counts(spreads,'two',current[0]-current[1]),three:counts(spreads,'three',current[0]-current[2])};
}

/** Long-end nominal curve slope since the first full month after restoration of DGS30. */
export function longTreasurySpread(catalog,payloads,now=new Date()){
  const r=matchedYields(catalog,payloads,now,['DGS5','DGS30'],'2006-03','March 2006');
  if(r.status!=='current')return r;
  const {sample,current,...summary}=r,[five,thirty]=current;
  const slope=thirty-five,values=sample.map(({values:[a,b]})=>b-a).sort((a,b)=>a-b);
  const n=values.length,mid=Math.floor(n/2);
  return {...summary,five:five/100,thirty:thirty/100,slope,
    median:n%2?values[mid]:(values[mid-1]+values[mid])/2,
    percentile:100*(values.filter(v=>v<slope).length+.5*values.filter(v=>v===slope).length)/n};
}
