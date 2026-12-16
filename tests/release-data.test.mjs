import test from 'node:test';
import assert from 'node:assert/strict';
import {verifySnapshot,ReleaseMismatch} from '../web/js/release-data.js';
const A='2026-12-15T22:00:00+00:00', B='2026-12-15T22:01:00+00:00';
test('reject newer, older and missing snapshot generations for release-scoped data',()=>{
  for(const name of ['series/SP500','macro','macro-watch','household-stress','global-sovereign','future-context']){
    assert.deepEqual(verifySnapshot(name,{generated:A},A),{generated:A});
    for(const payload of [{generated:B},{},null,{generated:'invalid'}])assert.throws(()=>verifySnapshot(name,payload,A),ReleaseMismatch);
    assert.throws(()=>verifySnapshot(name,{generated:A},B),ReleaseMismatch);
  }
});
test('static histories and source audit do not require catalog generation',()=>{
  for(const name of ['history','portfolio','cycles-source-audit'])assert.deepEqual(verifySnapshot(name,{points:[]},A),{points:[]});
});
test('catalog establishes a valid timestamp before any chart can load',()=>{
  assert.deepEqual(verifySnapshot('catalog',{generated:A}),{generated:A});
  assert.throws(()=>verifySnapshot('catalog',{generated:'invalid'}),ReleaseMismatch);
  assert.throws(()=>verifySnapshot('macro',{generated:A}),ReleaseMismatch);
});
