// Visualizations of existing qualified snapshot data; never invent missing shares or contributions.
const CPI_KEYS=['CPIFABNS','CPIHOSNS','CPIAPPNS','CPITRNNS','CPIMEDNS','CPIRECNS','CPIEDUNS','CPIOGSNS'];
const CPI_LABELS=['Food & beverages','Housing','Apparel','Transportation','Medical care','Recreation','Education & communication','Other goods & services'];
const GDP_KEYS=['2','8','14','15','22'];
const GDP_LABELS=['Consumer spending','Fixed investment','Inventories','Net exports','Government'];
const validKeys=(obj,keys)=>obj&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const finite=v=>typeof v==='number'&&Number.isFinite(v);
function referencePeriod(value,now){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-01(?:T|$)/.test(value))return null;
  const dt=new Date(value.slice(0,10)+'T00:00:00Z');
  return Number.isFinite(+dt)&&dt.toISOString().startsWith(value.slice(0,10))&&+dt<=+now?dt:null;
}
export function basketComposition(weights,groups,period,now=new Date()){
  const dt=referencePeriod(period,now);
  if(!dt)return {status:'unavailable',reason:'No valid CPI reference period.'};
  const year=dt.getUTCFullYear(),base=year-1,values=weights?.[base];
  if(!validKeys(values,CPI_KEYS)||!validKeys(groups,CPI_KEYS)||!CPI_KEYS.every((k,i)=>finite(values[k])&&values[k]>=0&&values[k]<=100&&groups[k]===CPI_LABELS[i]))
    return {status:'unavailable',reason:`Verified December ${base} weights are unavailable or incomplete. Earlier baskets are not carried forward.`};
  const sum=CPI_KEYS.reduce((s,k)=>s+values[k],0);
  // Eight source shares are individually rounded to 0.001 percentage point.
  if(Math.abs(100-sum)>.004000001)return {status:'unavailable',reason:`December ${base} weights do not reconcile to 100% within published rounding.`};
  return {status:'available',base,year,period,rows:CPI_KEYS.map(k=>({label:groups[k],weight:values[k]})).sort((a,b)=>b.weight-a.weight),sum};
}
export function gdpBridge(row,stack,now=new Date()){
  const dt=referencePeriod(row?.date,now);
  if(!dt||dt.getUTCMonth()%3!==0||!validKeys(stack,GDP_KEYS)||!['1',...GDP_KEYS].every(k=>finite(row[k]))||!GDP_KEYS.every((k,i)=>stack[k]===GDP_LABELS[i]))
    return {status:'unavailable',reason:'A complete, valid same-quarter headline and non-overlapping contribution set is required.'};
  const components=GDP_KEYS.map(k=>({label:stack[k],value:row[k]}));
  const sum=components.reduce((s,r)=>s+r.value,0),residual=row['1']-sum;
  // Same material discrepancy threshold as the existing GDP summary.
  if(Math.abs(residual)>.150000001)return {status:'unavailable',reason:'The component sum materially differs from headline growth. Verify the source before interpreting a bridge.'};
  return {status:'available',date:row.date,components,residual:Math.round(residual*1e9)/1e9,total:row['1']};
}
