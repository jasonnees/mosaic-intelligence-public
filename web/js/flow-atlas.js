// Derived exhibits only: no extra retrievals, forecasts, or private data.
// Existing release-scoped Macro Watch payload is the sole numeric input.
const dayMs=86400000;
const finite=Number.isFinite;
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
  finite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const close=(a,b,tol=1e-8)=>finite(a)&&finite(b)&&Math.abs(a-b)<=tol;
const validNonnegative=n=>finite(n)&&n>=0;
const colors={in:'#237e80',out:'#a76636',stock:'#315e8e',muted:'#788b9d',net:'#244e78'};
const linkColors={in:'rgba(35,126,128,0.45)',out:'rgba(167,102,54,0.45)',stock:'rgba(49,94,142,0.35)',muted:'rgba(120,139,157,0.4)',net:'rgba(36,78,120,0.42)'};

export const FLOW_SOURCES={
  tic:{label:'U.S. Treasury · Treasury International Capital (TIC)',url:'https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/npr_history.txt'},
  exports:{label:'BEA via FRED · exports (BOPTEXP)',url:'https://fred.stlouisfed.org/series/BOPTEXP'},
  imports:{label:'BEA via FRED · imports (BOPTIMP)',url:'https://fred.stlouisfed.org/series/BOPTIMP'},
  holdings:{label:'U.S. Treasury · TIC Table 5',url:'https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/slt_table5.txt'}
};

function latest(data,sourceId,watchId,group,points,keys,budget,now){
  if(!Array.isArray(points)||!points.length)return null;
  const point=points.at(-1);
  const source=Array.isArray(data.sources)?data.sources.find(s=>s?.id===sourceId):null;
  const groupSignals=data.watches?.[group];
  const signal=Array.isArray(groupSignals)?groupSignals.find(s=>s?.id===watchId&&s.source_id===sourceId):null;
  if(!validDate(point?.date)||source?.status!=='current'||source.freshness_budget_days!==budget||
    source.latest_observation!==point.date||signal?.observed_at!==point.date||signal.data_status!=='current')return null;
  const age=Math.floor((+now-Date.parse(point.date))/dayMs);
  if(!finite(age)||age<0||age>budget||!keys.every(k=>finite(point[k])&&point[k]===signal[k]))return null;
  return point;
}

function graph(){
  const nodes=[],links=[];
  function node(label,tone){
    const index=nodes.length;
    nodes.push({label,tone});
    return index;
  }
  function link(source,target,value,tone,description){
    if(value>0)links.push({source,target,value,tone,description});
  }
  return {nodes,links,node,link};
}

function portfolioFlow(data,now){
  const fields=['total_net_inflows_millions','private_net_inflows_millions','official_net_inflows_millions'];
  const p=latest(data,'flows:tic','us_tic_flows','capital_flows',data.series?.capital_flows,fields,120,now);
  if(!p)return null;
  const [total,privateFlow,official]=fields.map(k=>p[k]);
  // The published table rounds to millions of dollars. Only allow a small
  // rounding difference; show it separately instead of silently rescaling.
  const adjustment=total-privateFlow-official;
  if(Math.abs(adjustment)>2)return null;
  const g=graph(),hub=g.node('U.S. net flow reconciliation','net');
  const add=(label,value)=>{
    if(!value)return;
    const kind=value>0?'in':'out',n=g.node(label,kind);
    g.link(value>0?n:hub,value>0?hub:n,Math.abs(value)/1000,kind,label+(value>0?' · net inflow':' · net outflow'));
  };
  add('Foreign private',privateFlow);
  add('Foreign official',official);
  if(adjustment){
    const n=g.node('Rounding adjustment','muted');
    g.link(adjustment>0?n:hub,adjustment>0?hub:n,Math.abs(adjustment)/1000,'muted','Published-total rounding difference');
  }
  if(total){
    const n=g.node(total>0?'Total net inflow':'Total net outflow','net');
    g.link(total>0?hub:n,total>0?n:hub,Math.abs(total)/1000,'net','Reported signed total, reconciled');
  }
  return {id:'tic',period:p.date,kind:'Monthly net flows',title:'Cross-border capital flows',
    subtitle:'Net foreign portfolio flows by private and official sector (not seasonally adjusted).',
    summary:{label:total<0?'Net outflow':total>0?'Net inflow':'Net flow balance',value:Math.abs(total)/1000},
    nodes:g.nodes,links:g.links,sources:[FLOW_SOURCES.tic],
    rows:[['Foreign private',privateFlow/1000],['Foreign official',official/1000],['Published total',total/1000],['Rounding difference',adjustment/1000]],
    note:'These are signed net amounts, not gross transactions. The reconciliation node combines the reported components; the navy total is a calculated accounting direction, not an additional transaction. Excludes direct investment.'};
}

function tradeFlow(data,now){
  const imports=latest(data,'trade:imports','us_imports','trade',data.series?.trade?.imports,['value_millions'],120,now);
  const exports=latest(data,'trade:exports','us_exports','trade',data.series?.trade?.exports,['value_millions'],120,now);
  if(!imports||!exports||imports.date!==exports.date||!validNonnegative(imports.value_millions)||!validNonnegative(exports.value_millions))return null;
  const i=imports.value_millions/1000,e=exports.value_millions/1000;
  const g=graph();
  const abroad1=g.node('Rest of world','in'),us1=g.node('U.S. imports','in');
  const us2=g.node('U.S. exports','out'),abroad2=g.node('Rest of world','out');
  g.link(abroad1,us1,i,'in','Goods and services imported by the U.S.');
  g.link(us2,abroad2,e,'out','Goods and services exported by the U.S.');
  return {id:'trade',period:imports.date,kind:'Monthly gross trade',title:'U.S. trade with the world',
    subtitle:'Value of goods and services moving in each direction (seasonally adjusted).',
    summary:{label:e-i<0?'Trade deficit':e-i>0?'Trade surplus':'Trade balance',value:Math.abs(e-i)},
    nodes:g.nodes,links:g.links,sources:[FLOW_SOURCES.imports,FLOW_SOURCES.exports],
    rows:[['Imports',i],['Exports',e],['Trade balance (exports minus imports)',e-i]],
    note:'The two bands are independent gross directions. They show the direction of goods and services, not payment settlement or bilateral trading partners. The difference is the trade balance, not a financing flow.'};
}

function treasuryHoldings(data,now){
  const fields=['grand_total_billions','all_other_billions','foreign_official_billions'];
  const p=latest(data,'flows:tic_holdings','us_tic_country_holdings','capital_flows',data.series?.treasury_holdings,fields,85,now);
  if(!p||!fields.every(k=>validNonnegative(p[k]))||p.grand_total_billions<=0||
    p.foreign_official_billions>p.grand_total_billions||p.all_other_billions>p.grand_total_billions||
    !Array.isArray(p.countries)||!p.countries.length)return null;
  const seen=new Set();
  if(!p.countries.every(c=>typeof c?.country==='string'&&c.country.trim()===c.country&&c.country.length>0&&
    !['Grand Total','All Other','Of Which: Foreign Official'].includes(c.country)&&!c.country.startsWith('Of Which:')&&
    !seen.has(c.country)&&seen.add(c.country)&&validNonnegative(c.holdings_billions)))return null;
  const sorted=[...p.countries].sort((a,b)=>b.holdings_billions-a.holdings_billions||a.country.localeCompare(b.country));
  const total=p.grand_total_billions,listed=sorted.reduce((sum,c)=>sum+c.holdings_billions,0);
  // Same maximum rounding tolerance as the exporter (one decimal in Table 5).
  if(!close(listed+p.all_other_billions,total,.05*(sorted.length+2)+1e-8))return null;
  const top=sorted.slice(0,5),remaining=sorted.slice(5).reduce((s,c)=>s+c.holdings_billions,0);
  const rows=[...top.map(c=>[c.country,c.holdings_billions]),...(sorted.length>5?[['Other listed jurisdictions',remaining]]:[]),['All Other (published)',p.all_other_billions]];
  const g=graph(),hub=g.node('Foreign Treasury holdings','net');
  for(const [label,value] of rows){
    const tone=label.startsWith('Other listed')||label.startsWith('All Other')?'muted':'stock';
    if(value>0)g.link(hub,g.node(label,tone),value,tone,label+' · month-end holdings');
  }
  return {id:'holdings',period:p.date,kind:'Month-end stock · not a flow',title:'Who holds U.S. Treasuries abroad?',
    subtitle:'Five largest reported jurisdictions, remaining listed jurisdictions and Treasury’s published All Other category.',
    summary:{label:'Reported foreign holdings',value:total},
    nodes:g.nodes,links:g.links,sources:[FLOW_SOURCES.holdings],
    rows:[...rows,['Published grand total',total]],
    note:'This is a balance-sheet composition diagram, not money moving over time. Custody or residence may differ from ultimate ownership. Foreign official holdings are already included, not additive. Bands use reported rounded positions; their sum can differ slightly from the published total.'};
}

export function flowAtlas(data,catalog,now=new Date()){
  const expires=Date.parse(catalog?.expires),generated=Date.parse(catalog?.generated);
  if(!data||catalog?.mode==='offline'||data.generated!==catalog?.generated||!finite(expires)||!finite(generated)||
    !finite(+now)||generated>+now+300000||expires<generated||expires<+now)return {tic:null,trade:null,holdings:null};
  return {tic:portfolioFlow(data,now),trade:tradeFlow(data,now),holdings:treasuryHoldings(data,now)};
}

// Plotly uses positive magnitudes; sign and meaning are encoded explicitly
// in link direction and descriptive tooltips. Escape before passing labels.
export function sankeyTrace(model,escape){
  return {type:'sankey',orientation:'h',arrangement:'snap',valueformat:',.3f',valuesuffix:' $B',
    node:{label:model.nodes.map(n=>escape(n.label)),color:model.nodes.map(n=>colors[n.tone]),
      pad:22,thickness:18,line:{color:'#ffffff',width:1},hoverinfo:'skip'},
    link:{source:model.links.map(l=>l.source),target:model.links.map(l=>l.target),
      value:model.links.map(l=>l.value),color:model.links.map(l=>linkColors[l.tone]),
      customdata:model.links.map(l=>escape(l.description)),
      hovertemplate:'%{customdata}<br>$%{value:,.3f} billion<extra></extra>'}};
}

// Treasury reports dollars. Only convert the reconciled integer cents for display.
const mtsSource='https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/';
const receiptIds=['1.1','1.2','1.3.1','1.3.2','1.3.3','1.4','1.5','1.6','1.7'];
const outlayIds=Array.from({length:19},(_,i)=>'2.'+(i+1));
const billion=cents=>cents/1e11;
function balancedStatement(p){
  const t=p?.totals;
  if(!t||![t.receipts,t.outlays,t.balance].every(Number.isSafeInteger)||
    t.receipts-t.outlays!==t.balance)return false;
  return [['receipts',receiptIds],['outlays',outlayIds]].every(([side,ids])=>{
    const entries=p[side];
    return Array.isArray(entries)&&entries.length===ids.length&&entries.every((e,i)=>
      e?.id===ids[i]&&typeof e.label==='string'&&e.label.trim()&&e.label.length<=160&&Number.isSafeInteger(e.cents))&&
      new Set(entries.map(e=>e.label)).size===ids.length&&
      Number.isSafeInteger(entries.reduce((n,e)=>n+Math.abs(e.cents),0))&&
      entries.reduce((n,e)=>n+e.cents,0)===t[side];
  });
}
export function budgetFlow(payload,catalog,period='month',now=new Date()){
  const b=payload?.treasury_budget,stamp=Date.parse(catalog?.generated),expires=Date.parse(catalog?.expires);
  if(!b||b.status!=='available'||b.schema!==1||b.source!==mtsSource||b.unit!=='USD cents'||
    !['month','fytd'].includes(period)||!['live','scheduled'].includes(catalog?.mode)||
    !finite(+now)||!finite(stamp)||!finite(expires)||expires<stamp||expires<+now||stamp>+now+300000||
    b.generated!==catalog.generated||payload.generated!==catalog.generated||!validDate(b.period_end)||
    !['latest','mts_table_3','mts_table_9'].every(key=>typeof b.sha256?.[key]==='string'&&/^[a-f0-9]{64}$/.test(b.sha256[key]))||
    !balancedStatement(b.periods?.month)||!balancedStatement(b.periods?.fytd))return null;
  const end=new Date(b.period_end);
  if(new Date(+end+dayMs).getUTCDate()!==1||+end+dayMs>stamp||Math.floor((+now-end)/dayMs)>55||
    b.fiscal_year!==end.getUTCFullYear()+(end.getUTCMonth()>=9?1:0))return null;
  const p=b.periods[period],t=p.totals,g=graph(),hub=g.node('Federal budget','net'),rows=[];
  const connect=(label,cents,into,tone)=>{
    if(!cents)return;
    const n=g.node(label,tone);
    g.link(into?n:hub,into?hub:n,billion(Math.abs(cents)),tone,label);
  };
  for(const side of ['receipts','outlays']){
    const incoming=side==='receipts',name=incoming?'Receipts':'Outlays';
    const positives=p[side].filter(e=>e.cents>0).sort((a,b)=>b.cents-a.cents);
    const negative=p[side].filter(e=>e.cents<0);
    const limit=incoming?4:6;
    for(const e of positives.slice(0,limit))connect(e.label,e.cents,incoming,incoming?'in':'stock');
    connect('Other positive '+side,positives.slice(limit).reduce((n,e)=>n+e.cents,0),incoming,'muted');
    connect(incoming?'Negative receipts':'Outlay offsets',negative.reduce((n,e)=>n+e.cents,0),!incoming,'out');
    for(const e of p[side])rows.push([name+' · '+e.label,billion(e.cents)]);
    rows.push(['Net '+side,billion(t[side])]);
  }
  const balance=t.balance<0?'Deficit':t.balance>0?'Surplus':'Balanced';
  connect(balance+' · accounting difference',t.balance,t.balance<0,'net');
  rows.push(['Balance (receipts minus outlays)',billion(t.balance)]);
  return {period:b.period_end,kind:period==='month'?'Monthly actuals':'Fiscal year '+b.fiscal_year+' to date',
    subtitle:'Net receipts and outlays by function, in billions of dollars.',
    nodes:g.nodes,links:g.links,rows,summary:{label:balance,value:billion(Math.abs(t.balance))},
    sources:[{url:mtsSource,label:'U.S. Treasury · Monthly Treasury Statement, tables 3 and 9'}],
    note:'Negative receipts and outlay offsets run in reverse. The balance reconciles the two sides. It does not trace borrowing or assign individual taxes to programs. The table lists every category with its original sign.'};
}
