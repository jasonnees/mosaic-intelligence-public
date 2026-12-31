import test from 'node:test';
import assert from 'node:assert/strict';
import {basketComposition,gdpBridge} from '../web/js/macro-composition.js';
const keys=['CPIFABNS','CPIHOSNS','CPIAPPNS','CPITRNNS','CPIMEDNS','CPIRECNS','CPIEDUNS','CPIOGSNS'];
const groups=Object.fromEntries(keys.map((k,i)=>[k,['Food & beverages','Housing','Apparel','Transportation','Medical care','Recreation','Education & communication','Other goods & services'][i]]));
const values=Object.fromEntries(keys.map((k,i)=>[k,[14.539,44.469,2.368,16.316,8.423,5.137,5.846,2.902][i]]));
const now=new Date('2027-02-01T12:00:00Z');
test('published December weights are shown unchanged in the correct basket year',()=>{
 const x=basketComposition({2025:values},groups,'2026-11-01',now);
 assert.equal(x.status,'available');assert.equal(x.base,2025);assert.equal(x.year,2026);
 assert.equal(x.rows[0].weight,44.469);
 assert.ok(Math.abs(x.sum-100)<1e-8);
 assert.equal(basketComposition({2025:values},groups,'2027-01-01',now).status,'unavailable');
 assert.equal(basketComposition({2025:values},groups,'2026-04-15',now).status,'unavailable');
});
test('missing, duplicate/overlapping, future or materially inconsistent weights withheld',()=>{
 for(const row of [{...values,CPIHOSNS:null},{...values,CPIHOSNS:50},{...values,extra:0},{...values,CPIHOSNS:-1}]){
  assert.equal(basketComposition({2025:row},groups,'2026-01-01',now).status,'unavailable');
 }
 assert.equal(basketComposition({2025:values},groups,'2028-01-01',now).status,'unavailable');
});
const stack={2:'Consumer spending',8:'Fixed investment',14:'Inventories',15:'Net exports',22:'Government'};
const row={date:'2026-07-01',1:4.3,2:2.64,8:1.98,14:1.82,15:-3.14,22:.95,11:100};
test('GDP bridge uses only non-overlapping same-quarter signed components plus explicit residual',()=>{
 const x=gdpBridge(row,stack,now);
 assert.equal(x.status,'available');assert.equal(x.total,4.3);
 assert.equal(x.components.length,5);assert.equal(x.components[3].value,-3.14);
 assert.equal(x.residual,.05);
 assert.ok(Math.abs(x.components.reduce((s,r)=>s+r.value,0)+x.residual-x.total)<1e-9);
 const y=gdpBridge({date:'2026-07-01',1:-.2,2:0,8:0,14:0,15:-.2,22:0},stack,now);
 assert.equal(y.status,'available');assert.equal(y.total,-.2);assert.equal(y.residual,0);
});
test('GDP bridge withholds missing, wrong-period, future, overlapping and material residual cases',()=>{
 for(const r of [{...row,15:null},{...row,1:4.9},{...row,date:'2026-08-01'},{...row,date:'2028-01-01'}])assert.equal(gdpBridge(r,stack,now).status,'unavailable');
 assert.equal(gdpBridge(row,{...stack,11:'Overlap'},now).status,'unavailable');
});
