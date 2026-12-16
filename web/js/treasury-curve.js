// Treasury publishes rates on fixed maturities. Select one actual dated row;
// never carry a maturity forward, interpolate missing data, or mix dates.
export const MATURITIES = {
  nominal: [[1,'1m'],[1.5,'1.5m'],[2,'2m'],[3,'3m'],[4,'4m'],[6,'6m'],[12,'1y'],[24,'2y'],[36,'3y'],[60,'5y'],[84,'7y'],[120,'10y'],[240,'20y'],[360,'30y']],
  real: [[60,'5y'],[84,'7y'],[120,'10y'],[240,'20y'],[360,'30y']]
};
const DAY=86400000;
export function curveSummary(payload,kind,now=new Date()){
  if(payload?.schema!==1||!Array.isArray(payload.sources)||!(kind in MATURITIES))throw Error('Unrecognized Treasury curve snapshot');
  const release=Date.parse(payload.generated),releaseYear=new Date(release).getUTCFullYear(),releaseDay=Math.floor(release/DAY)*DAY;
  if(!Number.isFinite(release)||release>now.getTime()+300000)throw Error('Invalid Treasury curve release');
  const entries=payload.sources.filter(s=>s.kind===kind);
  const latestSource=entries.find(s=>s.year===releaseYear),priorSource=entries.find(s=>s.year===releaseYear-1);
  if(entries.length!==2||!latestSource||!priorSource)throw Error('Incomplete Treasury curve inventory');
  const width=MATURITIES[kind].length;
  if(entries.some(s=>!Array.isArray(s.rows)||(s.error&&s.rows.length)))throw Error('Unverified Treasury curve data');
  const rows=entries.flatMap(s=>s.rows.map(r=>{
    const t=Date.parse(r.date+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==r.date||new Date(t).getUTCFullYear()!==s.year||t>releaseDay||t>now.getTime()||[0,6].includes(new Date(t).getUTCDay())||!Array.isArray(r.values)||r.values.length!==width||r.values.some(v=>v!==null&&(!Number.isFinite(v)||v>100||v<(kind==='real'?-100:0))))throw Error('Malformed Treasury curve');
    return r;
  })).sort((a,b)=>a.date.localeCompare(b.date));
  if(new Set(rows.map(r=>r.date)).size!==rows.length)throw Error('Duplicate Treasury curve dates');
  const latest=rows.at(-1)||null;
  const age=latest?Math.floor((Date.parse(now.toISOString().slice(0,10)+'T00:00:00Z')-Date.parse(latest.date+'T00:00:00Z'))/DAY):Infinity;
  const status=latestSource.error||!latest||!latest.values.some(Number.isFinite)?'unavailable':age>7||now.getTime()-release>36*3600000?'late':latest.values.some(v=>v===null)?'partial':'current';
  const target=latest?Date.parse(latest.date+'T00:00:00Z')-30*DAY:null;
  const previous=latest?rows.filter(r=>{const t=Date.parse(r.date+'T00:00:00Z');return t<=target&&target-t<=7*DAY&&r.values.some(Number.isFinite);}).at(-1)||null:null;
  return {status,latest,previous,historyIncomplete:!!priorSource.error||!priorSource.rows.length};
}
