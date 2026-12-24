import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {incomeStudy,pairedStarts,spendingCuts,planStudy} from '../web/js/income.js';

const plan={balance:100,spend:50,essentials:40,weights:{stocks:100,treasuries:0,cash:0},
  start:2000,years:5,rule:'real',flex:20,reserve:0,inflation:null};
const flat=Array.from({length:6},(_,i)=>({year:2000+i,stocks:0,treasuries:0,cash:0,inflation:0}));
const study=(changes={},data=flat)=>incomeStudy(data,{...plan,...changes});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);

test('a delayed payment restores essential coverage after depletion without erasing the budget cut',()=>{
  const s=study({ss:40,ssDelay:4});
  for(const run of s.runs){
    assert.equal(run.depleted,run.start+1);
    assert.equal(run.firstGap,run.start+2);
    assert.equal(run.worstYear,run.start+2);
    assert.equal(run.worstGap,40);
    assert.equal(run.gapYears,2);
    assert.equal(run.longest,2);
    assert.equal(run.longestCut,3);
    assert.equal(run.total,140);
    assert.deepEqual(run.rows.map(row=>row.gap),[0,0,40,40,0]);
  }
});

test('fixed and indexed benefits use the same price path before and after the start date',()=>{
  const run=study({inflation:25,years:2,ss:10,ssDelay:1,pension:10}).selected;
  close(run.rows[0].paid,40);
  close(run.rows[1].socialSecurity,12.5);
  close(run.rows[1].pensionPayment,10);
  close(run.rows[1].paid,40);
  close(run.rows[1].incomeUsed,18);
  close(run.total,100);
  const reverse=study({inflation:25,years:2,ss:10,ssIndexed:false,pension:10,pensionIndexed:true,pensionDelay:1}).selected;
  close(reverse.rows[1].socialSecurity,10);
  close(reverse.rows[1].pensionPayment,12.5);
});

test('income offsets draws, reserve uses the net amount, excess income is excluded',()=>{
  const run=study({ss:40,reserve:3,pension:30,pensionDelay:1}).selected;
  assert.equal(run.rows[0].cash,20);
  assert.equal(run.rows[1].paid,0);
  assert.equal(run.rows[1].incomeUsed,50);
  assert.equal(run.total,250);
  assert.equal(run.ending,90);
  assert.equal(run.gapYears,0);
  assert.equal(run.firstGap,null);
  assert.equal(run.worstYear,null);
  const covered=study({balance:10,ss:50});
  assert.equal(covered.covered,2);
  assert.equal(covered.selected.ending,10);
});

test('distinguishes separate gap spells, full budget and portfolio requests',()=>{
  const run=study({ss:40,ssDelay:2,ssIndexed:false,pension:60,pensionDelay:4,pensionIndexed:true,
    balance:50,inflation:0},flat).selected;
  assert.deepEqual(run.rows.map(row=>row.spending),[50,0,40,40,50]);
  assert.equal(run.longestCut,3);
  assert.equal(run.longest,1);
  const fixed=study({balance:500,inflation:25,rule:'nominal',ss:45,ssDelay:3}).selected;
  assert.equal(fixed.longest,1);
  assert.equal(fixed.shortfall,null);
  assert.equal(fixed.below,4);
  assert.equal(fixed.gapYears,1);
  const split=study({balance:50,ss:40,ssDelay:2,ssIndexed:false},
    flat.map((r,i)=>({...r,inflation:i===2?.1:0}))).selected;
  assert.equal(split.gapYears,3);
  assert.equal(split.longest,2);
  assert.equal(split.longestCut,4);
});

test('invalid budgets, delays and benefit settings never produce a result',()=>{
  for(const bad of [{essentials:-1},{essentials:51},{ss:-1},{pension:Infinity},{ssDelay:.5},
    {pensionDelay:-1},{ssIndexed:'false'},{pensionIndexed:null},{ss:20,reserve:4}])
    assert.throws(()=>study(bad));
});

test('historical cohort counts separate income adequacy from ending wealth',()=>{
  const data=JSON.parse(readFileSync(new URL('../web/data/portfolio.json',import.meta.url))).returns;
  const s=study({start:1966,years:30,balance:100000,spend:4000,essentials:3600,
    weights:{stocks:60,treasuries:30,cash:10}},data.filter(row=>row.year<=2025));
  assert.deepEqual(s.cohorts.map(c=>[c.strategy,c.survived,c.covered,c.funded]),
    [['real',65,65,65],['nominal',69,0,0],['share',69,22,11],['bands',69,34,29]]);
  assert.equal(s.selected.firstGap,1992);
  assert.equal(s.selected.worstGap/12,300);
  assert.equal(s.selected.gapYears,4);
});

test('each dollar below the household budget is explained once, even with excess benefits',()=>{
  const studyA=study({balance:75,rule:'nominal',inflation:25,years:3}).selected;
  const [,second,third]=studyA.rows;
  close(second.cut,30);
  close(second.ruleCut,10);
  close(second.unfundedCut,20);
  close(second.gap,20);
  close(third.cut,50);
  close(third.ruleCut,18);
  close(third.unfundedCut,32);
  const restored=study({balance:75,rule:'nominal',inflation:25,ss:45,ssDelay:1}).selected;
  close(restored.rows[1].ruleCut,5);
  close(restored.rows[1].unfundedCut,0);
  close(restored.rows[1].gap,0);
  const raised=study({balance:75,rule:'nominal',inflation:-20,years:2}).selected;
  close(raised.rows[1].cut,18.75);
  close(raised.rows[1].ruleCut,0);
  close(raised.rows[1].unfundedCut,18.75);
});

test('spending cuts split at recoveries and distinguish flexible cuts from missed essentials',()=>{
  const rows=study({balance:50,ss:50,ssDelay:2,ssIndexed:false},flat.map((r,i)=>({...r,inflation:i===2?.25:0}))).selected.rows;
  const spells=spendingCuts(rows);
  assert.deepEqual(spells.map(s=>[s.start,s.end,s.peak.year]),[[2001,2001,2001],[2003,2004,2003]]);
  close(spells[0].total,50);
  close(spells[0].gap,40);
  close(spells[1].total,20);
  close(spells[1].gap,0);
  assert.deepEqual(spendingCuts(study({ss:50}).selected.rows),[]);
});

test('saved plans use the same calendar windows regardless of ranking or selected start',()=>{
  const a=study({years:3,balance:150}),b=study({years:3,balance:100,start:2002});
  b.runs.reverse();
  const pairs=pairedStarts(a,b);
  assert.deepEqual(pairs.map(p=>p.start),[2000,2001,2002,2003]);
  assert.ok(pairs.every(p=>p.coverage==='Current only'&&p.savedGapYears===1&&p.currentGapYears===0));
  assert.ok(pairedStarts(b,a).every(p=>p.coverage==='Saved only'));
  assert.ok(pairedStarts(a,a).every(p=>p.coverage==='Both'));
  assert.ok(pairedStarts(b,b).every(p=>p.coverage==='Neither'));
  assert.deepEqual(pairedStarts(a,study({years:4})),[]);
  assert.equal(pairedStarts(a,study({years:3},flat.slice(0,5))).length,3);
});

test('plan years relabel selected paths without shifting payments or historical cohorts',()=>{
  const inputs={...plan,ss:40,ssDelay:4};
  const historical=incomeStudy(flat,inputs);
  const future=planStudy(flat,{...inputs,planStart:2040});
  assert.deepEqual(future.runs,historical.runs);
  assert.deepEqual(pairedStarts(future,historical).map(x=>[x.start,x.end]),[[2000,2004],[2001,2005]]);
  assert.equal(future.selected.depleted,2041);
  assert.equal(future.selected.firstGap,2042);
  assert.equal(future.selected.worstYear,2042);
  assert.equal(future.selected.shortfall,2042);
  assert.equal(future.selected.rows[4].socialSecurity,40);
  for(const [i,c] of future.cohorts.entries()){
    assert.equal(c.selected.total,historical.cohorts[i].selected.total);
    for(const [j,{year,marketYear,...values}] of c.selected.rows.entries()){
      assert.equal(year,2040+j);
      assert.equal(marketYear,2000+j);
      assert.deepEqual({...values,year:marketYear},historical.cohorts[i].selected.rows[j]);
    }
  }
  const alternate=planStudy(flat,{...inputs,planStart:2040,start:2001});
  assert.equal(alternate.selected.rows[0].year,2040);
  assert.equal(alternate.selected.rows.at(-1).marketYear,2005);
  assert.equal(alternate.selected.firstGap,2042);
});

test('plan dates preserve legacy years and require complete historical windows',()=>{
  const legacy=planStudy(flat,plan);
  assert.deepEqual(legacy.selected.rows.map(x=>x.year),[2000,2001,2002,2003,2004]);
  assert.equal(planStudy(flat,{...plan,years:1,planStart:2075,start:2005}).selected.rows[0].year,2075);
  for(const bad of [null,Infinity,'2045',2045.2,9999])assert.throws(()=>planStudy(flat,{...plan,planStart:bad}));
  assert.throws(()=>planStudy(flat,{...plan,years:7}),/up to 6 years/);
  assert.throws(()=>planStudy(flat,{...plan,start:2002}),/historical market period/);
  const data=flat.map((row,i)=>({...row,stocks:[-.5,1,0,0,0,0][i]}));
  const result=planStudy(data,{...plan,planStart:2040,ss:50}).selected;
  assert.equal(result.trough,2040);
  assert.equal(result.recovery,2041);
  assert.equal(result.depleted,null);
});
