// Only use for synthetic data fixtures: a manufactured catalog generation, or
// a fully mocked view payload with a synthetic expiry. Optional context markers
// must match explicitly mocked payloads, not unrelated real production panels.
// Never apply to real-site smoke tests or suppress network diagnostics.
export function syntheticContextMarkers(catalog,markers={}){
  if(Object.entries(markers).some(([key,version])=>!key.endsWith('_schema')||!Number.isInteger(version)||version<1))throw Error('Invalid synthetic context marker');
  for(const key of Object.keys(catalog))if(key.endsWith('_schema'))delete catalog[key];
  return Object.assign(catalog,markers);
}
