// Unpublished one-off qualification only. Input is a normalized validated
// issuer payload on stdin; output is bounded non-sensitive summary evidence.
import {readFileSync} from 'node:fs';
import {incomeBridge,cashBridge,companyFlowFresh,companySankey} from '../web/js/company-flows.js';
import {validateCompanyResearch,companyDataStatus,companyFlowCoverage} from '../web/js/company-research-view.js';

const MODE='unpublished-preflight';
const LIMIT=BigInt(Number.MAX_SAFE_INTEGER);
const DAY=86400000;
const abs=n=>n<0n?-n:n;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sorted=x=>[...x].sort();
const safe=x=>abs(x)<=LIMIT;
const ensure=(ok)=>{if(!ok)throw new Error('Qualification mismatch');};

// Independent decimal-string / BigInt check: do not invoke the production
// cents conversion. Fractions of a cent, unsafe magnitudes and missing facts
// must remain unavailable rather than being rounded to ordinary flows.
function exactCents(value){
  if(typeof value!=='number'||!Number.isFinite(value))return null;
  const m=String(value).match(/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i);
  if(!m)return null;
  const frac=m[3]??'', exponent=Number(m[4]??0), shift=2+exponent-frac.length;
  if(!Number.isSafeInteger(shift)||Math.abs(shift)>330)return null;
  let amount=BigInt(m[2]+frac);
  if(shift>=0)amount*=10n**BigInt(shift);
  else{
    const scale=10n**BigInt(-shift);
    if(amount%scale!==0n)return null;
    amount/=scale;
  }
  if(m[1]==='-')amount=-amount;
  return safe(amount)?amount:null;
}

function independentTerms(latest,kind){
  const fields=kind==='income'?['revenue','net_income']:['operating_cash_flow','capital_expenditures'];
  const [a,b]=fields.map(k=>exactCents(latest?.facts?.[k]?.value));
  if(a===null||b===null||(kind==='cash'&&b<0n))return null;
  const terms=[a,b,a-b];
  if(terms.some(n=>!safe(n))||!safe(terms.reduce((n,t)=>n+abs(t),0n)))return null;
  // Browser schema checks reported proxy arithmetic as JS numbers; the
  // independent cents ledger checks the source facts and derived identity.
  if(kind==='cash'&&(typeof latest.free_cash_flow!=='number'||
      latest.free_cash_flow!==latest.facts.operating_cash_flow.value-latest.facts.capital_expenditures.value))return null;
  return terms;
}

function compareModel(latest,kind){
  const expected=independentTerms(latest,kind), model=kind==='income'?incomeBridge(latest):cashBridge(latest);
  if(expected===null){ensure(model===null);return null;}
  ensure(model&&model.rows.length===3);
  ensure(model.rows.every((r,i)=>Number.isSafeInteger(r.cents)&&BigInt(r.cents)===expected[i]));
  const fieldSources=kind==='income'?[latest.facts.revenue.tag,latest.facts.net_income.tag]:
    [latest.facts.operating_cash_flow.tag,latest.facts.capital_expenditures.tag];
  ensure(model.rows[0].source===fieldSources[0]&&model.rows[1].source===fieldSources[1]);
  const independentlySigned=[expected[0],-expected[1],-expected[2]].filter(n=>n!==0n);
  ensure(independentlySigned.reduce((sum,n)=>sum+n,0n)===0n);
  ensure(model.links.length===independentlySigned.length&&model.nodes.length===independentlySigned.length+1);
  let inflow=0n,outflow=0n;
  for(const [i,n] of independentlySigned.entries()){
    const link=model.links[i];
    ensure(Number.isSafeInteger(link.cents)&&BigInt(link.cents)===abs(n)&&link.cents>0);
    ensure(link.source===(n>0n?i+1:0)&&link.target===(n>0n?0:i+1));
    if(link.target===0)inflow+=BigInt(link.cents);else outflow+=BigInt(link.cents);
  }
  ensure(inflow===outflow);
  const trace=companySankey(model,String);
  if(!independentlySigned.length){ensure(trace===null);return null;}
  ensure(trace?.type==='sankey'&&trace.link.value.length===model.links.length&&
    trace.link.value.every((v,i)=>v===model.links[i].cents/1e11)&&
    trace.link.source.every((v,i)=>v===model.links[i].source)&&
    trace.link.target.every((v,i)=>v===model.links[i].target));
  return model.rows.map(r=>({term:r.label,signed_usd_cents:String(r.cents),tag_or_identity:r.source}));
}

function qualify({payload,assessment,policy_block}){
  ensure(validateCompanyResearch(payload)&&assessment&&typeof policy_block==='boolean');
  const now=Date.now(),generated=Date.parse(payload.generated);
  // Derive the exporter-equivalent 36-hour expiry for this preflight only;
  // do not claim a production release exists or fabricate a release manifest.
  const expires=new Date(generated+36*3600000).toISOString();
  ensure(now>=generated&&now-generated<=36*3600000);
  const status=companyDataStatus(payload,now),total=payload.companies.length;
  for(const [a,b] of [[assessment.unavailable,status.unavailable],[assessment.late,status.late],[assessment.partial_history,status.partialHistory]]){
    ensure(Array.isArray(a)&&same(sorted(a),sorted(b)));
  }
  const income=[],cash=[],both=[],union=[],stale=[],missingAnnual=[],sourceUnavailable=[];
  const sourceErrors={},sample=[];
  let acquired=0,freshLatest=0;
  const policyErrorStrings=['SEC access limited; remaining issuer requests paused.',
    'SEC retrieval paused after consecutive source failures.'];
  const nodePolicyBlock=payload.companies.some(c=>policyErrorStrings.includes(c.error));
  ensure(nodePolicyBlock===policy_block);
  for(const c of payload.companies){
    const latest=c.annual.at(-1),ticker=c.ticker;
    if(c.error!==null){
      // Error text is restricted to exporter/browser's fixed enum by schema.
      (sourceErrors[c.error]??=[]).push(ticker);sourceUnavailable.push(ticker);continue;
    }
    acquired++;
    if(!latest){missingAnnual.push(ticker);continue;}
    const independentlyFresh=Math.floor((now-Date.parse(latest.end+'T00:00:00Z'))/DAY)<=460&&Date.parse(latest.end+'T00:00:00Z')<=now;
    const modelFresh=companyFlowFresh({generated:payload.generated,expires,sourceMode:'scheduled',expired:false,latest,now});
    ensure(independentlyFresh===modelFresh);
    if(!modelFresh){stale.push(ticker);continue;}
    freshLatest++;
    const i=compareModel(latest,'income'),f=compareModel(latest,'cash');
    if(i)income.push(ticker);
    if(f)cash.push(ticker);
    if(i||f)union.push(ticker);
    if(i&&f){
      both.push(ticker);
      // One issuer, one latest annual filing, signed cents and exact tags.
      // Never include source body, issuer narrative or operator identity.
      if(sample.length===0)sample.push({ticker,cik:c.cik,source_url:c.source_url,source_sha256:c.source_sha256,
        start:latest.start,end:latest.end,filed:latest.filed,accession:latest.accession,currency:'USD',
        income_bridge:i,cash_bridge:f});
    }
  }
  const actualCoverage=companyFlowCoverage(payload,{expires,sourceMode:'scheduled',expired:false,now});
  ensure(actualCoverage.total===total&&actualCoverage.available===union.length);
  const eligible=!policy_block&&income.length>0&&cash.length>0&&both.length>0;
  return {mode:MODE,result:eligible?'PASS':'FAIL',reason:policy_block?'SEC access limited or consecutive failures; no further requests permitted.':
    eligible?'Both current, independently reconciled bridges exist for at least one issuer. No production release or manifest claimed.':
    'No issuer has both current, independently reconciled nonzero diagrams.',
    generated:payload.generated,assessed_at:new Date(now).toISOString(),source:payload.source,total,acquired,policy_block,
    coverage:{fresh_latest_annual:freshLatest,current_income_diagrams:income.length,current_cash_diagrams:cash.length,
      both_diagrams:both.length,either_diagram:union.length,current_latest_annual_fcf:total-new Set([...status.unavailable,...status.late]).size,
      income_issuers:income,cash_issuers:cash,both_issuers:both},
    omissions:{source_unavailable:sourceUnavailable,source_errors_by_status:sourceErrors,no_annual:missingAnnual,stale_latest_annual:stale,
      income_not_eligible:payload.companies.map(c=>c.ticker).filter(t=>!income.includes(t)),
      cash_not_eligible:payload.companies.map(c=>c.ticker).filter(t=>!cash.includes(t)),
      incomplete_or_discontinuous_fcf_history:status.partialHistory},sample};
}

try{
  const report=qualify(JSON.parse(readFileSync(0,'utf8')));
  process.stdout.write(JSON.stringify(report)+'\n');
  process.exitCode=report.result==='PASS'?0:1;
}catch{
  // Do not print exceptions, source data, unvalidated input, or credentials.
  process.stdout.write(JSON.stringify({mode:MODE,result:'FAIL',reason:'Schema, date, coverage or independent signed-cent comparison failed.'})+'\n');
  process.exitCode=1;
}
