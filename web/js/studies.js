import {countries,fiscal} from './research-sample.js';

const mean=values=>values.reduce((s,v)=>s+v,0)/values.length;
export function correlation(rows,a,b){
  if(rows.length<3)return null;
  const x=mean(rows.map(a)),y=mean(rows.map(b));
  let xy=0,xx=0,yy=0;
  for(const r of rows){
    const dx=a(r)-x,dy=b(r)-y;
    xy+=dx*dy;xx+=dx*dx;yy+=dy*dy;
  }
  return xx*yy>0?xy/Math.sqrt(xx*yy):null;
}

export function regimes(returns,cut){
  const gdp=new Map(countries.USA.map(([y,,growth])=>[y,growth]));
  const sample=returns.filter(r=>gdp.has(r.year)).map(r=>{
    const growth=gdp.get(r.year);
    return {...r,growth,group:(growth>=cut?'Faster':'Slower')+' growth · '+(r.inflation>=.03?'high':'low')+' inflation'};
  });
  return [...new Set(sample.map(r=>r.group))].map(label=>{
    const rows=sample.filter(r=>r.group===label);
    const averages=Object.fromEntries(['stocks','treasuries','cash'].map(key=>[key,mean(rows.map(r=>100*((1+r[key])/(1+r.inflation)-1)))]));
    return {label,rows,...averages};
  });
}

export function fiscalStudy(returns,n){
  const matches=new Map(returns.map(r=>[r.year,r]));
  const observations=fiscal.map(([year,debt,interest])=>({year,debt,interest,inflation:100*matches.get(year)?.inflation,
    next:100*matches.get(year+1)?.inflation})).filter(r=>Number.isFinite(r.inflation));
  const rolling=returns.slice(n-1).map(({year},i)=>{
    const rows=returns.slice(i,i+n);
    if(rows.some((r,j)=>r.year!==year-n+1+j))throw Error('Incomplete correlation window.');
    return {year,rho:correlation(rows,r=>r.stocks,r=>r.treasuries),joint:rows.filter(r=>r.stocks<0&&r.treasuries<0).length};
  });
  return {observations,rolling};
}

// Balanced panel, percentage-point changes. Net out country and period means.
export function aging(){
  const panel=Object.entries(countries).flatMap(([country,rows])=>rows.slice(5,-5).filter(([year])=>year%5===0).map(([year,age])=>{
    const i=year-1970;
    return {country,year,age,change:age-rows[i-5][1],next:mean(rows.slice(i+1,i+6).map(r=>r[2])),
      past:mean(rows.slice(i-4,i+1).map(r=>r[2])),future:rows[i+5][1]-age};
  }));
  function residual(key){
    const avg=mean(panel.map(r=>r[key]));
    return row=>row[key]-mean(panel.filter(r=>r.country===row.country).map(r=>r[key]))-
      mean(panel.filter(r=>r.year===row.year).map(r=>r[key]))+avg;
  }
  return {panel,raw:correlation(panel,r=>r.change,r=>r.next),within:correlation(panel,residual('change'),residual('next')),
    placebo:correlation(panel,residual('future'),residual('past'))};
}

export const dimensions={
  CPIAUCSL:['CPI growth (%)',2],INDPRO:['Industrial production growth (%)',4],UNRATE:['Unemployment (%)',2],
  DGS10:['10-year yield (%)',2],NFCI:['Chicago Fed financial conditions',1],stocks:['Prior year stock return (%)',20],
  NCBCEPNW:['Corporate equity / net worth (%)',50],TDSP:['Household debt payments / income (%)',2]
};
export function quarters(dataset,returns,keys,cutoff){
  const maps={};
  for(const key of keys){
    const map=new Map();
    if(key==='stocks'){
      for(const r of returns)map.set(r.year,100*r.stocks);
    }else for(const row of dataset[key]??[]){
      const day=row.date.slice(0,10),year=Number(day.slice(0,4)),month=Number(day.slice(5,7));
      const value=row[key]??row.value;
      if(!Number.isFinite(value)||day>cutoff)continue;
      // TDSP dates denote quarter starts. Z.1 dates denote quarter ends.
      if(key==='TDSP'?month%3!==1:month%3!==0)continue;
      const q=year*4+Math.floor((month-1)/3);
      if(!map.has(q)||day>map.get(q).day)map.set(q,{day,value});
    }
    maps[key]=map;
  }
  const result=[];
  for(let q=1948*4;q<Math.floor(Number(cutoff.slice(0,4))*4+(Number(cutoff.slice(5,7))-1)/3);q++){
    const year=Math.floor(q/4),quarter=q%4+1;
    const point={year,quarter,stamp:year+' Q'+quarter};
    for(const key of keys)point[key]=key==='stocks'?maps.stocks.get(year-1):maps[key].get(q)?.value;
    if(keys.every(k=>Number.isFinite(point[k])))result.push(point);
  }
  return result;
}
export function nearest(rows,anchor,keys){
  return rows.filter(r=>r.year<anchor.year&&r.quarter===anchor.quarter).map(r=>{
    const distance=Math.sqrt(mean(keys.map(k=>((anchor[k]-r[k])/dimensions[k][1])**2)));
    return {...r,distance};
  }).sort((a,b)=>a.distance-b.distance||a.year-b.year);
}
export function forward(returns,year,horizon,key,limit){
  if(year+horizon>limit)return null;
  const rows=returns.filter(r=>r.year>year&&r.year<=year+horizon);
  if(rows.length!==horizon||rows.some((r,i)=>r.year!==year+i+1||!Number.isFinite(r[key])||r[key]<=-1))return null;
  return Math.expm1(mean(rows.map(r=>Math.log1p(r[key]))));
}
