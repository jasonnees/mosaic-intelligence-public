import assert from 'node:assert/strict';
import test from 'node:test';
import {budgetFlow} from '../web/js/flow-atlas.js';
import {syntheticBudget} from './fixtures/treasury-budget.mjs';

const generated='2026-12-30T12:00:00.000Z',now=new Date(generated);
const catalog={generated,expires:'2026-12-31T12:00:00.000Z',mode:'scheduled'};
const draw=(b,period='month')=>budgetFlow({generated,treasury_budget:b},catalog,period,now);
test('deficits, surpluses and negative components conserve the original signs and band widths',()=>{
  for(const period of ['month','fytd']){
    const chart=draw(syntheticBudget(generated),period);
    assert.equal(chart.summary.label,period==='month'?'Deficit':'Surplus');
    assert.equal(chart.summary.value,10);
    assert.equal(chart.rows.at(-1)[1],period==='month'?-10:10);
    assert.ok(chart.links.every(l=>l.value>0));
    assert.equal(chart.links.reduce((n,l)=>n+(l.target===0?l.value:-l.value),0),0);
    assert.equal(chart.links.find(l=>l.description==='Negative receipts').source,0);
    assert.equal(chart.links.find(l=>l.description==='Outlay offsets').target,0);
    assert.equal(chart.rows.filter(r=>r[1]===-1).length,2);
  }
});
test('withhold mixed, stale, incomplete or unbalanced budget snapshots',()=>{
  for(const edit of [b=>b.periods.month.receipts.pop(),b=>b.periods.fytd.totals.balance++,
    b=>b.periods.month.outlays[0].cents++,b=>b.sha256.latest=null,b=>b.generated='',
    b=>b.source='unverified',b=>b.unit='millions',b=>b.period_end='2026-10-31',
    b=>b.period_end='2026-11-29',b=>b.fiscal_year=2026]){
    const b=syntheticBudget(generated);edit(b);assert.equal(draw(b),null);
  }
});
