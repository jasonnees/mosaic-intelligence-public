import {effectiveObservation} from './model.js';
import {inventorySnapshotStatus} from './commodity-inventory.js';

// Apply Mosaic's inventory comparison offsets to Monday retail prices. This
// is descriptive context, not a seasonally adjusted series published by EIA.
const WEEKS=[52,104,157,209,261], WEEK=7*86400000;
const FIRST_COMPARABLE='2018-05-14';
const unavailable=reason=>({status:'unavailable',reason});

function monday(raw){
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z?)?$/.test(raw))return null;
  const date=raw.slice(0,10),d=new Date(date);
  return d.getUTCDay()===1&&d.toISOString().slice(0,10)===date?date:null;
}

export function gasolineSeasonality(catalog,payload,now=new Date()){
  if(inventorySnapshotStatus(catalog,now)!=='within-window')
    return unavailable('The data snapshot has expired or could not be verified.');
  const rows=Array.isArray(catalog.indicators)?catalog.indicators.filter(r=>r?.series_id==='GASREGW'):[];
  const item=rows[0];
  if(rows.length!==1||item.source!=='fred'||item.source_url!=='https://fred.stlouisfed.org/series/GASREGW'||
    item.reliability!=='official'||item.frequency!=='weekly'||item.transform!=='level'||
    item.unit!=='dollars per gallon'||item.raw_unit!==item.unit||item.max_age_days!==21||
    payload?.series_id!=='GASREGW'||payload.generated!==catalog.generated||!Array.isArray(payload.points))
    return unavailable('The gasoline source or data release could not be verified.');
  const current=effectiveObservation(item,catalog,now),latest=monday(current.observed_at);
  if(item.live_ok!==true||current.status!=='fresh'||!latest||latest!==current.observed_at||
    latest>new Date(catalog.generated).toISOString().slice(0,10)||current.age_days>item.max_age_days)
    return unavailable('The latest national gasoline price is missing or past its update window.');

  // Index by actual survey dates. Never move to an adjacent week if a row
  // was dropped. Keep prices in thousandths of a dollar for subtraction.
  const prices=new Map();
  let previous='';
  for(const row of payload.points){
    const date=monday(row?.date),price=row?.GASREGW;
    if(!date||date<=previous||date>latest)
      return unavailable('The weekly gasoline dates could not be verified.');
    previous=date;
    if(price===null)continue;
    const mills=Number.isFinite(price)?Math.round(price*1000):NaN;
    if(!Number.isSafeInteger(mills*WEEKS.length)||mills<=0||mills/1000!==price)
      return unavailable('The weekly gasoline prices could not be verified.');
    prices.set(date,mills);
  }
  const price=prices.get(latest);
  if(price===undefined||price/1000!==current.value)
    return unavailable('The latest price does not match the dated gasoline history.');
  const dates=WEEKS.map(w=>new Date(Date.parse(latest)-w*WEEK).toISOString().slice(0,10));
  if(dates.at(-1)<FIRST_COMPARABLE)
    return unavailable('The comparison would cross the May 2018 survey change.');
  const missing=dates.filter(d=>!prices.has(d));
  if(missing.length)return unavailable('Missing reference weeks ('+missing.join(', ')+'). No other dates were substituted.');
  const values=dates.map(d=>prices.get(d)),total=values.reduce((a,b)=>a+b,0);
  const n=values.length;
  return {status:'current',latest,price:price/1000,mean:total/(1000*n),difference:(price*n-total)/(1000*n),
    min:Math.min(...values)/1000,max:Math.max(...values)/1000,
    reference:dates.map((date,i)=>({date,value:values[i]/1000}))};
}
