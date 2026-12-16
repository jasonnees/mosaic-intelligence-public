// Only use when a browser fixture manufactures a catalog generation. Optional
// context markers must match *explicitly mocked* payloads rather than inheriting
// unrelated contexts from whichever real production release supplied the base
// catalog. Never apply to real-site smoke tests or suppress network diagnostics.
export function syntheticContextMarkers(catalog,markers={}){
  if(Object.entries(markers).some(([key,version])=>!key.endsWith('_schema')||!Number.isInteger(version)||version<1))throw Error('Invalid synthetic context marker');
  for(const key of Object.keys(catalog))if(key.endsWith('_schema'))delete catalog[key];
  return Object.assign(catalog,markers);
}
