import test from 'node:test';
import assert from 'node:assert/strict';
import {allocationMix,stressOutcomes,retirementDistribution,incomeFlow} from '../web/js/portfolio-visuals.js';
import {planStudy} from '../web/js/income.js';
import {readFileSync} from 'node:fs';

const allStocks={stocks:100,treasuries:0,cash:0};
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);

test('target allocation shows entered shares and dollars without inventing holdings',()=>{
  const mix=allocationMix({stocks:60,treasuries:35,cash:5},12345);
  assert.deepEqual(mix.map(r=>r.share),[60,35,5]);
  near(mix.reduce((sum,r)=>sum+r.dollars,0),12345);
  near(mix[2].dollars,617.25);
  assert.equal(allocationMix({stocks:51,treasuries:50,cash:0},12345),null);
  assert.equal(allocationMix({stocks:100,treasuries:0,cash:0,other:0},1000),null);
  assert.equal(allocationMix({stocks:-1,treasuries:101,cash:0},1000),null);
  assert.equal(allocationMix(allStocks,0),null);
});

test('historical stress changes use identical opening dollars and compound the same nominal or real returns',()=>{
  const data={returns:[.2,-.5,0].map((stocks,i)=>({year:2000+i,stocks,treasuries:0,cash:0,inflation:.1})),
    scenarios:{gain:[2000,2000],loss:[2000,2001],flat:[2002,2002]}};
  const nominal=stressOutcomes(data,allStocks,1000,false);
  assert.deepEqual(nominal.map(r=>r.opening),[1000,1000,1000]);
  assert.deepEqual(nominal.map(r=>r.change),[200,-400,0]);
  for(const [i,expected] of [20,-40,0].entries())near(nominal[i].rate,expected);
  const real=stressOutcomes(data,allStocks,2000,true);
  near(real[0].closing,2000*1.2/1.1);
  near(real[1].closing,2000*1.2*.5/1.1**2);
  near(real[2].rate,100*(1/1.1-1));
  for(const row of real)near(row.rate,100*row.change/row.opening);
  assert.equal(stressOutcomes({...data,scenarios:{missing:[2000,2003]}},allStocks,1000,false),null);
  assert.equal(stressOutcomes(data,allStocks,1000,'real'),null);
});

function cohortFixture(n,years=2){
  const rule='real',planStart=2050,first=2000;
  // The sample is deliberately unsorted; quantiles must order each horizon
  // separately, and plan dates must not replace the historical start key.
  const runs=Array.from({length:n},(_,i)=>({start:first+i,strategy:rule,rows:Array.from({length:years},(_,j)=>({
    year:first+i+j,real:100*(j===0?i:n-1-i),spending:100+10*i+j
  }))})).reverse();
  const pick=runs[0];
  const selected={...pick,rows:pick.rows.map((r,j)=>({...r,marketYear:r.year,year:planStart+j}))};
  return {study:{runs,selected},plan:{rule,planStart,years,start:pick.start},manifest:{first_year:first,last_year:first+n+years-2}};
}
test('pointwise historical sample percentiles use all complete cohorts and correctly remap selected years',()=>{
  const {study,plan,manifest}=cohortFixture(10);
  const d=retirementDistribution(study,plan,manifest);
  assert.equal(d.kind,'percentiles');
  assert.equal(d.count,10);
  assert.equal(d.firstStart,2000);
  assert.equal(d.lastStart,2009);
  assert.equal(d.selectedStart,2009);
  assert.deepEqual(d.real.map(r=>r.year),[2050,2051]);
  assert.deepEqual(d.real.map(r=>r.selected),[900,0]);
  for(const row of d.real){
    assert.deepEqual([row.min,row.p10,row.p25,row.median,row.p75,row.p90,row.max],[0,90,225,450,675,810,900]);
  }
  assert.deepEqual([d.spending[0].p10,d.spending[1].p90],[109,182]);
  const narrow=cohortFixture(3),single=cohortFixture(1);
  assert.equal(retirementDistribution(narrow.study,narrow.plan,narrow.manifest).kind,'range');
  assert.equal(retirementDistribution(single.study,single.plan,single.manifest).kind,'single');
  const short=cohortFixture(10,1);
  assert.equal(retirementDistribution(short.study,short.plan,short.manifest).real.length,1);
});
test('a distribution fails closed for absent, duplicate, invalid or nonmatching cohorts',()=>{
  for(const damage of [
    a=>a.study.runs.pop(),
    a=>a.study.runs[1].start=a.study.runs[0].start,
    a=>a.study.runs[0].rows[0].real=Infinity,
    a=>a.study.runs[0].rows[0].year++,
    a=>a.study.runs[0].strategy='bands',
    a=>a.study.selected.rows[0].real++,
    a=>a.study.selected.rows[0].marketYear++,
    a=>a.study.selected.rows[0].year++,
  ]){
    const a=cohortFixture(10);damage(a);
    assert.equal(retirementDistribution(a.study,a.plan,a.manifest),null);
  }
});
test('funded flows conserve actual pooled benefits and withdrawals, exclude unmet needs and reconcile totals',()=>{
  const run={total:130,rows:[
    {year:2030,spending:80,essentials:60,incomeUsed:40,realPaid:40,gap:0},
    {year:2031,spending:50,essentials:60,incomeUsed:45,realPaid:5,gap:10},
    {year:2032,spending:0,essentials:60,incomeUsed:0,realPaid:0,gap:60}
  ]};
  assert.deepEqual(incomeFlow(run),{benefits:85,withdrawals:45,spending:130,essentials:110,other:20,gap:70});
  for(const damage of [
    r=>r.rows[0].realPaid=Infinity,
    r=>r.rows[0].realPaid=41,
    r=>r.rows[1].gap=0,
    r=>r.rows[2].year++,
    r=>r.total=200,
  ]){
    const invalid=structuredClone(run);damage(invalid);assert.equal(incomeFlow(invalid),null);
  }
  assert.equal(incomeFlow({total:0,rows:[]}),null);
  assert.deepEqual(incomeFlow({total:0,rows:[{year:2030,spending:0,essentials:0,incomeUsed:0,realPaid:0,gap:0}]}),
    {benefits:0,withdrawals:0,spending:0,essentials:0,other:0,gap:0});
});
test('actual released historical dataset and existing plan engine reconcile in every spending rule',()=>{
  const data=JSON.parse(readFileSync(new URL('../web/data/portfolio.json',import.meta.url),'utf8'));
  const plan={rule:'real',planStart:2050,start:1966,years:30,balance:100000,weights:{stocks:60,treasuries:35,cash:5},
    spend:5000,essentials:4000,reserve:1,flex:20,inflation:null,ss:1000,ssDelay:3,ssIndexed:true,pension:500,pensionDelay:4,pensionIndexed:false};
  for(const rule of ['real','nominal','bands','share']){
    plan.rule=rule;
    const study=planStudy(data.returns,plan),d=retirementDistribution(study,plan,data.manifest);
    assert.equal(d.count,data.manifest.last_year-data.manifest.first_year-plan.years+2);
    assert.equal(d.real.length,30);
    assert.equal(d.real[0].year,2050);
    assert.equal(d.real.at(-1).year,2079);
    assert.deepEqual(d.real.map(r=>r.selected),study.selected.rows.map(r=>r.real));
    const flow=incomeFlow(study.selected);
    assert.ok(flow.benefits>0);
    near(flow.spending,study.selected.total);
    near(flow.spending,flow.essentials+flow.other);
    near(flow.spending,flow.benefits+flow.withdrawals);
  }
});

test('view wiring exports reconciled model values and shows one-year spans instead of an invisible fan',async()=>{
  const {portfolioVisualView}=await import('../web/js/portfolio-visual-view.js');
  const data=JSON.parse(readFileSync(new URL('../web/data/portfolio.json',import.meta.url),'utf8'));
  const p={rule:'real',planStart:2050,start:2020,years:1,balance:100000,weights:{stocks:60,treasuries:35,cash:5},
    spend:5000,essentials:4000,reserve:0,flex:20,inflation:null,ss:2000,ssDelay:0,ssIndexed:true,pension:500,pensionDelay:0,pensionIndexed:false};
  const study=planStudy(data.returns,p);
  const plots=[],exports=[];
  const view=portfolioVisualView({notice:s=>s,table:()=>'<table></table>',
    download:(label,rows,name)=>{exports.push({name,rows});return label;},
    keysHtml:()=>'',plot:(traces,layout,small,respectHistory,label)=>{plots.push({traces,layout,label});return label;},
    esc:String,money:String});
  const html=view.distribution(data,p,study,{dtick:1,tickformat:'d'});
  assert.match(html,/vertical spans/);
  assert.match(html,/cannot estimate future probabilities/);
  for(const plot of plots){
    assert.equal(plot.traces[0].mode,'lines+markers');
    assert.deepEqual(plot.traces[0].x,[2050,2050]);
    assert.equal(plot.traces.at(-1).mode,'markers');
  }
  assert.equal(exports[0].rows[0]['Source updated'],data.manifest.source_updated);
  assert.equal(exports[0].rows[0]['Selected replay ($)'],study.selected.rows[0].real);
  const flow=view.cashFlow(data,p,study.selected),trace=plots.at(-1).traces[0],hub=trace.node.label.indexOf('Total spending');
  assert.match(flow,/not a flow/);
  assert.equal(trace.type,'sankey');
  near(trace.link.value.reduce((s,v,i)=>s+(trace.link.target[i]===hub?v:0),0),study.selected.total);
  near(trace.link.value.reduce((s,v,i)=>s+(trace.link.source[i]===hub?v:0),0),study.selected.total);
  assert.equal(exports.at(-1).rows.find(r=>r.Measure==='Total spending')['Starting-year dollars ($)'],study.selected.total);
});
