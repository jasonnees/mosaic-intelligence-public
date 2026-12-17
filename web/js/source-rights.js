// Explicit publication hold, even if a previous cached catalog still contains data.
const energyEvidence={
  DCOILWTICO:'https://www.eia.gov/analysis/handbook/pdf/STEO_Crude_Oil_Price.pdf',
  DCOILBRENTEU:'https://www.eia.gov/analysis/handbook/pdf/STEO_Crude_Oil_Price.pdf',
  DHHNGSP:'https://www.eia.gov/dnav/ng/TblDefs/ng_pri_fut_tbldef2.asp'
};
const vixEvidence='https://www.cboe.com/use-of-content';
const pmmsEvidence={MORTGAGE15US:'https://www.freddiemac.com/terms/linking',MORTGAGE30US:'https://www.freddiemac.com/terms/linking'};
const heldMetadata={
  MORTGAGE30US:{name:'Thirty-year fixed mortgage rate',domain:'housing',frequency:'weekly',raw_unit:'%',transform:'level',max_age_days:21,guide:{
    rising:'Thirty-year mortgage financing became more expensive',falling:'Thirty-year mortgage financing became less expensive',
    caution:'A survey average is not a loan quote; borrower credit, points and down payment affect the offered rate.'}},
  MORTGAGE15US:{name:'Fifteen-year fixed mortgage rate',domain:'housing',frequency:'weekly',raw_unit:'%',transform:'level',max_age_days:21,guide:{
    rising:'Fifteen-year mortgage financing became more expensive',falling:'Fifteen-year mortgage financing became less expensive',
    caution:'A shorter maturity often raises monthly payments despite a lower rate; the series is a survey average.'}},
  VIXCLS:{name:'CBOE equity volatility index',domain:'equity',frequency:'daily',raw_unit:'index',transform:'level',max_age_days:10,guide:{
    rising:'Options imply more near-term volatility',falling:'Options imply less near-term volatility',
    caution:'VIX is non-directional; the configured app watch threshold of 30 is not a Cboe crisis boundary and is not evaluated while publication is withheld.'}},
  DCOILWTICO:{name:'WTI crude oil spot price',domain:'inflation',frequency:'daily',raw_unit:'dollars per barrel',transform:'level',max_age_days:10,guide:{
    rising:'WTI crude became more expensive',falling:'WTI crude became less expensive',
    caution:'Oil can move on demand or supply; a lower price can reflect economic weakness rather than benign inflation.'}},
  DCOILBRENTEU:{name:'Brent crude oil spot price',domain:'inflation',frequency:'daily',raw_unit:'dollars per barrel',transform:'level',max_age_days:10,guide:{
    rising:'Brent crude became more expensive',falling:'Brent crude became less expensive',
    caution:'Brent is a global crude benchmark; taxes, refining and distribution separate it from retail fuel costs.'}},
  DHHNGSP:{name:'Henry Hub natural gas spot price',domain:'inflation',frequency:'daily',raw_unit:'dollars per million BTU',transform:'level',max_age_days:10,guide:{
    rising:'US wholesale natural gas became more expensive',falling:'US wholesale natural gas became less expensive',
    caution:'Henry Hub is not a household utility tariff; weather and storage cause large seasonal moves.'}},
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
export const ENERGY_RIGHTS_NOTICE="Publication withheld: upstream EIA source notes identify licensed private-provider spot prices, despite FRED's public-domain label. Downstream redistribution permission has not been verified; no observation, historical value or substitute signal is shown. Consult the linked source notes.";
export const VIX_RIGHTS_NOTICE='Publication withheld: FRED cites copyrighted Cboe data reprinted with permission, and Cboe publishes source-specific licensing terms. Downstream redistribution permission has not been verified; no observation, historical value or substitute signal is shown. The VIX watch is not evaluated. Consult the linked source notes.';
export const PMMS_RIGHTS_NOTICE='Publication withheld: FRED cites copyrighted Freddie Mac PMMS data reprinted with permission. Freddie Mac offers limited website publication terms; permission for full-history redistribution and CSV downloads, and compliance with those syndication terms, have not been verified. No observation, historical value or substitute signal is shown. Consult the linked source notes.';
export const heldPublisherEvidence=id=>id==='VIXCLS'?vixEvidence:Object.hasOwn(energyEvidence,id)?energyEvidence[id]:Object.hasOwn(pmmsEvidence,id)?pmmsEvidence[id]:null;
export const heldReason=id=>id==='VIXCLS'?VIX_RIGHTS_NOTICE:Object.hasOwn(energyEvidence,id)?ENERGY_RIGHTS_NOTICE:Object.hasOwn(pmmsEvidence,id)?PMMS_RIGHTS_NOTICE:RIGHTS_NOTICE;
export const heldObservation=id=>({value:null,observed_at:null,age_days:null,status:'rights-withheld',watch:'Unavailable',detail:heldReason(id),known_limitation:null});
export function protectHeldCatalog(catalog){
  if(!Array.isArray(catalog.indicators))return catalog;
  return {...catalog,indicators:catalog.indicators.map(item=>publicationHeld(item.series_id)?{
    series_id:item.series_id,name:heldMetadata[item.series_id].name,domain:heldMetadata[item.series_id].domain??'credit',
    frequency:heldMetadata[item.series_id].frequency??'daily',raw_unit:heldMetadata[item.series_id].raw_unit??'percentage points',
    transform:heldMetadata[item.series_id].transform??'level',source:'fred',reliability:'third-party',note:'',
    unit:heldMetadata[item.series_id].transform==='yoy'?'% year over year':(heldMetadata[item.series_id].raw_unit??'percentage points'),
    source_url:'https://fred.stlouisfed.org/series/'+item.series_id,max_age_days:heldMetadata[item.series_id].max_age_days??10,
    observation:heldObservation(item.series_id),direction:{label:'Not evaluated',change:null,prior_date:null,current_date:null,explanation:heldReason(item.series_id)},
    guide:heldMetadata[item.series_id].guide,warning:heldReason(item.series_id),timing:{method:'publication rights withheld'},provenance:'Publication withheld',
    retrieved:null,live_ok:false,error:heldReason(item.series_id),warnings:[],rule:null,rule_source:null,estimate:null
  }:item)};
}
