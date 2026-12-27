// Release-scoped payloads must match the catalog, not just return HTTP 200.
// Historical tools and the JST audit have separate revision lifecycles.
const STATIC = new Set(['history','portfolio','cycles-source-audit','boomer-source']);
export const RELEASE_RETRY_DELAY_MS=2500;
export class ReleaseMismatch extends Error {
  constructor(reason='unclassified',retryable=false){
    const detail={
      'alias-html':'The addressed data file returned a webpage instead of JSON.',
      'alias-invalid-body':'The addressed data file has invalid JSON or generation metadata.',
      'alias-missing':'The addressed data file is missing.',
      'alias-http':'The addressed data file could not be retrieved.',
      'alias-request-failed':'The addressed data request did not complete.',
      'catalog-downgrade':'The updated catalog no longer advertises a verified release address.',
      'real-dollar-address-required':'The real dollar context requires its supported schema and verified release address.',
    }[reason];
    super('Data files are from different snapshot releases. '+(detail?detail+' ':'')+'Check for an update and try again.');
    this.name='ReleaseMismatch';this.reason=reason;this.retryable=retryable;
  }
}
export class ViewSuperseded extends Error {constructor(){super('This view was superseded.');this.name='ViewSuperseded';}}
export function assertViewCurrent(view,task,epoch,catalog){
  if(!view||view.task!==task||view.epoch!==epoch||view.catalog!==catalog)throw new ViewSuperseded();
}
export class ReleaseRetryBudget {
  constructor(){this.used=false;}
  reset(){this.used=false;}
  claim(error){if(this.used||!(error instanceof ReleaseMismatch)||!error.retryable)return false;this.used=true;return true;}
}
// Wait for every already-started sibling to settle before changing the view
// transaction. No abandoned async branch may start work with a new catalog.
export async function settleViewLoads(promises){
  const results=await Promise.allSettled(promises);
  const error=results.find(x=>x.status==='rejected'&&x.reason instanceof ViewSuperseded)||results.find(x=>x.status==='rejected'&&x.reason instanceof ReleaseMismatch&&x.reason.retryable)||results.find(x=>x.status==='rejected');
  if(error)throw error.reason;
  return results.map(x=>x.value);
}
export function verifySnapshot(name,payload,expected){
  if(STATIC.has(name))return payload;
  const generation=payload?.generated;
  if(typeof generation!=='string'||!Number.isFinite(Date.parse(generation)))throw new ReleaseMismatch('invalid-generation');
  if(name!=='catalog'&&typeof expected!=='string')throw new ReleaseMismatch('catalog-unavailable');
  if(name!=='catalog'&&generation!==expected)throw new ReleaseMismatch('generation-mismatch',true);
  return payload;
}
const hasReleaseId=catalog=>Object.hasOwn(catalog??{},'release_id');
const validReleaseId=value=>typeof value==='string'&&value.length===64&&/^[a-f0-9]{64}$/.test(value);
// New real-dollar context was introduced after immutable addresses. A marker
// cannot downgrade the release to legacy canonical paths, even on a first load.
function requireRealDollarAddress(catalog){
  if(Object.hasOwn(catalog??{},'real_dollar_schema')&&(catalog.real_dollar_schema!==1||!validReleaseId(catalog.release_id)))throw new ReleaseMismatch('real-dollar-address-required');
  if(Object.hasOwn(catalog??{},'company_research_schema')&&(catalog.company_research_schema!==1||!validReleaseId(catalog.release_id)))throw new ReleaseMismatch('invalid-catalog-pointer');
  if(Object.hasOwn(catalog??{},'global_company_research_schema')&&(catalog.global_company_research_schema!==1||!validReleaseId(catalog.release_id)))throw new ReleaseMismatch('invalid-catalog-pointer');
}
// The exporter derives the address from the exact generation string. A malformed
// or inconsistent advertised address is not a legacy snapshot.
export async function verifyCatalogAddress(catalog){
  requireRealDollarAddress(catalog);
  if(!hasReleaseId(catalog))return catalog;
  if(!validReleaseId(catalog.release_id))throw new ReleaseMismatch('invalid-catalog-pointer');
  let expected;
  try{
    const bytes=new TextEncoder().encode(catalog.generated);
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    expected=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
  }catch(e){throw new ReleaseMismatch('unverified-catalog-pointer');}
  if(expected!==catalog.release_id)throw new ReleaseMismatch('catalog-pointer-mismatch',true);
  return catalog;
}
export function requireAddressedCatalog(catalog,required){
  if(required&&!validReleaseId(catalog?.release_id))throw new ReleaseMismatch('catalog-downgrade');
  return catalog;
}
export function snapshotPath(name,catalog){
  requireRealDollarAddress(catalog);
  // Official identifiers include dots (e.g. ELEC.PRICE.US-RES.M), but
  // empty dot components, dot segments, escapes and extra path levels are unsafe.
  if(typeof name!=='string'||name.trim()!==name||!/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)?$/.test(name))throw new ReleaseMismatch('unsafe-path');
  if(name==='catalog'||STATIC.has(name)||!hasReleaseId(catalog))return `/data/${name}.json`;
  if(!validReleaseId(catalog.release_id))throw new ReleaseMismatch('invalid-catalog-pointer');
  return `/data/releases/${catalog.release_id}/${name}.json`;
}
export async function fetchSnapshot(name,catalog,request=fetch){
  if(name!=='catalog'&&!catalog)throw new ReleaseMismatch('catalog-unavailable');
  const path=snapshotPath(name,catalog),addressed=path.startsWith('/data/releases/');
  let response;
  try{response=await request(path,{cache:'no-store'});}catch(e){if(addressed)throw new ReleaseMismatch('alias-request-failed');throw e;}
  if(!response.ok){
    if(addressed){const missing=[404,410].includes(response.status);throw new ReleaseMismatch(missing?'alias-missing':'alias-http',missing);}
    throw new Error('The data file could not be loaded. Please try again.');
  }
  let body;
  try{body=await response.json();}catch(e){
    if(addressed)throw new ReleaseMismatch(response.headers?.get('content-type')?.toLowerCase().includes('text/html')?'alias-html':'alias-invalid-body',true);
    throw e;
  }
  let payload;
  try{payload=verifySnapshot(name,body,catalog?.generated);}catch(e){
    if(addressed&&e.reason==='invalid-generation')throw new ReleaseMismatch('alias-invalid-body',true);
    throw e;
  }
  return name==='catalog'?await verifyCatalogAddress(payload):payload;
}
