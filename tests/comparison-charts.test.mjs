import test from 'node:test';
import assert from 'node:assert/strict';
import {riskReturn,errorRows} from '../web/js/comparison-charts.js';
import {panicStudy} from '../web/js/benner.js';
import {bindCycles} from '../web/js/cycles-view.js';

const mix=(label,volatility,annualized)=>({label,result:{volatility,annualized}});
test('identical allocations share one marker without losing either label',()=>{
  const [others,focus]=riskReturn([mix('Custom',.11,.06),mix('60/40',.11,.06),mix('90/10',.2,-.01)],'60/40');
  assert.deepEqual(focus.x,[11]);
  assert.deepEqual(focus.y,[6]);
  assert.deepEqual(focus.text,['Custom · 60/40']);
  assert.deepEqual(others.x,[20]);
  assert.deepEqual(others.y,[-1]);
});
test('one-year and invalid samples withhold scatter while true zero remains visible',()=>{
  for(const val of [null,undefined,NaN,Infinity,-.1])assert.equal(riskReturn([mix('Custom',val,.1)],'Custom'),null);
  assert.deepEqual(riskReturn([mix('Custom',0,0)],'Custom')[1].x,[0]);
});
const row={year:2015,trainEnd:2014,model:-.125,baseline:.0625,actual:.125};
test('errors are absolute percentage points and include the training cutoff',()=>{
  assert.deepEqual(errorRows([row]),[{Year:2015,'Trained through':'2014','Model error (pp)':25,'Mean error (pp)':6.25}]);
  for(const patch of [{actual:null},{trainEnd:2015},{model:Infinity}])assert.deepEqual(errorRows([{...row,...patch}]),[]);
  assert.deepEqual(errorRows([row,{...row,year:2017}]),[]);
});
test('calendar tracks preserve every marked year and distinguish the matching window',()=>{
  for(const radius of [0,1,2])for(const regional of [true,false]){
    const nodes={};
    const root={querySelector:key=>nodes[key]??={value:({'#panic-window':String(radius),'#panic-scope':regional?'all':'national','#cycle-calendar':'panic','#cycle-asset':'stocks','#cycle-years':'5'})[key],addEventListener(){}}};
    bindCycles(root,null,{returns:[]},{pct:String,esc:String});
    const out=nodes['#panic-result'].innerHTML,study=panicStudy(radius,regional);
    const count=k=>out.split('<i class="'+k+'"').length-1;
    assert.equal(count('call'),2);
    assert.equal(count('call')+count('window'),study.flagged);
    assert.equal(count('matched'),study.hits);
    assert.equal(count('observed'),study.missed.length);
    assert.equal(out.match(/<i class=/g).length,74);
  }
});
