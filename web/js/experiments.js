import {incomeStudy} from './income.js';

const replay=(data,p)=>incomeStudy(data,p,{onlyRule:true});
const slice=(data,p)=>data.filter(r=>r.year>=p.start&&r.year<p.start+p.years);
const trial=(data,p)=>replay(slice(data,p),p).selected;

export function spendingGrid(data,p,first,last,step){
  if(![first,last].every(Number.isInteger)||first>last||first<data[0].year||last+p.years-1>data.at(-1).year)
    throw Error('Choose a complete range of retirement starts.');
  if(!Number.isFinite(step)||step<=0)throw Error('Enter a positive annual increment.');
  const sample=data.filter(r=>r.year>=first&&r.year<last+p.years);
  const levels=new Set([p.spend]);
  for(let i=0;i<=20;i++)levels.add(p.essentials+i*step);
  const rows=[];
  for(const spend of [...levels].sort((a,b)=>a-b)){
    if(spend<=0)continue;
    const net=Math.max(0,spend-(p.ssDelay===0?p.ss:0)-(p.pensionDelay===0?p.pension:0));
    if(p.reserve*net>p.balance){rows.push({spend,excluded:true});continue;}
    const s=replay(sample,{...p,spend,start:first});
    const worst=s.runs.reduce((a,b)=>a.worstGap>b.worstGap?a:b);
    rows.push({spend,covered:s.covered,funded:s.funded,total:s.runs.length,
      gap:worst.worstGap,start:worst.worstGap?worst.start:null,survived:s.survived});
  }
  return rows;
}

export function workLonger(data,p,contribution){
  if(!Number.isFinite(contribution)||contribution<0)throw Error('Enter nonnegative annual savings.');
  const years=slice(data,p);
  const rows=[];
  let real=p.balance,prices=1;
  for(let k=0;k<Math.min(p.years,6);k++){
    if([0,1,3,5].includes(k)){
      const plan={...p,start:p.start+k,years:p.years-k,balance:real};
      for(const key of ['ss','pension']){
        plan[key+'Delay']=Math.max(0,p[key+'Delay']-k);
        if(!p[key+'Indexed'])plan[key]=p[key]/prices;
      }
      const draw=Math.max(0,p.spend-(plan.ssDelay?0:plan.ss)-(plan.pensionDelay?0:plan.pension));
      rows.push({delay:k,opening:real,plan,run:draw*p.reserve>real?null:trial(years,plan)});
    }
    const r=years[k];
    const growth=Object.entries(p.weights).reduce((sum,[asset,w])=>sum+(w?w*r[asset]/100:0),1);
    const inflation=1+(p.inflation===null?r.inflation:p.inflation/100);
    prices*=inflation;
    real=real*growth/inflation+contribution;
  }
  return rows;
}

export function claiming(data,p,delay,amount){
  if(!Number.isInteger(delay)||delay<0||delay>=p.years||!Number.isFinite(amount)||amount<0)
    throw Error('Use a nonnegative annual benefit and a whole delay inside retirement.');
  return [p,{...p,ssDelay:delay,ss:amount}].map(plan=>{
    const study=replay(data,plan);
    return {delay:plan.ssDelay,amount:plan.ss,run:study.selected,covered:study.covered,count:study.runs.length};
  });
}

export function sequence(data,p){
  const original=slice(data,p),n=Math.min(5,original.length);
  const reversed=original.map((row,i)=>{
    if(i>=n)return row;
    const {stocks,treasuries,cash}=original[n-i-1];
    return {...row,stocks,treasuries,cash};
  });
  return {n,original:trial(original,p),reversed:trial(reversed,p)};
}

export function essentialsStress(run,p,extra){
  if(!Number.isFinite(extra)||extra<0||extra>50)throw Error('Enter an extra inflation rate from 0 to 50 percentage points.');
  let need=p.essentials,total=0,first=null,worst=0,count=0;
  const rows=run.rows.map(r=>{
    const gap=r.spending+1e-7<need?need-r.spending:0;
    if(gap>0){count++;first??=r.year;}
    total+=gap;
    worst=Math.max(worst,gap);
    const result={year:r.year,need,spent:r.spending,gap};
    need*=1+extra/100/(1+r.cpi);
    if(!Number.isFinite(need+total))throw Error('Inflation inputs exceed the supported range.');
    return result;
  });
  return {rows,first,total,worst,count};
}

export function longevity(data,p){
  return [20,30,40,50].map(years=>{
    const start=Math.min(p.start,data.at(-1).year-years+1);
    if(start<data[0].year)return {years,count:0};
    const s=replay(data,{...p,start,years});
    return {years,count:s.runs.length,covered:s.covered,funded:s.funded,run:start===p.start?s.selected:null};
  });
}
