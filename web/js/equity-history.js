import {contextMetricStatus} from './household.js';

const REFERENCE_QUARTERS=80;
const QUARTER_ENDS=['03-31','06-30','09-30','12-31'];

function quarterIndex(value){
  if(typeof value!=='string'||!/^\d{4}-(03-31|06-30|09-30|12-31)$/.test(value))return null;
  const year=Number(value.slice(0,4));
  return year>=1945?year*4+QUARTER_ENDS.indexOf(value.slice(5)):null;
}

// Descriptive comparison to the fixed preceding 20 years, not a forecast.
// The exported quarterly grid retains missing points explicitly.
export function equityHistoryReference(metric,generated,now=new Date()){
  if(metric?.id!=='NCBCEPNW'||metric.status!=='current'||metric.error!=null
    ||metric.freshness_budget_days!==210||contextMetricStatus(metric,generated,now)!=='current'
    ||!Array.isArray(metric.points))return null;
  const points=metric.points;
  let previous=null;
  for(const point of points){
    const index=quarterIndex(point?.date);
    if(index===null||(previous!==null&&index!==previous+1)
      ||(point.value!==null&&(!Number.isFinite(point.value)||point.value<0)))return null;
    previous=index;
  }
  const latest=points.at(-1);
  if(!latest||latest.date!==metric.latest_observation||!Number.isFinite(latest.value)
    ||Date.parse(latest.date+'T00:00:00Z')>Date.parse(generated)
    ||points.length<REFERENCE_QUARTERS+1)return null;
  const reference=points.slice(-REFERENCE_QUARTERS-1,-1);
  if(!reference.every(p=>Number.isFinite(p.value)))return null;
  const values=reference.map(p=>p.value).sort((a,b)=>a-b);
  const lower=values.filter(v=>v<latest.value).length;
  const equal=values.filter(v=>v===latest.value).length;
  const median=values[39]+(values[40]-values[39])/2;
  return {percentile:(lower+equal/2)*100/REFERENCE_QUARTERS,median,n:REFERENCE_QUARTERS,
    first:reference[0].date,last:reference.at(-1).date,observation:latest.date};
}
