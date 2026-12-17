// Explicit publication hold, even if a previous cached catalog still contains data.
const heldMetadata={
  SP500:{name:'S&P 500 price index',domain:'equity',frequency:'daily',raw_unit:'index',transform:'yoy',max_age_days:10,guide:{
    rising:'Large-cap price growth strengthened',falling:'Large-cap price growth weakened',
    caution:'Price return excludes dividends; a rising index does not establish fair valuation.'}},
  NASDAQCOM:{name:'Nasdaq Composite price index',domain:'equity',frequency:'daily',raw_unit:'index',transform:'yoy',max_age_days:10,guide:{
    rising:'Nasdaq price growth strengthened',falling:'Nasdaq price growth weakened',
    caution:'Index concentration can dominate the move; price return excludes dividends.'}},
  DJIA:{name:'Dow Jones Industrial Average',domain:'equity',frequency:'daily',raw_unit:'index',transform:'yoy',max_age_days:10,guide:{
    rising:'Dow price growth strengthened',falling:'Dow price growth weakened',
    caution:'A price-weighted 30-stock index is not the whole equity market; dividends are excluded.'}},
  CSUSHPINSA:{name:'Case-Shiller national home prices',domain:'housing',frequency:'monthly',raw_unit:'index',transform:'yoy',max_age_days:130,guide:{
    rising:'National home-price growth strengthened',falling:'National home-price growth weakened',
    caution:'This unadjusted repeat-sales index normally arrives two months after its reference month, on the last Tuesday. Freshness allows seven extra calendar days for delivery; national changes differ from local prices.'}},
  BAMLC0A0CM:{name:'US investment-grade corporate option-adjusted spread',guide:{
    rising:'Investment-grade corporate spreads widened',falling:'Investment-grade corporate spreads narrowed',
    caution:'Spreads are percentage points over the benchmark curve, not corporate yields or default probabilities.'}},
  BAMLH0A0HYM2:{name:'US high-yield corporate option-adjusted spread',guide:{
    rising:'High-yield corporate spreads widened',falling:'High-yield corporate spreads narrowed',
    caution:'High yield is sensitive to credit composition; widening signals repricing, not a quantified default forecast.'}}
};
export const publicationHeld=id=>Object.hasOwn(heldMetadata,id);
export const RIGHTS_NOTICE='Publication withheld: prior written permission or source-specific approval for public redistribution is required. No permission has been verified; no observation, historical value or substitute signal is shown. Consult the linked source notes.';
export const heldObservation=()=>({value:null,observed_at:null,age_days:null,status:'rights-withheld',watch:'Unavailable',detail:RIGHTS_NOTICE,known_limitation:null});
export function protectHeldCatalog(catalog){
  if(!Array.isArray(catalog.indicators))return catalog;
  return {...catalog,indicators:catalog.indicators.map(item=>publicationHeld(item.series_id)?{
    series_id:item.series_id,name:heldMetadata[item.series_id].name,domain:heldMetadata[item.series_id].domain??'credit',
    frequency:heldMetadata[item.series_id].frequency??'daily',raw_unit:heldMetadata[item.series_id].raw_unit??'percentage points',
    transform:heldMetadata[item.series_id].transform??'level',source:'fred',reliability:'third-party',note:'',
    unit:heldMetadata[item.series_id].transform==='yoy'?'% year over year':'percentage points',
    source_url:'https://fred.stlouisfed.org/series/'+item.series_id,max_age_days:heldMetadata[item.series_id].max_age_days??10,
    observation:heldObservation(),direction:{label:'Not evaluated',change:null,prior_date:null,current_date:null,explanation:RIGHTS_NOTICE},
    guide:heldMetadata[item.series_id].guide,warning:RIGHTS_NOTICE,timing:{method:'publication rights withheld'},provenance:'Publication withheld',
    retrieved:null,live_ok:false,error:RIGHTS_NOTICE,warnings:[],rule:null,rule_source:null,estimate:null
  }:item)};
}
