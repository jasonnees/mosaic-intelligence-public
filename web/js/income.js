import {simulate} from './model.js';

export const rules = {
  real:'Inflation-linked', nominal:'Fixed dollars',
  share:'Percent of balance', bands:'Spending guardrails'
};

export function rolling(annual, end, lengths=[5,10,20,30]){
  const sample=annual.filter(r=>r.year<=end);
  return lengths.flatMap(n=>sample.slice(n-1).map((last,i)=>{
    const start=sample[i].year;
    const rows=sample.slice(i,i+n);
    if(rows.some((r,j)=>r.year!==start+j || !Number.isFinite(r.return) || r.return<=-1))
      throw Error('Incomplete rolling window.');
    return {start,end:last.year,n,rate:Math.expm1(rows.reduce((s,r)=>s+Math.log1p(r.return),0)/n)};
  }));
}

export function incomeStudy(data,plan){
  const {balance,weights,spend,start,years,reserve,flex,inflation,rule}=plan;
  const first=data[0]?.year,last=data.at(-1)?.year;
  if(!Number.isInteger(years)||years<1||!Number.isInteger(start)||start<first||start+years-1>last)
    throw Error('Choose a complete retirement window within '+first+'–'+last+'.');
  if(!Object.hasOwn(rules,rule)||![balance,spend,flex,reserve].every(Number.isFinite)||
     spend<=0||spend>balance||flex<0||flex>100||reserve<0||reserve*spend>balance||
     (inflation!==null && (!Number.isFinite(inflation)||inflation<=-100||inflation>100)))
    throw Error('Check spending, reserve size, inflation and flexibility. Spending and the opening reserve must each fit within the balance.');
  const annual=simulate(data,weights,first,last,balance,true).annual;
  if(data.some((r,i)=>r.year!==annual[i]?.year || !Number.isFinite(r.cash)||r.cash<=-1))
    throw Error('Incomplete annual cash returns.');
  const rate=spend/balance;
  function retire(index,strategy){
    let cash=reserve*spend,invested=balance-cash,prices=1,budget=spend;
    let high=balance,target=balance,drawdown=0,trough=null;
    let depleted=null,shortfall=null,total=0,minimum=Infinity,below=0;
    const rows=[];
    for(let i=index;i<index+years;i++){
      const {year,nominal}=annual[i],opening=invested+cash;
      const cpi=inflation===null?annual[i].inflation:inflation/100;
      if(strategy==='bands'&&i>index){
        const ratio=opening>0?budget*prices/opening:Infinity;
        if(ratio>rate*1.2)budget=Math.max(spend*(1-flex/100),budget*.9);
        else if(ratio<rate*.8)budget=Math.min(spend*(1+flex/100),budget*1.1);
      }
      const requested={real:spend*prices,nominal:spend,share:opening*rate,bands:budget*prices}[strategy];
      const paid=Math.min(opening,requested),fromCash=Math.min(cash,paid);
      const realPaid=paid/prices;
      if(paid+1e-7<requested)shortfall??=year;
      if(realPaid+1e-7<spend)below++;
      minimum=Math.min(minimum,realPaid);
      total+=realPaid;
      cash=(cash-fromCash)*(1+data[i].cash);
      invested=Math.max(0,invested-(paid-fromCash))*(1+nominal);
      if(paid===opening){depleted??=year;invested=cash=0;}
      prices*=1+cpi;
      const closing=invested+cash,real=closing/prices;
      if(![real,closing,prices,total].every(Number.isFinite))throw Error('These inputs exceed the supported range.');
      high=Math.max(high,real);
      const decline=real/high-1;
      if(decline<drawdown-1e-12){drawdown=decline;trough=year;target=high;}
      rows.push({year,opening,requested,paid,realPaid,closing,real,cash,decline,cpi,nominal});
    }
    const recovery=trough===null?null:rows.find(r=>r.year>trough&&r.real>=target-1e-8)?.year??null;
    return {strategy,start:data[index].year,rows,depleted,shortfall,minimum,below,total,
      ending:rows.at(-1).real,drawdown,trough,recovery};
  }
  const cohorts=Object.keys(rules).map(strategy=>{
    const runs=data.slice(0,data.length-years+1).map((_,i)=>retire(i,strategy));
    const selected=runs.find(r=>r.start===start);
    runs.sort((a,b)=>a.total+1e-6<b.total?-1:b.total+1e-6<a.total?1:a.ending-b.ending);
    return {strategy,selected,runs,survived:runs.filter(r=>r.depleted===null).length,
      funded:runs.filter(r=>r.below===0).length};
  });
  return {cohorts,...cohorts.find(c=>c.strategy===rule)};
}
