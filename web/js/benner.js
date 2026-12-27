// Dates in the two original diagrams. The intervals continue from the last
// printed year. Later dates are our arithmetic, never attributed to Benner.
export const calendars = {
  panic: {name:'Panics', history:[1819,1837,1857,1873], printed:[1891], next:[20,16,18]},
  high: {name:'Good times · iron highs', history:[1837,1845,1854,1864,1872], printed:[1881,1891,1899], next:[9,10,8]},
  low: {name:'Hard times · iron lows', history:[1834,1843,1850,1861,1870], printed:[1877,1888,1897], next:[7,11,9]},
};

// Shift the whole repeating schedule, including dates outside the window,
// then clip. Simply shifting the visible dates would lose boundary years.
export function markers(kind, first, last, offset=0){
  const {printed,next}=calendars[kind];
  const period=next.reduce((a,b)=>a+b,0);
  const residues=[printed.at(-1)+offset];
  for(const step of next.slice(0,-1))residues.push(residues.at(-1)+step);
  const years=[];
  for(const anchor of residues){
    const start=anchor+Math.ceil((first-anchor)/period)*period;
    for(let year=start;year<=last;year+=period)years.push(year);
  }
  return years.sort((a,b)=>a-b);
}

// Federal Reserve History, Banking Panics of the Gilded Age. First full
// calendar year after publication through the chronology's final year.
const national=[1893,1907];
const regional=[1884,1890,1896,1899,1901,1903,1905,1908];
function match(offset, radius, events){
  const calls=markers('panic',1877,1913,offset);
  const remaining=new Set(events);
  const pairs=calls.map(call=>{
    // At most ±2 years around calls separated by at least 16 years.
    const event=[...remaining].filter(y=>Math.abs(y-call)<=radius)
      .sort((a,b)=>Math.abs(a-call)-Math.abs(b-call)||a-b)[0];
    remaining.delete(event);
    return {call,event,regional:regional.includes(event)};
  });
  const hits=events.length-remaining.size;
  const flagged=calls.reduce((n,y)=>n+Math.min(1913,y+radius)-Math.max(1877,y-radius)+1,0);
  return {pairs,hits,falseAlarms:calls.length-hits,missed:[...remaining],flagged};
}
export function panicStudy(radius,includeRegional){
  if(![0,1,2].includes(radius))throw Error('Invalid timing window');
  const events=includeRegional?[...national,...regional].sort((a,b)=>a-b):national;
  const result=match(0,radius,events);
  const peers=Array.from({length:53},(_,i)=>match(i+1,radius,events));
  // Number of calls can change near the boundaries. Compare equal exposure.
  const comparable=peers.filter(p=>p.pairs.length===result.pairs.length&&p.flagged===result.flagged);
  return {...result,events,others:comparable.length,atLeast:comparable.filter(p=>p.hits>=result.hits).length};
}

export const assets={stocks:'U.S. stocks',treasuries:'10-year Treasuries',cash:'Treasury bills'};
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;

// Each outcome starts AFTER the marked calendar year. All series use
// identical complete windows. Never bridge a missing year or infer a zero.
export function returnStudy(data,kind,asset,horizon){
  if(!Object.hasOwn(assets,asset)||!Object.hasOwn(calendars,kind)||![1,5,10].includes(horizon))return null;
  const rows=data?.returns,first=data?.manifest?.first_year,last=data?.manifest?.last_year;
  if(!Array.isArray(rows)||!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||
    first<1928||last>=new Date().getUTCFullYear()||rows.length!==last-first+1||rows.length<horizon)return null;
  if(rows.some((r,i)=>r?.year!==first+i||![r[asset],r.inflation].every(v=>Number.isFinite(v)&&v>-1)))return null;
  const windows=[];
  for(let i=0;i<=rows.length-horizon;i++){
    let growth=1;
    for(const r of rows.slice(i,i+horizon))growth*=(1+r[asset])/(1+r.inflation);
    if(!Number.isFinite(growth)||growth<=0)return null;
    windows.push({year:first+i-1,rate:growth**(1/horizon)-1});
  }
  const sample=offset=>markers(kind,first-1,last-horizon,offset).map(y=>windows[y-first+1]);
  const selected=sample(0);
  if(!selected.length)return null;
  const average=points=>mean(points.map(p=>p.rate));
  const rate=average(selected);
  const period=calendars[kind].next.reduce((a,b)=>a+b,0);
  const peers=Array.from({length:period-1},(_,i)=>sample(i+1)).filter(s=>s.length===selected.length);
  return {first,last,selected,rate,baseline:average(windows),windows:windows.length,
    others:peers.length,atLeast:peers.filter(p=>average(p)>=rate).length};
}
