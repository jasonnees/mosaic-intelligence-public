// The age budget is intentionally holiday tolerant. No expected session is
// inferred from weekdays or the user's browser timezone.
// Source contract mirrors engine/twse_valuation.py; never trust arbitrary payload labels.
export const TWSE_METADATA=Object.freeze({
  "source_url": "https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?response=open_data",
  "dataset_url": "https://data.gov.tw/en/datasets/11764",
  "license_url": "https://data.gov.tw/en/license",
  "methodology_url": "https://www.twse.com.tw/en/trading/historical/bwibbu.html",
  "attribution": "Securities and Futures Bureau, Financial Supervisory Commission, Executive Yuan, R.O.C. (2017 dataset publication); After-hours information Individual stock price-to-earnings ratio, dividend yield, and price-to-book ratio (search by date), dataset 11764; Taiwan Stock Exchange. Open Government Data License, version 1.0. Use is subject to the terms and conditions of that license.",
  "method": "Fixed, illustrative Taiwan Stock Exchange local listings (not ADRs, not a market index or representative sample). TWSE after-hours reported close is in TWD per share; there is no intraday quote. When a closing price is unavailable, TWSE may substitute a rule-determined price (Operating Rules Article 58-3, paragraph 2, item 2). The CSV does not establish whether a given price was substituted. P/E uses the exchange-reported price and reported earnings per share over the four most recent financial quarters; nonpositive EPS does not yield a P/E. P/B uses the most recently reported quarter book value per share. Dividend yield uses closing price and recent cash and stock dividends per share, as reported by TWSE. Dividend year and financial-report quarter are separate from the trading date; issuer financial reporting is not real time. The source may omit valuations or estimate them when standardized reporting is incomplete. Missing fields are not zero, and Mosaic does not infer the reason for each omission. These observations are descriptive, not return forecasts or recommendations.",
  "cadence": "Trading-day after-hours snapshot",
  "age_budget_days": 14,
  "freshness_note": "A 14-calendar-day age window allows extended exchange holidays; the exact expected session is not calendar-assessed. Always read the trading date. A snapshot within this window is not proof of the latest trading session.",
  "timezone": "Asia/Taipei",
  "currency": "TWD"
});
export const TWSE_LISTINGS=Object.freeze([
  {
    "code": "2330",
    "name": "Taiwan Semiconductor Manufacturing (TSMC)",
    "source_name": "台積電"
  },
  {
    "code": "2317",
    "name": "Hon Hai Precision Industry",
    "source_name": "鴻海"
  },
  {
    "code": "2454",
    "name": "MediaTek",
    "source_name": "聯發科"
  }
].map(Object.freeze));
const numbers=['close_twd','pe','pb','yield_pct'];
const fields=[...numbers,'dividend_year','report_quarter'];
function stamp(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
  const instant=Date.parse(value),day=Date.parse(value.slice(0,10)+'T00:00:00Z');
  if(!Number.isFinite(instant)||!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==value.slice(0,10))return null;
  return instant;
}

const exactKeys=(item,keys)=>item!==null&&typeof item==='object'&&!Array.isArray(item)&&Object.keys(item).length===keys.length&&keys.every(key=>Object.hasOwn(item,key));
function verifyListing(row,trading){
  if(!row.listed){
    if(fields.some(key=>row[key]!==null))throw new Error('Missing TWSE listing must remain unavailable');
    return;
  }
  for(const key of numbers){
    const value=row[key];
    if(value!==null&&(!Number.isFinite(value)||value<0||(key!=='yield_pct'&&value===0)))
      throw new Error('Invalid TWSE valuation');
  }
  const report=row.report_quarter, year=row.dividend_year, tradingYear=new Date(trading).getUTCFullYear();
  if(report!==null){
    if(typeof report!=='string'||!/^\d{4}Q[1-4]$/.test(report))throw new Error('Invalid TWSE reference quarter');
    const reportYear=Number(report.slice(0,4)), end=Date.UTC(reportYear,Number(report.at(-1))*3,0);
    if(reportYear<1900||end>trading)throw new Error('Future or invalid TWSE reference quarter');
  }
  if(year!==null&&(!Number.isInteger(year)||year<1912||year>tradingYear))throw new Error('Invalid TWSE dividend year');
  if(((row.pe!==null||row.pb!==null)&&report===null)||(row.yield_pct!==null&&year===null))
    throw new Error('Missing TWSE reference period');
}

export function twseStatus(data,now=Date.now(),expires=null){
  const keys=['schema','generated',...Object.keys(TWSE_METADATA),'trading_date','source_row_count','source_sha256','retrieved','error','listings'];
  if(!exactKeys(data,keys)||data.schema!==1||Object.entries(TWSE_METADATA).some(([k,v])=>data[k]!==v)
    ||!Array.isArray(data.listings)||data.listings.length!==TWSE_LISTINGS.length
    ||data.listings.some((r,i)=>!exactKeys(r,['code','name','source_name','listed',...fields])
      ||Object.entries(TWSE_LISTINGS[i]).some(([k,v])=>r[k]!==v)||typeof r.listed!=='boolean')
    ||!Number.isSafeInteger(data.source_row_count)||data.source_row_count<0)
    throw new Error('Unexpected Taiwan valuation schema or source');
  const generated=stamp(data.generated),expiry=stamp(expires);
  if(data.error!==null){
    if(typeof data.error!=='string'||!data.error.trim()||data.trading_date!==null||data.retrieved!==null||data.source_sha256!==null
      ||data.source_row_count!==0||data.listings.some(r=>r.listed||fields.some(k=>r[k]!==null)))
      throw new Error('Inconsistent TWSE failure');
    return {status:'unavailable'};
  }
  if(typeof data.source_sha256!=='string'||!/^[0-9a-f]{64}$/.test(data.source_sha256)||data.source_row_count<1
    ||data.listings.filter(r=>r.listed).length>data.source_row_count)throw new Error('Unverified Taiwan valuation source');
  const trading=Date.parse(data.trading_date+'T00:00:00Z');
  // UTC+08:00 is constant in Taiwan; compare local dates, not instant ages.
  const taipeiDay=Math.floor((now+8*3600000)/86400000);
  const age=taipeiDay-trading/86400000;
  if(typeof data.trading_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(data.trading_date)||!Number.isInteger(age)
    ||new Date(trading).toISOString().slice(0,10)!==data.trading_date
    ||new Date(trading).getUTCFullYear()<2017||[0,6].includes(new Date(trading).getUTCDay()))
    throw new Error('Invalid TWSE trading date');
  const retrieved=stamp(data.retrieved);
  for(const row of data.listings)verifyListing(row,trading);
  if(age<0||generated===null||generated>now+120000||retrieved===null||expiry===null||retrieved<generated
    ||retrieved>now+120000||Math.floor((retrieved+8*3600000)/86400000)<trading/86400000
    ||expiry<=generated||expiry-generated>36*3600000)return {status:'unavailable',age};
  const missing=data.listings.filter(r=>!r.listed||fields.some(k=>r[k]===null));
  if(expiry<now||age>data.age_budget_days)return {status:'late',age};
  return {status:missing.length?'partial':'within_window',age};
}

// A source rejected for invalid timestamps must not display those same values
// as verified provenance. Valid, stale observations retain their real dates.
export function twseProvenance(data,state){
  if(!['within_window','partial','late'].includes(state?.status))
    return {tradingDate:null,retrieved:null,age:null,sourceRows:null};
  return {tradingDate:data.trading_date,retrieved:data.retrieved,age:state.age,
    sourceRows:Number.isInteger(data.source_row_count)&&data.source_row_count>0?data.source_row_count:null};
}
