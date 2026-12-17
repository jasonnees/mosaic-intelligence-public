// PortWatch acquisition/publication hold is independent of snapshot freshness.
// Sanitize a cached older release as well as current metadata-only exports.
export const PORTWATCH_DATASET='https://portwatch.imf.org/datasets/3da2b9ca97684916b75c4013f95d18ab_0/about';
const PORTWATCH_LAYER='https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0';
export const PORTWATCH_TERMS='https://www.imf.org/en/about/copyright-and-terms';
export const PORTWATCH_REASON='PortWatch acquisition and publication paused: explicit permission for automated bulk acquisition has not been verified. No observations, history, comparisons or rerouting signals are shown. Consult the linked IMF dataset and terms.';
const LABELS={
  chokepoint1:'Suez Canal',chokepoint2:'Panama Canal',chokepoint3:'Bosporus',
  chokepoint4:'Bab el-Mandeb',chokepoint5:'Strait of Malacca',chokepoint6:'Strait of Hormuz',
  chokepoint7:'Cape of Good Hope',chokepoint11:'Taiwan Strait'
};
const RULE='Watch if the latest complete seven-day mean is at least 25% below matched complete seven-day windows from at least three of the prior five years.';
const isHeld=id=>typeof id==='string'&&id.startsWith('portwatch:');
export function protectPortwatchSnapshot(data){
  const oldSources=Array.isArray(data.sources)?data.sources:[];
  const oldWatches=data.watches||{},oldSeries=data.series||{};
  const hadShipping=data.schema===2||oldSources.some(s=>isHeld(s?.id))||
    (oldWatches.shipping?.length||0)>0||(oldWatches.shipping_patterns?.length||0)>0||
    Object.keys(oldSeries.shipping||{}).length>0;
  const sources=oldSources.filter(s=>!isHeld(s?.id));
  const shipping=[],series={},registry=Object.fromEntries(Object.entries(data.source_registry||{}).filter(([id])=>!isHeld(id)));
  // Synthetic/legacy empty offline preview retains its empty inventory. Fresh
  // production, or any old payload advertising shipping, gets exact held rows.
  if(hadShipping)for(const [id,name] of Object.entries(LABELS)){
    const sourceId='portwatch:'+id;
    const metadata={domain:'shipping',publisher:'IMF PortWatch',source_url:PORTWATCH_LAYER,
      cadence:'Daily; latest points may be revised',expected_lag_days:7,freshness_budget_days:14,
      revision_policy:'Latest AIS-derived estimates may be revised.',reuse_status:PORTWATCH_REASON};
    registry[sourceId]=metadata;
    sources.push({...metadata,id:sourceId,name:'IMF PortWatch · '+name,url:PORTWATCH_DATASET,
      status:'unavailable',retrieval_status:'withheld',retrieved:null,latest_observation:null,age_days:null,
      note:PORTWATCH_REASON,error:PORTWATCH_REASON});
    shipping.push({id,source_id:sourceId,name,status:'not evaluated',data_status:'unavailable',
      observed_at:null,latest_transits:null,seven_day_average:null,seasonal_baseline:null,below_baseline_pct:null,
      seasonal_coverage_years:0,seasonal_candidate_years:5,seasonal_minimum_years:3,
      seasonal_contributing_years:[],seasonal_windows:[],rule:RULE,rule_type:PORTWATCH_REASON});
    series[id]=[];
  }
  const patterns=hadShipping?[{id:'suez_cape_rerouting',name:'Suez-to-Cape rerouting pattern',
    status:'not evaluated',rule:PORTWATCH_REASON}]:[];
  return {...data,sources,source_registry:registry,domain_health:{...(data.domain_health||{}),...(hadShipping?{
    shipping:{status:'unavailable',current_sources:0,source_count:8,minimum_current:5,quorum_met:false,
      meaning:'At least five of eight tracked chokepoints; Suez and Cape are separately required for the diversion screen.'}
  }:{})},watches:{...oldWatches,shipping,shipping_patterns:patterns},series:{...oldSeries,shipping:series}};
}
