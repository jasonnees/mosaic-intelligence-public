import test from 'node:test';
import assert from 'node:assert/strict';
import {gasolineSeasonality} from '../web/js/gasoline-seasonality.js';

function fixture(latest='2026-11-23'){
  const generated=latest+'T12:00:00Z',now=new Date(generated);
  const item={series_id:'GASREGW',source:'fred',source_url:'https://fred.stlouisfed.org/series/GASREGW',
    reliability:'official',frequency:'weekly',unit:'dollars per gallon',raw_unit:'dollars per gallon',transform:'level',
    max_age_days:21,live_ok:true,observation:{observed_at:latest,value:3.642,status:'fresh'}};
  const catalog={generated,expires:new Date(now.getTime()+86400000).toISOString(),indicators:[item]};
  const points=[261,209,157,156,104,52,0].map((w,i)=>({
    date:new Date(now-w*7*86400000).toISOString().slice(0,10)+'T00:00:00.000',
    GASREGW:[3.395,3.648,3.289,9,3.044,3.061,3.642][i]
  }));
  const payload={generated,series_id:'GASREGW',points};
  return {catalog,payload,now,item,points};
}
const run=f=>gasolineSeasonality(f.catalog,f.payload,f.now);

test('uses exact survey Mondays, even across February 29, with an unrounded mean',()=>{
  const f=fixture();
  assert.deepEqual(run(f),{status:'current',latest:'2026-11-23',price:3.642,mean:3.2874,difference:0.3546,
    min:3.044,max:3.648,reference:[{date:'2025-11-24',value:3.061},{date:'2024-11-25',value:3.044},
      {date:'2023-11-20',value:3.289},{date:'2022-11-21',value:3.648},{date:'2021-11-22',value:3.395}]});
  f.points[3].GASREGW=null; // An unrelated week cannot change the five observations.
  assert.equal(run(f).mean,3.2874);
  for(const p of f.points)p.GASREGW=3.642;
  assert.equal(run(f).difference,0);
});

test('skipped or null reference weeks are explicitly identified, never backfilled',()=>{
  for(const drop of [false,true]){
    const f=fixture();
    if(drop)f.points.splice(2,1);else f.points[2].GASREGW=null;
    const r=run(f);
    assert.match(r.reason,/2023-11-20/);
    assert.equal(r.mean,undefined);
  }
});

test('does not cross the May 14, 2018 survey redesign',()=>{
  assert.match(run(fixture('2023-05-08')).reason,/survey change/);
  assert.equal(run(fixture('2023-05-15')).reference.at(-1).date,'2018-05-14');
});

test('fails closed on mismatched, noncurrent or malformed weekly evidence',()=>{
  for(const change of [
    f=>f.item.source_url='https://fred.stlouisfed.org/series/OTHER',
    f=>f.item.raw_unit='cents per gallon',
    f=>f.item.live_ok=false,
    f=>f.catalog.indicators.push(f.item),
    f=>f.catalog.expires='invalid',
    f=>f.now=new Date('2026-11-25'),
    f=>f.catalog.generated=f.payload.generated='2027-01-01T00:00:00Z',
    f=>{f.now=new Date('2026-12-20');f.catalog.generated=f.payload.generated=f.now.toISOString();f.catalog.expires='2026-12-21T00:00:00Z';},
    f=>f.item.observation.status='stale',
    f=>f.item.observation.value=3.643,
    f=>f.payload.series_id='OTHER',
    f=>f.payload.generated='2026-11-23T11:59:00Z',
    f=>f.points.at(-1).GASREGW=null,
    f=>f.points.push({date:'2026-11-30',GASREGW:null}),
    f=>f.points[3].date=f.points[2].date,
    f=>f.points[3].date='2023-11-28',
    f=>f.points[3].date='2023-11-32',
    f=>f.points[1].GASREGW='3.000',
    f=>f.points[1].GASREGW=3.0001,
    f=>f.points[1].GASREGW=-1,
    f=>f.points[1].GASREGW=NaN
  ]){
    const f=fixture();change(f);
    const result=run(f);
    assert.equal(result.status,'unavailable',String(change));
    assert.equal(result.difference,undefined);
  }
});
