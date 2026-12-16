// Illustrative fully amortizing principal and interest only. Nothing is transmitted.
export function mortgageReset({balance,months,current,index,margin,periodicCap,lifetimeCap,initial,floor}){
  if(![balance,months,current,index,margin,periodicCap,lifetimeCap,initial,floor].every(Number.isFinite)
    || balance<=0 || balance>100000000 || !Number.isInteger(months) || months<1 || months>480
    || ![current,index,margin,periodicCap,lifetimeCap,initial,floor].every(x=>x>=0&&x<=40))return null;
  const upper=Math.min(current+periodicCap,initial+lifetimeCap);
  const lower=Math.max(0,current-periodicCap,floor);
  if(lower>upper||current>initial+lifetimeCap||current<floor)return null;
  const reset=Math.min(upper,Math.max(lower,index+margin));
  const payment=rate=>{const r=rate/1200;return r===0?balance/months:balance*r/-Math.expm1(-months*Math.log1p(r));};
  const before=payment(current),after=payment(reset);
  return {reset,before,after,change:after-before};
}

export function contextMetricStatus(metric, generated, now=new Date()){
  if(!metric || metric.status==='unavailable' || !metric.latest_observation)return 'unavailable';
  const age=(now-Date.parse(metric.latest_observation+'T00:00:00Z'))/86400000;
  const hours=(now-Date.parse(generated))/3600000;
  if(!Number.isFinite(age)||!Number.isFinite(hours)||age<0||hours< -5/60)return 'invalid';
  return metric.status==='late'||age>=metric.freshness_budget_days+1||hours>36?'late':'current';
}


// Coverage against a captured publisher listing is independent of age and
// cannot establish a new release, or that the listing itself is complete.
export function publicationCoverageLabel(metric){
  switch(metric?.release_evidence?.coverage_status){
    case 'matched': return 'Matched publisher-listed period at retrieval';
    case 'mismatch': return 'Publisher/file period mismatch';
    case 'unverified_archive': return 'Publisher listing found; archive unverified';
    default: return 'Publisher listing unverified';
  }
}
