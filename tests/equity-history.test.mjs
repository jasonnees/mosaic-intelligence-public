import {test} from 'node:test';
import assert from 'node:assert/strict';
import {equityHistoryReference} from '../web/js/equity-history.js';

const generated='2026-12-16T18:00:00Z',now=new Date('2026-12-16T20:00:00Z');
const lastIndex=2026*4+2;
const point=(index,value)=>({date:`${Math.floor(index/4)}-${['03-31','06-30','09-30','12-31'][index%4]}`,value});
const fixture=(latest=80,history=Array.from({length:80},(_,i)=>i+1))=>{
  const points=[...history,latest].map((value,i)=>point(lastIndex-history.length+i,value));
  return {id:'NCBCEPNW',status:'current',freshness_budget_days:210,error:null,
    latest_observation:points.at(-1).date,points};
};
const compare=m=>equityHistoryReference(m,generated,now);
test('fixed prior 80 quarters excludes current, uses midpoint ties and median',()=>{
  assert.deepEqual(compare(fixture()),{percentile:99.375,median:40.5,n:80,
    first:'2006-09-30',last:'2026-06-30',observation:'2026-09-30'});
  assert.equal(compare(fixture(81)).percentile,100);
  assert.equal(compare(fixture(0)).percentile,0);
  assert.equal(compare(fixture(50,Array(80).fill(50))).percentile,50);
  assert.deepEqual(compare(fixture(80,[999,999,...Array.from({length:80},(_,i)=>i+1)])),compare(fixture()));
});
test('missing or malformed observations suppress the fixed reference without shortening it',()=>{
  for(const change of [
    m=>m.points.shift(),m=>m.points[20].value=null,m=>m.points[20].value=NaN,
    m=>m.points[20].value='20',m=>m.points[20].value=-1,m=>m.points[20].date='2011-09-29',
    m=>m.points[20].date=m.points[19].date,m=>m.points.splice(20,1),
    m=>m.points.reverse(),m=>m.points.at(-1).value=null,
    m=>m.latest_observation='2026-06-30',m=>m.points.push(null)])
  {const m=fixture();change(m);assert.equal(compare(m),null);}
  const m=fixture(80,[null,...Array.from({length:80},(_,i)=>i+1)]);
  assert.deepEqual(compare(m),compare(fixture()));
});
test('stale, unavailable, wrong metric and malformed metadata suppress reference',()=>{
  for(const change of [{id:'NCBCMDPMVCE'},{status:'late'},{status:'unavailable'},
    {status:'unknown'},{error:'Source unavailable'},{freshness_budget_days:undefined},
    {freshness_budget_days:1000},{latest_observation:'2026-12-31'}])
    assert.equal(compare({...fixture(),...change}),null);
  assert.equal(equityHistoryReference(fixture(),'2026-12-14T00:00:00Z',now),null);
  assert.equal(equityHistoryReference(fixture(),generated,new Date('2027-05-01T00:00:00Z')),null);
  assert.equal(equityHistoryReference(fixture(),'invalid',now),null);
});

test('a quarter after the snapshot UTC date cannot become current merely by viewing later',()=>{
  const after=new Date('2026-09-30T12:00:00Z');
  assert.equal(equityHistoryReference(fixture(),'2026-09-29T23:00:00Z',after),null);
  assert.equal(equityHistoryReference(fixture(),'2026-09-30T00:00:00Z',after)?.observation,'2026-09-30');
});
