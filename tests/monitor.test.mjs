import test from 'node:test';import assert from 'node:assert/strict';
import worker,{evaluate,notify} from '../ops/monitor.js';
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
