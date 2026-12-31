// Synthetic BIS-shaped test data only; never shipped as a live release.
export function sovereignMapFixture(now=new Date('2026-12-31T06:00:00Z')){
  const generated=new Date(+now-60000).toISOString();
  const retrieved=new Date(+now-50000).toISOString();
  const catalog={mode:'scheduled',generated,expires:new Date(+now+3600000).toISOString()};
  const quarter=(offset)=>new Date(Date.UTC(now.getUTCFullYear(),Math.floor(now.getUTCMonth()/3)*3-offset*3,0)).toISOString().slice(0,10);
  const latest=quarter(0),prior=quarter(1),older=quarter(2);
  const data={schema:1,generated,transport:'BIS API v2',method:'Synthetic test only.',metrics:[
    ['CA','Canada',0],['US','United States',120],['GB','United Kingdom',50],['DE','Germany',100],
    ['FR','France',150],['CN','China',200],['JP','Japan',195,'older'],['AU','Australia',null,'suppressed'],
  ].map(([id,name,value,kind])=>{
    const points=kind==='older'?[{date:older,value:191},{date:prior,value}]:
      [{date:prior,value:39},{date:latest,value}];
    return {id,name,unit:'% of GDP',denominator:'General government gross core debt / GDP',cadence:'Quarterly',
      publisher:'Bank for International Settlements (BIS)',
      source_url:'https://data.bis.org/topics/TOTAL_CREDIT/BIS%2CWS_TC%2C2.0/Q.'+id+'.G.A.N.770.A',
      source_sha256:'e'.repeat(64),retrieved,error:null,freshness_budget_days:210,
      status:kind==='suppressed'?'late':'current',latest_observation:kind?prior:latest,points};
  })};
  return {now,catalog,data,latest,prior};
}
