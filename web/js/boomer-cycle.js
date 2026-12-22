// Locked experimental specifications, version 1 (2026-12-21).
// All returns are decimals; DFA shares are published percentages.
export const DFA_SOURCE='https://www.federalreserve.gov/releases/z1/dataviz/download/dfa-generation-shares.csv';
export const THESIS='https://istari.capital/_astro/the-boomer-bubble.Dd7I_I20.pdf';
export const FIELDS=['netWorth','equities','realEstate'];
export const PHASES=[
  {label:'Pre-compact',start:1946,end:1986},
  {label:'Compact (thesis window)',start:1987,end:2020},
  {label:'Potential transition',start:2021,end:null},
];
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const finite=Number.isFinite;
const real=(r,k)=>(1+r[k])/(1+r.inflation)-1;
const annualized=xs=>Math.expm1(mean(xs.map(Math.log1p)));
const index=p=>p.year*4+p.quarter-1;
function validatedReturns(payload){
  const {returns,manifest}=payload??{};
  if(!Array.isArray(returns)||!manifest||!Number.isInteger(manifest.first_year)||
    !Number.isInteger(manifest.last_year)||returns.length!==manifest.last_year-manifest.first_year+1||
    !returns.length||returns.some((p,i)=>p.year!==manifest.first_year+i||
      ['stocks','treasuries','cash','inflation'].some(k=>!finite(p[k])||p[k]<=-1)))return null;
  return returns;
}
export function validatedDfa(data){
  if(data?.schema!==1||data.source!==DFA_SOURCE||data.status!=='available'||
    typeof data.retrieved!=='string'||!finite(Date.parse(data.retrieved))||
    typeof data.sha256!=='string'||!/^[a-f0-9]{64}$/.test(data.sha256)||
    !Array.isArray(data.points)||data.points.length<80)return null;
  const lastDate=new Date(data.retrieved);
  if(data.points.some((p,i)=>!Number.isInteger(p.year)||!Number.isInteger(p.quarter)||
    p.quarter<1||p.quarter>4||index(p)!==1989*4+2+i||
    index(p)>lastDate.getUTCFullYear()*4+Math.floor(lastDate.getUTCMonth()/3)||
    FIELDS.some(k=>!finite(p[k])||p[k]<0||p[k]>100)))return null;
  return data.points;
}
export function cohortSummary(data){
  const points=validatedDfa(data);
  if(!points)return null;
  const latest=points.at(-1),yearAgo=points.at(-5);
  return {points,latest,yearAgo,metrics:FIELDS.map(key=>{
    const peak=points.reduce((best,p)=>p[key]>best[key]?p:best,points[0]);
    return {key,latest:latest[key],peak:peak[key],peakPeriod:period(peak),fromPeak:latest[key]-peak[key],yearChange:latest[key]-yearAgo[key]};
  })};
}
export const period=p=>p.year+' Q'+p.quarter;
function summary(rows){
  return {n:rows.length,start:rows[0].year,end:rows.at(-1).year,
    stocks:annualized(rows.map(r=>real(r,'stocks'))),
    treasuries:annualized(rows.map(r=>real(r,'treasuries'))),
    inflation:annualized(rows.map(r=>r.inflation))};
}
export function phaseComparison(payload){
  const returns=validatedReturns(payload);
  if(!returns||returns[0].year>1946||returns.at(-1).year<2021)return null;
  const phases=PHASES.map(({label,start,end})=>({label,...summary(returns.filter(r=>r.year>=start&&(end===null||r.year<=end)))}));
  const [,compact,transition]=phases;
  // Match the fixed 34-year compact window and available transition length.
  // All placebo windows finish before the actual transition, overlap and are
  // descriptive reference ranks, not independent tests or p-values.
  const outcomes=['stocks','treasuries','inflation'].map(key=>{
    const delta=transition[key]-compact[key], comparators=[];
    for(let i=0;i+compact.n+transition.n<=returns.length;i++){
      const before=returns.slice(i,i+compact.n),after=returns.slice(i+compact.n,i+compact.n+transition.n);
      if(after.at(-1).year>2020)break;
      comparators.push(summary(after)[key]-summary(before)[key]);
    }
    return {key,delta,windows:comparators.length,
      percentile:comparators.length?100*comparators.filter(v=>v<=delta).length/comparators.length:null};
  });
  return {phases,outcomes};
}
function model(rows){
  const x=mean(rows.map(r=>r.x)),y=mean(rows.map(r=>r.y));
  const variance=rows.reduce((s,r)=>s+(r.x-x)**2,0);
  const beta=variance>1e-12?rows.reduce((s,r)=>s+(r.x-x)*(r.y-y),0)/variance:null;
  return beta===null?null:{beta,intercept:y-beta*x,baseline:y};
}
export function predictiveComparison(portfolio,dfa){
  const returns=validatedReturns(portfolio),points=validatedDfa(dfa);
  if(!returns||!points)return null;
  const shares=new Map(points.filter(p=>p.quarter===4).map(p=>[p.year,p.netWorth]));
  // Target calendar year t; Q4 of t-2 minus Q4 of t-3 ensures the
  // reference periods precede t even with regular publication lag.
  // Revised data are NOT point-in-time vintages.
  const rows=returns.filter(p=>shares.has(p.year-2)&&shares.has(p.year-3)).map(p=>({
    year:p.year,x:shares.get(p.year-2)-shares.get(p.year-3),y:real(p,'stocks')
  }));
  const predictions=[];
  for(const row of rows.filter(p=>p.year>=2015)){
    const training=rows.filter(p=>p.year<row.year);
    if(training.length<15)continue;
    const fit=model(training);
    if(!fit)return null;
    predictions.push({year:row.year,actual:row.y,model:fit.intercept+fit.beta*row.x,baseline:fit.baseline,beta:fit.beta,trainEnd:training.at(-1).year});
  }
  if(predictions.length<10||predictions[0].year!==2015||predictions.at(-1).year!==returns.at(-1).year||
    predictions.some((p,i)=>p.year!==2015+i))return null;
  const rmse=key=>Math.sqrt(mean(predictions.map(p=>(p[key]-p.actual)**2)));
  return {predictions,modelRmse:rmse('model'),baselineRmse:rmse('baseline'),lastBeta:predictions.at(-1).beta};
}
