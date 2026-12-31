// Display-only transformations of the existing browser-local model outputs.
// No requests, new financial assumptions or changes to the simulation engine.
import {ASSETS,simulate} from './model.js';

const nonnegative=v=>Number.isFinite(v)&&v>=0;
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(1e-7,Math.max(Math.abs(a),Math.abs(b))*1e-12);
const fields=['real','spending'];
const finitePath=rows=>rows.every(r=>fields.every(k=>nonnegative(r?.[k])));

export function allocationMix(weights,balance){
  if(!weights||!Number.isFinite(balance)||balance<=0||
    Object.keys(weights).length!==ASSETS.length||ASSETS.some(k=>!nonnegative(weights[k])||weights[k]>100)||
    Math.abs(ASSETS.reduce((n,k)=>n+weights[k],0)-100)>1e-8)return null;
  return ASSETS.map(asset=>({asset,share:weights[asset],dollars:balance*(weights[asset]/100)}));
}

// Compound the same entered starting balance and mix in each existing scenario.
// The dollar change and percent return use the same nominal/real setting.
export function stressOutcomes(data,weights,balance,real){
  if(!allocationMix(weights,balance)||typeof real!=='boolean'||!data?.scenarios)return null;
  try{
    const rows=Object.entries(data.scenarios).map(([scenario,[start,end]])=>{
      const result=simulate(data.returns,weights,start,end,balance,real);
      const change=result.endingValue-balance,rate=100*result.periodReturn;
      if(![change,rate,result.endingValue].every(Number.isFinite)||!nonnegative(result.endingValue))throw Error('Invalid result');
      return {scenario,start,end,opening:balance,closing:result.endingValue,change,rate};
    });
    return rows.length?rows:null;
  }catch{return null;}
}

// Linear interpolation at position (n−1)p in a sorted observed sample.
// Each horizon is evaluated independently; the percentile path is not a
// replay of one historical cohort, nor is any percentile a future probability.
function quantile(sorted,p){
  const i=(sorted.length-1)*p,lo=Math.floor(i),fraction=i-lo;
  return sorted[lo]+(sorted[Math.ceil(i)]-sorted[lo])*fraction;
}

export function retirementDistribution(study,plan,manifest){
  const {runs,selected}=study||{},years=plan?.years,start=plan?.planStart;
  const first=manifest?.first_year,last=manifest?.last_year;
  if(!Number.isInteger(years)||years<1||!Number.isInteger(start)||
    !Number.isInteger(first)||!Number.isInteger(last)||last<first||
    !Array.isArray(runs)||!runs.length||runs.length!==last-first-years+2||
    !Array.isArray(selected?.rows)||selected.rows.length!==years||!finitePath(selected.rows))return null;
  const seen=new Map();
  for(const run of runs){
    if(!Number.isInteger(run?.start)||run.start<first||run.start+years-1>last||seen.has(run.start)||
      run.strategy!==plan.rule||!Array.isArray(run.rows)||run.rows.length!==years||
      !run.rows.every((r,i)=>r?.year===run.start+i)||!finitePath(run.rows))return null;
    seen.set(run.start,run);
  }
  const replay=seen.get(selected.start);
  if(!replay||selected.strategy!==plan.rule||!selected.rows.every((r,i)=>r.year===start+i&&r.marketYear===selected.start+i&&
      fields.every(k=>r[k]===replay.rows[i][k])))return null;
  const count=runs.length,kind=count===1?'single':count<10?'range':'percentiles';
  const output=Object.fromEntries(fields.map(key=>[key,selected.rows.map((row,i)=>{
    const sorted=runs.map(run=>run.rows[i][key]).sort((a,b)=>a-b);
    return {year:row.year,count,min:sorted[0],p10:quantile(sorted,.1),p25:quantile(sorted,.25),
      median:quantile(sorted,.5),p75:quantile(sorted,.75),p90:quantile(sorted,.9),
      max:sorted.at(-1),selected:row[key]};
  })]));
  return {kind,count,firstStart:first,lastStart:last-years+1,selectedStart:selected.start,...output};
}

// Aggregate the already-funded amounts in starting-year dollars. The model
// gives priority to essentials; benefits and withdrawals are pooled. Do not
// split combined benefits by payer, count an unmet budget as a flow, or turn
// excluded surplus payments into savings.
export function incomeFlow(run){
  if(!Array.isArray(run?.rows)||!run.rows.length||!Number.isInteger(run.rows[0]?.year))return null;
  const result={benefits:0,withdrawals:0,spending:0,essentials:0,other:0,gap:0};
  for(const [i,r] of run.rows.entries()){
    if(r?.year!==run.rows[0].year+i||!['incomeUsed','realPaid','spending','essentials','gap'].every(k=>nonnegative(r?.[k]))||
      !close(r.incomeUsed+r.realPaid,r.spending)||!close(r.gap,Math.max(0,r.essentials-r.spending)))return null;
    const essential=Math.min(r.spending,r.essentials);
    result.benefits+=r.incomeUsed;result.withdrawals+=r.realPaid;result.spending+=r.spending;
    result.essentials+=essential;result.other+=r.spending-essential;result.gap+=r.gap;
  }
  if(!Object.values(result).every(nonnegative)||!close(result.spending,run.total)||
    !close(result.benefits+result.withdrawals,result.spending)||!close(result.essentials+result.other,result.spending))return null;
  return result;
}
