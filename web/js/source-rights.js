// Explicit publication hold, even if a previous cached catalog still contains data.
const heldMetadata={
  BAMLC0A0CM:{name:'US investment-grade corporate option-adjusted spread',guide:{
    rising:'Investment-grade corporate spreads widened',falling:'Investment-grade corporate spreads narrowed',
    caution:'Spreads are percentage points over the benchmark curve, not corporate yields or default probabilities.'}},
  BAMLH0A0HYM2:{name:'US high-yield corporate option-adjusted spread',guide:{
    rising:'High-yield corporate spreads widened',falling:'High-yield corporate spreads narrowed',
    caution:'High yield is sensitive to credit composition; widening signals repricing, not a quantified default forecast.'}}
};
export const publicationHeld=id=>Object.hasOwn(heldMetadata,id);
export const RIGHTS_NOTICE='Publication withheld: the publisher requires prior written redistribution permission. No permission has been verified; no observation, historical value or substitute signal is shown. Consult the linked source notes.';
export const heldObservation=()=>({value:null,observed_at:null,age_days:null,status:'rights-withheld',watch:'Unavailable',detail:RIGHTS_NOTICE,known_limitation:null});
export function protectHeldCatalog(catalog){
  if(!Array.isArray(catalog.indicators))return catalog;
  return {...catalog,indicators:catalog.indicators.map(item=>publicationHeld(item.series_id)?{
    series_id:item.series_id,name:heldMetadata[item.series_id].name,domain:'credit',frequency:'daily',raw_unit:'percentage points',
    transform:'level',source:'fred',reliability:'third-party',note:'',unit:'percentage points',
    source_url:'https://fred.stlouisfed.org/series/'+item.series_id,max_age_days:10,
    observation:heldObservation(),direction:{label:'Not evaluated',change:null,prior_date:null,current_date:null,explanation:RIGHTS_NOTICE},
    guide:heldMetadata[item.series_id].guide,warning:RIGHTS_NOTICE,timing:{method:'publication rights withheld'},provenance:'Publication withheld',
    retrieved:null,live_ok:false,error:RIGHTS_NOTICE,warnings:[],rule:null,rule_source:null,estimate:null
  }:item)};
}
