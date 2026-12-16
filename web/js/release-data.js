// Release-scoped payloads must match the catalog, not just return HTTP 200.
// Historical tools and the JST audit have separate revision lifecycles.
const STATIC = new Set(['history','portfolio','cycles-source-audit']);
export class ReleaseMismatch extends Error {
  constructor(){
    super('Data files are from different snapshot releases. Check for an update and try again.');
    this.name='ReleaseMismatch';
  }
}
export function verifySnapshot(name,payload,expected){
  if(STATIC.has(name))return payload;
  const generation=payload?.generated;
  if(typeof generation!=='string'||!Number.isFinite(Date.parse(generation)))throw new ReleaseMismatch();
  if(name!=='catalog'&&(typeof expected!=='string'||generation!==expected))throw new ReleaseMismatch();
  return payload;
}

const hasReleaseId=catalog=>Object.hasOwn(catalog??{},'release_id');
const validReleaseId=value=>typeof value==='string'&&value.length===64&&/^[a-f0-9]{64}$/.test(value);

// The exporter derives the address from the exact generation string. A malformed
// or inconsistent advertised address is not a legacy snapshot.
export async function verifyCatalogAddress(catalog){
  if(!hasReleaseId(catalog))return catalog;
  if(!validReleaseId(catalog.release_id))throw new ReleaseMismatch();
  try{
    const bytes=new TextEncoder().encode(catalog.generated);
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const expected=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
    if(expected!==catalog.release_id)throw new ReleaseMismatch();
  }catch(e){throw new ReleaseMismatch();}
  return catalog;
}
export function snapshotPath(name,catalog){
  // Official identifiers include dots (e.g. ELEC.PRICE.US-RES.M), but
  // empty dot components, dot segments, escapes and extra path levels are unsafe.
  if(typeof name!=='string'||name.trim()!==name||!/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)?$/.test(name))throw new ReleaseMismatch();
  if(name==='catalog'||STATIC.has(name)||!hasReleaseId(catalog))return `/data/${name}.json`;
  if(!validReleaseId(catalog.release_id))throw new ReleaseMismatch();
  return `/data/releases/${catalog.release_id}/${name}.json`;
}


export async function fetchSnapshot(name,catalog,request=fetch){
  if(name!=='catalog'&&!catalog)throw new ReleaseMismatch();
  const path=snapshotPath(name,catalog);
  try{
    const response=await request(path,{cache:'no-store'});
    if(!response.ok)throw new Error('The data file could not be loaded. Please try again.');
    const payload=verifySnapshot(name,await response.json(),catalog?.generated);
    return name==='catalog'?await verifyCatalogAddress(payload):payload;
  }catch(e){
    // A missing generation-specific asset (including a successful HTML SPA
    // fallback) must not silently switch back to a mutable canonical path.
    if(path.startsWith('/data/releases/'))throw new ReleaseMismatch();
    throw e;
  }
}
