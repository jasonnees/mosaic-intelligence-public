// Fixed, mutually exclusive BLS CPI-U expenditure groups. Validate the export
// inventory rather than silently shrinking or expanding the denominator.
export const BREADTH_GROUPS=Object.freeze({
  CPIFABNS:'Food & beverages',CPIHOSNS:'Housing',CPIAPPNS:'Apparel',
  CPITRNNS:'Transportation',CPIMEDNS:'Medical care',CPIRECNS:'Recreation',
  CPIEDUNS:'Education & communication',CPIOGSNS:'Other goods & services',
});
const IDS=Object.keys(BREADTH_GROUPS);
const DAY=86400000;

// Exporter records are monthly reference dates at midnight, sometimes without
// a timezone. Treat these as calendar labels, not instants in the user's zone.
function monthNumber(value){
  if(typeof value!=='string')return null;
  const m=/^(\d{4})-(0[1-9]|1[0-2])-01(?:T00:00:00(?:\.0+)?Z?)?$/.exec(value);
  if(!m||Number(m[1])<1913)return null;
  return Number(m[1])*12+Number(m[2])-1;
}
function monthDate(n){
  return `${Math.floor(n/12)}-${String(n%12+1).padStart(2,'0')}-01`;
}
function validIndex(v){return Number.isFinite(v)&&v>0;}

/** Unweighted observed-only breadth across all 8 major groups.
 * For any selected calendar period, a missing value or base suppresses every
 * count. Missing calendar months are retained, even when all groups are absent.
 * No estimate flag, interpolation, shifting a missing base, or partial denominator.
 */
export function inflationBreadth(indexes,groups,months,now=new Date()){
  const empty=error=>({rows:[],error});
  if(![1,12].includes(months))return empty('Unsupported comparison interval.');
  if(!groups||Object.keys(groups).length!==IDS.length||IDS.some(id=>groups[id]!==BREADTH_GROUPS[id]))
    return empty('The eight-group CPI source inventory could not be verified.');
  if(!Array.isArray(indexes)||!indexes.length)return empty('Observed group indexes are unavailable.');
  const current=now.getUTCFullYear()*12+now.getUTCMonth();
  if(!Number.isFinite(current))return empty('The current reference date is unavailable.');
  const values=new Map();
  for(const r of indexes){
    const n=monthNumber(r?.date);
    if(n===null||n>current)return empty('Invalid or future-dated CPI reference period.');
    if(values.has(n))return empty('Duplicate CPI reference period.');
    values.set(n,r);
  }
  const keys=[...values.keys()].sort((a,b)=>a-b),rows=[];
  // Preserve unavailable dates after the first possible comparison month.
  for(let n=keys[0]+months;n<=keys.at(-1);n++){
    const base=values.get(n-months),end=values.get(n);
    const missing=IDS.filter(id=>!validIndex(base?.[id])||!validIndex(end?.[id]));
    const available=IDS.length-missing.length;
    let rising=null,flat=null,falling=null;
    if(!missing.length){
      rising=IDS.filter(id=>end[id]>base[id]).length;
      flat=IDS.filter(id=>end[id]===base[id]).length;
      falling=IDS.length-rising-flat;
    }
    rows.push({date:monthDate(n),base:monthDate(n-months),available,rising,flat,falling,
      missing:missing.map(id=>BREADTH_GROUPS[id]).join('; ')});
  }
  return {rows,error:null};
}

/** The latest dated result is historical if any snapshot timing is unverifiable.
 * Observation age uses a 100-day budget, consistent with existing CPI health.
 * This does not establish whether the publisher released any newer observation.
 */
export function breadthStatus(row,snapshot,retrieved,now=new Date()){
  if(!row||row.available!==IDS.length)return 'unavailable';
  const reference=Date.parse(row.date),generated=Date.parse(snapshot?.generated),
    expires=Date.parse(snapshot?.expires),fetched=Date.parse(retrieved),time=now.getTime();
  if(![reference,generated,expires,fetched,time].every(Number.isFinite))return 'historical';
  if(reference>generated||reference>time||generated>time+300000||fetched>time+300000||fetched<generated-1000||
    expires<generated||expires<time||time-fetched>36*3600000||time-reference>100*DAY)return 'historical';
  return 'latest-available';
}
