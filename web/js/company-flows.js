// Two exact accounting bridges from a single validated annual SEC filing.
// These are identities, not bank/payment flows or explanations of financing.
const DAY=86400000;
const MAX_FISCAL_AGE=460;
const MAX_SNAPSHOT_AGE=36*3600000;
const colors={in:'#315e8e',out:'#bd6379',net:'#64856e',offset:'#d29a36',hub:'#34495e'};
const linkColors={in:'rgba(49,94,142,.36)',out:'rgba(189,99,121,.36)',net:'rgba(100,133,110,.42)',offset:'rgba(210,154,54,.38)'};

// Source facts must be representable in exact, safe integer cents. Reject
// sub-cent data and unsafe values rather than normalizing or rounding a ledger.
function cents(value){
  if(typeof value!=='number'||!Number.isFinite(value))return null;
  const scaled=Math.round(value*100);
  return Number.isSafeInteger(scaled)&&scaled/100===value?scaled:null;
}
const factCents=(row,key)=>cents(row?.facts?.[key]?.value);
export function signedUSD(value){
  const v=Math.abs(value),d=Math.floor(v/100),r=v%100;
  return (value<0?'-':'')+d.toString()+'.'+String(r).padStart(2,'0');
}
function graph(title,terms){
  if(terms.some(t=>!Number.isSafeInteger(t.cents)))return null;
  const contributions=terms.map(t=>t.cents*t.coefficient);
  const sumAbs=contributions.reduce((s,x)=>s+Math.abs(x),0);
  if(!Number.isSafeInteger(sumAbs)||contributions.reduce((s,x)=>s+x,0)!==0)return null;
  // Zero remains a measured value in the table, but not a zero-width link.
  const nodes=[{label:title,tone:'hub'}],links=[];
  terms.forEach((t,i)=>{
    const contribution=contributions[i];
    if(!contribution)return;
    const tone=t.cents<0||t.offset?'offset':t.tone;
    const label=t.cents<0?t.negative:t.positive;
    const index=nodes.push({label,tone})-1;
    links.push({source:contribution>0?index:0,target:contribution>0?0:index,
      cents:Math.abs(contribution),tone,description:t.label+' · signed USD '+signedUSD(t.cents)});
  });
  return {nodes,links,rows:terms.map(({label,cents,source})=>({label,cents,source}))};
}
export function incomeBridge(row){
  const revenue=factCents(row,'revenue'),income=factCents(row,'net_income');
  if(revenue===null||income===null)return null;
  const deduction=revenue-income;
  return graph('Income statement',[
    {label:'Revenue',positive:'Revenue',negative:'Revenue (negative)',tone:'in',cents:revenue,coefficient:1,source:row.facts.revenue.tag},
    {label:'Net income / loss',positive:'Net income',negative:'Net loss (offset)',tone:'net',cents:income,coefficient:-1,source:row.facts.net_income.tag},
    {label:'Net reduction from revenue to net income',positive:'Net reduction',negative:'Net increase (offset)',tone:'out',offset:true,cents:deduction,coefficient:-1,
      source:'Calculated: revenue minus net income'},
  ]);
}
export function cashBridge(row){
  const cfo=factCents(row,'operating_cash_flow'),capex=factCents(row,'capital_expenditures');
  if(cfo===null||capex===null||capex<0||typeof row?.free_cash_flow!=='number'||!Number.isFinite(row.free_cash_flow)||
    row.free_cash_flow!==row.facts.operating_cash_flow.value-row.facts.capital_expenditures.value)return null;
  const fcf=cfo-capex;
  return graph('Cash flow identity',[
    {label:'Operating cash flow',positive:'Operating cash flow',negative:'Operating cash used',tone:'in',cents:cfo,coefficient:1,source:row.facts.operating_cash_flow.tag},
    {label:'Tagged cash capital expenditure',positive:'Cash capex',negative:'Cash capex (negative)',tone:'out',cents:capex,coefficient:-1,source:row.facts.capital_expenditures.tag},
    {label:'Free cash flow proxy',positive:'FCF proxy',negative:'FCF deficit (offset)',tone:'net',cents:fcf,coefficient:-1,source:'Calculated: operating cash flow minus tagged cash capex'},
  ]);
}
// The view separately validates issuer, annual period, filing, schema, tags,
// release generation and immutable address. Never backfill an older period.
export function companyFlowFresh({generated,expires,sourceMode,expired,latest,now=Date.now()}){
  const t=Date.parse(generated),expiry=Date.parse(expires),end=Date.parse(latest?.end+'T00:00:00Z');
  return !expired&&['live','scheduled'].includes(sourceMode)&&Number.isFinite(now)&&Number.isFinite(t)&&Number.isFinite(expiry)&&Number.isFinite(end)&&expiry>=t&&expiry>=now&&
    t<=now+300000&&now-t<=MAX_SNAPSHOT_AGE&&end<=now&&Math.floor((now-end)/DAY)<=MAX_FISCAL_AGE;
}
export function companySankey(model,escape){
  if(!model?.links.length)return null;
  return {type:'sankey',orientation:'h',arrangement:'snap',valueformat:',.3f',valuesuffix:' USD B',
    node:{label:model.nodes.map(n=>escape(n.label)),color:model.nodes.map(n=>colors[n.tone]),
      thickness:15,pad:20,line:{color:'#fff',width:1},hoverinfo:'skip'},
    link:{source:model.links.map(l=>l.source),target:model.links.map(l=>l.target),
      value:model.links.map(l=>l.cents/1e11),color:model.links.map(l=>linkColors[l.tone]),
      customdata:model.links.map(l=>escape(l.description)),hovertemplate:'%{customdata}<extra></extra>'}};
}
