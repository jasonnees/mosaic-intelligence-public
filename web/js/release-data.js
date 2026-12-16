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
