import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendars,returnStudy} from '../web/js/benner.js';
import {cycleMatrix,differenceBand,matrixRows,horizons} from '../web/js/cycle-matrix.js';
const data={manifest:{first_year:1928,last_year:2025},returns:Array.from({length:98},(_,i)=>({
 year:1928+i,stocks:(i%5-1)*.04,treasuries:.02+i%3*.02,cash:.01,inflation:.02
}))};
test('each cell matches the exact preexisting returnStudy and carries sample counts',()=>{
 const matrix=cycleMatrix(data,'stocks');assert.equal(matrix.length,9);
 for(const cell of matrix){
   const original=returnStudy(data,cell.kind,'stocks',cell.horizon);
   assert.equal(cell.status,'available');
   assert.equal(cell.marked,original.selected.length);assert.equal(cell.windows,original.windows);
   assert.equal(cell.mean,original.rate*100);assert.equal(cell.baseline,original.baseline*100);
   assert.equal(cell.difference,(original.rate-original.baseline)*100);
   assert.equal(cell.atLeast,original.atLeast);
 }
 assert.deepEqual([...new Set(matrix.map(c=>c.kind))],Object.keys(calendars));
 assert.deepEqual([...new Set(matrix.map(c=>c.horizon))],horizons);
 assert.ok(matrixRows(matrix).every(r=>r.Source.startsWith('https://pages.stern.nyu.edu/')));
});
test('missing annual observations and invalid assets never become zero or a forecast',()=>{
 const broken={...data,returns:data.returns.map((r,i)=>i===2?{...r,stocks:null}:r)};
 const matrix=cycleMatrix(broken,'stocks');
 assert.equal(matrix.length,9);assert.ok(matrix.every(r=>r.status==='unavailable'));
 assert.ok(matrixRows(matrix).every(r=>r['Difference (pp)']===null));
 assert.deepEqual(cycleMatrix(data,'not-an-asset'),[]);
 assert.equal(differenceBand(0),'neutral');assert.equal(differenceBand(3),'higher-strong');
 assert.equal(differenceBand(-3),'lower-strong');assert.equal(differenceBand(null),'unavailable');
});
