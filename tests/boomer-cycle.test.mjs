import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DFA_SOURCE,cohortSummary,phaseComparison,predictiveComparison,validatedDfa} from '../web/js/boomer-cycle.js';
const portfolio=JSON.parse(fs.readFileSync(new URL('../web/data/portfolio.json',import.meta.url)));
const fixture=()=>{
  const points=[];
  for(let key=1989*4+2;key<=2026*4+2;key++){
    const year=Math.floor(key/4),quarter=key%4+1;
    points.push({year,quarter,netWorth:40+8*Math.sin((key-7958)/10),equities:50,realEstate:45});
  }
  return {schema:1,source:DFA_SOURCE,status:'available',retrieved:'2026-12-21T00:00:00Z',sha256:'a'.repeat(64),points};
};
test('actual bundled market returns reproduce the locked historical test',()=>{
  const r=phaseComparison(portfolio);
  assert.deepEqual(r.phases.map(p=>p.n),[41,34,5]);
  assert.deepEqual(r.phases.map(p=>p.end),[1986,2020,2025]);
  assert.ok(Math.abs(r.phases[2].stocks-0.09426899545)<1e-8);
  assert.ok(Math.abs(r.phases[2].treasuries+0.07002881873)<1e-8);
  assert.ok(Math.abs(r.phases[2].inflation-0.04458744505)<1e-8);
  assert.equal(r.outcomes[1].windows,55);
  assert.equal(r.outcomes[1].percentile,0);
  assert.ok(r.outcomes[0].delta>0);
});
test('DFA source, availability and data structure fail closed',()=>{
  const data=fixture();
  assert.equal(cohortSummary(data).latest.year,2026);
  assert.equal(cohortSummary(data).metrics[1].yearChange,0);
  for(const bad of [null,{...data,status:'unavailable'},{...data,source:'wrong'},{...data,sha256:null},
    {...data,points:data.points.slice(1)}, {...data,points:[...data.points,data.points.at(-1)]},
    {...data,points:data.points.map((p,i)=>i===5?{...p,netWorth:null}:p)}]){
    assert.equal(validatedDfa(bad),null);
    assert.equal(predictiveComparison(portfolio,bad),null);
  }
});
test('expanding-window models never train on target or future returns',()=>{
  const dfa=fixture(),result=predictiveComparison(portfolio,dfa);
  assert.equal(result.predictions.length,11);
  assert.equal(result.predictions[0].year,2015);
  assert.ok(result.predictions.every(p=>p.trainEnd<p.year));
  assert.ok(Number.isFinite(result.modelRmse)&&Number.isFinite(result.baselineRmse));
  const modified={...portfolio,returns:portfolio.returns.map(p=>p.year>=2015?{...p,stocks:0.99}:p)};
  const second=predictiveComparison(modified,dfa);
  assert.equal(second.predictions[0].model,result.predictions[0].model);
  assert.equal(second.predictions[0].baseline,result.predictions[0].baseline);
  const futureDfa={...dfa,points:dfa.points.map(p=>p.year>=2014?{...p,netWorth:99}:p)};
  assert.equal(predictiveComparison(portfolio,futureDfa).predictions[0].model,result.predictions[0].model);
  assert.equal(predictiveComparison(portfolio,{...dfa,points:dfa.points.map(p=>({...p,netWorth:50}))}),null);
});
test('incomplete or invalid market rows cannot be reported as evidence',()=>{
  assert.equal(phaseComparison({...portfolio,returns:portfolio.returns.slice(1)}),null);
  assert.equal(phaseComparison({...portfolio,returns:portfolio.returns.map((p,i)=>i===0?{...p,inflation:-1}:p)}),null);
});
