// Synthetic test-only observations; never imported by the exporter or web app.
import {assessPublication,isEcbBusinessDay} from '../../web/js/ecb-calendar.js';
const DAY=86400000;
const before=(date,days)=>{
  let d=new Date(Date.parse(date+'T00:00:00Z')-days*DAY);
  while(!isEcbBusinessDay(d))d=new Date(+d-DAY);
  return d.toISOString().slice(0,10);
};
export function currencyHeatmapFixture(now=new Date('2026-12-30T20:00:00Z')){
  const generated=new Date(+now-60000).toISOString();
  const catalog={mode:'scheduled',generated,expires:new Date(+now+86400000).toISOString()};
  const observed=assessPublication({latest_observation:'2000-01-03',retrieved:now.toISOString()},now).expected_observation_date;
  const sources=[],signals=[],currencies={};
  for(const [code,values,lag] of [
    ['USD',[.90,.92,.91],0],['GBP',[.8,1,.9],0],['JPY',[100,120,120],0],
    ['CHF',[null,1,1.05],0],['AUD',[1,1,1.1],7],
  ]){
    const last=before(observed,lag),compare30=before(last,30),compare90=before(last,90);
    const source_id='currency:'+code;
    sources.push({id:source_id,name:'ECB daily euro reference rates',publisher:'European Central Bank',
      source_url:'https://data-api.ecb.europa.eu/service/data/EXR/D.'+code+'.EUR.SP00.A',
      domain:'currencies',cadence:'Working days',freshness_budget_days:5,
      status:lag?'late':'current',retrieval_status:'success',latest_observation:last,retrieved:now.toISOString()});
    const [v90,v30,latest]=values;
    currencies[code]=[[compare90,v90],[compare30,v30],[last,latest]].filter(([,v])=>v!==null).map(([date,value])=>({date,value}));
    signals.push({id:code,source_id,name:code,quote:code==='USD'?'EUR per USD':code+' per USD',latest,observed_at:last,
      data_status:lag?'late':'current',status:lag?'not evaluated':'watch',comparison_dates:{30:v30===null?null:compare30,90:v90===null?null:compare90},
      change_30d_pct:v30===null?null:(latest/v30-1)*100,change_90d_pct:v90===null?null:(latest/v90-1)*100,
      rule:'Synthetic rule'});
  }
  return {catalog,data:{schema:1,generated,sources,watches:{currencies:signals,shipping:[],climate:[]},series:{currencies,shipping:{},climate:[]}},now};
}
