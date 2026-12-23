// Illustrative fully amortizing principal and interest only. Nothing is transmitted.
export function mortgageReset(inputs){
  const {balance,months,index,margin,lifetimeCap,initial,floor,stage='later'}=inputs;
  if(stage!=='first'&&stage!=='later')return null;
  const current=stage==='first'?initial:inputs.current;
  const periodicCap=stage==='first'?inputs.firstCap:inputs.periodicCap;
  if(![balance,months,current,index,margin,periodicCap,lifetimeCap,initial,floor].every(Number.isFinite)
    || balance<0.01 || balance>100000000 || !Number.isInteger(months) || months<1 || months>480
    || ![current,index,margin,periodicCap,lifetimeCap,initial,floor].every(x=>x>=0&&x<=40))return null;
  // A decimal cap boundary can round one binary step below the entered rate.
  const ceiling=initial+lifetimeCap;
  if(current-ceiling>Number.EPSILON*current||current<floor)return null;
  const upper=Math.min(current+periodicCap,Math.max(current,ceiling));
  const lower=Math.max(current-periodicCap,floor);
  const adjusted=Math.min(upper,Math.max(lower,index+margin));
  const reset=Math.abs(adjusted-current)<=Number.EPSILON*current?current:adjusted;
  const payment=rate=>{const r=rate/1200;return r===0?balance/months:balance*r/-Math.expm1(-months*Math.log1p(r));};
  const before=payment(current),after=payment(reset);
  return {reset,before,after,change:after-before,lower,upper};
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

// Group old observations only if the final usable point, file and publisher
// agree. A listing match alone can also describe a suppressed final point.
export function datedHouseholdCoverage(metric,generated,now=new Date()){
  const names={
    arm_origination_share:['FHFA NMDB','ARM share of new loans'],
    refinance_share:['FHFA NMDB','refinancing share'],
    delinquency_30_89:['CFPB','30–89 days delinquent'],
    delinquency_90_plus:['CFPB','90+ days delinquent']
  };
  if(!Object.hasOwn(names,metric?.id))return null;
  const [publisher,label]=names[metric.id],last=metric.points?.at(-1),e=metric.release_evidence;
  const stamp=Date.parse(generated),checked=Date.parse(e?.checked_at),retrieved=Date.parse(metric.retrieved);
  const day=Date.parse(metric.latest_observation+'T00:00:00Z'),age=Math.floor((now-day)/86400000);
  const month=publisher==='CFPB',budget=month?180:210;
  const source=month?'https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/':'https://www.fhfa.gov/data/nmdb';
  if(metric.publisher!==publisher||metric.error||metric.freshness_budget_days!==budget||
     !['late','current'].includes(metric.status)||!Number.isFinite(age)||age<=budget||
     ![stamp,checked,retrieved].every(t=>Number.isFinite(t)&&t>=stamp-300000&&t<=+now+300000)||
     now-stamp>36*3600000||e?.coverage_status!=='matched'||e.reported_through!==metric.latest_observation||
     e.source_page!==source||!(/^[a-f0-9]{64}$/).test(e.page_sha256)||
     new Date(day).toISOString().slice(0,10)!==metric.latest_observation||
     last?.date!==metric.latest_observation||!Number.isFinite(last?.value)||!e.published)return null;
  const published=month?e.published+'-01':e.published;
  const since=Date.parse(published+'T00:00:00Z');
  if(e.precision!==(month?'month':'day')||!Number.isFinite(since)||
     new Date(since).toISOString().slice(0,10)!==published||since>checked||
     e.published<metric.latest_observation.slice(0,month?7:10))return null;
  return {publisher,label,through:metric.latest_observation,published:e.published,month};
}

export function householdBudget(values,reset){
  const {income,housing,other,debt,flexible,savings,loss,increase,linked}=values;
  if(![income,housing,other,debt,flexible,savings,loss,increase].every(v=>Number.isFinite(v)&&v>=0&&v<=1e9)||
     loss>100||increase>100||typeof linked!=='boolean'||(linked&&!reset))return null;
  function period(stressed){
    const pay=income*(stressed?1-loss/100:1);
    const loan=linked?(stressed?reset.after:reset.before):0;
    const housingCost=housing+loan;
    const essentials=housingCost+debt+other*(stressed?1+increase/100:1);
    const margin=pay-essentials-flexible;
    const gap=Math.max(0,essentials-pay);
    return {pay,housingCost,loan,essentials,margin,gap,flexible,
      housingShare:pay?housingCost/pay:null,debtShare:pay?(loan+debt)/pay:null,
      emergencyMonths:essentials?savings/essentials:null,monthsUntilEmpty:gap?savings/gap:null};
  }
  return {before:period(false),after:period(true)};
}
