import test from 'node:test';import assert from 'node:assert/strict';
import worker,{checkSite,evaluate,notify} from '../ops/monitor.js';
function env(){const map=new Map(),mail=[];return {SITE_URL:'https://mosaicincome.com',WEBHOOK_TOKEN:'a'.repeat(40),STATE:{get:async k=>map.get(k),put:async(k,v)=>map.set(k,JSON.parse(v))},EMAIL:{send:async m=>mail.push(m)},mail};}
test('fixed recipient, incident dedup, daily reminder, and recovery',async()=>{
  const e=env(),now=Date.now();await notify(e,'data-health',['stale'],now);await notify(e,'data-health',['stale'],now+1000);assert.equal(e.mail.length,1);
  await notify(e,'data-health',['stale'],now+86400001);assert.equal(e.mail.length,2);
  await notify(e,'data-health',[],now+86400002);assert.equal(e.mail.length,3);assert.match(e.mail[2].subject,/recovered/);
  assert.ok(e.mail.every(m=>m.to==='jason.nees@live.com'));
});
test('unauthenticated calls cannot send mail',async()=>{const e=env();const r=await worker.fetch(new Request('https://monitor.example/notify',{method:'POST',body:'{}'}),e);assert.equal(r.status,401);assert.equal(e.mail.length,0);});
test('webhook rejects caller-specified recipients and unrecognized channel',async()=>{
  const e=env();const r=await worker.fetch(new Request('https://monitor.example/notify',{method:'POST',headers:{Authorization:'Bearer '+e.WEBHOOK_TOKEN},body:JSON.stringify({channel:'arbitrary',issues:[],to:'someone@example.com'})}),e);assert.equal(r.status,400);
});
test('failed email does not mark incident as delivered',async()=>{const e=env();e.EMAIL.send=async()=>{throw new Error('delivery failure');};await assert.rejects(notify(e,'data-health',['outage']));assert.equal(await e.STATE.get('incident:data-health'),undefined);});
test('missing datasets cannot produce a passing health state',()=>{assert.ok(evaluate(null,null).length>0);});

function healthyFetch(url,options){
  assert.equal(options.redirect,'manual');
  const now=new Date().toISOString(),expires=new Date(Date.now()+86400000).toISOString();
  const path=new URL(url).pathname;
  if(path==='/data/catalog.json')return Response.json({generated:now,expires,indicators:Array.from({length:77},()=>({live_ok:true,observation:{status:'fresh',observed_at:now},max_age_days:1}))});
  if(path==='/data/macro.json')return Response.json({expires,cpi:{indexes:[{date:now}]},gdp:{points:[{date:now}]}});
  if(options.method==='HEAD')return new Response(null,{headers:{'Content-Type':'application/javascript'}});
  return new Response('Mosaic Income',{headers:{'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'}});
}
test('healthy public resources pass using Workers-compatible redirect handling',async()=>{
  const result=await checkSite(env(),healthyFetch);
  assert.equal(result.status,'PASS');assert.deepEqual(result.diagnostics,[]);
});
test('redirects and HTTP errors fail with actionable diagnostics without following',async()=>{
  for(const status of [302,403,500]){
    const result=await checkSite(env(),async(url,options)=>{
      assert.equal(options.redirect,'manual');
      return new Response(null,{status,headers:{Location:'https://untrusted.example/'}});
    });
    assert.equal(result.status,'FAIL');assert.equal(result.diagnostics.length,5);
    assert.ok(result.diagnostics.every(d=>d.error===`HTTP ${status}`));
  }
});
test('manual diagnostics require authorization and cannot advance scheduled heartbeat or send mail',async()=>{
  const e=env(),original=globalThis.fetch;
  try{
    globalThis.fetch=healthyFetch;
    const denied=await worker.fetch(new Request('https://monitor.example/check',{method:'POST'}),e);
    assert.equal(denied.status,401);
    const result=await worker.fetch(new Request('https://monitor.example/check',{method:'POST',headers:{Authorization:'Bearer '+e.WEBHOOK_TOKEN}}),e);
    assert.equal((await result.json()).status,'PASS');
    assert.equal(await e.STATE.get('incident:data-health'),undefined);assert.equal(e.mail.length,0);
    await worker.scheduled({},e);
    assert.deepEqual((await e.STATE.get('incident:data-health')).issues,[]);
  }finally{globalThis.fetch=original;}
});

test('automation and browser incidents recover independently and cannot override recipient',async()=>{
  const e=env();
  for(const channel of ['automation','browser']){
    const r=await worker.fetch(new Request('https://monitor.example/notify',{method:'POST',headers:{Authorization:'Bearer '+e.WEBHOOK_TOKEN},body:JSON.stringify({channel,issues:['failed check'],to:'someone@example.com'})}),e);
    assert.equal(r.status,200);
  }
  await notify(e,'browser',[]);
  assert.equal((await e.STATE.get('incident:automation')).issues.length,1);
  assert.equal((await e.STATE.get('incident:browser')).issues.length,0);
  assert.equal(e.mail.length,3);assert.ok(e.mail.every(m=>m.to==='jason.nees@live.com'));
});

test('verified holds are reported once alongside real failures and malformed holds still alert',async()=>{
  const {heldReason}=await import('../web/js/source-rights.js');
  const catalog=await healthyFetch('https://example.org/data/catalog.json',{redirect:'manual'}).json();
  const macro=await healthyFetch('https://example.org/data/macro.json',{redirect:'manual'}).json();
  const held={series_id:'SP500',live_ok:false,retrieved:null,estimate:null,
    rights_policy:{status:'withheld',checked_at:catalog.generated,reason:heldReason('SP500'),
      source_url:'https://fred.stlouisfed.org/series/SP500'},
    direction:{label:'Not evaluated',change:null},
    observation:{status:'rights-withheld',watch:'Unavailable',value:null,observed_at:null}};
  catalog.indicators[0]=held;
  const warnings=evaluate(catalog,macro);
  assert.equal(warnings.length,1);
  assert.match(warnings[0],/Source-only series \(1\).*SP500/);
  catalog.indicators[1]={series_id:'DGS10',live_ok:false};
  assert.match(evaluate(catalog,macro)[0],/Unavailable feeds \(1\): DGS10/);
  held.observation.value=123;
  assert.match(evaluate(catalog,macro)[0],/Invalid publication hold for SP500/);
  held.live_ok=true;
  assert.match(evaluate(catalog,macro)[0],/Invalid publication hold for SP500/);
});
