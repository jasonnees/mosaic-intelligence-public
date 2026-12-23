import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {incomeStudy} from '../web/js/income.js';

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
