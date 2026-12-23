import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {incomeStudy,rolling} from '../web/js/income.js';
import {nearest,quarters,forward,correlation,aging,fiscalStudy,regimes} from '../web/js/studies.js';
import {simulate} from '../web/js/model.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
const data=JSON.parse(readFileSync(new URL('../web/data/portfolio.json',import.meta.url))).returns;
const assumptions={weights:{stocks:100,treasuries:0,cash:0},balance:100,spend:10,start:2000,years:2,
  reserve:0,flex:20,inflation:null,rule:'real'};
const sample=[{year:2000,stocks:-.5,treasuries:0,cash:0,inflation:.1},
  {year:2001,stocks:1,treasuries:0,cash:0,inflation:0}];
const run=(opts={},rows=sample)=>incomeStudy(rows,{...assumptions,...opts}).selected;

test('withdrawal timing, inflation and guardrail floors',()=>{
  close(run().total,20);
  close(run().ending,(45-11)*2/1.1);
  close(run({rule:'nominal'}).ending,70/1.1);
  close(run({rule:'bands',flex:5}).rows[1].paid,9.5*1.1);
  close(run({rule:'share'}).rows[1].paid,4.5);
  close(run({inflation:0}).ending,70);
  close(run({reserve:2}).ending,(40-1)*2/1.1);
  assert.equal(run({rule:'share'}).below,1);
  assert.equal(run().recovery,null);
  assert.equal(run({inflation:0},[sample[0],{...sample[1],stocks:2}]).recovery,2001);
});
test('exact depletion and shortfall are different',()=>{
  const paid=run({spend:100,years:1});
  assert.equal(paid.depleted,2000);
  assert.equal(paid.shortfall,null);
  assert.equal(run({spend:100}).shortfall,2001);
  assert.equal(run({spend:100}).minimum,0);
  assert.equal(run({spend:100}).drawdown,-1);
});
test('bad plans fail without shortening cohorts',()=>{
  for(const bad of [{years:3},{years:0},{start:2001},{reserve:11},{spend:0},{inflation:-100},{flex:NaN},{rule:'missing'}])
    assert.throws(()=>run(bad));
  assert.throws(()=>run({},[sample[0],{...sample[1],cash:null}]));
  assert.throws(()=>run({},[sample[0],{...sample[1],year:2002}]));
});
test('rolling results include only contiguous in-window years and keep one-year volatility missing',()=>{
  const result=simulate(data,assumptions.weights,2022,2022);
  assert.equal(result.volatility,null);
  assert.equal(rolling(result.annual,2022).length,0);
  const full=simulate(data,assumptions.weights,1928,2025);
  const rows=rolling(full.annual,1957);
  assert.equal(rows.length,26+21+11+1);
  close(rows.at(-1).rate,simulate(data,assumptions.weights,1928,1957).annualized);
  assert.throws(()=>rolling([{year:1,return:0},{year:3,return:0}],3,[2]));
});
test('quarter alignment excludes incomplete months and future outcomes',()=>{
  const set={TDSP:[{date:'2020-01-01',TDSP:8}],NFCI:[{date:'2020-03-25',NFCI:1},{date:'2020-03-30',NFCI:2}]};
  const keys=['NFCI','TDSP','stocks'];
  assert.equal(quarters(set,data,keys,'2020-03-31').length,0);
  const [point]=quarters(set,data,keys,'2020-04-01');
  assert.equal(point.NFCI,2);
  close(point.stocks,data.find(r=>r.year===2019).stocks*100);
  const candidates=[point,{...point,year:2019},{...point,year:2021},{...point,year:2018,quarter:2}];
  assert.deepEqual(nearest(candidates,point,keys).map(r=>r.year),[2019]);
  assert.equal(forward(data,2019,3,'stocks',2021),null);
  close(forward(data,2019,3,'stocks',2022),simulate(data,assumptions.weights,2020,2022).annualized);
  assert.equal(forward(data.filter(r=>r.year!==2020),2019,3,'stocks',2022),null);
});
test('balanced country panel, disjoint regimes, and exact correlation windows',()=>{
  const panel=aging();
  assert.equal(panel.panel.length,80);
  assert.ok([panel.within,panel.placebo,panel.raw].every(v=>Math.abs(v)<=1));
  assert.equal(correlation([1,2,3],x=>x,x=>-x),-1);
  assert.equal(correlation([1,2,3],x=>x,()=>0),null);
  for(const t of [0,2,3]){
    const groups=regimes(data,t);
    assert.equal(new Set(groups.flatMap(g=>g.rows.map(r=>r.year))).size,56);
    assert.equal(groups.reduce((n,g)=>n+g.rows.length,0),56);
  }
  const study=fiscalStudy(data,10);
  assert.equal(study.rolling.length,89);
  assert.equal(study.observations.length,60);
  assert.equal(study.observations.at(-1).year,2025);
  assert.equal(study.rolling.at(-1).year,2025);
});
