// Synthetic test-only values. Do not publish or treat as live observations.
export function flowFixture(now=new Date('2026-12-30T12:00:00Z'),generated=now.toISOString()){
  const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1)).toISOString().slice(0,10);
  const end=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),0)).toISOString().slice(0,10);
  const capital={date:start,total_net_inflows_millions:80000,private_net_inflows_millions:100000,official_net_inflows_millions:-20000};
  const holdings={date:end,grand_total_billions:1010,all_other_billions:100,foreign_official_billions:200,countries:[
    {country:'A',holdings_billions:300},{country:'B',holdings_billions:200},{country:'C',holdings_billions:140},
    {country:'D',holdings_billions:100},{country:'E',holdings_billions:80},{country:'F',holdings_billions:90}
  ]};
  const imports={date:start,value_millions:320000},exports={date:start,value_millions:250000};
  const specs=[
    ['flows:tic','us_tic_flows','capital_flows',capital,120],
    ['flows:tic_holdings','us_tic_country_holdings','capital_flows',holdings,85],
    ['trade:imports','us_imports','trade',imports,120],
    ['trade:exports','us_exports','trade',exports,120]
  ];
  const sources=specs.map(([id,, ,point,budget])=>({id,status:'current',latest_observation:point.date,freshness_budget_days:budget}));
  const watches={capital_flows:[],trade:[]};
  for(const [source_id,id,group,point] of specs)watches[group].push({...point,source_id,id,data_status:'current',observed_at:point.date});
  const catalog={generated,expires:new Date(+now+dayMs).toISOString(),mode:'live'};
  return {catalog,data:{generated,sources,watches,series:{capital_flows:[capital],treasury_holdings:[holdings],trade:{imports:[imports],exports:[exports]}}}};
}
const dayMs=86400000;
