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

test('addressed catalogs validate the exact generation and choose only their versioned child paths',async()=>{
  const {createHash}=await import('node:crypto');
  const release_id=createHash('sha256').update(A).digest('hex');
  const catalog={generated:A,release_id};
  const {verifyCatalogAddress,snapshotPath}=await import('../web/js/release-data.js');
  assert.equal(await verifyCatalogAddress(catalog),catalog);
  for(const name of ['macro','series/DGORDER','series/ELEC.PRICE.US-RES.M','household-stress']){
    assert.equal(snapshotPath(name,catalog),`/data/releases/${release_id}/${name}.json`);
    assert.equal(snapshotPath(name,{generated:A}),`/data/${name}.json`);
  }
  for(const name of ['catalog','history','portfolio','cycles-source-audit'])assert.equal(snapshotPath(name,catalog),`/data/${name}.json`);
  await assert.rejects(verifyCatalogAddress({generated:B,release_id}),ReleaseMismatch);
  for(const id of [null,'',0,'../escape','A'.repeat(64)]){
    await assert.rejects(verifyCatalogAddress({generated:A,release_id:id}),ReleaseMismatch);
    assert.throws(()=>snapshotPath('macro',{generated:A,release_id:id}),ReleaseMismatch);
  }
  for(const unsafe of ['../catalog','series/..','series/.','series/../catalog','series/%2e%2e','series/ELEC..PRICE','/series/SP500','series//SP500','series/SP500/extra','series/SP500?x=1','series/SP500#x','series\\SP500','series/SP500\n',' series/SP500',null]){
    assert.throws(()=>snapshotPath(unsafe,catalog),ReleaseMismatch);
    assert.throws(()=>snapshotPath(unsafe,{generated:A}),ReleaseMismatch);
  }
  assert.deepEqual(await verifyCatalogAddress({generated:A}),{generated:A});
});


test('addressed fetches reject missing, HTML and mixed-generation responses without canonical fallback',async()=>{
  const {createHash}=await import('node:crypto');
  const {fetchSnapshot}=await import('../web/js/release-data.js');
  const catalog={generated:A,release_id:createHash('sha256').update(A).digest('hex')};
  const path=`/data/releases/${catalog.release_id}/series/DGORDER.json`;
  for(const response of [{ok:false},new Response('<!doctype html>'),Response.json({generated:B}),Response.json({})]){
    const calls=[];
    await assert.rejects(fetchSnapshot('series/DGORDER',catalog,(url,options)=>{
      calls.push([url,options]);return response;
    }),ReleaseMismatch);
    assert.deepEqual(calls,[[path,{cache:'no-store'}]]);
  }
  const payload={generated:A,points:[]};
  assert.deepEqual(await fetchSnapshot('series/DGORDER',catalog,(url,options)=>{
    assert.equal(url,path);assert.deepEqual(options,{cache:'no-store'});return Response.json(payload);
  }),payload);
  assert.deepEqual(await fetchSnapshot('history',catalog,url=>{assert.equal(url,'/data/history.json');return Response.json({cases:[]});}),{cases:[]});
  assert.deepEqual(await fetchSnapshot('macro',{generated:A},url=>{assert.equal(url,'/data/macro.json');return Response.json(payload);}),payload);
});


test('every checked-in official catalog series has a safe canonical and addressed path',async()=>{
  const {readFileSync}=await import('node:fs');
  const {createHash}=await import('node:crypto');
  const {snapshotPath}=await import('../web/js/release-data.js');
  const catalog=JSON.parse(readFileSync(new URL('../web/data/catalog.json',import.meta.url)));
  const release_id=createHash('sha256').update(catalog.generated).digest('hex');
  for(const {series_id} of catalog.indicators){
    assert.equal(snapshotPath(`series/${series_id}`,catalog),`/data/series/${series_id}.json`);
    assert.equal(snapshotPath(`series/${series_id}`,{...catalog,release_id}),`/data/releases/${release_id}/series/${series_id}.json`);
  }
});


test('an invalidated catalog cannot start dependent requests or use legacy paths',async()=>{
  const {fetchSnapshot}=await import('../web/js/release-data.js');
  let requests=0;
  const request=()=>{requests++;throw new Error('Unexpected request');};
  for(const name of ['series/SP500','macro','history'])await assert.rejects(fetchSnapshot(name,null,request),ReleaseMismatch);
  assert.equal(requests,0);
});
