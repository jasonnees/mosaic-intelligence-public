// A synthetic release wrapper around previously reviewed SEC 20-F derived
// observations. This deliberately does not claim a new source retrieval.
import {readFileSync} from 'node:fs';
const ledger=JSON.parse(readFileSync(new URL('./global-company-sample-ledger.json',import.meta.url),'utf8'));
const DAY=86400000;
export function globalReleaseFixture(generated=new Date().toISOString(),{offline=false}={}){
  const sample=structuredClone(ledger);
  sample.generated=generated;
  sample.as_of_utc=generated.slice(0,10);
  sample.source_mode=offline?'offline':'live';
  for(const c of sample.companies){
    delete c.cache_observed_at;
    if(offline){
      Object.assign(c,{name:null,source_sha256:null,source_retrieved_at:null,source_error:'Offline preview; SEC 20-F source not requested.',
        status:'unavailable',latest_period_status:'unavailable',latest_period_age_days:null,annual:[],
        warnings:['Offline preview; SEC 20-F source not requested.','SEC Company Facts source; the latest available 20-F was not independently checked.','Annual history is incomplete; missing amounts are unknown.','Nominal local reporting currency. No currency conversion, ADR ratio, price, or fair-value estimate.']});
      continue;
    }
    c.source_retrieved_at=generated;
    const age=(Date.parse(sample.as_of_utc)-Date.parse(c.annual.at(-1).end))/DAY;
    c.latest_period_age_days=age;
    c.latest_period_status=age>460?'past-age-window':'within-age-window';
    c.warnings=c.warnings.filter(w=>!w.startsWith('Latest observed fiscal period is ')).map(w=>w.replace('Cached Company Facts only;','SEC Company Facts source;'));
    if(age>460)c.warnings.unshift(`Latest observed fiscal period is ${age} days old; outside the 460-day annual-period window.`);
  }
  return sample;
}
