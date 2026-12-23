import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {incomeStudy,household} from '../web/js/income.js';
import {claiming,essentialsStress,longevity,sequence,spendingGrid,workLonger} from '../web/js/experiments.js';

const rows=Array.from({length:10},(_,i)=>({year:2000+i,stocks:0,treasuries:0,cash:0,inflation:0}));
const plan=household({weights:{stocks:100,cash:0,treasuries:0},balance:100,essentials:10,spend:20,
  years:5,start:2000,reserve:0,rule:'real',flex:20,inflation:null});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b);
test('spending grid counts exact depletion as funded and rejects incomplete starts',()=>{
  const grid=spendingGrid(rows,plan,2002,2005,5);
  assert.equal(grid.length,21);
  assert.deepEqual(grid[2],{spend:20,covered:4,funded:4,total:4,gap:0,start:null,survived:0});
  assert.equal(grid[3].covered,0);
  assert.equal(grid[3].gap,10);
  assert.equal(spendingGrid(rows,{...plan,reserve:4},2000,2001,5)[4].excluded,true);
  for(const args of [[1999,2002,5],[2000,2006,1],[2004,2002,1],[2000,2002,0]])
    assert.throws(()=>spendingGrid(rows,plan,...args));
});
test('working years earn real returns and include end-year savings, with a common retirement end',()=>{
  const data=rows.map(r=>({...r,stocks:.25,inflation:.1}));
  const p={...plan,pension:11,pensionDelay:2,ss:10,ssDelay:1};
  const results=workLonger(data,p,10);
  assert.deepEqual(results.map(r=>r.delay),[0,1,3]);
  const one=results[1];
  close(one.opening,125/1.1+10);
  close(one.plan.pension,10);
  assert.equal(one.plan.pensionDelay,1);
  assert.equal(one.plan.ssDelay,0);
  assert.equal(one.plan.ss,10);
  close(one.run.rows[0].paid,10);
  assert.ok(results.every(x=>x.run.rows.at(-1).year===2004));
  assert.deepEqual(results[0].run,incomeStudy(data,p).selected);
  assert.throws(()=>workLonger(rows,p,-1));
});
test('claiming uses the supplied payment, leaves the input untouched, and keeps full periods',()=>{
  const [a,b]=claiming(rows,plan,2,10);
  assert.equal(a.run.ending,0);
  assert.equal(b.run.ending,30);
  assert.equal(b.count,6);
  assert.deepEqual(b.run.rows.map(r=>r.incomeUsed),[0,0,10,10,10]);
  assert.equal(plan.ss,0);
  assert.throws(()=>claiming(rows,plan,5,10));
});
test('return order changes spending outcomes while leaving inflation on the original dates',()=>{
  const data=rows.map((r,i)=>({...r,stocks:[-.5,1][i]??0,inflation:i===0?.1:0}));
  const {original,reversed}=sequence(data,{...plan,years:2});
  close(original.ending,36/1.1);
  close(reversed.ending,69/1.1);
  assert.deepEqual(reversed.rows.map(r=>r.cpi),[.1,0]);
  assert.equal(data[0].stocks,-.5);
});
test('essential cost stress uses a percentage point premium and preserves flexible spending inflation',()=>{
  const p={...plan,essentials:20,inflation:10,balance:200};
  const s=incomeStudy(rows,p).selected;
  const stress=essentialsStress(s,p,2);
  assert.equal(stress.first,2001);
  close(stress.rows[1].need,20*1.12/1.10);
  close(stress.rows[4].gap,20*((1.12/1.10)**4-1));
  assert.equal(essentialsStress(s,p,0).count,s.gapYears);
  assert.throws(()=>essentialsStress(s,p,-2));
});
test('longer durations omit incomplete selected replays and preserve available cohort counts',()=>{
  const data=JSON.parse(readFileSync('web/data/portfolio.json')).returns.filter(r=>r.year<=2025);
  const replays=longevity(data,{...plan,start:1996});
  assert.deepEqual(replays.map(x=>x.count),[79,69,59,49]);
  assert.deepEqual(replays.map(x=>x.run?.start??null),[1996,1996,null,null]);
});

import {householdBudget} from '../web/js/household.js';

test('linked loan stays separate from housing and debt, flexible spending is cut first',()=>{
  const p={income:6000,housing:300,debt:400,other:1900,flexible:900,savings:12000,loss:30,increase:10,linked:true};
  const {before,after}=householdBudget(p,{before:1400,after:1800});
  close(before.essentials,4000);
  close(after.essentials,4590);
  close(after.pay,4200);
  close(after.margin,-1290);
  close(after.gap,390);
  close(after.monthsUntilEmpty,12000/390);
  close(after.housingShare,.5);
  close(after.debtShare,2200/4200);
  assert.equal(householdBudget(p,null),null);
  const self=householdBudget({...p,linked:false,loss:100},null).after;
  assert.equal(self.housingShare,null);
  assert.equal(self.debtShare,null);
  assert.equal(self.gap,2790);
  assert.equal(householdBudget({...p,linked:false,savings:-1},null),null);
});
