import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {BREADTH_GROUPS,inflationBreadth,breadthStatus} from '../web/js/inflation-breadth.js';

const ids=Object.keys(BREADTH_GROUPS);
const now=new Date('2026-12-15T20:00:00Z');
const row=(date,values=Array(8).fill(100))=>({date,...Object.fromEntries(ids.map((id,i)=>[id,values[i]]))});
const breadth=(rows,months=12,groups=BREADTH_GROUPS)=>inflationBreadth(rows,groups,months,now);

test('breadth uses eight mutually exclusive groups and exact unrounded index changes',()=>{
  const result=breadth([row('2025-11-01'),row('2026-11-01T00:00:00.000',[101,99,100,102,98,100,100.00001,99.99999])]);
  assert.equal(result.error,null);
  assert.deepEqual(result.rows.at(-1),{
    date:'2026-11-01',base:'2025-11-01',available:8,rising:3,flat:2,falling:3,missing:'',
  });
});

test('gaps cannot shift the base, reduce denominator, interpolate or be zero',()=>{
  const values=[100,101,102,103,104,105,106,107];
  const rows=[row('2025-10-01',values),row('2026-10-01',values),row('2026-12-01')];
  const missingMonths=breadth(rows);
  assert.equal(missingMonths.rows[0].flat,8);
  assert.deepEqual(missingMonths.rows.slice(1).map(r=>[r.date,r.available,r.rising,r.falling,r.flat]),[
    ['2026-11-01',0,null,null,null],['2026-12-01',0,null,null,null],
  ]);
  for(const invalid of [undefined,null,'99',NaN,Infinity,0,-1]){
    const changed=breadth([row('2025-10-01'),row('2026-10-01',[1,2,3,4,5,6,7,invalid])]).rows.at(-1);
    assert.deepEqual([changed.available,changed.rising,changed.falling,changed.flat],[7,null,null,null]);
    assert.equal(changed.missing,BREADTH_GROUPS[ids.at(-1)]);
  }
});

test('1-month mode respects an omitted month and independent 12-month comparison',()=>{
  const result=breadth([row('2025-10-01'),row('2026-09-01'),row('2026-10-01',Array(8).fill(102))],1);
  assert.equal(result.rows.at(-1).base,'2026-09-01');
  assert.equal(result.rows.at(-1).rising,8);
  assert.equal(result.rows.at(-2).rising,null);
  assert.equal(breadth([row('2025-11-01'),row('2026-10-01')]).rows.length,0);
});

test('invalid group definitions, month dates, duplicates and future observations fail closed',()=>{
  const rows=[row('2025-11-01'),row('2026-11-01')];
  for(const groups of [{},null,{...BREADTH_GROUPS,extra:'Headline'},{...BREADTH_GROUPS,[ids[0]]:'Shelter'}])
    assert.ok(breadth(rows,12,groups).error);
  for(const date of ['2025-10-02','2026-13-01','not-a-date','2027-01-01','2026-11-01T12:00:00Z','1900-01-01'])
    assert.equal(breadth([...rows,row(date)]).rows.length,0);
  assert.match(breadth([...rows,row('2026-11-01T00:00:00.000Z')]).error,/Duplicate/);
});

test('current breadth status requires valid snapshot timing, age and complete denominator',()=>{
  const complete=breadth([row('2025-11-01'),row('2026-11-01')]).rows[0];
  const snapshot={generated:'2026-12-15T10:00:00Z',expires:'2026-12-16T22:00:00Z'},retrieved='2026-12-15T10:05:00Z';
  assert.equal(breadthStatus(complete,snapshot,retrieved,now),'latest-available');
  assert.equal(breadthStatus({...complete,available:7},snapshot,retrieved,now),'unavailable');
  for(const changed of [{...snapshot,expires:'2026-12-15T11:00:00Z'},{...snapshot,generated:'2026-12-16'},{...snapshot,expires:'bad'},{...snapshot,generated:null}])
    assert.equal(breadthStatus(complete,changed,retrieved,now),'historical');
  assert.equal(breadthStatus(complete,snapshot,'2026-12-17',now),'historical');
  assert.equal(breadthStatus(complete,snapshot,'2026-11-01',now),'historical');
  assert.equal(breadthStatus({...complete,date:'2026-08-01'},snapshot,retrieved,now),'historical');
});

test('existing checked-in snapshot counts directly from observed BLS CPI group indexes and matches manifest',()=>{
  const bytes=readFileSync(new URL('../web/data/macro.json',import.meta.url));
  const macro=JSON.parse(bytes),manifest=JSON.parse(readFileSync(new URL('../web/data/manifest.json',import.meta.url)));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.files['macro.json']);
  const result=inflationBreadth(macro.cpi.indexes,macro.cpi.groups,12,new Date(manifest.generated));
  assert.equal(result.error,null);
  // Verify each complete row against the exporter’s observed-only rates, not the approximated stream.
  const rates=new Map(macro.cpi.periods['12'].rates.map(r=>[r.date.slice(0,10),r]));
  let verified=0;
  for(const r of result.rows){
    const values=Object.values(BREADTH_GROUPS).map(label=>rates.get(r.date)?.[label]);
    if(!values.every(Number.isFinite)){
      assert.equal(r.rising,null);continue;
    }
    assert.deepEqual([r.rising,r.flat,r.falling],[values.filter(v=>v>0).length,values.filter(v=>v===0).length,values.filter(v=>v<0).length]);
    verified++;
  }
  assert.ok(verified>0);
  const october=result.rows.find(r=>r.date==='2026-10-01');
  if(october)assert.equal(october.rising,null,'October 2025 missing base cannot be approximated in breadth');
});
