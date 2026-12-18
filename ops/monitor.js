// A separate free-tier Worker: scheduled health checks and verified-recipient alerts.
// It cannot change the website, DNS, source data, or dependency versions.
import {publicationHeld,heldReason} from '../web/js/source-rights.js';

// Keep a coverage warning, without reporting each paused series as both
// a transport failure and an overdue observation.
function sourceOnly(row,generated){
  const id=row.series_id,policy=row.rights_policy,o=row.observation;
  return publicationHeld(id)&&row.live_ok===false&&row.retrieved===null&&
    policy?.status==='withheld'&&policy.checked_at===generated&&policy.reason===heldReason(id)&&
    policy.source_url==='https://fred.stlouisfed.org/series/'+id&&
    o?.status==='rights-withheld'&&o.watch==='Unavailable'&&o.value===null&&o.observed_at===null&&
    row.estimate===null&&row.direction?.label==='Not evaluated'&&row.direction.change===null;
}
const RECIPIENT='jason.nees@live.com';
const MAX_RESPONSE=5_000_000;
export function evaluate(catalog,macro,now=Date.now()) {
  const issues=[];
  if(!catalog||!Array.isArray(catalog.indicators)||catalog.indicators.length!==77)return ['Catalog is unavailable or does not contain 77 indicators.'];
  if(!Number.isFinite(Date.parse(catalog.expires))||Date.parse(catalog.expires)<now)issues.push('The published data snapshot has expired.');
  if(!Number.isFinite(Date.parse(catalog.generated))||Date.parse(catalog.generated)>now+300000)issues.push('The snapshot timestamp is invalid or future-dated.');
  const held=[],tracked=[];
  for(const row of catalog.indicators){
    if(sourceOnly(row,catalog.generated))held.push(row.series_id);
    else{
      tracked.push(row);
      if(publicationHeld(row.series_id))issues.push('Invalid publication hold for '+row.series_id+'.');
    }
  }
  const failed=tracked.filter(i=>i.live_ok!==true).map(i=>i.series_id);
  if(failed.length)issues.push(`Unavailable feeds (${failed.length}): ${failed.join(', ')}.`);
  const today=new Date(now).toISOString().slice(0,10);
  const stale=tracked.filter(i=>{
    if(i.observation?.known_limitation)return false;
    const o=i.observation||{};
    return o.status!=='fresh'||(i.timing?.deadline?today>i.timing.deadline:(now-Date.parse(o.observed_at))/86400000>i.max_age_days+1);
  }).map(i=>i.series_id);
  if(stale.length)issues.push(`Stale or unverified readings (${stale.length}): ${stale.join(', ')}.`);
  if(!macro||!Number.isFinite(Date.parse(macro.expires))||Date.parse(macro.expires)<now)issues.push('Macro component snapshot is missing or expired.');
  for(const [key,field,budget] of [['cpi','indexes',100],['gdp','points',210]]){
    const rows=macro?.[key]?.[field];
    if(!rows?.length)issues.push(`${key.toUpperCase()} observations are unavailable.`);
    else if((now-Date.parse(rows.at(-1).date))/86400000>budget)issues.push(`${key.toUpperCase()} reference period exceeds its freshness budget.`);
    if(macro?.[key]?.errors?.length)issues.push(`${key.toUpperCase()} source diagnostics require review.`);
  }
  if(held.length)issues.push(`Source-only series (${held.length}) excluded pending redistribution review: ${held.join(', ')}.`);
  return issues;
}
async function get(url,fetcher=fetch,head=false) {
  // Workers supports manual/follow, not error. Reject 3xx below without following.
  const r=await fetcher(url,{method:head?'HEAD':'GET',signal:AbortSignal.timeout(15000),redirect:'manual',headers:{'User-Agent':'MosaicIncome-Health/1.0','Cache-Control':'no-cache'}});
  if(!r.ok)throw new Error(`HTTP ${r.status}`);
  const text=head?'':await r.text();if(text.length>MAX_RESPONSE)throw new Error('Response exceeds expected size');
  return {r,text};
}
export async function checkSite(env,fetcher=fetch) {
  const site=new URL(env.SITE_URL);
  if(site.protocol!=='https:'||site.username||site.password)throw new Error('SITE_URL must be HTTPS');
  const issues=[],diagnostics=[];let catalog,macro;
  const checks=await Promise.allSettled(['','/data/catalog.json','/data/macro.json','/js/app.js','/assets/plotly.min.js'].map((path,n)=>get(new URL(path,site),fetcher,n>=3)));
  const labels=['Homepage','Indicator catalog','Macro components','Application JavaScript','Plotting library'];
  checks.forEach((result,n)=>{
    if(result.status!=='fulfilled'){
      issues.push(`${labels[n]} availability check failed.`);
      diagnostics.push({check:labels[n],error:String(result.reason?.message||'Unknown request error').slice(0,500)});
      return;
    }
    const {r,text}=result.value;
    if(n===0){
      if(!text.includes('Mosaic Income'))issues.push('Homepage branding/content check failed.');
      const csp=r.headers.get('Content-Security-Policy')||'';
      if(!csp.includes("default-src 'self'")||!csp.includes("frame-ancestors 'none'"))issues.push('Content Security Policy is missing required protections.');
      if(r.headers.get('X-Content-Type-Options')!=='nosniff')issues.push('Content type protection is missing.');
    }
    if(n===1||n===2){try{const parsed=JSON.parse(text);if(n===1)catalog=parsed;else macro=parsed;}catch{issues.push(`${labels[n]} is not valid JSON.`);}}
    if(n>=3&&!/javascript/.test(r.headers.get('Content-Type')||''))issues.push(`${labels[n]} content type is incorrect.`);
  });
  const all=[...issues,...evaluate(catalog,macro)];
  return {checked:new Date().toISOString(),site:site.origin,issues:all,diagnostics,status:all.length?'FAIL':'PASS'};
}
export async function notify(env,channel,issues,now=Date.now()) {
  if(!['data-health','security','deployment','automation','browser'].includes(channel))throw new Error('Unsupported alert channel');
  const key=`incident:${channel}`;
  const prior=await env.STATE.get(key,{type:'json'});
  const fingerprint=JSON.stringify([...issues].sort());
  const send=issues.length?(!prior||prior.fingerprint!==fingerprint||now-(prior.sentAt||0)>=86400000):Boolean(prior?.issues?.length);
  if(send){
    await env.EMAIL.send({to:RECIPIENT,from:'alerts@mosaicincome.com',
      subject:`Mosaic Income ${channel}: ${issues.length?'attention needed':'recovered'}`,
      text:[`Site: ${env.SITE_URL}`,`Checked: ${new Date(now).toISOString()}`,'',...issues.map(x=>`- ${x}`),issues.length?'':'All checks for this channel have recovered.','',
        'This automated monitor does not change the site or your data. Repeated unchanged incidents are limited to one reminder per 24 hours.'].join('\n')});
  }
  await env.STATE.put(key,JSON.stringify({fingerprint,issues,checked:now,sentAt:send?now:prior?.sentAt||0}));
  return {sent:send,status:issues.length?'FAIL':'PASS'};
}
async function authorized(request,env){
  if(!env.WEBHOOK_TOKEN||env.WEBHOOK_TOKEN.length<32)return false;
  const expected=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`Bearer ${env.WEBHOOK_TOKEN}`));
  const actual=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(request.headers.get('Authorization')||''));
  return new Uint8Array(expected).reduce((v,b,n)=>v|(b^new Uint8Array(actual)[n]),0)===0;
}
export default {
  async scheduled(_controller,env){
    let issues;
    try{const result=await checkSite(env);issues=result.issues;console.log(JSON.stringify({event:'scheduled-health',...result}));}catch{issues=['Monitor configuration or network check failed.'];}
    // Throw on delivery/KV failure so Cloudflare records an unsuccessful invocation.
    await notify(env,'data-health',issues);
  },
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path==='/status'&&request.method==='GET'){
      const state=await env.STATE.get('incident:data-health',{type:'json'});
      return Response.json({checked:state?.checked??null,status:!state?'NOT_CONFIGURED':Date.now()-state.checked>7200000?'MONITOR_OVERDUE':state.issues.length?'ATTENTION':'PASS'},
        {headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }
    if(!['/notify','/check'].includes(path)||request.method!=='POST')return new Response('Not found',{status:404});
    if(!await authorized(request,env))return new Response('Unauthorized',{status:401});
    // Diagnostic checks never send mail or advance the scheduled heartbeat.
    if(path==='/check')return Response.json(await checkSite(env),{headers:{'Cache-Control':'no-store'}});
    if(Number(request.headers.get('Content-Length'))>12000)return new Response('Too large',{status:413});
    const body=await request.text();if(body.length>12000)return new Response('Too large',{status:413});
    let payload;try{payload=JSON.parse(body);}catch{return new Response('Invalid JSON',{status:400});}
    if(!['security','deployment','automation','browser'].includes(payload.channel)||!Array.isArray(payload.issues)||payload.issues.length>20||payload.issues.some(x=>typeof x!=='string'||x.length>500))return new Response('Invalid alert',{status:400});
    const result=await notify(env,payload.channel,payload.issues);
    return Response.json(result,{headers:{'Cache-Control':'no-store'}});
  }
};
