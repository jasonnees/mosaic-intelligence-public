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

// Old saved plans contain only a single spending target. Keep their withdrawals
// unchanged and apply the same illustrative 90/10 split as a new example.
export function household(plan){
  return {planStart:plan.start,essentials:plan.spend*.9,ss:0,ssDelay:0,ssIndexed:true,
    pension:0,pensionDelay:0,pensionIndexed:false,...plan};
}

export function incomeStudy(data,plan,{onlyRule=false}={}){
  const {balance,weights,spend,start,years,reserve,flex,inflation,rule}=plan;
  const {essentials,ss,ssDelay,ssIndexed,pension,pensionDelay,pensionIndexed}=household(plan);
  const first=data[0]?.year,last=data.at(-1)?.year;
  if(!Number.isInteger(years)||years<1||!Number.isInteger(start)||start<first||start+years-1>last)
    throw Error('Choose a complete retirement window within '+first+'–'+last+'.');
  if(!Number.isFinite(spend)||!Number.isFinite(essentials)||essentials<0||spend<=0||essentials>spend)
    throw Error('Enter nonnegative essential and flexible expenses with a positive annual total.');
  if(![ss,pension].every(v=>Number.isFinite(v)&&v>=0)||
     ![ssDelay,pensionDelay].every(v=>Number.isInteger(v)&&v>=0)||
     ![ssIndexed,pensionIndexed].every(v=>typeof v==='boolean'))
    throw Error('Enter nonnegative annual income and whole years of delay.');
  const firstDraw=Math.max(0,spend-(ssDelay===0?ss:0)-(pensionDelay===0?pension:0));
  if(!Object.hasOwn(rules,rule)||![balance,flex,reserve].every(Number.isFinite)||
     flex<0||flex>100||reserve<0||reserve*firstDraw>balance||
     (inflation!==null && (!Number.isFinite(inflation)||inflation<=-100||inflation>100)))
    throw Error('Check the rule, inflation and flexibility. The opening reserve must fit within the balance.');
  const annual=simulate(data,weights,first,last,balance,true).annual;
  if(data.some((r,i)=>r.year!==annual[i]?.year || !Number.isFinite(r.cash)||r.cash<=-1))
    throw Error('Incomplete annual cash returns.');
  const rate=spend/balance;
  function retire(index,strategy){
    let cash=reserve*firstDraw,invested=balance-cash,prices=1,budget=spend;
    let high=balance,target=balance,drawdown=0,trough=null;
    let depleted=null,shortfall=null,total=0,minimum=Infinity,below=0;
    let gapYears=0,firstGap=null,worstGap=0,worstYear=null,streak=0,longest=0;
    let cutStreak=0,longestCut=0;
    const rows=[];
    for(let i=index;i<index+years;i++){
      const {year,nominal}=annual[i],opening=invested+cash;
      const cpi=inflation===null?annual[i].inflation:inflation/100;
      if(strategy==='bands'&&i>index){
        const ratio=opening>0?budget*prices/opening:Infinity;
        if(ratio>rate*1.2)budget=Math.max(spend*(1-flex/100),budget*.9);
        else if(ratio<rate*.8)budget=Math.min(spend*(1+flex/100),budget*1.1);
      }
      // The rule sets a household budget. Offset it with income first.
      // A fixed payment is quoted in nominal dollars even during its delay.
      const planned={real:spend*prices,nominal:spend,share:opening*rate,bands:budget*prices}[strategy];
      const socialSecurity=i-index<ssDelay?0:ss*(ssIndexed?prices:1);
      const pensionPayment=i-index<pensionDelay?0:pension*(pensionIndexed?prices:1);
      const income=socialSecurity+pensionPayment;
      const requested=Math.max(0,planned-income);
      const paid=Math.min(opening,requested),fromCash=Math.min(cash,paid);
      const realPaid=paid/prices;
      const incomeUsed=Math.min(income,Math.max(planned,spend*prices))/prices;
      const spending=realPaid+incomeUsed;
      // Break each missing budget dollar into exactly one cause. Benefits
      // can restore part of a cut, and an unfunded raise is not a budget loss.
      const cut=spending+1e-7<spend?spend-spending:0;
      const ruleCut=Math.min(cut,Math.max(0,spend-(requested/prices+incomeUsed)));
      const unfundedCut=cut-ruleCut;
      const gap=spending+1e-7<essentials?essentials-spending:0;
      if(gap){
        gapYears++;
        firstGap??=year;
        longest=Math.max(longest,++streak);
        if(gap>worstGap+1e-7){worstGap=gap;worstYear=year;}
      }else streak=0;
      if(paid+1e-7<requested)shortfall??=year;
      if(cut){
        below++;
        longestCut=Math.max(longestCut,++cutStreak);
      }else cutStreak=0;
      minimum=Math.min(minimum,spending);
      total+=spending;
      cash=(cash-fromCash)*(1+data[i].cash);
      invested=Math.max(0,invested-(paid-fromCash))*(1+nominal);
      if(paid===opening){depleted??=year;invested=cash=0;}
      prices*=1+cpi;
      const closing=invested+cash,real=closing/prices;
      if(![real,closing,prices,total,income,planned].every(Number.isFinite))throw Error('These inputs exceed the supported range.');
      high=Math.max(high,real);
      const decline=real/high-1;
      if(decline<drawdown-1e-12){drawdown=decline;trough=year;target=high;}
      rows.push({year,opening,requested,paid,realPaid,socialSecurity,pensionPayment,incomeUsed,spending,essentials,gap,cut,ruleCut,unfundedCut,closing,real,cash,decline,cpi,nominal});
    }
    const recovery=trough===null?null:rows.find(r=>r.year>trough&&r.real>=target-1e-8)?.year??null;
    return {strategy,start:data[index].year,rows,depleted,shortfall,minimum,below,total,
      gapYears,firstGap,worstGap,worstYear,longest,longestCut,ending:rows.at(-1).real,drawdown,trough,recovery};
  }
  const cohorts=(onlyRule?[rule]:Object.keys(rules)).map(strategy=>{
    const runs=data.slice(0,data.length-years+1).map((_,i)=>retire(i,strategy));
    const selected=runs.find(r=>r.start===start);
    runs.sort((a,b)=>a.total+1e-6<b.total?-1:b.total+1e-6<a.total?1:a.ending-b.ending);
    return {strategy,selected,runs,survived:runs.filter(r=>r.depleted===null).length,
      covered:runs.filter(r=>r.gapYears===0).length,
      funded:runs.filter(r=>r.below===0).length};
  });
  return {cohorts,...cohorts.find(c=>c.strategy===rule)};
}

// Consecutive calendar years below the full budget. A recovery splits spells
// even when purchasing power falls again the next year.
export function spendingCuts(rows){
  const spells=[];
  for(const row of rows){
    if(!row.cut)continue;
    let spell=spells.at(-1);
    if(!spell||spell.end!==row.year-1){
      spell={start:row.year,end:row.year,total:0,rule:0,unfunded:0,gap:0,peak:row};
      spells.push(spell);
    }
    spell.end=row.year;
    spell.total+=row.cut;
    spell.rule+=row.ruleCut;
    spell.unfunded+=row.unfundedCut;
    spell.gap+=row.gap;
    if(row.cut>spell.peak.cut+1e-7)spell.peak=row;
  }
  return spells;
}

// The runs are ranked independently by lifetime spending. Pair on the years
// actually observed, so neither rankings nor a shorter horizon bias the count.
export function pairedStarts(current,saved){
  const byYear=new Map(saved.runs.map(run=>[run.start,run]));
  const pairs=[];
  for(const a of current.runs){
    const b=byYear.get(a.start);
    if(!b||a.rows.length!==b.rows.length)continue;
    const coveredA=a.gapYears===0,coveredB=b.gapYears===0;
    const coverage=coveredA?(coveredB?'Both':'Current only'):(coveredB?'Saved only':'Neither');
    pairs.push({start:a.start,end:a.rows.at(-1).year,coverage,
      currentGapYears:a.gapYears,savedGapYears:b.gapYears,
      currentWorstMonthlyGap:a.worstGap/12,savedWorstMonthlyGap:b.worstGap/12,
      currentSpending:a.total,savedSpending:b.total,currentEnding:a.ending,savedEnding:b.ending});
  }
  return pairs.sort((a,b)=>a.start-b.start);
}

// "start" remains the historical key for saved scenarios and matched cohorts.
// A legacy scenario used that same year for its household calendar.
export function periodError(p,historyLength){
  if(!Number.isInteger(p.planStart)||p.planStart<1000||!Number.isInteger(p.years)||
     p.years<1||p.planStart+p.years-1>9999)
    return 'Enter four-digit years. The plan must end in or after its start year.';
  if(p.years>historyLength)return 'Choose a plan of up to '+historyLength+' years to fit the available history.';
  return '';
}

export function onPlanCalendar(run,planStart){
  const shift=planStart-run.start;
  const result={...run,planStart,rows:run.rows.map(row=>({
    ...row,year:row.year+shift,marketYear:row.year
  }))};
  for(const key of ['depleted','shortfall','firstGap','worstYear','trough','recovery']){
    if(run[key]!=null)result[key]=run[key]+shift;
  }
  return result;
}

// Remap only the selected paths. Rankings, matches and cohort exports must
// continue to identify the actual source windows, even for future plans.
export function planStudy(data,plan){
  const p=household(plan);
  const error=periodError(p,data.length);
  if(error)throw Error(error);
  if(!Number.isInteger(p.start)||p.start<data[0].year||p.start+p.years-1>data.at(-1).year)
    throw Error('Choose a historical market period that covers the full plan.');
  const study=incomeStudy(data,p);
  const cohorts=study.cohorts.map(c=>({...c,selected:onPlanCalendar(c.selected,p.planStart)}));
  return {...study,cohorts,selected:cohorts.find(c=>c.strategy===p.rule).selected};
}
