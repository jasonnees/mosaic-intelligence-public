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

test('Retry budget distinguishes verified generation/alias failures from malformed input and transport failure',async()=>{
  const {createHash}=await import('node:crypto');
  const {fetchSnapshot,ReleaseRetryBudget,requireAddressedCatalog,RELEASE_RETRY_DELAY_MS}=await import('../web/js/release-data.js');
  const catalog={generated:A,release_id:createHash('sha256').update(A).digest('hex')};
  const failure=async (request,reason,retryable)=>{
    let error;try{await fetchSnapshot('macro',catalog,request);}catch(e){error=e;}
    assert(error instanceof ReleaseMismatch);assert.equal(error.reason,reason);assert.equal(error.retryable,retryable);return error;
  };
  const shell=await failure(()=>new Response('<html>shell</html>',{headers:{'content-type':'text/html'}}),'alias-html',true);
  const mixed=await failure(()=>Response.json({generated:B}),'generation-mismatch',true);
  await failure(()=>Response.json({error:'missing'}),'alias-invalid-body',true);
  await failure(()=>new Response('',{status:404}),'alias-missing',true);
  const transport=await failure(()=>new Response('',{status:503}),'alias-http',false);
  await failure(()=>{throw Error('Network');},'alias-request-failed',false);
  assert.throws(()=>requireAddressedCatalog({generated:B},true),e=>e.reason==='catalog-downgrade'&&!e.retryable);
  assert.equal(requireAddressedCatalog(catalog,true),catalog);
  await assert.rejects(fetchSnapshot('catalog',null,()=>Response.json({generated:A,release_id:'bad'})),e=>e.reason==='invalid-catalog-pointer'&&!e.retryable);
  await assert.rejects(fetchSnapshot('catalog',null,()=>Response.json({generated:B,release_id:catalog.release_id})),e=>e.reason==='catalog-pointer-mismatch'&&e.retryable);
  const budget=new ReleaseRetryBudget();assert.equal(RELEASE_RETRY_DELAY_MS,2500);
  assert(!budget.claim(transport));assert(budget.claim(shell));assert(!budget.claim(mixed));budget.reset();assert(budget.claim(mixed));assert(!budget.claim(shell));
});

test('Superseded view fence prevents delayed or replacement-generation work, and sibling loads settle first',async()=>{
  const {ViewSuperseded,assertViewCurrent,settleViewLoads}=await import('../web/js/release-data.js');
  const catalog={generated:A},view={task:1,epoch:1,catalog};
  assert.doesNotThrow(()=>assertViewCurrent(view,1,1,catalog));
  assert.throws(()=>assertViewCurrent(view,2,1,catalog),ViewSuperseded);
  assert.throws(()=>assertViewCurrent(view,1,2,catalog),ViewSuperseded);
  assert.throws(()=>assertViewCurrent(view,1,1,{generated:A}),ViewSuperseded);
  let release,done=false;
  const sibling=new Promise(resolve=>{release=resolve;});
  const failed=settleViewLoads([Promise.reject(new ReleaseMismatch('alias-html',true)),sibling]).finally(()=>{done=true;});
  await Promise.resolve();assert(!done);release('sibling finished');await assert.rejects(failed,e=>e.reason==='alias-html');assert(done);
  await assert.rejects(settleViewLoads([Promise.reject(new ReleaseMismatch('alias-html',true)),Promise.reject(new ViewSuperseded())]),ViewSuperseded);
});

test('new real-dollar marker requires an addressed catalog, never legacy canonical requests',async()=>{
  const {createHash}=await import('node:crypto');
  const {verifyCatalogAddress,snapshotPath,fetchSnapshot}=await import('../web/js/release-data.js');
  const release_id=createHash('sha256').update(A).digest('hex');
  const valid={generated:A,release_id,real_dollar_schema:1};
  const legacy={generated:A},pointerless={...legacy,real_dollar_schema:1};
  assert.equal(await verifyCatalogAddress(valid),valid);
  assert.equal(snapshotPath('real-dollar-index',valid),`/data/releases/${release_id}/real-dollar-index.json`);
  assert.equal(await verifyCatalogAddress(legacy),legacy);
  let called=0;
  for(const invalid of [pointerless,{...valid,real_dollar_schema:true},{...valid,release_id:null}]){
    await assert.rejects(verifyCatalogAddress(invalid),e=>e.reason==='real-dollar-address-required');
    await assert.rejects(fetchSnapshot('real-dollar-index',invalid,()=>{called++;}),e=>e.reason==='real-dollar-address-required');
  }
  assert.equal(called,0);
});

test('company research marker cannot downgrade to an unaddressed or unsupported release',async()=>{
  const {createHash}=await import('node:crypto');
  const {verifyCatalogAddress,snapshotPath}=await import('../web/js/release-data.js');
  const release_id=createHash('sha256').update(A).digest('hex');
  const valid={generated:A,release_id,company_research_schema:1};
  assert.equal(await verifyCatalogAddress(valid),valid);
  assert.equal(snapshotPath('company-research',valid),`/data/releases/${release_id}/company-research.json`);
  for(const invalid of [{generated:A,company_research_schema:1},{...valid,company_research_schema:2},{...valid,company_research_schema:true}]){
    await assert.rejects(verifyCatalogAddress(invalid),e=>e.reason==='invalid-catalog-pointer');
    assert.throws(()=>snapshotPath('company-research',invalid),e=>e.reason==='invalid-catalog-pointer');
  }
});

test('global company research marker cannot downgrade to an unaddressed or unsupported release',async()=>{
  const {createHash}=await import('node:crypto');
  const {verifyCatalogAddress,snapshotPath}=await import('../web/js/release-data.js');
  const release_id=createHash('sha256').update(A).digest('hex');
  const valid={generated:A,release_id,global_company_research_schema:1};
  assert.equal(await verifyCatalogAddress(valid),valid);
  assert.equal(snapshotPath('global-company-research',valid),`/data/releases/${release_id}/global-company-research.json`);
  for(const invalid of [{generated:A,global_company_research_schema:1},{...valid,global_company_research_schema:2},{...valid,global_company_research_schema:true}]){
    await assert.rejects(verifyCatalogAddress(invalid),e=>e.reason==='invalid-catalog-pointer');
    assert.throws(()=>snapshotPath('global-company-research',invalid),e=>e.reason==='invalid-catalog-pointer');
  }
});
