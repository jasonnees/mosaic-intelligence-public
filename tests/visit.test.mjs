import test from 'node:test';
import assert from 'node:assert/strict';
import {visitHistory,changesSince,historicalPosition} from '../web/js/visit.js';

const first='2026-12-01',next='2026-12-02';
const sample=(day,value,direction=1)=>({visited:day,generated:day,rows:[
  {id:'A',date:day,unit:'%',transform:'level',value,direction},
  {id:'B',date:first,unit:'%',transform:'level',value,direction}
]});
test('revisions, new readings, reversals and local ordering are distinct',()=>{
  const a=sample(first,1),b=sample(next,2,-1);
  const changes=changesSince(a,b);
  assert.deepEqual(changes.map(r=>r.type),['Direction reversed','Revised']);
  assert.equal(changesSince(a,b,new Set(['B']))[0].id,'B');
  assert.equal(changesSince(a,sample(next,1))[0].type,'New observation');
  assert.equal(changesSince(b,a),null);
  b.rows[0].unit='USD';
  b.rows[1].transform='yoy';
  assert.equal(changesSince(a,b).length,0);
});
test('rendering twice does not erase changes or overwrite newer snapshots',()=>{
  const original=globalThis.localStorage;
  let raw=JSON.stringify(sample(first,1));
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>raw,setItem:(_,v)=>raw=v}});
  try{
    const history=visitHistory(),b=sample(next,2);
    assert.equal(history.read(b).generated,first);
    history.commit();
    assert.equal(history.read(b).generated,first);
    assert.equal(visitHistory().read(b).generated,next);
    history.read(sample(first,1));history.commit();
    assert.equal(JSON.parse(raw).generated,next);
  }finally{Object.defineProperty(globalThis,'localStorage',{value:original});}
});
test('relative highs exclude future, current, missing and tied observations',()=>{
  const rows=Array.from({length:15},(_,n)=>({date:'2026-12-'+String(n+1).padStart(2,'0'),A:n}));
  rows[0].A=null;
  assert.equal(historicalPosition(rows,'A','2026-12-13',12),null);
  assert.deepEqual(historicalPosition(rows,'A','2026-12-14',12),{n:12,above:0,below:11,extreme:true});
});
