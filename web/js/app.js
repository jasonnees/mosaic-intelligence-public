import {basketComposition,gdpBridge} from './macro-composition.js';
import {riskReturn,errorRows} from './comparison-charts.js';
import {bennerPanel, coveragePanel, bindCycles} from './cycles-view.js';
import {flowAtlas,sankeyTrace,budgetFlow} from './flow-atlas.js';
import {visitHistory,changesSince,historicalPosition} from './visit.js';
import {research} from './research.js';
import {labs} from './labs.js';
import {THESIS,DFA_SOURCE,cohortSummary,phaseComparison,predictiveComparison,period} from './boomer-cycle.js';
import {historicalReading,tradeHeading} from './reading-archive.js';
import {simulate, PRESETS, effectiveObservation, clip, toCSV, latestAvailableReading, effectiveEstimate} from './model.js';
import {publicationHeld,protectHeldCatalog,heldReason,heldPublisherEvidence} from './source-rights.js';
import {referenceRateRights,referenceRateIds,referenceRateRows,referenceRateTableRows} from './nyfed-reference-rights.js';
import {assessPublication} from './ecb-calendar.js';
import {currencyHeatmap,currencyHeatmapRows} from './currency-heatmap.js';
import {protectPortwatchSnapshot,PORTWATCH_DATASET,PORTWATCH_TERMS,PORTWATCH_REASON} from './portwatch-hold.js';
import {figures} from './market-figures.js';
import {householdBudget,mortgageReset, contextMetricStatus, publicationCoverageLabel, datedHouseholdCoverage} from './household.js';
import {sovereignMap,sovereignMapRows,SOVEREIGN_REGIONS,SOVEREIGN_BANDS} from './sovereign-map.js';
import {JST_SHA256, verifiedJstAudit} from './jst-audit.js';
import {ReleaseMismatch, ViewSuperseded, ReleaseRetryBudget, RELEASE_RETRY_DELAY_MS, assertViewCurrent, settleViewLoads, requireAddressedCatalog, verifySnapshot, fetchSnapshot} from './release-data.js';
import {readRoute, routeSearch, isPlainLinkClick} from './navigation.js';
import {inflationBreadth,breadthStatus} from './inflation-breadth.js';
import {MATURITIES, curveSummary} from './treasury-curve.js';
import {equityHistoryReference} from './equity-history.js';
import {treasuryHistory} from './treasury-history.js';
import {treasuryRegimes,longTreasurySpread} from './treasury-regimes.js';
import {COMPENSATION_IDS,inflationCompensationHistory} from './inflation-compensation-history.js';
import {twseStatus,twseProvenance,TWSE_METADATA,TWSE_LISTINGS} from './twse-valuation.js';
import {twseScatter,twseScatterRows} from './twse-scatter.js';
import {erpSummary,ERP_METADATA} from './implied-erp.js';
import {COUNTRIES as EQUITY_SIZE_COUNTRIES,equitySizeSummary,equitySizeSnapshotStatus} from './wdi-equity-size.js';
import {inventorySummary,inventorySnapshotStatus} from './commodity-inventory.js';
import {gasolineSeasonality} from './gasoline-seasonality.js';
import {realDollarSummary} from './real-dollar-index.js';
import {renderCompanyResearch,mountCompanyResearch,validateCompanyResearch,companyDataStatus,companyFlowCoverage,companyFlowCoverageText} from './company-research-view.js';

import {MARKET_PE_SOURCE,marketPeArchive} from './market-pe-archive.js';
import {ANNUAL_SOURCE,annualEarningsArchive} from './us-equity-earnings-archive.js';
import {HQM_TNC_SOURCE,hqmTncSpread} from './hqm-tnc-spread.js';
import {MARKET_HISTORY_SOURCE,marketHoldMarked,verifiedTeachingHistory} from './market-history-rights.js';

const $=s=>document.querySelector(s);
const fredNotice=$('.fred-notice');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,d=2)=>{if(v==null||!Number.isFinite(Number(v)))return '—';const n=Number(v),rounded=Number(n.toFixed(d));return (rounded===0?0:n).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:d});};
const pct=v=>v==null?'—':`${fmt(v*100,1)}%`;
const valueWithUnit=(v,unit,d=2)=>`${fmt(v,d)}${unit.startsWith('%')?'':' '}${unit}`;
const statusLabel=status=>({fresh:'Up to date',late:'Past update window',invalid:'Needs review',unavailable:'Unavailable',missing:'Missing data',unverified:'Not verified','rights-withheld':'Publication withheld'}[status]||status||'—');
const money=v=>`$${fmt(v,0)}`;
const date=v=>v?new Date(v).toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}):'Unavailable';
const month=v=>new Date(v).toLocaleDateString('en-US',{year:'numeric',month:'short',timeZone:'UTC'});
const quarter=v=>`${new Date(v).getUTCFullYear()} Q${Math.floor(new Date(v).getUTCMonth()/3)+1}`;
const palette=['#315e8e','#5995b0','#8164a3','#d79b45','#3a8c7b','#bd6379','#7797bc','#a58c63','#64856e','#495169'];
const cache=new Map();let catalog,task=0,plots=[],downloads=new Map(),rendering=false,rerender=false,refreshEpoch=0;
let activeView=null,refreshing=false,addressedSeen=false;
const retryBudget=new ReleaseRetryBudget();
const aliases={'Overview':'overview','CPI & components':'cpi','GDP & components':'gdp','Market history':'history','Portfolio Stress Lab':'portfolio','Portfolio implications':'portfolio','Data catalog':'catalog','Equity risk':'equity','Recession & growth risk':'growth','Inflation risk':'inflation','Interest-rate risk':'rates','Credit stress':'credit','Housing conditions':'housing'};
const names={overview:'Overview',equity:'Equity risk',valuation:'Corporate valuation',stocks:'Listed-stock valuation',companies:'Company research',growth:'Recession & growth',inflation:'Inflation risk',rates:'Interest rates',credit:'Credit stress',housing:'Housing conditions',household:'Household financial stress',sovereign:'Global sovereign debt',macro:'Global Macro Watch',flows:'Flow atlas',cpi:'CPI & components',gdp:'GDP & components',jst:'JST Macrohistory',cycles:'Cycles & waves (experimental)',boomer:'Boomer cycle (experimental)',history:'Market history',portfolio:'Portfolio Stress Lab',compare:'Allocation comparison',income:'Retirement Income Stress Lab',lookalikes:'Historical Lookalikes',regimes:'Economic Regime Explorer',fiscal:'Debt & diversification',catalog:'Data catalog',health:'Data health',method:'Sources & methodology'};
const initialRoute=readRoute(location.search,names,aliases);
const state={...initialRoute,spotlight:null,filter:'All',search:'',details:false,
  pre:false,months:12,macroRecent:true,cpiApproximate:true,cpiSeries:['Headline CPI','Core CPI','Shelter','Energy'],
  weights:{stocks:60,treasuries:30,cash:10},balance:100000,real:false,scenario:4,start:null,end:null,highlight:'Custom',log:true};
const resetInputs={stage:'first',firstCap:2,balance:250000,months:300,current:3.5,index:4,margin:2.5,periodicCap:2,lifetimeCap:5,initial:3.5,floor:0};
const mobileNavigation=window.matchMedia('(max-width: 800px)');
let navigationView=null,pendingFocus=initialRoute.series?'detail':null;
const overview=new Set(['SP500','VIXCLS','UNRATE','IC4WSA','A191RL1Q225SBEA','CPIAUCSL','GASREGW','DGS10','T10Y2Y','STLFSI4','NFCI','MORTGAGE30US','HOUST']);
function rethrowViewError(e){if(e instanceof ViewSuperseded||(e instanceof ReleaseMismatch&&e.retryable))throw e;}
async function load(name){
  const view=activeView;
  assertViewCurrent(view,task,refreshEpoch,catalog);
  const expected=view.catalog.generated;
  if(name.startsWith('series/')&&publicationHeld(name.slice(7)))return {series_id:name.slice(7),generated:expected,points:[]};
  if(name==='history'&&!marketHoldMarked(view.catalog)){cache.delete(name);throw Error('Historical source-rights release is unverified.');}
  if(cache.has(name)){
    try{const cached=verifySnapshot(name,cache.get(name),expected);if(name==='history'&&!verifiedTeachingHistory(cached))throw Error('Historical source-rights payload is unverified.');return cached;}
    catch(e){cache.delete(name);throw e;}
  }
  let v;
  try{v=await fetchSnapshot(name,view.catalog);}catch(e){assertViewCurrent(view,task,refreshEpoch,catalog);throw e;}
  assertViewCurrent(view,task,refreshEpoch,catalog);
  if(name==='history'&&!verifiedTeachingHistory(v)){cache.delete(name);throw Error('Historical source-rights payload is unverified.');}
  if(name==='macro-watch')v=protectPortwatchSnapshot(v);
  cache.set(name,v);return v;
}
function invalidateRelease(){
  refreshEpoch++;task++;catalog=null;cache.clear();plots=[];downloads=new Map();
}
function releaseFailure(e,previous=null){
  invalidateRelease();
  $('#snapshot-status').innerHTML='';
  const message=e instanceof ReleaseMismatch?e.message:previous?
    'Update verification failed. The last verified catalog was retrieved '+date(previous.generated)+'. The latest release is unverified. Previous readings are withheld until an update can be verified.':
    'The explorer could not load its data. Please try again.';
  $('#content').innerHTML=notice(message)+'<button id="retry">Try again</button>';
}
async function refreshSnapshot({automatic=false,cause=null}={}){
  // All catalog requests bypass the view cache. Only a verified catalog may
  // launch a new view; an addressed session cannot downgrade to legacy URLs.
  const previous=catalog;
  invalidateRelease();const epoch=refreshEpoch;
  refreshing=true;nav();
  if(!automatic)retryBudget.reset();
  if(cause?.reason==='catalog-pointer-mismatch')addressedSeen=true;
  $('#snapshot-status').innerHTML='';
  $('#content').innerHTML=automatic?notice(cause.message+' Checking the latest release once in a moment.'): '<div class="loading">Checking for an updated data snapshot…</div>';
  try{
    if(automatic)await new Promise(resolve=>setTimeout(resolve,RELEASE_RETRY_DELAY_MS));
    if(epoch!==refreshEpoch)return;
    const next=requireAddressedCatalog(await fetchSnapshot('catalog',null),addressedSeen);
    if(epoch!==refreshEpoch)return;
    addressedSeen=addressedSeen||Object.hasOwn(next,'release_id');
    catalog=protectHeldCatalog(next);cache.set('catalog',catalog);refreshing=false;render();
  }catch(e){
    if(epoch!==refreshEpoch)return;
    refreshing=false;
    if(retryBudget.claim(e)){void refreshSnapshot({automatic:true,cause:e});return;}
    // A failed update may leave the old catalog's specialized panels showing
    // current conditions. Withhold all content instead of restoring it.
    releaseFailure(e,previous);
  }
}
function metric(label,value,note=''){return `<div class="metric"><div class="metric-label">${esc(label)}</div><div class="metric-value">${esc(value)}</div><div class="metric-note">${esc(note)}</div></div>`;}
function latestSP500Level(data){return (data?.raw_points||[]).filter(p=>Number.isFinite(p.SP500)).at(-1)||null;}
function intro(kicker,title,copy,badge=''){return `<div class="hero"><div><div class="eyebrow">${esc(kicker)}</div><h1>${esc(title)}</h1><p class="intro">${esc(copy)}</p></div>${badge?`<span class="hero-badge">${esc(badge)}</span>`:''}</div>`;}
function answerPanel(text,asOf=''){
  const dateNote=asOf?(typeof asOf==='number'&&Number.isInteger(asOf)?'Period ends: '+asOf:'Latest relevant reading: '+date(asOf)):'';
  return '<section class="answer-panel" aria-label="What matters now"><p>'+esc(text)+'</p>'+(dateNote?'<span>'+esc(dateNote)+'</span>':'')+'</section>';
}
function notice(text,info=false){return `<div class="notice${info?' info':''}">${esc(text)}</div>`;}
function noticeList(text,items){return `<div class="notice">${text?'<div>'+esc(text)+'</div>':''}<ul class="freshness-warning-list">${items.map(item=>'<li>'+esc(item)+'</li>').join('')}</ul></div>`;}
function empty(text){return `<div class="empty">${esc(text)}</div>`;}
function referenceRateNotices(ids,chart=false){
  const rights=[...new Set(ids)].map(referenceRateRights).filter(Boolean);
  return rights.length?'<div class="reference-rate-notices" role="group" aria-label="Reference-rate source notices">'+rights.map(r=>'<p class="caption">'+esc(r.notice)+' <span>'+esc(r.source_lineage)+'</span> <a href="'+esc(r.terms_url)+'" target="_blank" rel="noopener noreferrer">Source terms</a> · <a href="'+esc(r.publisher_url)+'" target="_blank" rel="noopener noreferrer">Publisher definition</a>.</p>').join('')+(chart?'<p class="caption">Chart-only image download is disabled to keep the required notice with the presentation. Attributed CSV downloads remain available.</p>':'')+'</div>':'';
}
function download(label,rows,name,seriesId=null){const id=`d${downloads.size}`;downloads.set(id,{rows:referenceRateRows(rows,seriesId),name});return `<button data-download="${id}">${esc(label)}</button>`;}
function table(rows,{heat=false,markEstimates=false}={}){
  if(!rows.length)return empty('No observations in this selection.');
  const keys=[...new Set(rows.flatMap(Object.keys))].filter(k=>!markEstimates||k!=='Unofficial estimate');
  return `<div class="table-wrap"><table><thead><tr>${keys.map(k=>`<th scope="col">${esc(k)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${keys.map(k=>{const v=r[k],num=typeof v==='number';return `<td class="${num?'number':k==='Period'?'date':''} ${heat&&num?(v<0?'heat-neg':'heat-pos'):''}">${num?(/^(Year|Worst year|Recovery|Peak year|Trough year)$/i.test(k)?String(v):fmt(v)):esc(k==='Status'?statusLabel(v):typeof v==='string'?v.replace(/(\d)\s+%/g,'$1%'):v??'—')}${markEstimates&&estimateText(r,k)?'<span class="series-id">Unofficial estimate</span>':''}</td>`;}).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function historyAxis(){if(!state.years)return {autorange:true};const end=new Date(),start=new Date(end);start.setUTCFullYear(start.getUTCFullYear()-state.years);return {type:'date',autorange:false,range:[start.toISOString(),end.toISOString()]};}
function plot(traces,layout={},small=false,respectHistory=true,ariaLabel=null,referenceRateId=null,attributedExportOnly=false){if(respectHistory&&!['history','portfolio','compare','income','regimes','lookalikes','fiscal','method','health'].includes(state.view)&&(layout.xaxis?.autorange!==true||(state.view==='macro'&&layout.xaxis?.type==='date')))layout={...layout,xaxis:{...layout.xaxis,...historyAxis()}};const id=`chart-${plots.length}`;plots.push({id,traces,layout,referenceRateId,attributedExportOnly});return `<div id="${id}" class="chart${small?' small':''}" role="img" aria-label="${esc(ariaLabel||layout.title?.text||layout.title||'Interactive data chart')}"></div>`;}
async function mountPlot(p){const el=document.getElementById(p.id);if(!el||el.dataset.plotReady||el.closest('details:not([open])'))return;el.dataset.plotReady='true';await Plotly.newPlot(p.id,p.traces,{autosize:true,height:350,showlegend:false,paper_bgcolor:'#ffffff',plot_bgcolor:'#ffffff',font:{family:'-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',size:12,color:'#40596e'},hoverlabel:{bgcolor:'#172f4b',bordercolor:'#172f4b',font:{color:'#ffffff',size:12}},margin:{t:18,r:18,b:45,l:65},hovermode:'x unified',...p.layout,xaxis:{gridcolor:'#edf1f5',zerolinecolor:'#d6dfe8',automargin:true,...p.layout.xaxis},yaxis:{gridcolor:'#e9eff4',zerolinecolor:'#cbd9e5',automargin:true,...p.layout.yaxis}},{responsive:true,displaylogo:false,modeBarButtonsToRemove:['lasso2d','select2d',...(referenceRateRights(p.referenceRateId)||p.attributedExportOnly?['toImage']:[])],toImageButtonOptions:{format:'png',filename:'mosaic-income-chart',scale:2}});}
function line(points,key,label,color=palette[0],extra={}){return {x:points.map(p=>p.date??p.year),y:points.map(p=>p[key]),name:label,type:'scatter',mode:'lines',connectgaps:false,line:{color,width:2.5},...extra};}
function estimateText(row,key){return (row?.['Unofficial estimate']||'').split('; ').includes(key)?'Unofficial estimate · approximated October 2025 index':'';}
function cpiLine(points,key,color){return line(points,key,key,color,{mode:'lines+markers',marker:{color,size:points.map(r=>estimateText(r,key)?8:0),symbol:'diamond'},text:points.map(r=>estimateText(r,key)),hovertemplate:'%{x|%b %Y}<br>%{y:.2f}%<br>%{text}<extra>%{fullData.name}</extra>'});}
function keysHtml(labels,colors=palette){return `<div class="chart-key">${labels.map((v,i)=>`<span><i style="background:${colors[i%colors.length]}"></i>${esc(v)}</span>`).join('')}</div>`;}
function tabs(){return `<div class="pill-nav"><a href="?view=portfolio" class="${state.view==='portfolio'?'active':''}">Custom portfolio</a><a href="?view=compare" class="${state.view==='compare'?'active':''}">Compare allocations</a><a href="?view=income" class="${state.view==='income'?'active':''}">Retirement income</a></div>`;}
function expiry(data){return Date.now()>Date.parse(data.expires);}
function obs(item){return effectiveObservation(item,catalog);}
function estimate(i){return effectiveEstimate(i,catalog);}
function issue(i){if(publicationHeld(i.series_id))return false;const o=obs(i);return i.live_ok!==true || (o.status!=='fresh'&&!o.known_limitation);}
function movement(i){
  const o=obs(i);
  if(o.status!=='fresh')return 'Not evaluated';
  if(i.domain==='equity'&&i.transform==='yoy'){
    if(i.direction?.label==='Falling')return 'Growth slowed';
    if(i.direction?.label==='Rising')return 'Growth strengthened';
    return 'Growth steady';
  }
  return i.direction.label;
}
function observationRows(items){return items.map(i=>{const o=obs(i),e=estimate(i);return {Indicator:i.name,Series:i.series_id,Value:o.value,Units:i.unit,Observation:o.observed_at,Status:o.status,Watch:o.watch,Direction:movement(i),Source:i.provenance,Retrieved:i.retrieved,Deadline:publicationHeld(i.series_id)?null:i.timing.deadline,Notes:o.detail,'Unofficial estimate':e?.value,'Estimate adjustment':e?.adjustment,'Estimate method':e?.method,'Estimate source':e?.source};});}
function nav(){
  const link=(v,icon,cls='')=>'<a href="?view='+v+'" class="'+(state.view===v?'active ':'')+cls+'"'+(state.view===v?' aria-current="page"':'')+'>'+(icon?'<span class="nav-icon" aria-hidden="true">'+icon+'</span>':'')+esc(names[v])+'</a>';
  const openGroups=new Set([...$('#navigation').querySelectorAll('.nav-group[open]')].map(g=>g.dataset.group));
  const group=(title,views)=>'<details class="nav-group" data-group="'+esc(title)+'" '+(views.includes(state.view)||openGroups.has(title)?'open':'')+'><summary>'+esc(title)+'</summary>'+views.map(v=>link(v,'','nav-subitem')).join('')+'</details>';
  if(navigationView!==state.view){
    $('#navigation').innerHTML=link('overview','◫')+link('macro','◎')+link('flows','⇄')+link('sovereign','¤')+link('health','◉')+link('catalog','▤')+group('Risk areas',['equity','valuation','stocks','companies','growth','inflation','rates','credit','housing','household'])+group('Explore history',['cpi','gdp','jst','cycles','boomer','history','lookalikes','regimes','fiscal'])+group('Portfolio tools',['portfolio','compare','income'])+group('Reference',['method']);
    navigationView=state.view;
  }
  $('#breadcrumb').hidden=state.view==='overview';
  $('#breadcrumb').textContent='Mosaic Income / '+(names[state.view]||'Overview');
  $('#history-control').hidden=['stocks','companies','history','portfolio','compare','income','regimes','lookalikes','fiscal','method','health','jst','cycles','boomer','flows'].includes(state.view);
  $('#history').value=String(state.years);
  document.title=(names[state.view]||'Overview')+' · Mosaic Income';
}
function watchJump(){
  return '<button type="button" class="watch-jump" aria-controls="watchlist">Jump to watchlist</button>';
}
function indicatorAlerts(items,showAll=false){
  const holds=[],problems=[],watches=[],gaps=[];
  for(const i of items){
    const o=obs(i);
    if(publicationHeld(i.series_id))holds.push({i,o,detail:o.detail});
    else if(issue(i))problems.push({i,o,detail:o.detail||'This observation is unavailable or outside its expected update window.'});
    else if(o.status==='fresh'&&o.watch==='Watch')watches.push({i,o,detail:i.rule?.[2]||'The published watch condition is active.'});
    else if(o.known_limitation)gaps.push({i,o,detail:o.detail});
  }
  for(const group of [holds,problems,watches,gaps])group.sort((a,b)=>a.i.name.localeCompare(b.i.name));
  function list(rows,kind){
    if(!rows.length)return '';
    return '<ul>'+rows.map(({i,o,detail})=>
      '<li><strong>'+kind+' · '+esc(i.name)+'</strong> '+(kind==='Active watch'?esc(valueWithUnit(o.value,i.unit))+' ':'')+'<span class="series-id">'+esc(i.series_id)+' · '+esc(o.observed_at||'Observation unavailable')+'</span><p>'+esc(detail||'Review the source and comparison history.')+'</p><a href="?view='+encodeURIComponent(i.domain)+'&series='+encodeURIComponent(i.series_id)+'">Review '+esc(i.name)+'</a></li>'
    ).join('')+'</ul>';
  }
  // A publication hold is a durable coverage warning. Its detail must not
  // consume the preview slots for broken feeds or hide active watch links.
  const count=(n,label,plural=label+'s')=>n+' '+(n===1?label:plural);
  const rights=holds.length?'<details class="source-access"><summary>'+count(holds.length,'indicator')+' available at the source only</summary>'+
    '<p>We have not verified permission to republish these readings. They are excluded from charts and watch checks. Open a series on FRED for its latest reading.</p><ul>'+
    holds.map(({i})=>'<li><a href="https://fred.stlouisfed.org/series/'+encodeURIComponent(i.series_id)+'" target="_blank" rel="noopener noreferrer">'+esc(i.name)+' ↗</a> · <a href="?view='+encodeURIComponent(i.domain)+'&series='+encodeURIComponent(i.series_id)+'">Why '+esc(i.series_id)+' is excluded</a></li>').join('')+'</ul></details>':'';
  const counts=[
    problems.length&&count(problems.length,'data issue'),
    watches.length&&count(watches.length,'active watch','active watches'),
    gaps.length&&count(gaps.length,'known gap')
  ].filter(Boolean);
  function preview(rows,kind,label){
    const limit=12;
    if(showAll||rows.length<=limit)return list(rows,kind);
    const remaining=rows.slice(limit);
    return list(rows.slice(0,limit),kind)+'<details><summary>Show '+count(remaining.length,'more '+label)+'</summary>'+list(remaining,kind)+'</details>';
  }
  const coverage=[
    problems.length&&count(problems.length,'reading')+' needing an update',
    gaps.length&&count(gaps.length,'comparison gap'),
    holds.length&&count(holds.length,'indicator')+' available at the source only'
  ].filter(Boolean);
  const summary='<div class="data-alerts coverage-line'+(problems.length||gaps.length?' needs-update':'')+'">'+
    '<span>'+esc(coverage.join(' · '))+'</span>'+watchJump()+'</div>';
  const evaluated=items.some(i=>i.rule&&usable(i)&&['Watch','Not triggered'].includes(obs(i).watch));
  const watchRows=list(watches,'Active watch')||'<p>'+(evaluated?'No active watches among the readings evaluated.':'No watch conditions could be evaluated in this selection.')+'</p>';
  const details='<section id="watchlist" class="panel watchlist" aria-label="Data alerts"><h2 tabindex="-1">Watchlist and data notes</h2>'+
    (counts.length?'<p class="caption">'+counts.join(' · ')+'</p>':'')+watchRows+
    preview(problems,'Data needs attention','data issue')+preview(gaps,'Known source gap','known gap')+rights+
    (!showAll?'<a href="?view=health">Open Data health</a>':'')+'</section>';
  return {summary,details};
}

const highlights=[
  ['PCEPI','PCE inflation','Year over year','This measures how fast prices are changing for goods and services that households buy.'],
  ['UNRATE','Unemployment rate','Labor force','This measures the share of the labor force looking for work. Changes in participation can also move the rate.'],
  ['DGS10','10-year Treasury yield','Annual yield','This yield provides a reference point for longer-term borrowing costs and bond income.'],
  ['HOUST','Housing starts','Annual rate','This annualized pace includes new single-family homes and multifamily construction.']
];
const preferredReading={growth:'UNRATE',inflation:'PCEPI',rates:'DGS10',credit:'NFCI',housing:'HOUST'};
function usable(i){
  return i&&!publicationHeld(i.series_id)&&!issue(i)&&!obs(i).known_limitation&&obs(i).status==='fresh'&&Number.isFinite(obs(i).value);
}
function hasComparison(i){
  const d=i.direction;
  return usable(i)&&Number.isFinite(d?.change)&&d.current_date===obs(i).observed_at&&Date.parse(d.prior_date)<Date.parse(d.current_date);
}
function riskInsight(items){
  const available=items.filter(usable);
  const lead=available.find(i=>i.series_id===preferredReading[state.view])||available[0];
  if(!lead)return answerPanel(items.every(i=>publicationHeld(i.series_id))?
    'Daily index and volatility readings are available from the original sources. Current watch status is unknown.':
    'Current readings could not be verified. Historical observations are shown with their dates.');
  const o=obs(lead);
  const fact=lead.name+' was '+valueWithUnit(o.value,lead.unit)+'.';
  const change=hasComparison(lead)?' '+lead.direction.explanation.replace(/\.$/,'')+' ('+readingDate(lead,lead.direction.prior_date)+' to '+readingDate(lead,o.observed_at)+').':'';
  return answerPanel(fact+change,o.observed_at);
}
function highlightValue(i,value){
  if(!Number.isFinite(value))return '—';
  if(i.series_id==='HOUST')return fmt(value*1000,0);
  return fmt(value,i.series_id==='UNRATE'?1:2)+'%';
}
function readingDate(i,v){
  return v&&i.frequency==='monthly'?new Date(v).toLocaleDateString('en-US',{year:'numeric',month:'short',timeZone:'UTC'}):date(v);
}
const visits=visitHistory();
let showImpact=false;
async function visitBrief(){
  if(expiry(catalog)||catalog.mode==='offline'||!Number.isFinite(Date.parse(catalog.expires)))return '';
  const items=catalog.indicators.filter(i=>usable(i)&&!referenceRateRights(i.series_id));
  const current={generated:catalog.generated,visited:new Date().toISOString(),rows:items.map(i=>({
    id:i.series_id,date:obs(i).observed_at?.slice(0,10),value:obs(i).value,unit:i.unit,transform:i.transform,
    direction:hasComparison(i)?Math.sign(i.direction.change):0
  })).filter(r=>Number.isFinite(Date.parse(r.date)))};
  if(!current.rows.length)return '';
  const before=visits.read(current);
  const report=items.map(i=>({Indicator:i.name,Series:i.series_id,Observation:obs(i).observed_at,
    Reading:obs(i).value,Units:i.unit,Direction:hasComparison(i)?i.direction.explanation:'Unavailable',
    Source:i.source_url??i.source,Retrieved:catalog.generated}));
  let pinned;
  try{pinned=pins();}catch{pinned=new Set();}
  const changes=changesSince(before,current,pinned);
  const rows=(changes||[]).map(row=>{
    const i=items.find(i=>i.series_id===row.id);
    return {Indicator:i.name,Update:row.type,'Prior date':row.previousDate,'Prior value':row.then,
      Observation:row.date,Reading:row.value,Units:row.unit};
  });
  const lead=changes?.[0];
  const domain=items.find(i=>i.series_id===lead?.id)?.domain;
  const actions={
    inflation:['Explore inflation resilience','income'],housing:['Check household costs','household'],
    rates:['Test interest-rate shocks','portfolio'],credit:['Review credit stress','credit']
  };
  const [label,view]=actions[domain]||['Find similar periods','lookalikes'];
  const headline=changes===null?'Your next visit will compare verified readings saved in this browser.':
    changes.length?'Since '+date(before.visited)+', '+changes.length+(changes.length===1?' reading has':' readings have')+' a new observation or revision.':
    'No changes among comparable readings since '+date(before.visited)+'.';
  const list=(changes||[]).slice(0,3).map(r=>{
    const i=items.find(i=>i.series_id===r.id);
    const digits=r.then!==r.value&&fmt(r.then)===fmt(r.value)?4:2;
    return `<li><a href="?view=${esc(i.domain)}&series=${esc(r.id)}">${esc(i.name)}</a>
      <span>${esc(r.type)} · ${esc(date(r.date))}</span>
      <strong>${fmt(r.then,digits)} → ${esc(valueWithUnit(r.value,r.unit,digits))}</strong></li>`;
  }).join('');
  return `<section class="panel visit-brief"><h2>Since your last visit</h2><p>${esc(headline)}</p>
    ${list?`<ul>${list}</ul><p class="caption">Pinned indicators and reversals appear first. Only fresh, comparable observations are included.</p>`:''}
    ${rows.length>3?`<details><summary>See all ${rows.length} updates</summary>${table(rows)}</details>`:''}
    <div class="toolbar"><a href="?view=${view}">${label}</a>
      ${rows.length?download('Download update report',rows,'economic-updates.csv'):''}
      ${download('Download economic brief',report,'mosaic-economic-brief.csv')}
      <button type="button" data-plan-impact aria-expanded="${showImpact}">${showImpact?'Hide saved results':'Test saved plans'}</button></div>
    <div id="plan-impact">${showImpact?lab.impact(await load('portfolio')):''}</div></section>`;
}

async function overviewBrief(){
  const choices=highlights.map(([id,label,unit,context])=>({
    i:catalog.indicators.find(item=>item.series_id===id),label,unit,context
  })).filter(({i})=>i&&!publicationHeld(i.series_id));
  if(!choices.length)return notice('Key indicators are unavailable in this snapshot.');
  const selected=choices.find(({i})=>i.series_id===state.spotlight)||choices.find(({i})=>usable(i))||choices[0];
  const buttons=choices.map(choice=>{
    const {i,label,unit}=choice,o=obs(i);
    const note=usable(i)?unit:o.value==null?'Unavailable':'Historical only';
    return '<button type="button" data-spotlight="'+esc(i.series_id)+'" aria-pressed="'+(selected===choice)+'" aria-controls="insight">'+
      '<span>'+esc(label)+'</span><strong>'+esc(highlightValue(i,o.value))+'</strong><small>'+esc(note)+(o.observed_at?' · '+esc(readingDate(i,o.observed_at)):'')+'</small></button>';
  }).join('');
  const {i,label,unit,context}=selected,id=i.series_id,o=obs(i),d=i.direction;
  let heading=label,description=context;
  if(hasComparison(i)){
    heading=d.change===0?label+' held steady':d.explanation.replace(/\.$/,'');
    const magnitude=Math.abs(d.change);
    const delta=id==='HOUST'?fmt(magnitude*1000,0)+' units':
      (magnitude<0.005?'less than 0.01':fmt(magnitude,2))+(magnitude===1?' percentage point':' percentage points');
    description=(d.change===0?'Unchanged':(d.change>0?'Up ':'Down ')+delta)+' from '+readingDate(i,d.prior_date)+' to '+readingDate(i,d.current_date)+'. '+context;
  }else if(!usable(i)){
    heading=label+(o.value==null?' is unavailable':' · Historical reading');
    description=o.detail||'A current comparison is unavailable for this reading.';
  }
  let points=[];
  try{
    const data=await load('series/'+id);
    points=clip(data.points||[],state.years);
    const rank=usable(i)&&historicalPosition(points,id,o.observed_at?.slice(0,10),o.value);
    if(rank?.extreme)description+=' This reading was '+(rank.below>rank.above?'higher':'lower')+' than '+
      Math.max(rank.below,rank.above)+' of '+rank.n+' earlier observations in the chart.';
  }catch(e){rethrowViewError(e);}
  const housing=id==='HOUST',suffix=housing?'':'%';
  const chart=points.some(p=>Number.isFinite(p[id]))?plot([line(points,id,label,'#146b83',{
    hovertemplate:'%{x|%b %d, %Y}<br>%{y:,.2f}'+(housing?' thousand':suffix)+'<extra></extra>'
  })],{height:224,margin:{l:48,t:10,r:16,b:32},xaxis:{nticks:5,showgrid:false},
    yaxis:{nticks:5,ticksuffix:housing?'k':suffix,tickformat:housing?',.0f':'.1f'}},false,true,
    label+' · '+unit+' · '+heading+'. '+description):empty('No history is available for this period.');
  return '<section class="overview-brief" aria-label="Key economic indicators">'+
    '<div class="metrics overview-metrics" role="group" aria-label="Choose an indicator">'+buttons+'</div>'+
    '<div id="insight"><div class="insight-copy"><div class="eyebrow">What changed</div><h2>'+esc(heading)+'</h2><p>'+esc(description)+'</p>'+
    '<a href="?view='+i.domain+'&series='+id+'">Explore '+esc(label)+'</a></div>'+
    '<div class="insight-chart">'+chart+'</div></div></section>';
}
async function equityContextCard(){
  let context='';
  if(catalog.wdi_equity_size_schema===1&&equitySizeSnapshotStatus(catalog)==='within-window'){
    try{
      const summary=equitySizeSummary(await load('wdi-equity-size'));
      const us=summary.rows.find(row=>row.cid==='USA');
      if(Number.isFinite(us?.common))context='<p class="domain-driver">US listed market capitalization</p><strong class="domain-reading">'+fmt(us.common,1)+'% of GDP</strong><p class="domain-note">'+summary.expected+' · World Bank WDI / WFE · <a href="https://datacatalog.worldbank.org/public-licenses#cc-by">CC BY 4.0</a></p>';
    }catch(e){rethrowViewError(e);}
  }
  return '<article class="domain-card"><div class="domain-card-top"><h3><a href="?view=equity">'+esc(catalog.domains.equity[0])+'</a></h3><span class="badge">'+(context?'Annual context':'Source links')+'</span></div>'+
    (context||'<p class="domain-driver">Daily indexes and volatility</p><p><a href="?view=equity">View the original series</a></p>')+
    '<p class="caption">Daily watches are unavailable. Open the index and volatility data at the source.</p></article>';
}
async function overviewCards(){
  const preferred={...preferredReading,growth:'PAYEMS',inflation:'CPILFESL',rates:'T10Y2Y'};
  const cards=await settleViewLoads(Object.entries(catalog.domains).map(async ([id,d])=>{
    const inventory=catalog.indicators.filter(i=>i.domain===id);
    const pool=inventory.filter(i=>!publicationHeld(i.series_id));
    if(id==='equity'&&!pool.length)return equityContextCard();
    const preferredItem=pool.find(i=>i.series_id===preferred[id]);
    const driver=[preferredItem,...pool].find(usable)||pool.find(i=>i.series_id===preferredReading[id])||preferredItem||pool[0];
    if(!driver)return '';
    const o=obs(driver),heldCount=inventory.length-pool.length;
    const stateLabel=issue(driver)?'Needs an update':o.known_limitation?'Comparison unavailable':'Selected reading';
    const stateClass=usable(driver)?'':'stale';
    let points=[];
    try{
      const series=await load('series/'+driver.series_id);
      points=(series.points||[]).filter(p=>Number.isFinite(p[driver.series_id]));
      if(points.length){const cutoff=new Date(Date.parse(points.at(-1).date));cutoff.setUTCFullYear(cutoff.getUTCFullYear()-3);points=points.filter(p=>Date.parse(p.date)>=cutoff.getTime());}
    }catch(e){rethrowViewError(e);}
    let reading=o.value==null?'—':valueWithUnit(o.value,driver.unit,1);
    let note=readingDate(driver,o.observed_at);
    let level=null;
    if(driver.series_id==='SP500'){try{level=latestSP500Level(await load('series/SP500'));}catch(e){rethrowViewError(e);}reading=level?fmt(level.SP500,0)+' index points':'Index level unavailable';note=(o.value==null?'12-month change unavailable':fmt(o.value,1)+'% change over 12 months')+' · '+date(level?.date||o.observed_at);}
    const chartName=(driver.series_id==='SP500'?'S&P 500 growth over 12 months':driver.name)+' · recent history through '+note;
    const chart=points.length?plot([line(points,driver.series_id,driver.series_id==='SP500'?'12-month growth':driver.name,'#4f88a5')],{height:112,showlegend:false,margin:{t:2,r:4,b:3,l:4},hovermode:'x',xaxis:{autorange:true,showticklabels:false,showgrid:false,zeroline:false},yaxis:{showticklabels:false,showgrid:false,zeroline:false}},true,true,chartName,driver.series_id):'<p class="caption">History is unavailable.</p>';
    return '<article class="domain-card"><div class="domain-card-top"><h3><a href="?view='+id+'">'+esc(d[0])+'</a></h3><span class="badge '+stateClass+'">'+stateLabel+'</span></div><p class="domain-driver">'+esc(driver.name)+'</p><strong class="domain-reading">'+esc(reading)+'</strong><p class="domain-note">'+esc(note)+'</p>'+(heldCount?'<p class="caption">'+pool.length+' of '+inventory.length+' series tracked here · '+heldCount+' at source only</p>':'')+referenceRateNotices([driver.series_id],points.length>0)+chart+'</article>';
  }));
  return '<div class="domain-cards">'+cards.join('')+'</div>';
}
async function domainMetrics(items){
  let sp500Level=null;
  if(!publicationHeld('SP500')&&items.some(i=>i.series_id==='SP500')){try{sp500Level=latestSP500Level(await load('series/SP500'));}catch(e){rethrowViewError(e);}}
  const ranked=items.filter(i=>!publicationHeld(i.series_id)).sort((a,b)=>Number(usable(b))-Number(usable(a))).slice(0,4);
  if(!ranked.length)return '';
  return '<div class="metrics">'+ranked.map(i=>{const o=obs(i);
    if(i.series_id==='SP500')return metric('S&P 500 index level',sp500Level?fmt(sp500Level.SP500,0):'—',(sp500Level?'Index points':'Index level unavailable')+(o.value==null?' · 12-month change unavailable':' · '+fmt(o.value,1)+'% change over 12 months')+' · '+date(sp500Level?.date||o.observed_at));
    const note=(o.status==='fresh'?(i.direction?.explanation||'Latest available reading'):'Needs an update')+' · '+date(o.observed_at);
    return metric(i.name,o.value==null?'—':valueWithUnit(o.value,i.unit,1),note);
  }).join('')+'</div>';
}

async function equitySizePanel(healthOnly=false){
  const heading='<section class="panel wdi-equity-size"><h2>Listed equity market size relative to the economy</h2>';
  try{
    const data=await load('wdi-equity-size'), summary=equitySizeSummary(data);
    let html=heading;
    const snapshotStatus=equitySizeSnapshotStatus(catalog);
    if(snapshotStatus==='unverified')html+=notice('Snapshot expiry cannot be verified; observations are historical only.');
    else if(snapshotStatus==='expired')html+=notice('Snapshot expired; observations are historical only.');
    if(summary.unavailable)html+=notice('Official World Bank observations unavailable or unverified.');
    else {
      const missing=summary.rows.filter(r=>r.common===null);
      if(missing.length){
        const details=missing.map(r=>`${r.name}: last available year ${r.latestYear??'unavailable'}`+
          (r.missingFrom===null?'':`; ${r.missingFrom===r.missingThrough?r.missingFrom:r.missingFrom+'–'+r.missingThrough} missing in the WDI response`)+'.');
        if(summary.snapshotThrough<summary.expected)details.push(`This snapshot contains annual rows only through ${summary.snapshotThrough}; ${summary.expected} is not in this snapshot.`);
        html+=noticeList(`No ${summary.expected} observation for ${missing.map(r=>r.name).join(', ')}. Older readings are historical, not current-year substitutes.`,details);
      }
      html+='<p class="caption">WDI collection update: '+date(data.source_collection_updated)+' (not the observation date). Latest completed calendar year: '+summary.expected+'.</p>';
    }
    if(healthOnly)return html+'<p><a href="?view=equity">Open listed equity size context</a></p></section>';
    html+='<p>End-of-year market capitalization of listed domestic companies divided by annual GDP, as a percentage. This is economic-size context, not earnings yield, P/E, a fair value estimate, or a return forecast.</p>';
    if(!summary.unavailable){
      html+=table(summary.rows.map(r=>({Market:r.name,[`${summary.expected} (% of GDP)`]:r.common,'Last observed year':r.latestYear===null?null:String(r.latestYear),'Last observed (% of GDP)':r.latestValue})));
      const history=data.points.filter(p=>!state.years||p.year>=summary.expected-state.years+1);
      html+='<p class="caption">Chart follows the History selection; table remains the latest completed-year comparison. Comparable calendar years do not imply comparable business mixes or listing structures. Lines break at missing values.</p>'+keysHtml(Object.values(EQUITY_SIZE_COUNTRIES))+(history.length?plot(Object.entries(EQUITY_SIZE_COUNTRIES).map(([cid,name],i)=>line(history,cid,name,palette[i],history.length===1?{mode:'markers'}:{})),{xaxis:{title:{text:'Calendar year'},dtick:history.length<=10?1:undefined},yaxis:{title:{text:'% of GDP'}},height:320},false,false,'Annual listed equity market capitalization relative to GDP by market'):empty('No annual periods in this selected history.'));
    }
    return html+'<p class="caption">Source: <a href="https://databank.worldbank.org/metadataglossary/world-development-indicators/series/CM.MKT.LCAP.GD.ZS" target="_blank" rel="noopener noreferrer">World Bank World Development Indicators, CM.MKT.LCAP.GD.ZS</a>, originating with the World Federation of Exchanges. <a href="https://datacatalog.worldbank.org/public-licenses#cc-by" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>. Excludes investment funds and holding-only companies; may include foreign companies exclusively listed on a domestic exchange. WDI replaced the prior S&amp;P series with WFE data in December 2015; definitions and accounting practices can differ by market. WDI annual data may be revised.</p></section>';
  }catch(e){rethrowViewError(e);return heading+notice('Official WDI context unavailable, unverified, or belongs to another release.')+'</section>';}
}

async function gasolinePanel(){
  const heading='<section class="panel" aria-label="Regular gasoline seasonality"><h2>How does regular gasoline compare with this time of year?</h2>';
  const source='<p class="caption">U.S. Energy Information Administration (EIA) via <a href="https://fred.stlouisfed.org/series/GASREGW" target="_blank" rel="noopener noreferrer">FRED, GASREGW</a> · <a href="https://www.eia.gov/petroleum/gasdiesel/gas_proc-methods.php" target="_blank" rel="noopener noreferrer">Survey method</a> · <a href="https://www.eia.gov/about/copyrights_reuse.php" target="_blank" rel="noopener noreferrer">EIA reuse terms</a></p></section>';
  try{
    const data=await load('series/GASREGW'),r=gasolineSeasonality(catalog,data);
    if(r.status!=='current')return heading+notice('Gasoline comparison unavailable. '+r.reason)+source;
    const price=v=>'$'+fmt(v,3),gap=r.difference===0?'At the mean':fmt(Math.abs(r.difference)*100,2)+'¢ '+(r.difference>0?'above':'below');
    return heading+'<p>U.S. average pump price for regular gasoline on <strong>'+date(r.latest)+'</strong>, in dollars per gallon including taxes.</p>'+
      '<div class="metrics">'+metric('National price',price(r.price),'Latest Monday survey')+metric('Five-year seasonal mean',price(r.mean),'Five comparable Mondays')+
      metric('Gap from mean',gap,'Per gallon')+metric('Prior range',price(r.min)+'–'+price(r.max),'Lowest to highest')+'</div>'+
      '<p class="caption">Prices are in the dollars of each year. Local prices vary. This comparison does not adjust for inflation or predict future prices.</p>'+
      '<details><summary>See the five survey dates and method</summary>'+table(r.reference.map(row=>({Monday:date(row.date),'Price per gallon':price(row.value)})))+
      '<p>Mosaic averages the prices exactly 52, 104, 157, 209 and 261 weeks before the latest survey. The gap uses the unrounded mean. The comparison excludes surveys before the May 14, 2018 method change. All five dates are required, independent of the History selection. EIA publishes the prices. Mosaic calculates the comparison.</p></details>'+source;
  }catch(e){rethrowViewError(e);return heading+notice('Gasoline comparison unavailable. The weekly prices could not be verified.')+source;}
}

async function inventoryPanel(healthOnly=false){
  const heading='<section class="panel commodity-inventory"><h2>U.S. crude oil inventory seasonality</h2>';
  try{
    const data=await load('commodity-inventory'), summary=inventorySummary(data);
    let html=heading;
    const snapshotStatus=inventorySnapshotStatus(catalog);
    if(snapshotStatus==='unverified')html+=notice('Snapshot expiry cannot be verified; historical readings are not current.');
    else if(snapshotStatus==='expired')html+=notice('Published snapshot expired; historical readings are not current.');
    const warnings={unavailable:'Official EIA observations unavailable or unverified.',late:'Past update window. Historical readings are not current.',due:'A new release is due today; updated observations have not been verified.',partial:'Latest observation is missing; no prior value is substituted.'};
    if(summary.status!=='current')html+=notice(warnings[summary.status]);
    if(summary.latest?.value===null&&summary.status!=='partial')html+=notice('Latest observation is missing; no prior value is substituted.');
    if(summary.latest&&summary.missingReference)html+=notice('Five-year seasonal comparison unavailable: one or more exact reference weeks are missing.');
    if(summary.latest&&summary.historyIncomplete)html+=notice('Recent weekly history is incomplete. Missing observations are not filled.');
    if(summary.latest)html+='<p class="caption">Week ending '+date(summary.latest.date)+' · Publisher release '+date(data.published)+' · Next release scheduled '+date(data.next_release)+'</p>';
    if(healthOnly)return html+'<p><a href="?view=inflation">Open crude oil inventory context</a></p></section>';
    html+='<p>U.S. commercial crude stocks excluding the Strategic Petroleum Reserve and lease stocks. Weekly estimated inventories, not oil prices, fair value, or return forecasts.</p>';
    if(summary.latest){
      const mb=v=>v===null?'—':fmt(v/1000,2)+' million barrels';
      const reference=summary.reference;
      html+='<div class="metrics">'+metric('Reported stocks',mb(summary.latest.value),summary.status==='current'&&snapshotStatus==='within-window'?'Latest observed week':'Historical / not current')+metric('Five-year seasonal mean',mb(reference.mean),'Exact EIA reference weeks')+metric('Difference from seasonal mean',mb(reference.difference),'Reported stocks minus mean')+metric('Five-year seasonal range',reference.min===null?'—':fmt(reference.min/1000,2)+'–'+fmt(reference.max/1000,2)+' million barrels','Minimum to maximum')+'</div>';
      const recent=data.points.slice(-52).map(p=>({date:p.date,value:p.value===null?null:p.value/1000}));
      html+='<p class="caption">Most recent 52 reported weekly periods, including missing observations.</p>'+plot([line(recent,'value','Commercial crude inventories')],{xaxis:{type:'date',autorange:true},yaxis:{title:{text:'Million barrels'}},height:270},false,false,'Historical weekly U.S. commercial crude inventories (million barrels)');
      html+='<details><summary>Five exact reference weeks</summary>'+table(reference.reference.map(p=>({Week:date(p.date),'Million barrels':p.value===null?null:p.value/1000})))+'</details>';
    }
    return html+'<p class="caption">Source: <a href="https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&amp;s=WCESTUS1&amp;f=W" target="_blank" rel="noopener noreferrer">U.S. Energy Information Administration (EIA), WCESTUS1</a>. <a href="https://www.eia.gov/about/copyrights_reuse.php" target="_blank" rel="noopener noreferrer">EIA reuse terms</a>. Weekly estimates may be revised. Comparison uses EIA’s <a href="https://www.eia.gov/petroleum/supply/weekly/pdf/wpsr-methodology.pdf" target="_blank" rel="noopener noreferrer">seasonal offsets</a> of 52, 104, 157, 209 and 261 weeks. Only weeks from October 7, 2016 onward are compared because of the <a href="https://www.eia.gov/TODAYinEnergy/detail.php?id=28292" target="_blank" rel="noopener noreferrer">lease stocks definition change</a>.</p></section>';
  }catch(e){rethrowViewError(e);return heading+notice('Official EIA inventory context unavailable or belongs to another release.')+'</section>';}
}

async function treasuryCurvePanel(){
  const title='<section class="panel"><h2>Where are Treasury yields along the maturity curve?</h2>';
  try{
    const payload=await load('treasury-curve');
    if(payload.generated!==catalog.generated)throw Error('Release mismatch');
    let html=title+'<p class="caption">Official U.S. Treasury daily par yields, annualized percentages. Nominal and inflation-protected (TIPS) curves are separately dated. These are theoretical par yields, not bond returns, APYs or live quotes.</p>';
    const statuses=Object.fromEntries(['nominal','real'].map(kind=>[kind,curveSummary(payload,kind)]));
    for(const kind of ['nominal','real']){
      const label=kind==='nominal'?'Nominal Treasury':'TIPS real Treasury',summary=statuses[kind];
      if(summary.status!=='current')html+=notice(label+' curve: '+(summary.status==='partial'?'one or more latest maturities missing':summary.status==='late'?'past update window':'current observations unavailable')+'. Historical observations are not current.');
      if(summary.historyIncomplete)html+=notice(label+' prior calendar-year history is incomplete.');
    }
    for(const kind of ['nominal','real']){
      const label=kind==='nominal'?'Nominal Treasury par yields':'TIPS real par yields',summary=statuses[kind],{latest,previous}=summary;
      html+='<h3>'+esc(label)+'</h3>';
      if(!latest?.values.some(Number.isFinite)){html+=empty('No verified yield curve available for the latest date.');continue;}
      const tenor=MATURITIES[kind];
      const current=summary.status==='current';
      if(current){
        const get=m=>latest.values[tenor.findIndex(v=>v[0]===m)];
        html+='<div class="metrics">'+metric('10-year yield',fmt(get(120),2)+'%',date(latest.date))+(kind==='nominal'?metric('10-year minus 2-year',fmt((get(120)-get(24))*100,0)+' bps',date(latest.date)):'')+'</div>';
      }
      const selected=[{row:latest,name:(current?'Latest ':'Last reported (not current) ')+date(latest.date),color:palette[0]}];
      if(previous)selected.push({row:previous,name:'30-day comparison · '+date(previous.date),color:palette[2]});
      html+=keysHtml(selected.map(x=>x.name),selected.map(x=>x.color));
      html+=plot(selected.map(x=>({x:tenor.map(v=>v[0]),y:x.row.values,name:x.name,type:'scatter',mode:'lines+markers',connectgaps:false,line:{color:x.color,width:2.5},hovertemplate:'%{y:.2f}%<extra>%{fullData.name}</extra>'})),{xaxis:{type:'log',autorange:true,tickmode:'array',tickvals:tenor.filter(v=>[1,3,6,12,24,36,60,120,240,360].includes(v[0])).map(v=>v[0]),ticktext:tenor.filter(v=>[1,3,6,12,24,36,60,120,240,360].includes(v[0])).map(v=>v[1]),title:{text:'Maturity (log scale)'},tickangle:-30},yaxis:{title:{text:'Yield (%)'}}},false,false,label);
      html+='<details><summary>Published maturity values · '+esc(date(latest.date))+'</summary>'+table(tenor.map((v,i)=>({Maturity:v[1],'Last reported (%)':latest.values[i],'Comparison (%)':previous?.values[i]??null})))+'</details>';
      if(!previous)html+='<p class="caption">No observation within seven calendar days before the 30-day comparison date.</p>';
    }
    html+='<details><summary>Source, methodology and freshness</summary><p>Each curve uses the last dated row of Treasury’s published calendar-year CSV. Prior comparison is the observation at or before the 30-day target, no more than seven days earlier. Missing maturities stay empty, and historical data never replace failed current-year retrievals. Freshness budget: seven calendar days (operational allowance, not an official publication deadline).</p><p><a href="https://home.treasury.gov/policy-issues/treasury-borrowing/interest-rate-statistics/treasury-yield-curve-methodology" target="_blank" rel="noopener noreferrer">Treasury yield curve methodology</a> · <a href="https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView" target="_blank" rel="noopener noreferrer">Treasury observations and archives</a></p>'+table(payload.sources.map(s=>({Curve:s.kind,Year:s.year,Retrieved:s.retrieved,Status:s.error?'unavailable':'Retrieved',Reason:s.error,Source:s.source_url})))+'</details></section>';
    return html;
  }catch(e){rethrowViewError(e);return title+notice('The official Treasury curve context could not be verified. Existing rate indicators remain separate.')+'</section>';}
}
async function treasuryHistoryPanel(){
  const title='<section class="panel" aria-label="Historical Treasury yield context"><h2>How do 10-year Treasury yields compare with history?</h2>';
  const source='<p class="caption">Sources: Federal Reserve Board, via FRED — <a href="https://fred.stlouisfed.org/series/DGS10" target="_blank" rel="noopener noreferrer">10-year nominal yield (DGS10)</a> · <a href="https://fred.stlouisfed.org/series/DFII10" target="_blank" rel="noopener noreferrer">10-year inflation-protected real yield (DFII10)</a>.</p>';
  try{
    const payloads=await settleViewLoads(['DGS10','DFII10'].map(id=>load('series/'+id)));
    const result=treasuryHistory(catalog,payloads);
    if(result.status!=='current')return title+notice('Historical yield comparison withheld. '+result.reason)+source+'</section>';
    const {latestDate,benchmarkStart,benchmarkEnd,n,nominal,real,realRegime}=result;
    const rows=[['Nominal Treasury yield',nominal],['TIPS real yield',real]].map(([name,v])=>({
      Yield:name,'Latest yield':fmt(v.current,2)+'%','Historical median':fmt(v.median,2)+'%','Historical percentile':fmt(v.percentile,1)+'%'
    }));
    return title+'<p>Latest paired observation: <strong>'+esc(date(latestDate))+'</strong>. Benchmark: '+esc(date(benchmarkStart))+'–'+esc(date(benchmarkEnd))+' · '+n+' paired monthly observations.</p>'+
      table(rows)+'<p class="caption">A higher percentile means the yield is higher relative to its own historical observations. Yields are annualized percentages, not investment returns or forecasts.</p>'+
      '<h3>How often were 10-year real yields negative?</h3><p>The latest 10-year TIPS real yield is <strong>'+esc(realRegime.current)+'</strong>. In the same '+n+' matched historical months:</p>'+
      '<ul>'+[['Negative','negative'],['Zero','zero'],['Positive','positive']].map(([label,key])=>'<li>'+label+': '+realRegime.counts[key]+' ('+fmt(100*realRegime.counts[key]/n,1)+'%)</li>').join('')+'</ul>'+
      (realRegime.priorYear?'<p>Exactly one calendar year earlier: '+fmt(realRegime.priorYear.value,2)+'% on '+esc(date(realRegime.priorYear.date))+'. Change to latest observation: <strong>'+(realRegime.priorYear.changeBps>0?'+':'')+fmt(realRegime.priorYear.changeBps,0)+' bps</strong>.</p>':'<p class="caption">No matched observation on the exact same calendar date one year earlier; the annual change is withheld.</p>')+
      '<p class="caption">The counts are shares of sampled months, not continuous time in each regime or future probabilities. TIPS real yields are market yields, not realized inflation-adjusted investment returns; liquidity and term premiums matter.</p>'+
      '<details><summary>Comparison method</summary><p>From January 2003, each prior completed month contributes its last common reported daily observation within seven calendar days of month end. The latest observation month is excluded, regardless of the history dropdown. Percentiles are the share of historical yields below the latest reading plus half the share tied; the two yield distributions use the same dates. The real-yield regime counts classify those same real observations by sign. Annual change is the difference between current and exact same-calendar-date prior-year real yields, only if both nominal and real yields were reported on that date (100 bps = 1 percentage point). Missing months, stale readings or unmatched dates invalidate the comparison; no observations are carried forward.</p></details>'+source+'</section>';
  }catch(e){rethrowViewError(e);return title+notice('Historical yield comparison withheld. The series could not be verified.')+source+'</section>';}
}
async function treasuryRegimesPanel(){
  const title='<section class="panel" aria-label="Historical Treasury curve regimes"><h2>How often has the Treasury curve been inverted?</h2>';
  const source='<p class="caption">Source: Federal Reserve Board H.15, via FRED — <a href="https://fred.stlouisfed.org/series/DGS10" target="_blank" rel="noopener noreferrer">10-year (DGS10)</a> · <a href="https://fred.stlouisfed.org/series/DGS2" target="_blank" rel="noopener noreferrer">2-year (DGS2)</a> · <a href="https://fred.stlouisfed.org/series/DGS3MO" target="_blank" rel="noopener noreferrer">3-month (DGS3MO)</a>.</p>';
  try{
    const payloads=await settleViewLoads(['DGS10','DGS2','DGS3MO'].map(id=>load('series/'+id)));
    const r=treasuryRegimes(catalog,payloads);
    if(r.status!=='current')return title+notice('Historical curve comparison withheld. '+r.reason)+source+'</section>';
    const rows=[['10-year minus 2-year',r.two],['10-year minus 3-month',r.three]].map(([name,v])=>({
      Spread:name,'Latest slope':(v.current>0?'+':'')+fmt(v.current,0)+' bps','Inverted months':v.inverted+' ('+fmt(100*v.inverted/r.n,1)+'%)',
      'Flat months':String(v.flat),'Positive months':String(v.positive)}));
    return title+'<p>Latest matched observation: <strong>'+esc(date(r.latestDate))+'</strong>. Historical sample: '+esc(date(r.benchmarkStart))+'–'+esc(date(r.benchmarkEnd))+' · '+r.n+' matched monthly observations.</p>'+
      table(rows)+'<p class="caption">A negative slope is inverted; zero is flat. Counts describe selected historical observations, not time spent inverted, a recession probability, a forecast or an investment return.</p>'+
      '<details><summary>Curve history method</summary><p>Subtract the shorter-term nominal yield from the 10-year nominal yield, on the same date, in basis points (100 bps = 1 percentage point). From January 1982, select the last date of each month where all three yields were reported, within seven calendar days of month end. The latest observation month is excluded. Missing months, stale or unmatched latest readings invalidate the comparison; no observations are carried forward.</p></details>'+source+'</section>';
  }catch(e){rethrowViewError(e);return title+notice('Historical curve comparison withheld. The series could not be verified.')+source+'</section>';}
}
async function inflationCompensationPanel(){
  const title='<section class="panel" aria-label="Historical inflation compensation"><h2>How is the bond market pricing inflation relative to history?</h2>';
  const labels=['5-year average','10-year average','5-year average, starting in 5 years'];
  const source='<p class="caption">Source: FRED — '+COMPENSATION_IDS.map((id,i)=>'<a href="https://fred.stlouisfed.org/series/'+id+'" target="_blank" rel="noopener noreferrer">'+esc(labels[i]+' ('+id+')')+'</a>').join(' · ')+'.</p>';
  try{
    const payloads=await settleViewLoads(COMPENSATION_IDS.map(id=>load('series/'+id)));
    const result=inflationCompensationHistory(catalog,payloads);
    if(result.status!=='current')return title+notice('Inflation-compensation comparison withheld. '+result.reason)+source+'</section>';
    const {latestDate,benchmarkStart,benchmarkEnd,n,readings}=result;
    const comparison='<div class="table-wrap" tabindex="0" role="region" aria-label="Inflation compensation comparison"><table><thead><tr><th scope="col">Horizon</th><th scope="col">Latest (%)</th><th scope="col">Median (%)</th><th scope="col">Historical percentile</th></tr></thead><tbody>'+
      readings.map((r,i)=>'<tr><th scope="row">'+esc(labels[i])+'</th><td class="number">'+fmt(r.current,2)+'</td><td class="number">'+fmt(r.median,2)+'</td><td class="number">'+fmt(r.percentile,1)+'</td></tr>').join('')+'</tbody></table></div>';
    return title+'<p>Latest matched observation: <strong>'+esc(date(latestDate))+'</strong>. Benchmark: '+esc(date(benchmarkStart))+'–'+esc(date(benchmarkEnd))+' · '+n+' matched monthly observations.</p>'+
      '<p>These rates reflect market pricing of average annual inflation compensation over each horizon, including inflation risk and liquidity premiums. They are not realized CPI, pure inflation forecasts or investment returns.</p>'+comparison+
      '<p class="caption">A higher historical percentile means the compensation level is higher relative to its own past observations (0–100), not a probability or an inflation rate.</p>'+
      '<details><summary>Comparison method</summary><p>From January 2003, every month before the latest observation month contributes its last common reported daily reading within seven calendar days of month end. All three series share the same dates. The latest observation month is excluded, regardless of the history dropdown. Percentiles use the share of samples below the latest reading plus half the share tied. Missing months, stale or unmatched latest readings invalidate all comparisons; no observations are carried forward.</p></details>'+source+'</section>';
  }catch(e){rethrowViewError(e);return title+notice('Inflation-compensation comparison withheld. The series could not be verified.')+source+'</section>';}
}
function hqmTncSpreadPanel(){
  const title='<section class="panel" aria-label="Dated high-quality corporate spot spread"><h2>What premium do high-quality corporate bonds offer over Treasuries?</h2>';
  const source='<p class="caption">Source: U.S. Department of the Treasury, <a href="'+esc(HQM_TNC_SOURCE.hqm.url)+'" target="_blank" rel="noopener noreferrer">HQM month-end spot rates</a> · <a href="'+esc(HQM_TNC_SOURCE.tnc.url)+'" target="_blank" rel="noopener noreferrer">TNC month-end spot rates</a> · <a href="'+esc(HQM_TNC_SOURCE.method)+'" target="_blank" rel="noopener noreferrer">XRM methodology</a>. Source workbooks checked '+esc(date(HQM_TNC_SOURCE.checked))+'.</p>';
  const r=hqmTncSpread(),digest=d=>esc(d).match(/.{1,16}/g).join('<wbr>');
  if(!r)return title+notice('Dated comparison withheld: the frozen exhibit could not be verified.')+source+'</section>';
  const comparison='<div class="table-wrap" tabindex="0" role="region" aria-label="High-quality corporate spot spread comparison"><table><thead><tr><th scope="col">Maturity</th><th scope="col">Corporate spot (%)</th><th scope="col">Treasury spot (%)</th><th scope="col">Spread (bp)</th><th scope="col">Median (bp)</th><th scope="col">Historical percentile</th></tr></thead><tbody>'+
    r.readings.map(v=>'<tr><th scope="row">'+v.years+' years</th><td class="number">'+fmt(v.hqm,2)+'</td><td class="number">'+fmt(v.tnc,2)+'</td><td class="number">'+fmt(v.current,0)+'</td><td class="number">'+fmt(v.median,1)+'</td><td class="number">'+fmt(v.percentile,1)+'</td></tr>').join('')+'</tbody></table></div>';
  return title+notice('Frozen research exhibit, not an automatically refreshed feed or current market quote.')+
    '<p>Month-end observation: <strong>'+esc(month(r.latestMonth+'-01'))+'</strong>. Coverage: '+esc(month(r.firstMonth+'-01'))+'–'+esc(month(r.latestMonth+'-01'))+' · '+r.coverage+' matched months. Prior benchmark: '+r.n+' months through '+esc(month(r.priorEnd+'-01'))+'.</p>'+
    '<p>Modeled zero-coupon yields for U.S. high-quality corporate bonds (A, AA and AAA) versus nominal Treasury notes and bonds at identical maturities. The spread is not an option-adjusted spread (OAS), a high-yield or all-investment-grade index, a default probability or a projected return.</p>'+
    comparison+'<p class="caption">Scroll within the table to see all columns on smaller screens. 100 basis points (bp) = 1 percentage point. A higher percentile means a wider modeled spread relative to this short, fixed historical sample.</p>'+
    '<details><summary>Comparison method and limits</summary><p>Treasury XRM estimates spot yields using a common semiannual compounding convention. At each month end, subtract the TNC rate from the HQM rate for the same maturity, in whole basis points. The two curves are Treasury estimates, not directly traded zero-coupon bonds or par yields. HQM changed its model and eligible bond set in February 2024; the comparison begins in March 2024 and does not extrapolate beyond 30 years. Exclude the latest month from the benchmark; percentiles use the share of prior spreads lower than the latest plus half the tied share. All 33 months are paired, with no imputation or skipped months. The fixed vintage and benchmark do not change with the history dropdown. Historical observations may be revised by the source.</p><p class="caption">Workbook SHA-256: HQM '+digest(HQM_TNC_SOURCE.hqm.sha256)+' · TNC '+digest(HQM_TNC_SOURCE.tnc.sha256)+'.</p></details>'+source+'</section>';
}
const DGS30_COVERAGE_WARNING='30-year Treasury history has unresolved source coverage: FRED documents a cessation from February 18, 2002 through February 8, 2006, but its data file includes observations in that interval. Their interpretation is unresolved. Published values are retained in indicator history and excluded from the post-resumption comparison.';
async function longTreasurySpreadPanel(){
  const title='<section class="panel" aria-label="Long-term Treasury yield comparison"><h2>How do 30-year and 5-year Treasury yields compare?</h2>'+notice(DGS30_COVERAGE_WARNING);
  const source='<p class="caption">Source: Federal Reserve Board H.15, via FRED — <a href="https://fred.stlouisfed.org/series/DGS5" target="_blank" rel="noopener noreferrer">5-year (DGS5)</a> · <a href="https://fred.stlouisfed.org/series/DGS30" target="_blank" rel="noopener noreferrer">30-year (DGS30)</a>.</p>';
  const bps=v=>(v>0?'+':'')+fmt(v,Number.isInteger(v)?0:1)+' bps';
  try{
    const payloads=await settleViewLoads(['DGS5','DGS30'].map(id=>load('series/'+id)));
    const r=longTreasurySpread(catalog,payloads);
    if(r.status!=='current')return title+notice('Long-term yield comparison withheld. '+r.reason)+source+'</section>';
    return title+'<p>Latest matched observation: <strong>'+esc(date(r.latestDate))+'</strong> · 5-year '+fmt(r.five,2)+'% · 30-year '+fmt(r.thirty,2)+'%.</p>'+
      '<div class="metrics">'+metric('30-year minus 5-year',bps(r.slope),'Latest yield gap')+
      metric('Historical median',bps(r.median),'Prior monthly observations')+
      metric('Historical percentile',fmt(r.percentile,1)+'%','Higher = wider yield gap')+'</div>'+
      '<p class="caption">'+r.n+' matched monthly observations, '+esc(date(r.benchmarkStart))+'–'+esc(date(r.benchmarkEnd))+'. A wider gap is more nominal yield at the longer maturity, not compensation guaranteed to cover additional interest-rate sensitivity. The gap is not an estimated term premium, investment return, bond price or forecast.</p>'+
      '<details><summary>Long-term yield comparison method</summary><p>Subtract the 5-year nominal constant-maturity yield from the 30-year yield on the same date (100 basis points = 1 percentage point). Use the last shared reported observation within seven calendar days of each prior month end, starting March 2006, the first full month after the 30-year series resumed on February 9, 2006. FRED publishes data within its documented February 18, 2002–February 8, 2006 cessation interval. The interpretation of those observations is unresolved; the publisher’s values are retained in the indicator history, and none enter this post-resumption benchmark. The latest observation month is excluded. Percentile is the share of historical gaps below the latest, plus half the share tied. Missing months, stale or unmatched readings invalidate the comparison; no values are carried forward.</p></details>'+source+'</section>';
  }catch(e){rethrowViewError(e);return title+notice('Long-term yield comparison withheld. The series could not be verified.')+source+'</section>';}
}
async function riskView(){
  const domain=catalog.domains[state.view],isCatalog=state.view==='catalog';
  const all=isCatalog?catalog.indicators:domain?catalog.indicators.filter(i=>i.domain===state.view):catalog.indicators.filter(i=>overview.has(i.series_id));
  const hasReadings=all.some(i=>!publicationHeld(i.series_id));
  const hasSources=all.some(i=>publicationHeld(i.series_id));
  let items=all.filter(i=>`${i.name} ${i.series_id}`.toLowerCase().includes(state.search.toLowerCase()));
  // Search, explicit links and the catalog always retain the full inventory.
  const includeSources=isCatalog||!hasReadings||!!state.search.trim()||publicationHeld(state.series);
  items=items.filter(i=>state.filter==='All'&&(includeSources||!publicationHeld(i.series_id))||state.filter==='Source links'&&publicationHeld(i.series_id)||state.filter==='Fresh'&&obs(i).status==='fresh'||state.filter==='Needs attention'&&issue(i)||state.filter==='Known gaps'&&obs(i).known_limitation||state.filter==='Watch'&&obs(i).watch==='Watch');
  // A deep-linked series can be absent from this view (e.g. an obsolete ID).
  // Do not silently land the person on a different indicator.
  const linkedSeries=new URLSearchParams(location.search).get('series');
  const unresolvedLink=linkedSeries&&!all.some(i=>i.series_id===linkedSeries);
  if(unresolvedLink)state.series=null;
  else if(!items.some(i=>i.series_id===state.series)){
    state.series=items.find(i=>!publicationHeld(i.series_id))?.series_id||null;
    // Filtering an explicitly selected indicator can select another row or
    // leave none. A copied URL must describe the displayed detail, not the old one.
    if(linkedSeries)history.replaceState({},'',routeSearch(state));
  }
  const selected=items.find(i=>i.series_id===state.series);
  const isOverview=!domain&&!isCatalog;
  let html=isOverview?'<h1 class="overview-title">Market overview</h1>':
    isCatalog?intro('THE DATA BEHIND THE PICTURE','Every indicator, with its source.','Find the measures, definitions, and source links behind Mosaic Income.','77 public-data indicators'):
    intro('CURRENT CONDITIONS','What is changing in '+domain[0].toLowerCase()+'?',domain[1]);
  if(unresolvedLink)html+=notice('The linked indicator is not available in this view. Select another indicator below.');
  const alerts=indicatorAlerts(isOverview?catalog.indicators:all);
  html+=alerts.summary;
  if(isOverview)html+=await overviewBrief()+await visitBrief()+'<h2>Across the economy</h2>'+await overviewCards()+flowAtlasCallout();
  if(domain)html+=riskInsight(all)+referenceRateNotices(all.map(i=>i.series_id))+await domainMetrics(all);
  if(domain)html+=notice(domain[2],true);
  if(state.view==='housing')html+='<p><a href="?view=household">Explore outstanding adjustable-rate mortgages, new originations and payment resets</a></p>';
  if(state.view==='rates'&&catalog.treasury_curve_schema===1)html+=await treasuryCurvePanel();
  if(state.view==='inflation')html+=await inflationCompensationPanel();
  if(state.view==='credit')html+=hqmTncSpreadPanel();
  if(state.view==='inflation')html+=await gasolinePanel();
  if(state.view==='inflation'&&catalog.commodity_inventory_schema===1)html+=await inventoryPanel();
  if(state.view==='equity'&&catalog.wdi_equity_size_schema===1)html+=await equitySizePanel();
  if(state.view==='rates')html+=await treasuryHistoryPanel()+await treasuryRegimesPanel();
  if(state.view==='rates')html+=await longTreasurySpreadPanel();
  if(state.view==='equity')html+='<p><a href="?view=valuation">Explore corporate valuation and leverage</a> · <a href="?view=stocks">Explore selected Taiwan-listed stock valuations</a> · <a href="?view=companies">Research individual companies and free cash flow</a></p>';
  if(isCatalog)html+=referenceRateNotices(all.map(i=>i.series_id));
  html+=`<section class="panel"><div class="panel-heading"><div><h2>${isCatalog?'Indicator catalog':domain?'Domain indicators':'At a glance'}</h2><p class="caption">Select an indicator to explore its history and interpretation.</p></div>${download('Export readings',observationRows(all),'mosaic-observations.csv')}</div><div class="toolbar"><input type="search" id="search" placeholder="Search indicators or series IDs" aria-label="Search indicators" value="${esc(state.search)}"><label><input type="checkbox" id="details" ${state.details?'checked':''}> Detailed columns</label></div><div class="toolbar filters">${['All','Fresh','Needs attention','Known gaps','Watch',...(hasSources?['Source links']:[])].map(v=>`<button data-filter="${v}" class="${state.filter===v?'active':''}" aria-pressed="${state.filter===v}">${v==='Fresh'?'Up to date':v==='All'&&!includeSources&&hasSources?'Tracked':v}</button>`).join('')}</div>`;
  let sp500Level=null;
  if(!publicationHeld('SP500')&&items.some(i=>i.series_id==='SP500')){try{sp500Level=latestSP500Level(await load('series/SP500'));}catch(e){rethrowViewError(e);}}
  if(!items.length)html+=empty('No indicators match this filter. Try another filter or search.');
  else html+=`<div class="table-wrap"><table><thead><tr><th scope="col">Indicator</th><th scope="col">Latest reading</th><th scope="col">Data status</th><th scope="col">Watch condition</th><th scope="col">Direction</th>${state.details?'<th scope="col">Observation</th><th scope="col">Source</th><th scope="col">Frequency</th><th scope="col">Interpretation / limitation</th>':''}</tr></thead><tbody>${items.map(i=>{const o=obs(i),e=estimate(i);
    if(publicationHeld(i.series_id))return `<tr data-series="${esc(i.series_id)}" class="${i.series_id===state.series?'selected':''}"><td><button data-series="${esc(i.series_id)}" class="table-link">${esc(i.name)}</button><span class="series-id">${esc(i.series_id)}</span></td><td class="number">—<span class="series-id">${esc(i.unit)}</span></td><td colspan="${state.details?7:3}"><a href="https://fred.stlouisfed.org/series/${encodeURIComponent(i.series_id)}" target="_blank" rel="noopener noreferrer">Open on FRED ↗</a><span class="series-id">Source only · Watch unavailable · Not evaluated</span></td></tr>`;
    const displayedValue=i.series_id==='SP500'?(sp500Level?fmt(sp500Level.SP500,0):'—'):fmt(o.value??e?.value);
    const displayedUnit=i.series_id==='SP500'?('index points'+(o.value==null?'':' · '+fmt(o.value,1)+'% change over 12 months')):i.unit+(e?' · Unofficial estimate':'');
    return `<tr data-series="${esc(i.series_id)}" class="${i.series_id===state.series?'selected':''}"><td><button data-series="${esc(i.series_id)}" class="table-link">${esc(i.name)}</button><span class="series-id">${esc(i.series_id)}</span></td><td class="number">${displayedValue}<span class="series-id">${esc(displayedUnit)}</span></td><td><span class="badge ${esc(o.status)}">${esc(statusLabel(o.status))}</span></td><td><span class="badge ${o.watch==='Watch'?'watch':''}">${esc(o.watch)}</span></td><td>${esc(movement(i))}</td>${state.details?`<td>${esc(o.observed_at)}</td><td><a href="${esc(i.source_url)}" target="_blank" rel="noopener noreferrer">${esc(i.provenance)}</a></td><td>${esc(i.frequency)}</td><td>${esc(o.status==='fresh'?i.direction.explanation:o.detail)} ${esc(i.guide.caution)}</td>`:''}</tr>`;}).join('')}</tbody></table></div>`;
  html+=`<p class="caption" style="margin:14px 0 0">Values describe economic conditions. An untriggered watch is not an all-clear. Observation dates are reference periods, not publication dates.</p></section>`;
  if(selected)html+=await indicatorDetail(selected);
  if(isCatalog)html+=`<section class="panel source-notes"><h2>Definitions you can inspect</h2><p>Official series come from public agencies or Federal Reserve banks. Third-party series have their own licensing and history limits. Free access does not imply unrestricted redistribution.</p>${download('Export complete definitions',catalog.indicators.map(i=>({Series:i.series_id,Indicator:i.name,Domain:catalog.domains[i.domain][0],Frequency:i.frequency,Unit:i.unit,'Raw unit':i.raw_unit,Transformation:i.transform,Source:i.source_url,Class:i.reliability,Rising:i.guide.rising,Falling:i.guide.falling,Caution:i.guide.caution,Rule:i.rule})),'mosaic-catalog.csv')}</section>`;
  if(isOverview)html+='<section class="panel"><h2>Explore the history behind these readings</h2><div class="toolbar"><a href="?view=lookalikes">Find similar quarters</a><a href="?view=regimes">Compare economic regimes</a><a href="?view=fiscal">Study debt and diversification</a><a href="?view=income">Test retirement income</a></div></section>';
  return html+((isOverview||isCatalog)?personalWatchlist():'')+alerts.details;
}
const pinKey='mosaic.watchlist.v1';
function pins(){
  const ids=JSON.parse(localStorage.getItem(pinKey)??'[]');
  if(!Array.isArray(ids))throw Error('Invalid saved indicators');
  return new Set(catalog.indicators.map(i=>i.series_id).filter(s=>!publicationHeld(s)&&ids.includes(s)));
}
function pinButton(id){
  try{
    const saved=pins().has(id);
    return `<button data-pin="${esc(id)}" aria-pressed="${saved}">${saved?'Remove from my watchlist':'Add to my watchlist'}</button>`;
  }catch{return '<span class="caption">Browser storage unavailable</span>';}
}
function personalWatchlist(){
  let ids;
  try{ids=pins();}catch{return notice('Your saved indicators could not be read in this browser.');}
  const rows=catalog.indicators.filter(i=>ids.has(i.series_id)).sort((a,b)=>Number(issue(b))-Number(issue(a)));
  if(!rows.length)return '';
  return `<section class="panel" id="personal"><h2>My watchlist</h2>
    <p class="caption">Saved on this browser. Select a measure to review its history.</p>
    ${referenceRateNotices([...ids])}
    ${rows.map(i=>{
      const o=obs(i),available=o.status==='fresh'&&i.live_ok===true;
      return `<div class="plan-row"><strong><a href="?view=catalog&series=${encodeURIComponent(i.series_id)}">${esc(i.name)}</a></strong>
        <span>${esc(o.observed_at||'No date')} · ${esc(available?valueWithUnit(o.value,i.unit)+' · '+o.watch:statusLabel(o.status==='fresh'?'unverified':o.status)+' · watch unavailable')}</span>
        <button data-pin="${esc(i.series_id)}" aria-label="Remove ${esc(i.name)}">Remove</button></div>`;
    }).join('')}</section>`;
}
async function indicatorDetail(i){
  if(publicationHeld(i.series_id)){
    const evidence=heldPublisherEvidence(i.series_id);
    const publisherLink=evidence&&(i.series_id==='VIXCLS'?` · <a href="${esc(evidence)}" target="_blank" rel="noopener noreferrer">Cboe content and licensing policy</a>`:['MORTGAGE15US','MORTGAGE30US'].includes(i.series_id)?` · <a href="${esc(evidence)}" target="_blank" rel="noopener noreferrer">Freddie Mac content use and syndication terms</a>`:` · <a href="${esc(evidence)}" target="_blank" rel="noopener noreferrer">EIA upstream source documentation</a> · <a href="https://www.eia.gov/about/copyrights_reuse.php" target="_blank" rel="noopener noreferrer">EIA reuse policy</a>`);
    return `<section class="panel" id="indicator-detail"><div class="eyebrow">INDICATOR DETAIL</div><h2 tabindex="-1">${esc(i.name)}</h2>${notice(heldReason(i.series_id))}<p class="caption">No new publisher retrieval is attempted while this hold is active. Earlier observations are not shown. Coverage remains unavailable until redistribution permission is verified. Other separately sourced indicators do not substitute for this observation.</p><a href="https://fred.stlouisfed.org/series/${esc(i.series_id)}" target="_blank" rel="noopener noreferrer">View source and redistribution terms</a>${publisherLink||''}</section>`;
  }
  const data=await load(`series/${i.series_id}`),points=clip(data.points,state.years),o=obs(i),e=estimate(i),fresh=o.status==='fresh',isSP500=i.series_id==='SP500',sp500Level=isSP500?latestSP500Level(data):null;
  const threshold=i.rule?[{type:'line',xref:'paper',x0:0,x1:1,y0:i.rule[1],y1:i.rule[1],line:{color:'#c38b37',dash:'dot',width:1.5}}]:[];
  const chartFinding=isSP500?'S&P 500 growth over 12 months'+(fresh&&i.direction.label==='Falling'?' slowed':fresh&&i.direction.label==='Rising'?' strengthened':''):o.status!=='fresh'?i.name+' history · '+o.status:o.watch==='Watch'?i.name+' · watch active':i.rule&&o.watch==='Not triggered'?i.name+' · watch inactive':i.name+' · latest reading '+valueWithUnit(o.value??e?.value,i.unit);
  return `<section class="panel" id="indicator-detail"><div class="panel-heading"><div><div class="eyebrow">INDICATOR DETAIL</div><h2 tabindex="-1">${esc(i.name)}</h2><p class="caption">${esc(i.series_id)} · ${esc(i.frequency)} · ${esc(i.provenance)}</p></div>${pinButton(i.series_id)}${download('Download history',points,`${i.series_id}-history.csv`,i.series_id)}</div>${i.series_id==='DGS30'?notice(DGS30_COVERAGE_WARNING):''}${e?notice('An unofficial estimate is available using the BLS-described geometric mean for the missing October 2025 index. Watch and direction remain unavailable.',true):''}${!fresh?notice(o.detail):o.watch==='Watch'?notice(o.detail):''}${referenceRateNotices([i.series_id],points.some(p=>p[i.series_id]!=null))}<div class="grid-two"><div>${points.some(p=>p[i.series_id]!=null)?plot([line(points,i.series_id,isSP500?'12-month growth':i.name)],{title:{text:chartFinding},yaxis:{title:{text:i.unit}},shapes:threshold},false,true,null,i.series_id):empty('No usable observations in this history window. Missing data is never replaced with a signal.')}<p class="caption">${points.length?`Displayed coverage: ${date(points[0].date)} – ${date(points.at(-1).date)}. `:''}${i.rule?`Dotted line: watch reference at ${esc(i.rule[1])} ${esc(i.unit)}.`:'No fixed warning threshold is assigned.'}</p></div><div><div class="reading">${isSP500?(sp500Level?fmt(sp500Level.SP500,0):'—'):fmt(o.value??e?.value)}</div>${e?'<p class="caption">Unofficial estimate · seasonally adjusted · BLS-described method</p>':''}<div class="reading-unit">${esc(isSP500?'index points':i.unit)} · ${date(isSP500?(sp500Level?.date||o.observed_at):o.observed_at)}</div>${isSP500&&o.value!=null?`<p class="caption">12-month growth: ${fmt(o.value,1)}%.</p>`:''}<span class="badge ${esc(o.status)}">${esc(statusLabel(o.status))}</span><div class="guidance"><strong>${esc(movement(i))}</strong><p>${esc(fresh?i.direction.explanation:'Direction is withheld while current data quality is unverified.')}</p>${fresh&&i.direction.change!=null?`<span class="caption">${fmt(i.direction.change)} ${esc(i.unit.includes('%')?'percentage points':i.unit)} · ${esc(i.direction.prior_date)} to ${esc(i.direction.current_date)}</span>`:''}</div><dl class="detail-meta"><div><dt>Observation age</dt><dd>${o.age_days==null?'Unknown':`${o.age_days} days`}</dd></div><div><dt>Source class</dt><dd>${esc(i.reliability)}</dd></div><div><dt>Retrieved</dt><dd>${date(i.retrieved)}</dd></div><div><dt>Publication / age budget</dt><dd>${i.timing.deadline?esc(i.timing.deadline):`${i.max_age_days} days`}</dd></div></dl><a href="${esc(i.source_url)}" target="_blank" rel="noopener noreferrer">View source & definition</a>${e?`<p class="caption">Estimated October 2025 index: √(${fmt(e.base.previous_value,3)} × ${fmt(e.base.next_value,3)}) = ${fmt(e.base.value,3)}. This history chart and its download retain observed data only. <a href="${esc(e.source)}" target="_blank" rel="noopener noreferrer">BLS approximation method</a></p>`:''}</div></div><details><summary>Rules, sources and interpretation</summary><div class="grid-equal source-notes"><div><strong>If rising</strong><p>${esc(i.guide.rising)}.</p><strong>If falling</strong><p>${esc(i.guide.falling)}.</p></div><div><strong>Use with care</strong><p>${esc(i.guide.caution)}</p>${i.rule?`<p>Watch condition: unrounded value ${i.rule[0]==='gt'?'greater than':'less than'} ${esc(i.rule[1])} ${esc(i.unit)}.</p><a href="${esc(i.rule_source[1])}" target="_blank" rel="noopener noreferrer">${esc(i.rule_source[0])}</a><p>${esc(i.rule_source[2])}</p>`:''}</div></div>${i.error?notice(i.error):''}${i.warnings.map(v=>notice(v)).join('')}</details></section>`;
}

function cpiCoverageNotice(data){
  const rows=(data.indexes||[]).filter(row=>row?.date&&Number.isFinite(Date.parse(row.date))).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  if(!rows.length)return '';
  const windowRows=clip(rows,state.years);
  const range=state.years?state.years+'-year window':'available history';
  const series={...(data.groups||{}),...(data.detail||{})};
  const gaps=Object.entries(series).flatMap(([id,label])=>{
    const observed=windowRows.filter(row=>Number.isFinite(row[id]));
    if(!observed.length)return [{label,empty:true}];
    const first=new Date(observed[0].date),last=new Date(observed.at(-1).date);
    const present=new Set(observed.map(row=>new Date(row.date).toISOString().slice(0,7)));
    const missingMonths=[];
    for(let cursor=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),1)),end=new Date(Date.UTC(last.getUTCFullYear(),last.getUTCMonth(),1));cursor<=end;cursor.setUTCMonth(cursor.getUTCMonth()+1)){
      if(!present.has(cursor.toISOString().slice(0,7)))missingMonths.push(new Date(cursor));
    }
    return missingMonths.length?[{label,missingMonths,first,last}]:[];
  });
  const affected=gaps.filter(gap=>gap.missingMonths);
  const empty=gaps.filter(gap=>gap.empty);
  const gapCount=Object.keys(series).length;
  const missingSummary=affected.length?affected.length+' of '+gapCount+' series have missing months.':'No series have missing months.';
  const emptySummary=empty.length?empty.length+' series have no readings in the selected window.':'';
  const text=gaps.length
    ?'CPI indexes · '+range+' · '+missingSummary+' '+emptySummary+' Missing source values stay blank unless an estimate is marked.'
    :'CPI indexes · '+range+' · Each series uses its own available dates.';
  const detail=gaps.length?'<details><summary>See affected CPI series ('+gaps.length+')</summary><ul>'+gaps.map(gap=>{
    if(gap.empty)return '<li><strong>'+esc(gap.label)+'</strong>: no readings in this window.</li>';
    const months=gap.missingMonths;
    const span=months.length+' missing month(s) between '+month(gap.first)+' and '+month(gap.last);
    const exact=months.length<=4?' ('+months.map(month).join(', ')+')':'';
    return '<li><strong>'+esc(gap.label)+'</strong>: '+esc(span+exact)+'.</li>';
  }).join('')+'</ul></details>':'';
  return '<div class="notice'+(gaps.length?'':' info')+'" data-cpi-coverage><p>'+esc(text)+'</p>'+detail+'</div>';
}

function breadthPanel(data,snapshot){
  const result=inflationBreadth(data.indexes,data.groups,state.months),rows=clip(result.rows,state.years);
  const last=rows.at(-1),status=breadthStatus(last,snapshot,data.retrieved);
  let finding='Inflation breadth is unavailable in this window.';
  if(last&&status==='unavailable')finding='Inflation breadth is unavailable for '+month(last.date)+'.';
  if(last&&status!=='unavailable')finding=(status==='historical'?'Historical: ':'')+last.rising+' of 8 major CPI groups had higher prices in '+month(last.date)+'.';
  const interval=state.months===12?'12-month':'1-month';
  let html='<section class="panel" data-cpi-breadth><h2>'+esc(finding)+'</h2>';
  if(result.error)html+=notice(result.error);
  else if(last&&status==='unavailable')html+=notice(last.available+' of 8 major groups have both observed index values for this '+interval+' comparison. No latest breadth count is shown; missing periods remain blank.');
  else if(status==='historical')html+=notice('Snapshot timing or observation age prevents verification of current conditions. The dated reading is historical.');
  if(last&&status!=='unavailable')html+='<p>'+esc(last.rising+' rising · '+last.flat+' unchanged · '+last.falling+' falling · as of '+month(last.date))+'</p>';
  html+='<p class="caption">BLS CPI-U major groups · '+interval+' change · unadjusted · observed only, regardless of the estimate toggle. Each group counts once; this is not its spending weight, share of individual prices, or a forecast.</p>';
  if(rows.some(r=>r.rising!==null)){
    html+=plot([line(rows,'rising','Groups with higher prices','#315e8e')],{yaxis:{range:[0,8],dtick:2,title:{text:'Number of groups (out of 8)'}}},false,true,'History of observed CPI breadth: number of eight groups with rising prices');
    html+='<p class="caption">Blank segments lack a full common-period comparison. Monthly changes reflect seasonality; historical values use the latest retrieved index vintage, not an as-published archive.</p>';
  }else html+=empty('No complete eight-group comparison in this history window.');
  if(rows.length)html+='<div class="download-row">'+download('Download observed breadth history',rows,'cpi-observed-breadth.csv')+'</div>';
  return html+'<p class="caption"><a href="https://www.bls.gov/cpi/questions-and-answers.htm" target="_blank" rel="noopener noreferrer">BLS CPI group definitions</a> · Source: '+esc(data.source||'BLS CPI-U via FRED')+' · Retrieved: '+esc(data.retrieved||'Unavailable')+'</p></section>';
}

function cpiCompositionPanel(d,reference){
  const result=basketComposition(d.weights,d.groups,reference);
  const start='<section class="panel" data-cpi-composition><h2>What makes up the CPI basket?</h2>';
  if(result.status!=='available')return start+empty(result.reason)+'</section>';
  const source=result.base>=2020?'https://www.bls.gov/cpi/tables/relative-importance/'+result.base+'.htm':'https://www.bls.gov/bls/news-release/cpi.htm';
  const rows=result.rows.map(r=>({Category:r.label,'Published weight (%)':r.weight.toFixed(3),'Weight date':'December '+result.base,'Basket year':String(result.year),Source:source}));
  const labels=result.rows.map(r=>r.label),weights=result.rows.map(r=>r.weight);
  const trace={type:'bar',orientation:'h',x:weights,y:labels,marker:{color:'#315e8e'},hovertemplate:'%{y}<br>%{x:.3f}%<extra></extra>'};
  const layout={height:395,margin:{t:15,r:25,b:55,l:10},hovermode:'closest',xaxis:{title:{text:'Published relative importance (%)'},rangemode:'tozero'},yaxis:{autorange:'reversed',automargin:true,type:'category'}};
  return start+`<p class="caption">December ${result.base} CPI-U relative importance · Basket used in ${result.year} · U.S. city average. These are published index weights, not dollar flows, inflation rates, or a household budget. Prices change over time, so these base weights are not today's price-updated shares.</p>`+
    plot([trace],layout,false,false,'December '+result.base+' CPI-U relative importance by major expenditure group')+
    '<p class="caption">Published weights sum to '+fmt(result.sum,3)+'%. They are shown as published, without normalization. <a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">BLS relative importance source</a>.</p>'+
    '<details><summary>View all eight published weights</summary>'+table(rows.map(({Source,...r})=>r))+'<div class="download-row">'+download('Download basket weights',rows,'cpi-basket-weights.csv')+'</div></details></section>';
}
function gdpBridgePanel(d,last){
  const result=gdpBridge(last,d.stack);
  const start='<section class="panel" data-gdp-bridge><h2>How each component adds to GDP growth</h2>';
  if(result.status!=='available')return start+empty(result.reason)+'</section>';
  const when=quarter(result.date),source='https://apps.bea.gov/iTable/?reqid=19&step=3&isuri=1&1921=survey&1903=2';
  const parts=[...result.components,{label:'Unallocated difference',value:result.residual}];
  const labels=['Consumption','Fixed investment','Inventories','Net exports','Government','Residual','Real GDP'];
  const names=[...parts.map(r=>r.label),'Real GDP (headline)'];
  const values=[...parts.map(r=>r.value),result.total];
  const trace={type:'waterfall',x:labels,y:[...parts.map(r=>r.value),0],measure:[...parts.map(()=> 'relative'),'total'],customdata:names.map((n,i)=>[n,values[i]]),connector:{line:{color:'#8292a2'}},increasing:{marker:{color:'#3a8c7b'}},decreasing:{marker:{color:'#bd6379'}},totals:{marker:{color:'#172f4b'}},hovertemplate:'%{customdata[0]}<br>%{customdata[1]:+.2f}<extra></extra>'};
  const layout={height:430,margin:{t:25,r:15,b:110,l:55},hovermode:'closest',xaxis:{type:'category',tickangle:-35},yaxis:{title:{text:'Percentage points / GDP %'}}};
  const rows=names.map((n,i)=>({Quarter:when,Component:n,'Value':values[i].toFixed(2),Unit:i===names.length-1?'Annualized percent':'Percentage points',Source:source}));
  return start+`<p class="caption">${esc(when)} · Real GDP · Seasonally adjusted annual rates. Positive contributions increase the running total; negative contributions decrease it. The unallocated difference reconciles the five non-overlapping contributions to the reported headline. These are not GDP shares or sector growth rates.</p>`+
    plot([trace],layout,false,false,'Signed GDP contribution waterfall for '+when)+
    '<p class="caption">BEA NIPA table 1.1.2 · '+esc(d.source)+' · Retrieved '+date(d.retrieved)+' · <a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">Official source</a>. Releases may be revised.</p><details><summary>View contribution reconciliation</summary>'+table(rows.map(({Source,...r})=>r))+'<div class="download-row">'+download('Download GDP bridge',rows,'gdp-bridge.csv')+'</div></details></section>';
}
async function macroView(){
  const data=await load('macro'),cpi=state.view==='cpi',d=cpi?data.cpi:data.gdp;
  let html=intro('LOOK INSIDE THE HEADLINE',cpi?'What’s moving household prices?':'What’s driving economic growth?',cpi?'Separate the headline from the components. Explore price changes and their estimated contribution to the household basket.':'See how consumption, investment, trade, and government contribute to real GDP growth.');
  if(expiry(data))html+=notice('The scheduled data update is overdue. These are previously retrieved observations; current conditions are unverified.');
  html+=d.errors.map(v=>notice(v)).join('');
  
  if(cpi){
    html+=cpiCoverageNotice(d);
    html+=`<div class="toolbar filters">${[12,1].map(m=>`<button data-months="${m}" class="${state.months===m?'active':''}">${m===12?'12-month':'1-month'} change</button>`).join('')}</div>`;
    const approximations=d.approximation,usingApproximation=state.cpiApproximate&&Boolean(approximations?.periods?.[state.months]);
    const period=usingApproximation?approximations.periods[state.months]:d.periods[state.months],rates=clip(period.rates,state.years),effects=clip(period.effects,state.years);
    if(!rates.length)return html+empty('CPI observations are unavailable in this window. Historical and portfolio tools remain available.');
    const estimatedIndexMonths=[...new Set((approximations?.indexes||[]).map(item=>month(item.date)))];
    const affectedRateMonths=[...new Set(rates.filter(row=>row['Unofficial estimate']).map(row=>month(row.date)))];
    const comparisonBasePeriods=affectedRateMonths.filter(periodMonth=>!estimatedIndexMonths.includes(periodMonth));
    const estimateScope='Include unofficial estimates for the October 2025 gap';
    const estimateExplanation='Only the missing '+(estimatedIndexMonths.join(', ')||'October')+' index values are estimated from adjacent months. Rates and contributions that use those values are marked unofficial. '+
      (comparisonBasePeriods.length?'Rates dated '+comparisonBasePeriods.join(', ')+' are also unofficial in this '+state.months+'-month view because they use '+estimatedIndexMonths.join(', ')+' as the comparison period. The date shown belongs to the rate, not the estimated index. ':'')+
      'Diamonds mark affected rates; hatched bars mark affected contributions. Affected rates and contributions are estimates, not published BLS values. <a href="'+esc(approximations?.source||'https://www.bls.gov/cpi/factsheets/approximating-missing-data.htm')+'" target="_blank" rel="noopener noreferrer">BLS approximation method</a>.';
    if(approximations?.indexes?.length)html+=`<label class="check"><input type="checkbox" id="cpi-approximate" ${state.cpiApproximate?'checked':''}> ${esc(estimateScope)}</label><p class="caption">${estimateExplanation}</p>`;
    const last=rates.at(-1);if(Date.parse(last.date)>Date.now())return html+notice('Future-dated CPI observations detected; current readings are withheld.');html+=macroAge(last.date,100);const headline=latestAvailableReading(rates,'Headline CPI'),shelter=latestAvailableReading(rates,'Shelter');html+=answerPanel(headline?'Headline CPI changed '+fmt(headline.value)+'% over '+state.months+' months; shelter changed '+(shelter?fmt(shelter.value)+'%':'unavailable')+'.':'The latest headline comparison is unavailable; the most recent CPI period is '+month(last.date)+'.',headline?.date||last.date);
    if(last['Headline CPI']==null)html+=notice(`The ${state.months}-month change for ${date(last.date)} cannot be calculated because a required comparison observation is unavailable. The tiles show the latest available readings, dated individually. The charts and downloads keep the missing month blank.`);
    if(state.months===12&&last.date.startsWith('2026-10'))html+=`<p class="caption">The October 2025 CPI index is missing. October 2026 12-month rates use it as their comparison base and are therefore labeled unofficial; the October 2026 index itself is observed.${usingApproximation?' The chart, table, and download retain the estimate labels.':''} <a href="https://www.bls.gov/cpi/notices/2026/12m-changes-202610.htm" target="_blank" rel="noopener noreferrer">Read the BLS notice on October 2026 annual changes</a>.</p>`;
    html+=`<div class="metrics">${['Headline CPI','Core CPI','Shelter','Energy'].map(k=>{
      const reading=latestAvailableReading(rates,k);
      if(!reading)return metric(k,'Unavailable',`No usable ${state.months}-month comparison in this window`);
      const historical=(Date.now()-Date.parse(reading.date))/86400000>100;
      return metric(k,`${fmt(reading.value)}%`,`${estimateText(rates.find(r=>r.date===reading.date),k)?'Unofficial estimate':historical?'Historical reading':'Latest available'} · ${month(reading.date)} · ${state.months}-month change`);
    }).join('')}</div>`;
    const effectNames=[...Object.values(d.groups),'Unallocated difference'];
    const lastEffect=effects.at(-1);
    const componentImpact=lastEffect?Object.values(d.groups).map(name=>({name,value:lastEffect[name]})).filter(item=>Number.isFinite(item.value)).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value))[0]:null;
    const contributionFinding=componentImpact
      ? `${componentImpact.name} had the largest effect in ${month(lastEffect.date)} (${componentImpact.value>0?'+':''}${fmt(componentImpact.value,2)} percentage points)`
      : 'CPI contributions by category';
    html+=`<section class="panel" data-cpi-contributions><h2>${esc(contributionFinding)}</h2>`;
    if(effects.length){
      const from=month(effects[0].date),through=month(lastEffect.date);
      const estimated=effects.filter(r=>r['Unofficial estimate']).length;
      const coverage=`${from} – ${through} · ${effects.length} monthly estimates${estimated?' · '+estimated+' using an approximated index':''}`;
      const colors=effectNames.map((k,n)=>k==='Unallocated difference'?'#a6adb7':palette[n%palette.length]);
      const bars=effectNames.map((k,n)=>({
        type:'bar',name:k,x:effects.map(r=>r.date),y:effects.map(r=>r[k]),
        textposition:'none',text:effects.map(r=>estimateText(r,k)),
        hovertemplate:'%{x|%b %Y}<br>%{y:.2f} pp<br>%{text}<extra>%{fullData.name}</extra>',
        marker:{color:colors[n],pattern:{shape:effects.map(r=>estimateText(r,k)?'/':'')}}
      }));
      html+=`<p class="caption" data-effect-coverage>${esc(coverage)}</p>`;
      if(effects.length<rates.length)html+='<p class="caption">Bars require all eight indexes and dated basket weights. The headline line can cover more months. Missing bars are unavailable estimates.</p>';
      html+=keysHtml([...effectNames,'Headline CPI'],[...colors,'#172f4b']);
      html+=plot([...bars,cpiLine(rates,'Headline CPI','#172f4b')],
        {barmode:'relative',bargap:0.04,yaxis:{title:{text:'Percentage points / headline %'}}},
        false,true,`CPI contributions to the ${state.months}-month change, ${coverage}. ${contributionFinding}`);
      html+=`<p class="caption">Bars show estimated contributions in percentage points to the ${state.months}-month change. The navy line shows unadjusted headline CPI inflation. The unallocated difference reconciles the bars to the headline.</p>
        <div class="download-row">${download('Download contribution estimates',effects,'cpi-effects.csv')}</div>`;
    }else html+=empty('No complete effect estimates in this window. Dated weights and all required comparison observations are necessary.');
    html+='</section>';
    const choices=[...Object.values(d.detail),...Object.values(d.groups)];
    const selectedLatest=state.cpiSeries.map(name=>({name,reading:latestAvailableReading(rates,name)})).filter(item=>item.reading);
    const leader=selectedLatest.slice().sort((a,b)=>b.reading.value-a.reading.value)[0];
    const comparisonFinding=leader
      ? `${leader.name} has the highest selected ${state.months}-month inflation rate at ${fmt(leader.reading.value)}%.`
      : 'No selected CPI series has a usable latest reading.';
    html+=`<section class="panel"><h2>${esc(comparisonFinding)}</h2><p class="caption">Each series uses its latest available ${state.months}-month reading; dates can differ when source observations are missing.</p><div class="toolbar">${choices.map(k=>`<label class="check"><input type="checkbox" data-cpi-series="${esc(k)}" ${state.cpiSeries.includes(k)?'checked':''}>${esc(k)}</label>`).join('')}</div>${keysHtml(state.cpiSeries)}${state.cpiSeries.length?plot(state.cpiSeries.map((k,n)=>cpiLine(rates,k,palette[n%palette.length])),{yaxis:{title:{text:`${state.months}-month change (%)`}}},false,true,comparisonFinding):empty('Select at least one component to compare.')}</section>`;
    html+=breadthPanel(d,data);
    html+=cpiCompositionPanel(d,last.date);
    html+=macroTable(rates,'CPI component changes (%)','cpi-rates.csv');
    if(approximations?.indexes?.length)html+=`<div class="download-row">${download('Download approximated indexes and sources',approximations.indexes,'cpi-approximated-indexes.csv')}</div>`;
    html+=`<section class="panel source-notes"><h2>How the estimates work</h2><p>Price-updated December relative-importance weights are applied to unadjusted indexes. Intervals spanning an annual basket change are calculated in separate segments. Rounded weights and indexes leave a residual; it is never normalized away. The optional approximation fills only the documented October 2025 gap when both adjacent indexes exist. Original observations are preserved. Resulting percent changes are unofficial estimates, not published BLS rates. Other missing months stay blank.</p><p>Verified December weights cover ${Object.keys(d.weights).join(', ')}. Each basket expires after one year. Monthly changes contain seasonality and are not annualized. CPI is not the Federal Reserve’s PCE inflation target.</p><a href="https://www.bls.gov/cpi/tables/relative-importance/" target="_blank" rel="noopener noreferrer">BLS relative-importance tables</a> · <a href="https://www.bls.gov/bls/news-release/cpi.htm" target="_blank" rel="noopener noreferrer">Archived January CPI releases</a></section>`;
  }else{
    const rows=clip(d.points,state.years);if(!rows.length)return html+empty('GDP observations are unavailable in this window.');
    if(Date.parse(rows.at(-1).date)>Date.now())return html+notice('Future-dated GDP observations detected; current readings are withheld.');
    const keys=Object.keys(d.stack);
    const complete=rows.filter(r=>['1',...keys].every(k=>Number.isFinite(r[k])));
    const last=complete.at(-1);
    let title='Contributions to real GDP growth';
    html+=macroAge(last?.date??rows.at(-1).date,210);
    if(last!==rows.at(-1))html+=notice(last
      ?'The latest quarter is incomplete. The summary uses '+quarter(last.date)+', the last complete quarter.'
      :'No complete quarter is available for the GDP summary.');
    if(last){
      const growth=last['1'];
      const change=growth===0?'was unchanged':(growth>0?'grew':'fell')+' at an annual rate of '+fmt(Math.abs(growth),1)+'%';
      // The stack maps BEA line numbers to labels. Rank only the numeric
      // contributions from this quarter, excluding overlapping detail lines.
      const values=keys.map(k=>last[k]);
      const value=growth<0?Math.min(...values):Math.max(...values);
      let impact='';
      if(growth<0?value<0:value>0){
        const names=keys.filter(k=>last[k]===value).map(k=>d.stack[k]);
        const subject=new Intl.ListFormat('en-US').format(names);
        const points=fmt(Math.abs(value))+' percentage '+(Math.abs(value)===1?'point':'points');
        impact=subject+(value<0?' subtracted ':' added ')+points+(names.length>1?' each':'');
        title=impact+' in '+quarter(last.date);
      }
      html+=answerPanel('Real GDP '+change+' in '+quarter(last.date)+'.'+(impact?' '+impact+'.':''),last.date)+`<div class="metrics">${metric('Real GDP · annualized',`${fmt(last['1'],1)}%`,quarter(last.date))}${metric('Consumer spending',`${fmt(last['2'])} pp`,'Contribution to growth')}${metric('Inventories + trade',`${fmt(last['14']+last['15'])} pp`,'Contribution to growth')}${metric('Government',`${fmt(last['22'])} pp`,'Contribution to growth')}</div>`;
      const residual=last['1']-Object.keys(d.stack).reduce((s,k)=>s+last[k],0);if(Math.abs(residual)>.15)html+=notice(`The component sum differs from headline GDP by ${fmt(residual)} pp. Verify the source before interpreting.`);
    }
    if(last===rows.at(-1)&&complete.length!==rows.length)html+=notice('Some earlier quarters have incomplete contributions. Missing values are unavailable, not zero.');
    html+=`<section class="panel"><h2>${esc(title)}</h2><p class="caption">Quarterly, seasonally adjusted annual rates · bars are percentage points; the line is growth in percent.</p>${keysHtml(Object.values(d.stack))}${plot([...Object.entries(d.stack).map(([k,name],n)=>({type:'bar',x:rows.map(r=>r.date),y:rows.map(r=>r[k]),name,marker:{color:palette[n]}})),line(rows,'1','Real GDP','#172f4b')],{barmode:'relative',yaxis:{title:{text:'Percentage points / GDP %'}}})}</section>`;
    html+=gdpBridgePanel(d,last);
    html+=macroTable(rows.map(r=>Object.fromEntries([['date',r.date],...Object.entries(d.rows).map(([k,v])=>[v,r[k]])])),'GDP contributions · pp; GDP headline is annualized %','gdp-contributions.csv');
    html+=`<section class="panel"><h2>The cyclical parts of GDP</h2><p class="caption">Contributions, not sector growth rates or GDP shares. These detail rows overlap with the headline stack.</p>${table(rows.slice(-12).reverse().map(r=>({Quarter:quarter(r.date),'Durable consumer goods':r['4'],'Residential investment':r['13'],'Business equipment':r['11']})),{heat:true})}</section>`;
    html+=`<section class="panel source-notes"><h2>Read growth in context</h2><p>The stack uses consumption, fixed investment, inventories, net exports, and government. Nested detail rows must not be added to their parents. Imports retain the BEA contribution sign. Annualization magnifies quarterly movements; releases are revised. One negative quarter does not establish a recession.</p><a href="https://apps.bea.gov/iTable/?reqid=19&step=3&isuri=1&1921=survey&1903=2" target="_blank" rel="noopener noreferrer">BEA NIPA table 1.1.2</a></section>`;
  }
  html+=`<details class="macro-source-details"><summary>Source, retrieval, and revision details</summary><p>${esc(d.source)} · Retrieved ${date(d.retrieved)} · Revised history, not real-time vintages.</p></details>`;
  return html;
}
function macroAge(v,budget){const age=Math.floor((Date.now()-Date.parse(v))/86400000);return age>budget?notice(`Latest reference period is ${date(v)}; it exceeds the ${budget}-day expected age.`):age<0?notice('Future-dated source observations detected. Do not interpret these readings.'):'';}
function macroTable(rows,title,filename){const selected=state.macroRecent?rows.slice(-12):rows;return `<section class="panel"><div class="panel-heading"><h2>${esc(title)}</h2>${download('Export history',rows,filename)}</div><label class="check"><input id="macro-recent" type="checkbox" ${state.macroRecent?'checked':''}>Show latest 12 periods</label><div style="margin-top:15px">${table(selected.slice().reverse().map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k==='date'?'Period':k,k==='date'?date(v):v]))),{heat:true,markEstimates:true})}</div><p class="caption">Color represents arithmetic sign, not risk. Missing values remain blank. Scroll sideways for all components.</p></section>`;}

function marketAccess(){
  return `<p class="caption market-access">The <a href="${esc(MARKET_HISTORY_SOURCE.url)}" target="_blank" rel="noopener noreferrer">Kenneth French Data Library</a> allows figures and summary statistics. For the daily observations, use the library’s Fama/French 3 Factors daily file. Mosaic does not redistribute that file.</p>`;
}
function caseFigure(r,pre){
  const f=figures[r.id+(pre?'-pre':'-full')];
  if(!f||f.start!==r.start||f.end!==r.end||f.viewStart!==r.view_start||f.viewEnd!==r.view_end||
    f.first<r.view_start||f.last>r.view_end||(pre&&f.last>=r.start))return notice('No verified market figure matches these case dates.');
  const path='/assets/market-figures/'+f.image;
  const alt='US stock market from '+date(f.first)+' to '+date(f.last)+'. Total return '+fmt(f.gain)+'%. Largest drawdown '+fmt(f.decline)+'% on '+date(f.low)+'.';
  return `<section class="panel case-figure"><h2>US equity returns and drawdowns</h2>
    <p>${date(f.first)} – ${date(f.last)} · ${pre?'Only closes before the stress period are included.':'Shading marks the stress period from '+date(r.start)+' to '+date(r.end)+'.'}</p>
    <div class="metrics">${metric('Total return',fmt(f.gain)+'%','Entire displayed period')}${metric('Largest drawdown',fmt(f.decline)+'%','Low on '+date(f.low))}</div>
    <a class="market-image" href="${esc(path)}" target="_blank" rel="noopener noreferrer"><img src="${esc(path)}" alt="${esc(alt)}"></a>
    <p class="caption">Select the chart to enlarge it. Both measures use the full displayed window.</p>
    <details><summary>Market benchmark and calculation</summary><p>We add the daily risk-free rate to the excess market return in the <a href="${esc(MARKET_HISTORY_SOURCE.definition_url)}">Fama/French three factors</a>. This estimates the value-weighted US stock market total return. Starting at 100 at the first close, we compound each subsequent daily return. Drawdown measures the fall from the highest close so far within this window. The October 2026 research vintage includes revisions. These figures use hindsight.</p></details>
    ${marketAccess()}</section>`;
}
async function historyView(){
  let html=intro('PERSPECTIVE FROM THE PAST','Different shocks. Different lessons.','Explore twelve historical stress periods and their economic evidence. History offers context, not a template for the next downturn.');
  let data;
  try{data=await load('history');}catch(e){rethrowViewError(e);return html+notice('Historical economic evidence is unavailable because its publication-hold release could not be verified. Check for an update and try again.');}
  const r=data.cases.find(c=>c.id===state.regime)||data.cases[0];state.regime=r.id;
  const v=r.variants[state.pre?'pre':'full'];
  html+=`<section class="panel"><label class="field">Historical period<select id="regime" aria-label="Historical period">${data.cases.map(c=>`<option value="${c.id}" ${c.id===r.id?'selected':''}>${esc(c.button)}</option>`).join('')}</select></label><div style="margin-top:18px"><label class="check"><input type="checkbox" id="pre-only" ${state.pre?'checked':''}>Show pre-stress reference periods only</label></div></section>`;
  html+=`<div class="eyebrow">${esc(r.kind)}</div><h2>${esc(r.title)}</h2>${answerPanel(r.context,r.end)}<p class="intro">${esc(r.context)}</p>${notice('Historical economic teaching snapshot through December 2024. Revised macro history contains hindsight.',true)}`;
  html+=caseFigure(r,state.pre);
  html+=`<div class="grid-equal"><section class="panel"><h3>What was under pressure</h3><ul class="source-notes">${r.stresses.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></section><section class="panel"><h3>What to look for</h3><p class="source-notes">${esc(r.investigate)}</p><h3>What this view cannot tell you</h3><p class="source-notes">${esc(r.blind_spot)}</p><a href="${esc(r.source_url)}" target="_blank" rel="noopener noreferrer">${esc(r.source_title)}</a></section></div>`;
  const shade=state.pre?[]:[{type:'rect',xref:'x',yref:'paper',x0:r.start,x1:r.end,y0:0,y1:1,fillcolor:'#c96c8319',line:{width:0},layer:'below'}];
  html+=`<div class="grid-equal">${Object.entries(v.indicators).map(([sid,d])=>`<section class="panel"><h3>${esc(d.definition.name)}</h3><p class="caption">${esc(d.definition.role)} · ${esc(d.definition.unit)}</p>${referenceRateNotices([sid],d.points.some(p=>p.value!=null))}${d.points.some(p=>p.value!=null)?plot([line(d.points,'value',d.definition.name)],{height:280,shapes:shade},true,true,null,sid):empty('No usable observations for this series and period.')}</section>`).join('')}</div>`;
  html+=`<section class="panel"><div class="panel-heading"><h2>Before and during the stress</h2>${download('Download evidence',v.evidence,`${r.id}-evidence.csv`)}</div>${referenceRateNotices(v.evidence.map(row=>row.Series))}${table(referenceRateTableRows(v.evidence).map(({Source,...row})=>row))}<p class="caption">Pre-stress periods must be complete before the event starts. These are revised observations; this is not a simulation of what was known at the time.</p></section>`;
  html+=`<section class="panel"><h2>Preserved as-of evidence</h2><p class="caption">A separate, limited archive. Raw archived levels may have different units from the transformed charts above.</p>${referenceRateNotices(r.archives.map(row=>row.series_id))}${r.archives.length?table(referenceRateTableRows(r.archives)):empty('No preserved as-of observations are available for this case.')}<div class="download-row">${download('Download archived evidence',r.archives,`${r.id}-archive.csv`)}</div></section>`;
  return html;
}

const studies=research({state,intro,answerPanel,notice,table,keysHtml,plot,line,esc,fmt,pct,palette,load,rethrowViewError});
const lab=labs({state,intro,metric,answerPanel,notice,table,download,keysHtml,plot,line,esc,money,fmt,pct,palette,tabs});
async function portfolioView(){
  const data=await load('portfolio');
  lab.init(data);
  const {start,end}=state,scenarios=Object.entries(data.scenarios);
  const s=scenarios[state.scenario]||['Custom period',[start,end,'Your selected calendar years.']];
  let html=intro('PUT YOUR ALLOCATION IN PERSPECTIVE','How would your portfolio have held up?','Explore a stock, Treasury, and cash mix through historical stress periods. Your inputs stay in this browser.');
  html+=tabs();
  html+=`<section class="panel"><h2>Your starting point</h2><div class="form-grid">${[['stocks','Stocks (%)'],['treasuries','10-year Treasuries (%)'],['cash','Treasury bills / cash (%)']].map(([id,label])=>`<label class="field">${label}<input type="number" min="0" max="100" step="1" data-weight="${id}" value="${Number.isFinite(state.weights[id])?state.weights[id]:''}"></label>`).join('')}<label class="field">Starting balance ($)<input id="balance" type="number" min="1" step="any" value="${Number.isFinite(state.balance)?state.balance:''}"></label>${lab.dates(data)}</div><div class="toolbar" style="margin-top:20px"><span class="caption">Allocation total: ${fmt(Object.values(state.weights).reduce((a,b)=>a+b,0),0)}%</span><label class="check"><input id="real" type="checkbox" ${state.real?'checked':''}>Adjust for inflation</label></div></section>`;
  html+=`<div class="segmented">${scenarios.map(([name],n)=>`<button data-scenario="${n}" class="${n===state.scenario?'active':''}">${esc(name)}</button>`).join('')}</div>`;
  let result;try{result=simulate(data.returns,state.weights,start,end,state.balance,state.real);}catch(e){return html+notice(e.message)+lab.shelf(data,false);}
  html+=`<h2>${esc(s[0])}</h2>${answerPanel('In this historical stress, the selected allocation ended at '+money(result.endingValue)+' with a largest year-end decline of '+pct(result.drawdown)+'.',end)}<p class="intro">${esc(s[1][2])}</p><div class="metrics">${metric('Ending value',money(result.endingValue),`At year-end ${end}`)}${metric('Period return',pct(result.periodReturn),state.real?'Inflation-adjusted':'Nominal total return')}${metric('Largest year-end decline',pct(result.drawdown),'Includes the starting balance')}${metric('Recovery year',result.trough===null?'No decline':result.recovery??'Not recovered',result.peak===null?'No year-end drawdown':`Peak ${result.peak} · trough ${result.trough}`)}</div>`;
  const path=result.path.filter(r=>r.year<=Math.max(end,result.recovery??end));
  html+=`<section class="panel"><h2>${state.real?'Purchasing power':'Portfolio value'} ended at ${money(result.endingValue)} after a largest decline of ${pct(result.drawdown)}</h2><p class="caption">${state.real?'Purchasing-power':'Nominal'} dollars · ${start}–${end} stress window, with recovery when available · Annual rebalancing</p>${plot([line(path,'value','Your portfolio')],{yaxis:{title:{text:'Portfolio value ($)'}},xaxis:{title:{text:'Year end'},dtick:Math.max(1,Math.ceil(path.length/8))},shapes:[{type:'rect',xref:'x',yref:'paper',x0:start-1,x1:end,y0:0,y1:1,fillcolor:'#c96c8315',line:{width:0},layer:'below'}]})}<p class="caption">Recovery searches all available years through ${data.manifest.last_year}, even after the stress window. It is the first year-end regaining the peak before the largest decline, not necessarily sustained recovery.</p></section>`;
  const annual=result.annual.filter(r=>r.year<=end),annualRows=annual.map(r=>({Year:r.year,'Portfolio return (%)':r.return*100,'Stocks contribution (pp)':r.stocks*100,'Treasuries contribution (pp)':r.treasuries*100,'Cash contribution (pp)':r.cash*100,'Inflation (%)':r.inflation*100}));
  html+=`<section class="panel"><h2>What each asset contributed</h2><p class="caption">Nominal contributions sum to the nominal portfolio return. Inflation adjustment applies to the combined portfolio.</p>${keysHtml(['Stocks','Treasuries','Cash'])}${plot(['stocks','treasuries','cash'].map((a,n)=>({type:'bar',x:annual.map(r=>r.year),y:annual.map(r=>r[a]*100),name:data.assets[a],marker:{color:palette[n]}})),{barmode:'relative',xaxis:{type:'category'},yaxis:{title:{text:'Nominal contribution (pp)'}}})}${table(annualRows,{heat:true})}<div class="download-row">${download('Download annual results',annualRows,'portfolio-annual.csv')}${download('Download wealth & recovery',result.path,'portfolio-wealth.csv')}</div></section>`;
  const all=scenarios.map(([name,[a,b]])=>{const r=simulate(data.returns,state.weights,a,b,state.balance,state.real);return {Scenario:name,'Period return (%)':r.periodReturn*100,'Year-end drawdown (%)':r.drawdown*100,'Worst year (%)':r.worstYear*100,'Ending value ($)':r.endingValue,Recovery:r.trough===null?'No decline':r.recovery??`Not by ${data.manifest.last_year}`};});
  html+=`<section class="panel"><h2>The same allocation. Seven different shocks.</h2>${table(all,{heat:true})}<div class="download-row">${download('Download scenario comparison',all,'portfolio-scenarios.csv')}</div></section>`;
  return html+lab.analysis(data,state.weights,"Your portfolio")+lab.shelf(data)+portfolioNotes(data);
}

async function compareView(){
  const data=await load('portfolio');
  lab.init(data);
  const mixes=[{label:'Custom',weights:state.weights},...PRESETS];
  let html=intro('EXPLORE THE TRADE-OFFS','How did your mix compare?','Your custom allocation holds '+(Number.isFinite(state.weights.stocks)?state.weights.stocks:'—')+'% stocks, '+(Number.isFinite(state.weights.treasuries)?state.weights.treasuries:'—')+'% Treasuries and '+(Number.isFinite(state.weights.cash)?state.weights.cash:'—')+'% cash. The nine alternatives hold stocks and Treasuries. Highlight an allocation to follow its path and its periods of decline.')+tabs();
  html+=`<section class="panel"><div class="form-grid"><label class="field">Highlight allocation<select id="highlight">${mixes.map(p=>`<option ${p.label===state.highlight?'selected':''}>${p.label}</option>`).join('')}</select></label><label class="field">Starting balance ($)<input id="balance" type="number" min="1" value="${Number.isFinite(state.balance)?state.balance:''}"></label><label class="field">Start year<input id="start" type="number" min="${data.manifest.first_year}" max="${data.manifest.last_year}" value="${Number.isFinite(state.start)?state.start:''}"></label><label class="field">End year<input id="end" type="number" min="${data.manifest.first_year}" max="${data.manifest.last_year}" value="${Number.isFinite(state.end)?state.end:''}"></label></div><div class="toolbar" style="margin-top:18px"><label class="check"><input id="real" type="checkbox" ${state.real?'checked':''}>Adjust for inflation</label><label class="check"><input id="log" type="checkbox" ${state.log?'checked':''}>Logarithmic wealth scale</label></div></section>`;
  let results;try{results=mixes.map(p=>({...p,result:simulate(data.returns,p.weights,state.start,state.end,state.balance,state.real)}));}catch(e){return html+notice(e.message)+lab.shelf(data,false);}
  const chosen=results.find(p=>p.label===state.highlight),r=chosen.result;
  html+=answerPanel(state.highlight+' returned '+pct(r.annualized)+' annualized from '+state.start+' to '+state.end+', ending at '+money(r.endingValue)+' before fees and taxes.',state.end)+`<div class="metrics">${metric(`${state.highlight} annualized return`,pct(r.annualized),`${state.start}–${state.end}`)}${metric('Ending value',money(r.endingValue),state.real?'Purchasing-power dollars':'Nominal dollars')}${metric('Year-end drawdown',pct(r.drawdown),'Largest fall from a prior peak')}${r.volatility===null?'':metric('Annual volatility',pct(r.volatility),'Sample standard deviation')}</div>`;
  html+=`<section class="panel"><h2>${state.highlight} ended at ${money(r.endingValue)} over ${state.start}–${state.end}</h2>${keysHtml(mixes.map(p=>p.label))}${plot(results.map((p,n)=>line(p.result.path.filter(r=>r.year<=state.end),'value',p.label,palette[n],{opacity:p.label===state.highlight?1:.45,line:{color:palette[n],width:p.label===state.highlight?3.5:1.5}})),{yaxis:{type:state.log?'log':'linear',title:{text:'Portfolio value ($)'}},xaxis:{title:{text:'Year end'}}})}<h3>${esc(state.highlight)} · distance below its prior high</h3>${plot([line(r.path.filter(r=>r.year<=state.end).map(p=>({...p,drawdown:p.drawdown*100})),'drawdown','Drawdown','#b96077',{fill:'tozeroy'})],{height:240,yaxis:{title:{text:'Drawdown (%)'}}},true)}<p class="caption">Peak: ${r.peak??'none'} · trough: ${r.trough??'none'} · recovery: ${r.trough===null?'no decline':r.recovery??`not by ${data.manifest.last_year}`}. Recovery searches the remaining history beyond the selected window.</p></section>`;
  const risk=riskReturn(results,state.highlight);
  html+='<section class="panel"><h2>Risk and return by allocation</h2>'+
    (risk?'<p class="caption">'+state.start+'–'+state.end+' · '+(state.real?'Inflation-adjusted':'Nominal')+' returns. The diamond marks '+esc(risk[1].text[0])+'. Each circle represents another mix. Identical results share a point.</p>'+
      plot(risk,{hovermode:'closest',xaxis:{title:{text:'Annual volatility (%)'},rangemode:'tozero'},yaxis:{title:{text:'Annualized return (%)'},rangemode:'tozero'}},false,false,'Annual volatility versus annualized return for the allocations in the comparison table')+
      '<p class="caption">Farther right means wider swings in calendar-year returns. Higher points earned more per year over the selected period.</p>':
      '<p class="caption">Select at least two calendar years to compare annual volatility.</p>')+'</section>';
  const rows=results.map(p=>({Allocation:p.label,'Annualized return (%)':p.result.annualized*100,...(p.result.volatility===null?{}:{'Annual volatility (%)':p.result.volatility*100}),'Worst year (%)':p.result.worstYear*100,'Worst year':p.result.worstYearDate,'Drawdown (%)':p.result.drawdown*100,'Ending value ($)':p.result.endingValue,Recovery:p.result.trough===null?'No decline':p.result.recovery??`Not by ${data.manifest.last_year}`}));
  const wealth=r.path.filter(r=>r.year<=state.end).map((p,n)=>({year:p.year,...Object.fromEntries(results.map(v=>[v.label,v.result.path[n].value]))}));
  const annual=r.annual.filter(r=>r.year<=state.end).map((p,n)=>({year:p.year,...Object.fromEntries(results.map(v=>[v.label,v.result.annual[n].return]))}));
  html+=`<section class="panel"><h2>Compare your mix with nine alternatives</h2>${table(rows)}<div class="download-row">${download('Download comparison',rows,'allocation-comparison.csv')}${download('Download wealth paths',wealth,'allocation-wealth.csv')}${download('Download annual returns',annual,'allocation-returns.csv')}</div></section>`;
  const matrix=mixes.map(p=>({Allocation:p.label,...Object.fromEntries(Object.entries(data.scenarios).map(([name,[a,b]])=>[name,simulate(data.returns,p.weights,a,b,100000,state.real).periodReturn*100]))}));
  html+=`<section class="panel"><h2>Different shocks, different outcomes</h2><p class="caption">Compounded period return (%) · Fixed stress windows, independent of your comparison-year selection.</p>${table(matrix,{heat:true})}<div class="download-row">${download('Download stress comparison',matrix,'allocation-stresses.csv')}</div></section>`;
  return html+lab.analysis(data,chosen.weights,chosen.label)+lab.shelf(data)+portfolioNotes(data);
}
function portfolioNotes(data){return `<section class="panel source-notes"><h2>The assumptions behind the history</h2><p>Calendar-year returns, annual rebalancing, and reinvested income. No withdrawals, taxes, fees, or trading costs. Annual data miss intrayear crashes; positive full-year 2020 returns conceal the pandemic selloff.</p><p>Stocks: ${esc(data.manifest.stocks)} Treasuries: ${esc(data.manifest.treasuries)} Cash: ${esc(data.manifest.cash)}</p><p>Real return = (1 + nominal portfolio return) / (1 + inflation) − 1. Results are historical comparisons, not forecasts or allocation recommendations.</p><p>Snapshot coverage: ${data.manifest.first_year}–${data.manifest.last_year}. <a href="${esc(data.manifest.source_notes)}" target="_blank" rel="noopener noreferrer">Aswath Damodaran, NYU Stern</a> · <a href="${esc(data.manifest.source_url)}" target="_blank" rel="noopener noreferrer">Source workbook</a></p><details><summary>Source integrity</summary><p>Workbook SHA-256: <code style="overflow-wrap:anywhere">${esc(data.manifest.workbook_sha256)}</code></p>${download('Download underlying annual returns',data.returns,'source-annual-returns.csv')}</details></section>`;}
function methodView(){return intro('KNOW WHAT YOU ARE LOOKING AT','Clear methods. Visible limitations.','Mosaic Income brings economic evidence and historical portfolio outcomes into one place. Every view is designed to keep the source, the calculation, and the uncertainty visible.')+`<section class="panel source-notes"><h2>Current economic conditions</h2><p>77 indicators span six household risk domains. Observations come from FRED and EIA, with BEA GDP contributions delivered directly or through FRED. Each observation carries its reference date, retrieval time, units, and source. Reference dates are not release dates.</p><p>Year-over-year changes require a valid prior-year comparison. Missing, stale, future-dated, and insufficient-history observations cannot trigger or clear watch rules. For the documented October 2025 CPI gap, a separate unofficial estimate uses the geometric mean of adjacent observed indexes. The CPI view offers an observed-only toggle and exports the calculation inputs. Approximations never trigger or clear watch rules. Direction describes movement, not forecast risk. Seven configured explicit watch rules are descriptive thresholds; six remain eligible and the VIX watch is not evaluated while publication is withheld, so it is neither triggered nor cleared. The count is not a calibrated probability or score.</p><h2>Global Macro Watch</h2><p>Global Macro Watch monitors daily ECB euro reference rates and Copernicus Climate Pulse global temperature anomalies. The eight IMF PortWatch shipping feeds are unavailable while automated acquisition and publication permission is unverified; shipping and rerouting screens are not evaluated. Each source has its own expected age, observation date, retrieval time and known limitations. Currency moves and temperature anomalies are exploratory screens, not calibrated crisis forecasts. The climate series is global; it does not estimate local insured losses or replace hazard and exposure data.</p><h2>Freshness and scheduled updates</h2><p>Data is prepared by a scheduled job. Reloading this page retrieves the latest published snapshot; it does not call the source agencies. If the snapshot is more than 36 hours old, current watch and direction assessments are withheld. Per-series publication and age budgets are also checked. Source updates may be delayed or revised.</p><h2>Historical evidence</h2><p>Historical economic cases use a teaching snapshot through December 2024. Each case includes a static US equity chart and summary statistics from the Kenneth R. French Data Library, using the October 2026 vintage. Select the pre-stress view to end the chart before the event. The underlying daily observations and calculated daily series are withheld from downloads and browser data. Portfolio comparisons use a separate, attributed annual-return snapshot from NYU Stern through 2025.</p><h2>Privacy</h2><p>Portfolio weights and balances are calculated in your browser and are not submitted to Mosaic Income. Saved plans and pinned indicators remain in this browser profile. Other users of the profile can see them. Remove saved items in the app or clear site storage. No account is required. This app includes no advertising or analytics scripts. The hosting provider processes ordinary web requests to deliver the site.</p><h2>Source rights</h2><p>Public access does not automatically grant redistribution rights. Third-party indexes and surveys carry source-specific terms. Consult the source links in the catalog before reusing data.</p>${referenceRateNotices(referenceRateIds)}<h2>About Mosaic Income</h2><p>Research and education for understanding the conditions around your financial plan. This tool provides no personalized recommendations and does not forecast market returns.</p></section>`;}

async function healthView(){
  const tracked=catalog.indicators.filter(i=>!publicationHeld(i.series_id)),verified=tracked.filter(i=>i.live_ok===true),fresh=catalog.indicators.filter(i=>obs(i).status==='fresh'),gaps=catalog.indicators.filter(i=>obs(i).known_limitation),attention=catalog.indicators.filter(issue);
  let macroHealth='';
  try{const macro=await load('macro-watch');const sources=(macro.sources||[]).map(s=>{const age=s.latest_observation?Math.floor((Date.now()-Date.parse(s.latest_observation+'T00:00:00Z'))/86400000):null;const observationStatus=s.status==='unavailable'||s.status==='invalid'?s.status:expiry(catalog)||age==null||!Number.isFinite(age)?'late':age<0?'invalid':age>s.freshness_budget_days?'late':'current';const publication=s.id?.startsWith('currency:')?assessPublication(s):{};const status=observationStatus==='current'&&publication.publication_status?publication.publication_status:observationStatus;return {...s,...publication,age,observationStatus,status};});const bad=sources.filter(macroIssue);const rank={unavailable:0,invalid:1,late:2};bad.sort((x,y)=>(rank[x.status]??3)-(rank[y.status]??3));macroHealth='<section class="panel"><h2>Global Macro Watch feeds</h2>'+portwatchNotice()+(bad.length?'<div class="health-card-grid">'+bad.map(s=>'<article class="health-card"><strong>'+esc(statusLabel(s.status))+' · '+esc(s.name)+'</strong><p>'+esc(s.latest_observation||'Observation unavailable')+' · '+(s.age==null?'last seen at unknown age':'last seen '+s.age+' days ago')+' · expected within '+esc(String(s.freshness_budget_days))+' days</p><p class="caption">'+esc(s.note||s.error||'Review source availability and publication timing.')+'</p></article>').join('')+'</div>':'<p>No additional source warnings outside the shipping pause.</p>')+'<details><summary>Domain health and source coverage ('+Object.keys(macro.domain_health||{}).length+')</summary>'+table(Object.entries(macro.domain_health||{}).map(([domain,h])=>({Domain:domain,Status:h.status,'Current sources':h.current_sources,'Sources checked':h.source_count,Quorum:h.quorum_met?'Met':'Not met',Meaning:h.meaning})))+'</details><details><summary>All source retrieval and freshness details ('+sources.length+')</summary>'+table(sources.map(s=>({Source:s.name,Publisher:s.publisher,Status:s.status,Observation:s.latest_observation,Age:s.age==null?'—':s.age+' days',Budget:s.freshness_budget_days+' days',Retrieved:s.retrieved,Notes:s.error||s.note})))+'</details></section>';}catch(e){rethrowViewError(e);macroHealth='<section class="panel"><h2>Global Macro Watch feeds</h2>'+portwatchNotice()+'<p>Source health is unavailable because the snapshot could not be loaded.</p></section>';}
  let researchHealth='<section class="panel"><h2>Historical market figures</h2><p><a href="?view=history">Explore US equity returns and drawdowns</a> for the 12 historical cases.</p>'+marketAccess()+'</section>';
  if([1,2].includes(catalog.research_context_schema)){
    for(const [key,view,title] of [['household-stress','household','Household financial stress'],['global-sovereign','sovereign','Global sovereign debt']]){
      try{
        const data=await load(key);
        if(data.generated!==catalog.generated)throw new Error('Release mismatch');
        researchHealth+='<section class="panel"><h2>'+esc(title)+'</h2>'+contextWarnings(data)+'<p><a href="?view='+view+'">Open source context and limitations</a></p></section>';
      }catch(e){rethrowViewError(e);researchHealth+='<section class="panel"><h2>'+esc(title)+'</h2>'+notice('Source context unavailable or belongs to another release.')+'</section>';}
    }
  }
  if(catalog.treasury_curve_schema===1){
    const heading='<section class="panel"><h2>Treasury yield curves</h2>';
    try{
      const data=await load('treasury-curve');
      const entries=['nominal','real'].map(kind=>({label:kind==='nominal'?'Nominal Treasury':'TIPS real Treasury',summary:curveSummary(data,kind)}));
      researchHealth+=heading+entries.map(({label,summary})=>
        (summary.status!=='current'?notice(label+' curve: '+(summary.status==='partial'?'one or more latest maturities missing':summary.status==='late'?'past update window':'current observations unavailable')+'.'):'')+
        (summary.historyIncomplete?notice(label+' prior calendar-year history is incomplete.'):'')
      ).join('')+table(entries.map(({label,summary})=>({Curve:label,Status:summary.status,'Last observed':summary.latest?.date??null,'Prior calendar-year history':summary.historyIncomplete?'Incomplete':'Available'})))+'<p><a href="?view=rates">Open Treasury yield curves and methodology</a></p></section>';
    }catch(e){rethrowViewError(e);researchHealth+=heading+notice('Treasury curve source context unavailable or belongs to another release.')+'</section>';}
  }
  if(catalog.corporate_valuation_schema===1){
    try{
      const data=await load('corporate-valuation');
      if(data.generated!==catalog.generated||data.schema!==1||data.metrics?.length!==3)throw new Error('Release mismatch');
      researchHealth+='<section class="panel"><h2>Corporate valuation</h2>'+contextWarnings(data)+'<p><a href="?view=valuation">Open source context and limitations</a></p></section>';
    }catch(e){rethrowViewError(e);researchHealth+='<section class="panel"><h2>Corporate valuation</h2>'+notice('Source context unavailable or belongs to another release.')+'</section>';}
  }
  if(catalog.implied_erp_schema===1){
    const heading='<section class="panel"><h2>Implied equity risk premium</h2>';
    try{
      const data=await load('implied-erp'),result=erpSummary(data,catalog);
      researchHealth+=heading+erpWarning(result)+table([{Status:result.status,'Latest estimate':result.latest?.date??'Unavailable','Missing model months':result.missing,Retrieved:data.retrieved??'Unavailable'}])+'<p><a href="?view=valuation">Open implied risk premium history and method</a></p></section>';
    }catch(e){rethrowViewError(e);researchHealth+=heading+notice('Implied ERP model history unavailable or from another release.')+'</section>';}
  }
  if(catalog.company_research_schema===1){
    const heading='<section class="panel"><h2>U.S. company research</h2>';
    try{
      const data=await load('company-research');
      if(!validateCompanyResearch(data))throw Error('Unverified company research');
      const status=companyDataStatus(data);
      const attention=status.unavailable.length||status.late.length||status.partialHistory.length;
      const coverage=companyFlowCoverage(data,{expires:catalog.expires,sourceMode:catalog.mode,expired:expiry(catalog)});
      researchHealth+=heading+(attention?notice('Some annual company filings or history are unavailable or outside the age window.'):'')+
        (coverage.available?`<p class="caption">${esc(companyFlowCoverageText(coverage))}</p>`:notice(companyFlowCoverageText(coverage)))+
        table([{ 'Latest annual FCF available':status.available+' / '+status.total, Unavailable:status.unavailable.join(', ')||'None', 'Past fiscal age window':status.late.join(', ')||'None', 'Incomplete history':status.partialHistory.join(', ')||'None'}])+
        '<p><a href="?view=companies">Open company cash flow and valuation research</a></p></section>';
    }catch(e){rethrowViewError(e);researchHealth+=heading+notice('Company research source context could not be verified.')+'</section>';}
  }
  if(catalog.twse_valuation_schema===1){
    const heading='<section class="panel"><h2>Taiwan-listed stock valuation</h2>';
    try{
      const data=await load('twse-valuation'),state=twseStatus(data,Date.now(),catalog.expires);
      const proof=twseProvenance(data,state);
      researchHealth+=heading+twseWarning(state)+table([{'Trading date':proof.tradingDate??'Unavailable','Status':twseLabel(state.status),'Age (Taipei days)':proof.age??'Unavailable','Expected session':'Not calendar-assessed'}])+'<p><a href="?view=stocks">Open selected Taiwan-listed valuations and methodology</a></p></section>';
    }catch(e){rethrowViewError(e);researchHealth+=heading+notice('TWSE source context unavailable or belongs to another release.')+'</section>';}
  }
  if(catalog.wdi_equity_size_schema===1)researchHealth+=await equitySizePanel(true);
  if(catalog.commodity_inventory_schema===1)researchHealth+=await inventoryPanel(true);
  if(catalog.real_dollar_schema===1)researchHealth+=await realDollarPanel(true);
  const alerts=indicatorAlerts(catalog.indicators,true);
  return intro('DATA HEALTH','Know when the picture is complete.','See warnings first, then review source age, feed availability, known gaps, and published snapshot coverage.')+
    (expiry(catalog)?notice('This snapshot has expired. Current watch and direction assessments are withheld until a successful update is published.'): '')+
    alerts.summary+
    macroHealth+researchHealth+
    (!expiry(catalog)?notice(`Published ${date(catalog.generated)}. Current-data verification expires ${new Date(catalog.expires).toLocaleString()}.`,true):'')+
    `<div class="metrics">${metric('Feeds verified',`${verified.length} / ${tracked.length}`,`${catalog.indicators.length-tracked.length} source-only series excluded from ${catalog.indicators.length} total`)}${metric('Up-to-date readings',fresh.length,'Within each measure’s update window')}${metric('Needs attention',attention.length,'Feed or observation quality issues')}${metric('Documented gaps',gaps.length,'Missing comparisons remain unavailable')}</div>`+
    referenceRateNotices(referenceRateIds)+
    `<section class="panel"><h2>Items needing attention</h2>${attention.length?table(attention.map(i=>({Indicator:i.name,Series:i.series_id,Status:obs(i).status,Observation:obs(i).observed_at,Deadline:i.timing.deadline||`${i.max_age_days} days`,Reason:i.error||obs(i).detail}))):empty('No feed or observation quality issues in this snapshot.')}<div class="download-row">${download('Download data health',observationRows(catalog.indicators),'mosaic-data-health.csv')}</div></section>`+
    `<section class="panel"><h2>Known source limitations</h2>${gaps.length?table(gaps.map(i=>({Indicator:i.name,Observation:obs(i).observed_at,Explanation:obs(i).detail}))):empty('No documented comparison gaps in this snapshot.')}<p class="caption">Known gaps are tracked separately from unexpected failures. Refreshing cannot reconstruct observations the source never collected. Labeled CPI approximations are available using the BLS-described method; the official source gap remains recorded here.</p></section>`+
    alerts.details+
    `<details class="panel"><summary><strong>How freshness is assessed</strong></summary><p>Daily, weekly, monthly, and quarterly observations have different age budgets. Selected series use publication schedules and a grace period. A successful retrieval can still contain a stale observation or an unavailable comparison.</p><p>The entire snapshot expires after 36 hours. A passing data check does not forecast market outcomes, establish cybersecurity, or prove that alert delivery is active.</p></details>`;
}

function jstView(){
  const categories=[
    ['Real economy','Nominal GDP (local currency); real GDP per capita (PPP); real GDP per capita (index, 2005=100); real consumption per capita (index, 2006=100); investment-to-GDP ratio; population; unemployment rate; wages (index, 1990=100).'],
    ['International','Current account, imports, and exports (nominal, local currency); USD exchange rate (local currency/USD).'],
    ['Government','Government revenue and expenditure (nominal, local currency); public debt-to-GDP ratio.'],
    ['Money, prices, and interest rates','Narrow and broad money (nominal, local currency); short-term and long-term interest rates (nominal, percent per year); consumer prices (index, 1990=100).'],
    ['Credit data','Total loans to the non-financial private sector; mortgage loans to the non-financial private sector; total loans to households; total loans to business and corporate debt (nominal, local currency).'],
    ['House prices','House prices (index, 1990=100).'],
    ['Crisis dates','Systemic financial crisis (0–1 indicator).'],
    ['Rates of return','Equity total return, capital gain, dividend yield, and dividend return; housing total return, capital gain, rental yield, and rental return; government bond total return and bond rate; government bill rate; and total returns on risky assets, safe assets, and overall wealth. Nominal, local-currency data.'],
    ['Peg data','Peg and strict-peg indicators (0–1); peg type (base, peg, or float); peg base.'],
    ['Bank balance-sheet ratios','Capital ratio; loan-to-deposit ratio; noncore funding ratio.'],
  ];
  return intro('LONG-RUN GLOBAL DATA','Jordà–Schularick–Taylor Macrohistory Database','Explore the official database’s country coverage, variables, documentation, and citations. Mosaic links to the source; the dataset itself is not republished here.','Release 6 · annual · 18 economies')+
    '<section class="panel"><h2>Experimental analysis</h2><p>Explore Mosaic’s separately labeled <a href="?view=cycles">Cycles &amp; waves (experimental)</a> research plan and evidence status. No cycle tests have run. Any future findings will be historical, not live watch signals; no country series are hosted.</p></section>'+
    '<section class="panel source-notes"><h2>Open the official database</h2><p>The latest release described by the authors covers 18 advanced economies annually since 1870 and includes 48 real and nominal variables. Country and series coverage varies; consult the official documentation before comparing levels or treating the panel as complete.</p><p><a href="https://www.macrohistory.net/database/" target="_blank" rel="noopener noreferrer">Open the JST Macrohistory Database, downloads, and documentation</a> · <a href="https://www.macrohistory.net/app/download/9834516169/JST_documentationR6.pdf?t=1676279836" target="_blank" rel="noopener noreferrer">Read Release 6 documentation</a> · <a href="https://www.macrohistory.net/database/licence-terms/" target="_blank" rel="noopener noreferrer">Read the license terms</a></p><div class="notice">The database is offered under CC BY-NC-SA 4.0 for noncommercial use. Its authors expressly prohibit commercial data providers from integrating any part of it into their services or reselling it. This page links to the authors’ source and does not host their dataset. Obtain separate permission before adding database values or derived series to a commercial product.</div></section>'+
    '<section class="panel"><h2>Variables overview</h2><div class="grid-equal">'+categories.map(([title,description])=>'<article class="panel"><h3>'+esc(title)+'</h3><p>'+esc(description)+'</p></article>').join('')+'</div><p class="caption">Variable names and definitions follow the authors’ overview. Series units, sample periods, and construction methods are documented at the official source.</p></section>'+
    '<section class="panel source-notes"><h2>Citations</h2><p>Database: Òscar Jordà, Moritz Schularick, and Alan M. Taylor (2017), “Macrofinancial History and the New Business Cycle Facts,” <em>NBER Macroeconomics Annual 2016</em>, volume 31.</p><p>For rates of return: Òscar Jordà, Katharina Knoll, Dmitry Kuvshinov, Moritz Schularick, and Alan M. Taylor (2019), “The Rate of Return on Everything, 1870–2015,” <em>Quarterly Journal of Economics</em>, 134(3), 1225–1298.</p><p>For bank balance-sheet ratios: Òscar Jordà, Björn Richter, Moritz Schularick, and Alan M. Taylor (2021), “Bank capital redux: solvency, liquidity, and crisis,” <em>The Review of Economic Studies</em>, 88(1), 260–286.</p><p>Database page and documentation consulted December 13, 2026. The authors note that statistics may be revised; check the current release before reuse or analysis. <a href="https://www.macrohistory.net/database/">Citations and source materials</a></p></section>';
}

async function boomerView(){
  const portfolio=await load('portfolio');
  let dfa=null;
  if(catalog.boomer_cycle_schema===1){
    try{dfa=await load('boomer-source');}catch(e){rethrowViewError(e);}
  }
  const cohort=cohortSummary(dfa),phases=phaseComparison(portfolio),predictive=predictiveComparison(portfolio,dfa);
  const labels={netWorth:'Net worth',equities:'Corporate equities & mutual funds',realEstate:'Real estate',stocks:'Real US large-cap stocks',treasuries:'Real 10-year Treasury return',inflation:'Inflation'};
  const warnings=['The United States provides one Boomer cohort and one proposed regime transition. Historical associations do not establish causation.'];
  if(!cohort)warnings.push('Federal Reserve generation shares are unavailable or unverified in this snapshot. Direct cohort tests and the predictive comparison are withheld.');
  else {
    const now=new Date(),latest=cohort.latest;
    const lag=now.getUTCFullYear()*4+Math.floor(now.getUTCMonth()/3)-(latest.year*4+latest.quarter-1);
    if(lag>2)warnings.push('The DFA observation is more than two quarters behind the current calendar quarter. Treat it as historical, not current.');
  }
  if(!phases)warnings.push('The historical annual return sample is incomplete. Regime comparison withheld.');
  if(cohort&&!predictive)warnings.push('The predictive comparison does not have its required uninterrupted training and evaluation sample.');
  let html=intro('EXPERIMENTAL RESEARCH','Boomer cycle (experimental)','Does the Baby Boomer generation’s wealth accumulation and eventual retirement change asset markets and the economic regime? Test the idea against data, not a market-timing clock.')+
    '<section class="panel data-alerts" aria-label="Boomer research warnings"><h2>Data warnings first</h2><ul>'+warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul></section>'+
    answerPanel('The thesis is unproven. '+(cohort?'Generation wealth shares can track the proposed transition, but ownership shares are not sales. ':'Direct generation data are pending. ')+(phases?'The annual market history provides an initial regime comparison.':'No regime comparison is available.'),phases?.phases.at(-1).end||'')+
    '<div class="metrics">'+metric('Boomer wealth share',cohort?fmt(cohort.latest.netWorth,1)+'%':'Unavailable',cohort?period(cohort.latest)+' · Fed DFA':'Direct cohort test pending')+
    metric('Change over four quarters',cohort?fmt(cohort.metrics[0].yearChange,1)+' pp':'Unavailable','Net worth share; not net selling')+
    metric('Transition sample',phases?phases.phases.at(-1).n+' years':'Unavailable',phases?'2021–'+phases.phases.at(-1).end:'Annual observations')+
    metric('Prediction comparison',predictive?(predictive.modelRmse<predictive.baselineRmse?'Lower model error':'No model improvement'):'Pending','Revised-data expanding-window diagnostic')+'</div>';
  html+='<section class="panel"><h2>Are Boomers actually relinquishing ownership?</h2>';
  if(cohort){
    const chartPoints=cohort.points.map(p=>({...p,date:new Date(Date.UTC(p.year,p.quarter*3,0)).toISOString().slice(0,10)}));
    html+=keysHtml(['Net worth','Corporate equities & mutual funds','Real estate'])+
      plot(['netWorth','equities','realEstate'].map((key,i)=>line(chartPoints,key,labels[key],palette[i])),{xaxis:{type:'date',autorange:true},yaxis:{title:'Share of US household total (%)'}},false,false,'Boomer shares of household net worth, corporate equities and real estate')+
      table(cohort.metrics.map(v=>({Measure:labels[v.key],'Latest (%)':v.latest,'Peak (%)':v.peak,'Peak period':v.peakPeriod,'From peak (pp)':v.fromPeak,'Four-quarter change (pp)':v.yearChange})))+
      '<p class="caption">Latest observation '+esc(period(cohort.latest))+' · retrieved '+esc(date(dfa.retrieved))+'. Share declines can arise from valuation changes, inheritance, household composition or other generations accumulating faster. They cannot by themselves demonstrate liquidation.</p>'+
      '<div class="download-row">'+download('Download generation-share history',cohort.points,'mosaic-boomer-shares.csv')+'</div>';
  }else html+=empty('Direct cohort observations unavailable. No values or inferred trend are shown.');
  html+='</section><section class="panel"><h2>Did market behavior change after 2020?</h2>';
  if(phases){
    const keys=['stocks','treasuries','inflation'];
    html+=keysHtml(keys.map(k=>labels[k]))+
      plot(keys.map((key,i)=>({x:phases.phases.map(p=>p.label),y:phases.phases.map(p=>100*p[key]),name:labels[key],type:'bar',marker:{color:palette[i]},hovertemplate:'%{y:.2f}%<extra>%{fullData.name}</extra>'})),{barmode:'group',xaxis:{type:'category',autorange:true},yaxis:{title:'Annualized (%)'}},false,false,'Annualized equity, Treasury and inflation rates by thesis window')+
      table(phases.phases.map(p=>({Period:p.start+'–'+p.end,Phase:p.label,Years:p.n,'Real stocks (%)':100*p.stocks,'Real Treasuries (%)':100*p.treasuries,'Inflation (%)':100*p.inflation})))+
      '<h3>Transition versus compact: historical placebo windows</h3>'+table(phases.outcomes.map(p=>({Measure:labels[p.key],'Change (pp)':100*p.delta,'Historical percentile':p.percentile,'Earlier matched windows':p.windows})))+
      '<p class="caption">Real returns use (1 + nominal return) / (1 + CPI inflation) − 1. Annualized rates are geometric. Percentile is the share of earlier, overlapping matched windows with equal or lower change, not a p-value. A high or low rank cannot identify a demographic effect. The 2021+ sample is short and contains the pandemic aftermath and rate shock.</p>';
  }else html+=empty('Verified annual return history is unavailable or incomplete.');
  html+='</section><section class="panel"><h2>Does cohort wealth improve a return prediction?</h2>';
  if(predictive){
    const pp=predictive.predictions;
    html+='<div class="metrics">'+metric('Demographic model RMSE',fmt(100*predictive.modelRmse,2)+' pp','Lower is better')+metric('Historical mean RMSE',fmt(100*predictive.baselineRmse,2)+' pp','Same training and evaluation years')+metric('Evaluation',pp[0].year+'–'+pp.at(-1).year,pp.length+' annual observations')+'</div>'+
      keysHtml(['Actual real stocks','Demographic model','Historical mean'])+
      plot(['actual','model','baseline'].map((key,i)=>line(pp.map(p=>({...p,[key]:100*p[key]})),key,['Actual real stocks','Demographic model','Historical mean'][i],palette[i])),{xaxis:{type:'linear',autorange:true},yaxis:{title:'Annual real return (%)'}},false,false,'Annual actual and model real stock returns versus historical mean')+
      '<p class="caption">Latest training coefficient: '+esc(fmt(100*predictive.lastBeta,2))+' return percentage points per percentage-point change in lagged Boomer wealth share. '+(predictive.modelRmse<predictive.baselineRmse?'The demographic model has lower error in this sample only.':'The demographic model did not beat the historical average in this sample.')+' No real-time out-of-sample claim: the DFA is revised and interpolated, and the evaluation history predates this research plan.</p>'+
      '<div class="download-row">'+download('Download prediction evaluation',pp,'mosaic-boomer-prediction.csv')+'</div>';
    const errors=errorRows(pp);
    if(errors.length)html+='<h3>How far off was each estimate?</h3>'+
      '<p class="caption">Shorter bars mean smaller absolute errors in real stock returns. Each estimate uses earlier years only. The summary above gives larger misses more weight through RMSE.</p>'+
      keysHtml(['Demographic model','Historical mean'],[palette[1],palette[2]])+
      plot(['Model error (pp)','Mean error (pp)'].map((key,i)=>({type:'bar',name:['Demographic model','Historical mean'][i],
        x:errors.map(r=>r.Year),y:errors.map(r=>r[key]),marker:{color:palette[i+1]},
        hovertemplate:'%{y:.2f} pp<extra>%{fullData.name}</extra>'})),
        {barmode:'group',xaxis:{type:'category',nticks:6},yaxis:{title:{text:'Absolute error (pp)'},rangemode:'tozero'}},
        false,false,'Absolute annual errors of the demographic model and historical mean')+
      '<details><summary>Annual errors and training years</summary>'+table(errors)+
      download('Download annual errors',errors,'mosaic-boomer-errors.csv')+'</details>';
  }else html+=empty('Pending verified cohort history and the locked minimum sample. No predictive result is shown.');
  html+='</section><section class="panel"><h2>What would weaken the thesis?</h2><ul><li>Wealth shares do not fall persistently, or asset sales are offset by younger households, institutional investors or foreign capital.</li><li>The regime change is explained by inflation, monetary policy, valuation, productivity or fiscal policy without demographic variables.</li><li>Lagged cohort measures fail to improve forecasts relative to simple benchmarks, or results disappear in other aging countries or after excluding crisis years.</li></ul><p>Further tests (not run): actual net transactions and inheritances; housing inventory and affordability; inflation and real rates; monetary/fiscal response; a country panel with age-adjusted and time controls.</p></section>'+
    '<details class="panel"><summary>Locked specifications, sources and limitations</summary><p>Version 1 · December 21, 2026. Baby Boomers are the 1946–1964 birth cohort; 2011 and 2029 are the years its earliest and latest birth cohorts turn 65, not retirement dates. The paper describes a possible post-2020 transition; the compact window is fixed at 1987–2020, with 1946–1986 for context. These dates are historical hypotheses chosen after the events, not independent holdout evidence. No fixed-period cycle is fitted.</p><p>The Fed DFA uses the generation of the household reference person and estimates quarterly distribution from Financial Accounts and Survey of Consumer Finances; interpolation, extrapolation and revisions limit interpretation. Corporate equities and mutual fund shares are not all retirement equity exposure. Real estate is not a count of listed homes.</p><p>Predictive diagnostic: expanding-window OLS with intercept for annual real equity returns on the change in Boomer net worth share from Q4 of t−3 to Q4 of t−2, compared to the training mean. Minimum 15 training observations; fixed 2015 start and minimum 10 evaluation years. Both models exclude target-year and later returns. RMSE is descriptive; vintage data and independent prospective evidence are required.</p><p><a href="'+THESIS+'" target="_blank" rel="noopener noreferrer">Istari Capital: The Boomer Bubble</a> · <a href="https://www.federalreserve.gov/releases/z1/dataviz/dfa/" target="_blank" rel="noopener noreferrer">Federal Reserve DFA methodology</a> · <a href="'+DFA_SOURCE+'" target="_blank" rel="noopener noreferrer">Federal Reserve generation-share CSV</a> · <a href="https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html" target="_blank" rel="noopener noreferrer">Damodaran’s historical returns</a> · <a href="https://www.nber.org/papers/w6774" target="_blank" rel="noopener noreferrer">Poterba: counterevidence on asset returns</a>.</p><p>Economic and financial research only; no investment recommendation, live risk signal, or market forecast. <a href="https://github.com/jasonnees/mosaic-intelligence-public/blob/main/docs/BOOMER_CYCLE_RESEARCH.md">Read the research protocol.</a></p></details>';
  return html+studies.boomer(dfa,cohort);
}

async function cyclesView(){
  let payload=null;
  try{payload=await load('cycles-source-audit');}catch(e){rethrowViewError(e);}
  const audit=verifiedJstAudit(payload);
  let portfolio=null;
  try{portfolio=await load('portfolio');}catch(e){rethrowViewError(e);}
  const rows=[
    {question:'Can we reproduce the published link between credit growth and banking crises?',Test:'Replicate the published credit-growth crisis specification on its documented sample; then use it as a locked benchmark.',Result:'Not run. The calibration and empirical tests are pending.',Verdict:'Pending'},
    {question:'Do financial conditions recur, and how long do they last?',Test:'Estimate country-year states from six predeclared composites using a duration-aware regime model; fit only on training data.',Result:'Not run. No states or duration estimates are published.',Verdict:'Pending'},
    {question:'Do countries move together?',Test:'Measure the share of countries in each state, with country and time-block uncertainty.',Result:'Not run. Cross-country synchronization has not been estimated.',Verdict:'Pending'},
    {question:'Does knowing the financial state add information beyond credit growth?',Test:'Expanding-window crisis-risk and forward-real-return comparisons; report AUC, Brier score, calibration, and block-bootstrap intervals.',Result:'Not run. No forecast or performance claim is available.',Verdict:'Pending'},
    {question:'Is there evidence of a regular rhythm?',Test:'Growth rates and one-sided filtered composites against simulated AR(1) nulls, with adjustment for all scanned periods.',Result:'Not run. No cycle period is assumed or selected.',Verdict:'Pending'},
    {question:'Do waves change in length or strength?',Test:'Wavelet sensitivity and turning-point durations/amplitudes for credit and house prices; compare with predeclared medium-term benchmarks.',Result:'Not run. No wavelet or turning-point estimates are published.',Verdict:'Pending'},
    {question:'Are crises more common in some phases?',Test:'Compare crisis-phase clustering with a memoryless benchmark and test whether elapsed time changes crisis hazard.',Result:'Not run. Crisis chronology has not been folded onto estimated phases.',Verdict:'Pending'},
  ];
  const warnings=[];
  if(!audit)warnings.push(payload==null?'The JST coverage audit is unavailable. Sample details are withheld.':'The audit does not match the pinned Release 6 source or is incomplete. Sample details are withheld.');
  else{
    const incomplete=(audit.coverage_by_variable||[]).filter(v=>v.coverage_share<1).length;
    if(incomplete)warnings.push(`Uneven coverage: ${incomplete} of ${audit.jst_variable_count} measures have gaps. Explore coverage by measure below.`);
  }
  const sourceDetails=audit?`<details class="panel"><summary>Source coverage and build verification</summary><div class="metrics">${metric('Sample',`${audit.first_year}–${audit.last_year}`,`${audit.distinct_years} distinct annual observations`)}${metric('Economies',audit.country_count,'Country identifiers in workbook')}${metric('Country-years',fmt(audit.row_count,0),`${audit.duplicate_country_year_rows} duplicate country-year rows`)}${metric('Variables',audit.jst_variable_count,'Documented analytical fields')}</div><p class="caption">Source SHA-256: <code class="jst-digest">${esc(audit.sha256)}</code> · source review ${esc(audit.consulted)} · raw workbook is not published.</p></details>`:'<details class="panel"><summary>Source coverage and build verification</summary><p>Awaiting the pinned build-time JST audit. No assumed endpoints are presented as verified.</p></details>';
  const warningPanel=`<p class="cycle-warning data-alerts" role="region" aria-label="JST data warnings"><strong>JST data</strong> · ${esc(warnings.join(' ')||'Coverage varies across series. Check the source review below.')}</p>`;
  const html=intro('EXPERIMENTAL RESEARCH','Cycles & waves (experimental)','Do financial booms repeat on a schedule? Compare Samuel Benner’s calendar with U.S. history and explore the international credit study.')+
    bennerPanel()+warningPanel+
    `<section class="panel cycles-summary"><div class="eyebrow">JST Macrohistory · International study</div>
      <h2>Do financial conditions recur across countries?</h2>
      <p><strong>${rows.filter(row=>row.Verdict!=='Pending').length} of ${rows.length} tests run.</strong> ${audit?`The Release 6 sample is verified. It spans ${audit.country_count} economies from ${audit.first_year}–${audit.last_year}. Automated source check · ${esc(audit.consulted)}.`:'Sample · Unavailable until the source check passes.'} No cycle findings are available yet.</p>
      <p>First we will try to reproduce a published study of credit growth and banking crises. The Benner comparison above uses different data and does not count toward these tests.</p>
      <div class="cycle-questions">${rows.map(row=>`<details><summary>${esc(row.question)} <span>${esc(row.Verdict)}</span></summary><p>${esc(row.Test)}</p><p class="caption">${esc(row.Result)}</p></details>`).join('')}</div>
      <p class="caption"><a href="https://github.com/jasonnees/mosaic-intelligence-public/blob/main/docs/CYCLES_WAVES_PREREGISTRATION.md">Read the preregistered plan</a> · <a href="?view=regimes">Compare U.S. returns by growth and inflation</a></p>
    </section>`+coveragePanel(audit)+sourceDetails+
    '<section class="panel"><h2>What the data can and cannot test</h2><div class="grid-equal">'+
      '<article class="panel"><h3>Annual timing</h3><p>Annual observations can distinguish broad multi-year regimes. They cannot establish turning points to the day or month, and dating rules will be reported with uncertainty.</p></article>'+
      '<article class="panel"><h3>Finite horizon</h3><p>A finite annual panel can contain only a limited number of independent financial waves. Usable observations vary by country and variable; sample endpoints and counts are shown above only when the pinned coverage audit is available.</p></article>'+
      '<article class="panel"><h3>Shared shocks</h3><p>The world wars and Depression affect multiple countries together. Countries are not independent replications; resampling will preserve country clustering and common time blocks.</p></article>'+
      '<article class="panel"><h3>Country selection</h3><p>The panel covers advanced economies and omits large emerging economies, including China. Findings will not be generalized to all countries or to current conditions.</p></article>'+
    '</div><p class="caption">Coverage varies by country and variable; each estimate will report the usable sample and missing-data rules.</p></section>'+
    '<section class="panel"><h2>Predeclared framework</h2><ol>'+
      '<li><strong>Six composites:</strong> credit and leverage; asset valuation and returns; real activity; external balance and exchange-rate regime; fiscal and monetary stance; bank balance-sheet fragility. The crisis dummy is an outcome, never a predictor. Definitions, transformations, and missing-data rules are locked in the research plan.</li>'+
      '<li><strong>Three descriptive horizons:</strong> short wave (2–8 years), medium wave (8–32 years), and slow trend. The trend is descriptive. These are analysis bands, not a claim that a clock exists.</li>'+
      '<li><strong>Variable-duration states:</strong> a duration-aware regime model estimates states from training data only. One-sided estimation prevents future observations from entering a historical reading; state labels are interpreted after estimation.</li>'+
      '<li><strong>Global synchronization:</strong> report the share of countries in each state, with uncertainty that accounts for shared time shocks.</li>'+
      '<li><strong>Outcomes:</strong> crisis frequency and forward real equity, housing, bond, and bill returns, plus drawdowns where coverage supports them. Results are ranges and historical associations, never point forecasts.</li>'+
    '</ol><p>The research plan is versioned in the repository before the workbook is analyzed. Each attempted specification will be logged, including unsuccessful and null runs.</p></section>'+
    '<section class="panel"><h2>Validation and robustness</h2><ul>'+
      '<li>First reproduce the published Schularick–Taylor credit-growth crisis result on its original sample and specification. If the benchmark cannot be reproduced, no new cycle result will be treated as credible.</li>'+
      '<li>Compare crisis prediction with lagged credit growth alone and the unconditional crisis rate. Use an expanding window, AUC, Brier score, calibration, and country/time-block bootstrap intervals.</li>'+
      '<li>For spectral claims, compare with simulated AR(1) red-noise series and adjust for the number of periods scanned. Use growth rates and one-sided filters; do not use the two-sided HP filter as the primary cycle detector.</li>'+
      '<li>Repeat the locked analysis without war years, split at 1945, excluding the United States, and leaving one country out. The held-out evaluation begins in 1975; no post-hoc changes to that holdout are allowed.</li>'+
      '<li>JST contains no sentiment series. Credit booms and compressed risk premia are possible financial proxies, not direct measures of psychology.</li>'+
    '</ul></section>'+
    '<section class="panel source-notes"><h2>Source, license, and citations</h2><p>The JST Release 6 source describes 18 advanced economies, annual observations since 1870, and 48 variables. The build checks the pinned workbook and counts analytical variables after excluding identifiers and auxiliary fields. The audit status above reports whether its coverage metadata is available and valid. Raw files and country-level series are not published here; only derived statistics that meet the license terms may be reported.</p><p>The authors license the data CC BY-NC-SA 4.0 for noncommercial use and require adaptations to be shared under the same terms. Mosaic Income is a personal, noncommercial site. This analysis and its derived outputs will carry the same license and attribution.</p><ul>'+
      '<li><a href="https://www.macrohistory.net/database/" target="_blank" rel="noopener noreferrer">Jordà–Schularick–Taylor Macrohistory Database, Release 6, variables, and required citations</a></li>'+
      '<li><a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener noreferrer">Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International</a></li>'+
      '<li>Òscar Jordà, Moritz Schularick, and Alan M. Taylor (2017), “Macrofinancial History and the New Business Cycle Facts,” <em>NBER Macroeconomics Annual 2016</em>, 31.</li>'+
      '<li><a href="https://www.nber.org/papers/w15512" target="_blank" rel="noopener noreferrer">Moritz Schularick and Alan M. Taylor (2012), “Credit Booms Gone Bust: Monetary Policy, Leverage Cycles, and Financial Crises, 1870–2008,” <em>American Economic Review</em>, 102(2), 1029–1061.</a></li>'+
      '<li>Òscar Jordà et al. (2019), “The Rate of Return on Everything, 1870–2015,” <em>Quarterly Journal of Economics</em>, 134(3), 1225–1298.</li>'+
      '<li>Òscar Jordà, Björn Richter, Moritz Schularick, and Alan M. Taylor (2021), “Bank Capital Redux: Solvency, Liquidity, and Crisis,” <em>Review of Economic Studies</em>, 88(1), 260–286.</li><li><a href="https://www.bis.org/publications/aer-2018/stronger-expansion-how-make-it-last" target="_blank" rel="noopener noreferrer">BIS, “A stronger expansion: how to make it last” (2018), medium-term financial-cycle bands.</a></li><li><a href="https://www.nber.org/papers/w23429" target="_blank" rel="noopener noreferrer">James D. Hamilton (2017), “Why You Should Never Use the Hodrick–Prescott Filter,” NBER Working Paper 23429.</a></li>'+
    '</ul><p><strong>Original JST source consultation date:</strong> December 13, 2026. The source is revised. The build pins SHA-256 <code class="jst-digest">'+esc(JST_SHA256)+'</code>; the build stops if the source changes until the new release is reviewed. <a href="?view=jst">See the database guide and full variable overview</a>.</p></section>';
  return {html,audit,portfolio};
}

// protectPortwatchSnapshot has already removed every old shipping observation.
// The single disclosure links to the publisher. Preserve the complete inventory
// and the failed shipping quorum in the source details and exported data.
function macroIssue(source){
  return source.status!=='current'&&!(source.id?.startsWith('portwatch:')&&source.retrieval_status==='withheld'&&source.status==='unavailable');
}
function portwatchNotice(){
  return '<p class="status-line" data-portwatch-hold><strong>Shipping data paused.</strong> All eight routes are excluded from watch checks. '+esc(PORTWATCH_REASON)+' <a href="'+PORTWATCH_DATASET+'" target="_blank" rel="noopener noreferrer">IMF PortWatch dataset</a> · <a href="'+PORTWATCH_TERMS+'" target="_blank" rel="noopener noreferrer">IMF terms</a>.</p>';
}

function macroReading(s){
  if(s.change_30d_pct!=null||s.change_90d_pct!=null)return (s.change_30d_pct==null?'':fmt(s.change_30d_pct,1)+'% in 30 days')+(s.change_30d_pct!=null&&s.change_90d_pct!=null?' · ':'')+(s.change_90d_pct==null?'':fmt(s.change_90d_pct,1)+'% in 90 days');
  if(s.id&&s.id.startsWith('chokepoint'))return 'Publication and acquisition paused';
  if(s.id==='global_surface_air_temperature')return fmt(s.seven_day_mean_anomaly_c,2)+' °C over the 1991–2020 reference';
  if(s.id==='treasury_auction_results')return (s.latest_high_yield_pct==null?'Yield unavailable':fmt(s.latest_high_yield_pct,3)+'% high yield')+' · '+(s.latest_bid_to_cover_ratio==null?'bid-to-cover unavailable':fmt(s.latest_bid_to_cover_ratio,2)+' bid-to-cover');
  if(s.id==='us_federal_debt')return s.total_public_debt==null?'Debt reading unavailable':'$'+fmt(s.total_public_debt/1e12,2)+'T total federal debt';
  if(s.id==='us_tic_country_holdings')return s.data_status!=='current'||!Number.isFinite(s.grand_total_billions)?'Current holdings unavailable':'$'+fmt(s.grand_total_billions/1000,2)+'T foreign Treasury holdings';
  if(s.id==='us_tic_flows')return s.total_net_inflows_millions==null?'Flow reading unavailable':'$'+fmt(s.total_net_inflows_millions/1000,1)+'B net inflows';
  if(s.id&&(s.id.startsWith('us_exports')||s.id.startsWith('us_imports')))return s.value_millions==null?'Trade reading unavailable':'$'+fmt(s.value_millions/1000,1)+'B monthly';
  if(s.latest!=null)return fmt(s.latest,3)+' '+(s.quote||'');
  return 'No current reading';
}
function macroSignalCard(s){
  const status=s.id?.startsWith('chokepoint')?'Acquisition and publication paused':s.id==='us_tic_country_holdings'&&s.data_status!=='current'?'Needs an update':s.status==='watch'?'Watch active':s.status==='no signal'?'No threshold crossed':s.status==='context'?'Context only':'Needs an update';
  const cls=s.id==='us_tic_country_holdings'&&s.data_status!=='current'?'stale':s.status==='watch'?'watch':['no signal','context'].includes(s.status)?'fresh':'stale';
  return '<article class="macro-signal-card" data-signal-id="'+esc(s.id)+'"><div class="macro-signal-top"><h3>'+esc(s.name)+'</h3><span class="badge '+cls+'">'+status+'</span></div><strong>'+esc(macroReading(s))+'</strong><p class="caption">Observed '+esc(s.observed_at||'date unavailable')+' · '+esc(s.id?.startsWith('chokepoint')?'source permission unverified':s.data_status==='current'?'source current':'source needs an update')+'</p><details><summary>Watch rule and limits</summary><p>'+esc(s.rule||'Context only; no alert threshold is assigned.')+'</p>'+(s.rule_type?'<p class="caption">'+esc(s.rule_type)+'</p>':'')+'</details></article>';
}
function directLine(points,key,label,color){
  return {...line(points,key,label,color),mode:'lines+text',text:points.map((p,i)=>i===points.length-1?label:''),textposition:'middle right',textfont:{size:11,color:color}};
}

function archivedReadings(ids){
  const rows=ids.map(id=>historicalReading(catalog,id)).filter(Boolean);
  if(!rows.length)return '';
  return '<aside class="reading-archive" aria-label="Historical readings"><h3>Earlier readings</h3>'+
    '<p>The latest update was unavailable. These archived values are excluded from current signals and comparisons.</p>'+
    rows.map(r=>'<p><strong>'+esc(r.label)+' · '+fmt(r.value,r.id.startsWith('BOPT')?0:2)+'</strong> '+esc(r.unit)+
      '<br>Observation '+esc(r.observed)+' · retrieved '+esc(r.retrieved.slice(0,10))+' UTC · <a href="https://fred.stlouisfed.org/series/'+r.id+'">'+esc(r.publisher)+' via FRED ('+r.id+')</a></p>').join('')+'</aside>';
}

async function realDollarPanel(healthOnly=false){
  const heading='<section class="panel" aria-label="Real broad U.S. dollar history"><h2>How strong is the real broad U.S. dollar relative to its history?</h2>';
  const attribution='<p class="caption">Source: <a href="https://fred.stlouisfed.org/series/RTWEXBGS">Board of Governors via FRED (RTWEXBGS)</a> · public domain, citation requested. <a href="https://www.federalreserve.gov/releases/H10/summary/default.htm">Federal Reserve H.10 index definitions</a>. Monthly observations may be revised.</p>';
  try{
    const data=await load('real-dollar-index'),r=realDollarSummary(data,catalog);
    let html=heading;
    if(r.snapshot==='unverified'||r.snapshot==='expired')html+=notice('Published snapshot is expired or its timing is unverified; readings are not current.');
    if(r.status==='unavailable')return html+notice(r.reason)+(!data.points?.length&&data.error&&r.snapshot?archivedReadings(['RTWEXBGS']):'')+attribution+'</section>';
    if(r.status==='late')html+=notice('Past update window. The latest nonmissing observation is '+r.age+' days old; historical readings are not current.');
    if(r.latest.value===null)html+=notice('The most recent reference month is missing. No earlier level is substituted.');
    if(r.missing||!r.benchmark&&r.status==='partial')html+=notice('Historical benchmark incomplete: '+r.missing+' missing month(s) in the returned history, or less than 13 months of coverage. Percentile and median withheld.');
    if(r.prior?.value==null)html+=notice('The exact twelve-month comparison month is unavailable; no substitute is used.');
    html+='<p class="caption">Latest returned reference month: '+month(r.latest.date)+' · '+r.referenceAge+' days since the reference-month start'+(r.latestActual.date!==r.latest.date?' · last nonmissing observation '+month(r.latestActual.date)+' ('+r.age+' days old)':'')+' · monthly, not seasonally adjusted. Age budget: 70 days, not a verified release calendar.</p>';
    if(healthOnly)return html+'<p>Source retrieved '+date(data.retrieved)+'. <a href="?view=macro">Open real dollar history</a>.</p>'+attribution+'</section>';
    html+='<p>Trade-weighted dollar index against major U.S. trading partners, adjusted using consumer price indexes. A high rank describes relative historical dollar strength; it is not a fair-value, purchasing-power parity, or return forecast.</p>';
    html+='<div class="metrics">'+metric('Real broad dollar index',fmt(r.latest.value,2),r.snapshot==='within-window'&&r.status!=='late'?'Index Jan 2006=100':'Historical / not current')+
      metric('Prior-months median',fmt(r.benchmark?.median,2),r.benchmark?r.benchmark.n+' monthly observations':'Benchmark unavailable')+
      metric('Historical percentile',fmt(r.benchmark?.percentile,1),r.benchmark?'Higher = stronger relative to own history':'Benchmark unavailable')+
      metric('12-month change',r.yearChange===null?'—':fmt(r.yearChange,2)+'%',r.prior?month(r.prior.date)+' compared with '+month(r.latest.date):'Exact base unavailable')+'</div>';
    if(r.benchmark)html+='<p class="caption">Fixed benchmark: '+month(r.benchmark.start)+'–'+month(r.benchmark.end)+' · '+r.benchmark.n+' monthly observations; excludes the latest returned month.</p>';
    html+=plot([line(data.points,'value','Real broad dollar index')],{xaxis:{type:'date'},yaxis:{title:{text:'Index (Jan 2006=100)'}},height:280},false,true,'Monthly real broad U.S. dollar index history');
    html+='<details><summary>Comparison method</summary><p>The chart follows the History dropdown. The benchmark always uses the complete prior-month history since January 2006, regardless of the history dropdown. Percentile counts observations below the latest level plus half of ties, divided by the number of prior observations. The 12-month percentage change uses the actual index observation in the same reference month one year earlier. No gaps are filled; the benchmark is withheld when any month is missing. Index weights and published values may be revised; historical comparisons use the latest available vintage and do not measure fundamental currency fair value.</p></details>';
    return html+attribution+'</section>';
  }catch(e){rethrowViewError(e);return heading+notice('Official real dollar history unavailable or belongs to another release.')+attribution+'</section>';}
}

function flowAtlasCallout(){
  return '<section class="panel flow-callout"><div><h2>Follow the money</h2><p>Explore capital flows, U.S. trade, and foreign Treasury holdings through proportional diagrams.</p></div><a class="flow-link" href="?view=flows">Open the flow atlas <span aria-hidden="true">→</span></a></section>';
}

async function flowAtlasView(){
  let html=intro('FINANCIAL CONNECTIONS','Flow atlas','Explore the federal budget, international trade, capital flows and Treasury holdings. Band width represents the reported dollar amount.');
  let payload;
  try{payload=await load('macro-watch');}
  catch(e){rethrowViewError(e);return html+notice('The Macro Watch snapshot could not be verified. Check for an update and try again.');}
  const atlas=flowAtlas(payload,catalog);
  atlas.budget=budgetFlow(payload,catalog,state.budgetPeriod);
  const panels=[
    ['tic','Cross-border capital flows','Treasury TIC net private and official portfolio flows'],
    ['trade','U.S. trade with the world','BEA imports and exports of goods and services'],
    ['holdings','Who holds U.S. Treasuries abroad?','Treasury TIC Table 5 month-end holdings'],
    ['budget','U.S. federal budget','U.S. Treasury · Monthly Treasury Statement, tables 3 and 9'],
  ];
  const unavailable=panels.filter(([id])=>!atlas[id]);
  if(unavailable.length)html+=notice('Unavailable, out-of-date or unreconciled: '+unavailable.map(([,title])=>title).join('; ')+'. These exhibits are withheld rather than estimated.');
  html+='<div class="flow-atlas-grid">';
  for(const [id,title,source] of panels){
    const model=atlas[id];
    if(!model){html+='<section class="panel flow-panel" data-flow="'+id+'"><h2>'+esc(title)+'</h2>'+empty('No verified current diagram is available.')+'<p class="caption">'+esc(source)+'</p></section>';continue;}
    const dateLabel=id==='holdings'?date(model.period):month(model.period);
    const rows=model.rows.map(([measure,value])=>({Measure:measure,'Amount ($ billions)':fmt(value,3)}));
    const exportRows=model.rows.map(([measure,value])=>({Measure:measure,'Amount ($ billions)':value,Observation:model.period,Period:model.kind,Source:model.sources.map(s=>s.label+' '+s.url).join('; '),Retrieved:catalog.generated}));
    const chart=model.links.length?'<div class="flow-chart-scroll" role="region" aria-label="'+esc(title+' diagram; scroll horizontally if needed')+'" tabindex="0">'+
      plot([sankeyTrace(model,esc)],{height:id==='budget'?530:id==='holdings'?420:300,margin:{l:24,r:24,t:16,b:16},hovermode:'closest',font:{family:'-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',size:13,color:'#213348'},xaxis:{visible:false},yaxis:{visible:false}},false,false,title+' · '+model.kind+' · '+dateLabel)+
      '</div>':empty('All reported components are zero for this period.');
    html+='<section class="panel flow-panel" data-flow="'+id+'">'+
      '<div class="flow-panel-heading"><div><p class="flow-meta">'+esc(model.kind)+' · '+esc(dateLabel)+'</p><h2>'+esc(title)+'</h2><p class="caption">'+esc(model.subtitle)+'</p></div>'+
      '<div class="flow-stat"><span>'+esc(model.summary.label)+'</span><strong>$'+fmt(model.summary.value,model.summary.value>=100?1:3)+'B</strong></div></div>'+
      (id==='budget'?'<label class="field">Budget period<select id="budget-period"><option value="month">Monthly</option><option value="fytd" '+(state.budgetPeriod==='fytd'?'selected':'')+'>Fiscal year to date</option></select></label>':'')+
      chart+'<p class="caption flow-note">' +esc(model.note)+'</p>'+
      '<details class="flow-data"><summary>View values and export data</summary>'+table(rows)+'<div class="download-row">'+download('Download diagram data',exportRows,'mosaic-'+id+'-flow.csv')+'</div></details>'+
      '<p class="caption flow-source">Source: '+model.sources.map(s=>'<a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.label)+'</a>').join(' · ')+' · Snapshot retrieved '+esc(date(catalog.generated))+'.</p></section>';
  }
  return html+'</div><p class="caption">The diagrams use the latest verified observation for each source; periods may differ across exhibits. Values may be revised. <a href="?view=macro">See source freshness and the historical charts in Global Macro Watch.</a></p>';
}

function currencyHeatmapPanel(data,sources,signals){
  const model=currencyHeatmap(data,catalog,sources,signals);
  const rows=model.rows,values=currencyHeatmapRows(model);
  let html='<section class="panel" data-currency-heatmap><h2>Currency movement heatmap</h2>';
  html+='<p class="caption">Percentage change in each USD reference cross-rate over approximately 30 or 90 calendar days. A positive value means the quoted currency units per USD increased. The USD* row is the EUR-per-USD reference. Color is direction and magnitude, not risk or a return forecast.</p>';
  if(!model.available)html+=notice('No current, verified currency comparisons are available. Missing or unverified readings never appear as zero.');
  else{
    html+='<p class="caption">'+model.available+' of '+model.total+' comparisons verified. Blue indicates a decrease; amber indicates an increase. Both columns share the same symmetric color scale. Blank cells are unavailable. The dates and source observations, not History, determine this exhibit.</p>';
    if(model.available<model.total)html+=notice('Some comparisons are unavailable or unverified; inspect dates and status in the table below.',true);
    const labels=rows.map(r=>r.code==='USD'?'USD*':r.code);
    html+=plot([{type:'heatmap',x:['30 days','90 days'],y:labels,z:rows.map(r=>r.cells.map(c=>c.value)),
      zmin:-model.magnitude,zmax:model.magnitude,zmid:0,colorscale:[[0,'#93b8d0'],[0.5,'#f7f7f7'],[1,'#efba79']],
      showscale:false,hoverongaps:false,xgap:3,ygap:3,text:rows.map(r=>r.cells.map(c=>c.value===null?'':(c.value>0?'+':'')+fmt(c.value,1)+'%')),
      texttemplate:'%{text}',textfont:{size:12,color:'#213348'},
      customdata:rows.map(r=>r.cells.map(c=>c.value===null?'Unavailable':c.from+' to '+c.to+' · '+r.quote)),
      hovertemplate:'%{y} · %{x}<br>%{text}<br>%{customdata}<extra></extra>'}],
      {height:Math.max(350,rows.length*31+96),margin:{t:18,r:12,b:50,l:68},plot_bgcolor:'#e8edf2',
      hovermode:'closest',xaxis:{type:'category',autorange:true,side:'top',fixedrange:true},yaxis:{type:'category',autorange:'reversed',fixedrange:true}},
      false,false,'Signed currency reference-rate changes, 30 and 90 days');
  }
  html+='<details><summary>View all currency values, source dates and download</summary>'+
    '<p class="caption">Actual observation and comparison dates are listed separately for each usable cell. The comparison starts at the most recent observed rate on or before the calendar target (within five days); rows may use different dates. The source age and ECB fixing calendar must both pass. No cross-rate is substituted.</p>'+
    table(values)+'<div class="download-row">'+download('Export currency heatmap values',values,'currency-heatmap.csv')+'</div></details>';
  return html+'<p class="caption">Source: <a href="https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A" target="_blank" rel="noopener noreferrer">European Central Bank (ECB) daily euro reference rates</a>, USD-normalized by Mosaic from matched same-day ECB reference rates. The currency-specific series links and comparison dates are in the table and CSV.</p></section>';
}

async function macroWatchView(){
  let data;
  try{data=await load('macro-watch');}catch(e){rethrowViewError(e);return intro('GLOBAL CONDITIONS','Global Macro Watch','Monitor currency pressure, maritime disruption, and global temperature anomalies with source dates and freshness shown for every feed.')+portwatchNotice()+notice(e instanceof ReleaseMismatch?e.message:'The macro-watch snapshot could not be loaded. Check the data refresh and try again.')+(e instanceof ReleaseMismatch?'<button id="retry">Try again</button>':'');}
  const snapshotExpired=expiry(catalog);
  const sources=(data.sources||[]).map(s=>{
    const age=s.latest_observation?Math.floor((Date.now()-Date.parse(`${s.latest_observation}T00:00:00Z`))/86400000):null;
    const observationStatus=s.status==='unavailable'||s.status==='invalid'?s.status:snapshotExpired||age==null||!Number.isFinite(age)?'late':age<0?'invalid':age>s.freshness_budget_days?'late':'current';
    const publication=s.id?.startsWith('currency:')?assessPublication(s):{};
    const status=observationStatus==='current'&&publication.publication_status?publication.publication_status:observationStatus;
    return {...s,...publication,observation_status:observationStatus,age_days:age,status};
  });
  const freshById=new Map(sources.map(s=>[s.id,s.status]));
  const signals=[...(data.watches?.currencies||[]),...(data.watches?.shipping||[]),...(data.watches?.climate||[]),...(data.watches?.sovereign_debt||[]),...(data.watches?.capital_flows||[]),...(data.watches?.trade||[])].map(s=>{const sourceStatus=freshById.get(s.source_id)||'unavailable';const fresh=sourceStatus==='current';return {...s,data_status:sourceStatus,status:s.status==='context'?'context':fresh&&['watch','no signal'].includes(s.status)?s.status:'not evaluated'};});
  const current=sources.filter(s=>s.status==='current').length;
  const statText=s=>s.status==='current'?'Current':s.status==='late'?'Late':s.status==='invalid'?'Invalid metadata':s.status==='expected_release_missing'?'Expected ECB fixing missing':s.status==='snapshot_behind'?'Snapshot behind ECB deadline':'Unavailable';
  const publicationLabel=status=>status==='expected_release_missing'?'Expected fixing missing':status==='snapshot_behind'?'Snapshot predates deadline':status;
  let html=intro('GLOBAL CONDITIONS','What global pressures stand out today?','Currency moves, shipping activity, global temperature, and U.S. financial context. See the latest readings and trends. The watchlist and source details follow the charts.');
  html+=portwatchNotice();
  if(catalog.mode==='offline')html+=notice('This preview has no live global readings. Watch signals appear after a scheduled update.',false);
  if(snapshotExpired)html+=notice('The published data snapshot is out of date. Current watch signals are withheld until the next successful update.',false);
  const sourceAlerts=sources.filter(macroIssue).sort((a,b)=>({unavailable:0,invalid:1,late:2,expected_release_missing:3,snapshot_behind:4}[a.status]??5)-({unavailable:0,invalid:1,late:2,expected_release_missing:3,snapshot_behind:4}[b.status]??5));
  const warnings=new Map();
  for(const source of sourceAlerts){
    const key=statText(source);
    warnings.set(key,(warnings.get(key)||0)+1);
  }
  const coverage=[...warnings].map(([label,n])=>label+' ('+n+')').join(' · ');
  html+='<div role="region" aria-label="Global data alerts" class="coverage-line'+(coverage?' needs-update':'')+'"><span>'+esc(coverage)+'</span>'+watchJump()+'</div>';
  const rankedCurrencies=signals.filter(s=>s.data_status==='current'&&Number.isFinite(s.change_90d_pct));
  const largestCurrency=[...rankedCurrencies].sort((a,b)=>Math.abs(b.change_90d_pct)-Math.abs(a.change_90d_pct))[0];
  const routeWatches=signals.filter(s=>s.data_status==='current'&&s.id&&s.id.startsWith('chokepoint')&&s.below_baseline_pct!=null);
  const largestRoute=[...routeWatches].sort((a,b)=>b.below_baseline_pct-a.below_baseline_pct)[0];
  const climateSignal=signals.find(s=>s.id==='global_surface_air_temperature'&&s.data_status==='current'&&Number.isFinite(s.seven_day_mean_anomaly_c));
  const finding=largestCurrency?largestCurrency.name+' moved '+fmt(largestCurrency.change_90d_pct,1)+'% over 90 days.':
    climateSignal?'The seven-day global temperature anomaly was '+fmt(climateSignal.seven_day_mean_anomaly_c,2)+' °C relative to the 1991–2020 average.':
    'Current currency and temperature comparisons are unavailable. Check the observation dates on the historical charts.';
  html+=answerPanel(finding,largestCurrency?.observed_at||climateSignal?.observed_at);
  html+='<div class="metrics macro-highlights">'+
    metric('Largest 90-day currency move',largestCurrency?fmt(largestCurrency.change_90d_pct,1)+'%':'—',largestCurrency?largestCurrency.name+' · '+date(largestCurrency.observed_at):'No current move')+
    (largestRoute?metric('Largest shipping gap',fmt(largestRoute.below_baseline_pct,1)+'% below',largestRoute.name+' · same-week reference'):
      metric('Current sources',current+' / '+sources.length,'Includes paused routes in the total'))+
    metric('Global temperature anomaly',climateSignal?fmt(climateSignal.seven_day_mean_anomaly_c,2)+' °C':'—',climateSignal?date(climateSignal.observed_at)+' · global 7-day mean':'No current reading')+
    '</div>'+
    '<p class="status-line">Source calendars and area-by-area data checks are in <a href="?view=health">Data health</a>.</p>';
  const missingTrade=['exports','imports'].filter(kind=>freshById.get('trade:'+kind)==='unavailable'&&!data.series?.trade?.[kind]?.length);
  html+=archivedReadings(missingTrade.map(kind=>kind==='exports'?'BOPTEXP':'BOPTIMP'));
  if(catalog.real_dollar_schema===1)html+=await realDollarPanel();
  const currencyHeadline='Currency moves against the U.S. dollar';
  if(rankedCurrencies.length)html+='<section class="panel"><h2>'+esc(currencyHeadline)+'</h2><p class="caption">Ranked 30- and 90-day ECB reference-rate changes against the U.S. dollar. Dashed lines show each horizon’s watch limit: 4% over 30 days and 8% over 90 days. These are reference rates, not live FX prices.</p><div class="grid-equal">'+[30,90].map(horizon=>{
    const key='change_'+horizon+'d_pct',limit=horizon===30?4:8,ranked=rankedCurrencies.filter(s=>s[key]!=null).sort((a,b)=>Math.abs(b[key])-Math.abs(a[key])).slice(0,10).reverse();
    const labels=ranked.map(s=>s.name),vals=ranked.map(s=>s[key]);
    const graph=plot([{type:'bar',orientation:'h',x:vals,y:labels,marker:{color:vals.map(v=>Math.abs(v)>=limit?'#bd6379':'#5995b0')},text:vals.map(v=>fmt(v,1)+'%'),textposition:'outside',cliponaxis:false,hovertemplate:'%{y}: %{x:.1f}%<extra></extra>'}],{title:{text:'Largest '+horizon+'-day moves'},height:Math.max(270,ranked.length*34+100),margin:{t:35,r:48,b:55,l:120},xaxis:{autorange:true,title:{text:'Change (%)'},automargin:true},yaxis:{automargin:true},shapes:[{type:'line',xref:'x',yref:'paper',x0:-limit,x1:-limit,y0:0,y1:1,line:{color:'#b36d25',dash:'dot',width:1.5}},{type:'line',xref:'x',yref:'paper',x0:0,x1:0,y0:0,y1:1,line:{color:'#94a2ae',width:1}},{type:'line',xref:'x',yref:'paper',x0:limit,x1:limit,y0:0,y1:1,line:{color:'#b36d25',dash:'dot',width:1.5}}]});
    return '<div class="macro-chart">'+graph+'</div>';
  }).join('')+'</div></section>';
  html+=currencyHeatmapPanel(data,sources,signals);
  const shipEntries=Object.entries(data.series?.shipping||{}).filter(([,points])=>points.length);
  const shipSignals=data.watches?.shipping||[];
  if(shipEntries.length)html+='<section class="panel"><h2>'+(largestRoute?esc(largestRoute.name)+' transits are near '+(largestRoute.seven_day_average<1?'zero':'their lowest point'):'Shipping disruption by route')+'</h2><p class="caption">Each chart shows daily transit estimates, the route’s same-week historical average, and the 25% watch limit. The shaded area marks the most recent seven days. A watch describes unusual traffic; it does not explain the cause.</p><div class="shipping-grid">'+shipEntries.map(([id,points])=>{
    const signal=shipSignals.find(s=>s.id===id)||{},baseline=signal.seasonal_baseline,limit=Number.isFinite(baseline)?baseline*.75:null;
    const end=signal.observed_at?Date.parse(signal.observed_at+'T00:00:00Z'):Date.parse(points.at(-1).date),start=end-6*86400000;
    const shapes=[];
    if(Number.isFinite(baseline))shapes.push({type:'line',xref:'paper',x0:0,x1:1,y0:baseline,y1:baseline,line:{color:'#7c8792',dash:'dot',width:1.5}});
    if(Number.isFinite(limit))shapes.push({type:'line',xref:'paper',x0:0,x1:1,y0:limit,y1:limit,line:{color:'#bd6379',dash:'dash',width:1.5}});
    if(Number.isFinite(limit)&&signal.data_status==='current')shapes.push({type:'rect',xref:'x',yref:'y',x0:new Date(start).toISOString().slice(0,10),x1:signal.observed_at,y0:0,y1:limit,fillcolor:'#bd637915',line:{width:0},layer:'below'});
    const finding=signal.status==='watch'?signal.name+' is '+fmt(signal.below_baseline_pct,1)+'% below its same-week average.':signal.name+' · latest 7-day average '+fmt(signal.seven_day_average,0)+' transits/day.';
    const graph=plot([line(points,'value',signal.name||id,'#315e8e')],{title:{text:finding},height:230,margin:{t:12,r:14,b:45,l:62},hovermode:'x unified',xaxis:{autorange:true,type:'date',title:{text:'Date'},automargin:true},yaxis:{title:{text:'Transits per day'},automargin:true},shapes},true);
    return '<article class="shipping-card"><h3>'+esc(finding)+'</h3><p class="caption">Dashed line: watch limit · dotted line: same-week average.</p>'+graph+'</article>';
  }).join('')+'</div></section>';
  const climatePoints=Array.isArray(data.series?.climate)?data.series.climate:[];
  if(climatePoints.length)html+=`<section class="panel"><h2>${climateSignal?.status==='watch'?'Global temperature anomaly is unusually high':climateSignal?.status==='no signal'?'Global temperature anomaly stays within its seasonal range':'Global temperature anomaly history'}</h2><p class="caption">Daily global anomaly versus the 1991–2020 reference period. A dashed threshold appears when the source publishes a numeric seasonal cutoff; otherwise see the watchlist below. This global indicator does not measure local insured exposure.</p>${plot([line(climatePoints,'value','Daily anomaly','#bd6379')],{xaxis:{autorange:true,type:'date',automargin:true},yaxis:{title:{text:'Degrees Celsius vs 1991–2020'},automargin:true},shapes:Number.isFinite(climateSignal?.seasonal_95th_percentile_c)?[{type:'line',xref:'paper',x0:0,x1:1,y0:climateSignal.seasonal_95th_percentile_c,y1:climateSignal.seasonal_95th_percentile_c,line:{color:'#b36d25',dash:'dash',width:2}}]:[]})}</section>`;
  const holdings=signals.find(s=>s.id==='us_tic_country_holdings');
  const holdingsPoints=Array.isArray(data.series?.treasury_holdings)?data.series.treasury_holdings:[];
  const holdingsLatest=holdingsPoints.at(-1);
  const holdingsCurrent=holdings?.data_status==='current'&&Number.isFinite(holdings.grand_total_billions)&&holdingsLatest?.date===holdings.observed_at&&Array.isArray(holdingsLatest.countries);
  html+='<section class="panel" data-tic-holdings><h2>Who holds U.S. Treasury securities abroad?</h2><p class="caption">U.S. Treasury TIC Table 5 · month-end positions in U.S. dollars. Reported custody or residence may differ from ultimate beneficial ownership. Changes in positions are not net purchases or sales.</p>';
  if(holdingsCurrent){
    const priorMonth=holdingsPoints.at(-2), priorYear=holdingsPoints.length>=13?holdingsPoints.at(-13):null;
    const priorValue=(point,country)=>point?.countries?.find(p=>p.country===country)?.holdings_billions;
    const change=(value,previous)=>Number.isFinite(previous)?(value-previous>0?'+':'')+fmt(value-previous,1):'—';
    html+='<div class="metrics">'+metric('Total foreign holdings','$'+fmt(holdings.grand_total_billions/1000,2)+'T','As of '+holdings.observed_at)+metric('Foreign official holdings','$'+fmt(holdings.foreign_official_billions/1000,2)+'T','Included in total; not additive')+metric('All Other','$'+fmt(holdings.all_other_billions/1000,2)+'T','Unlisted jurisdictions combined')+'</div>';
    html+='<h3>Reported holdings by country or jurisdiction</h3><p class="caption">Share of all foreign Treasury holdings. Changes compare month-end positions; — means a comparison is unavailable. On smaller screens, scroll the table to see both change columns.</p>'+table(holdingsLatest.countries.map(p=>({'Country / jurisdiction':p.country,'Holdings ($B)':fmt(p.holdings_billions,1),'Share (%)':fmt(100*p.holdings_billions/holdings.grand_total_billions,1),'1-month change ($B)':change(p.holdings_billions,priorValue(priorMonth,p.country)),'12-month change ($B)':change(p.holdings_billions,priorValue(priorYear,p.country))})));
  }else{
    html+=notice('Current Treasury holdings are unavailable, outdated or could not be verified. No current total or ranking is shown.');
  }
  if(holdingsPoints.length){
    html+='<h3>'+ (holdingsCurrent?'Foreign holdings over the published history':'Historical foreign holdings (not a current reading)')+'</h3><p class="caption">Table 5 is a rolling recent history; figures are revised by Treasury. The official subtotal is included in total holdings.</p>'+keysHtml(['All foreign holdings','Foreign official'],['#315e8e','#5995b0'])+plot([line(holdingsPoints.map(p=>({date:p.date,value:p.grand_total_billions/1000})),'value','All foreign holdings','#315e8e'),line(holdingsPoints.map(p=>({date:p.date,value:p.foreign_official_billions/1000})),'value','Foreign official','#5995b0')],{xaxis:{autorange:true,type:'date',automargin:true},yaxis:{title:{text:'Trillions of U.S. dollars'},automargin:true}},false,false);
  }
  html+='<p class="caption"><a href="https://home.treasury.gov/data/treasury-international-capital-tic-system-home-page/tic-securities-b">Source: U.S. Treasury TIC securities data</a> · <a href="https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/slt_table5.txt">Download Table 5</a></p></section>';
  html+=flowAtlasCallout();
  html+='<details class="panel macro-us-context"><summary><strong>U.S. debt, auction, capital-flow, and trade context</strong></summary>';
  const debtPoints=data.series?.sovereign_debt||[],debtLatest=[...data.series?.sovereign_debt||[]].reverse().find(p=>Number.isFinite(p.total_public_debt));
  if(debtPoints.length)html+=`<section class="panel"><h2>${debtLatest?'U.S. federal debt is $'+fmt(debtLatest.total_public_debt/1e12,2)+' trillion':'U.S. federal debt · reading unavailable'}</h2><p class="caption">Daily debt outstanding and recent marketable-security auction results from Treasury. Auction yields and bid-to-cover ratios are context, not calibrated stress alerts; this remains a U.S.-only panel.</p>${plot([line(debtPoints.map(p=>({date:p.date,value:p.total_public_debt/1e12})),'value','Total federal debt','#315e8e',{mode:'lines+text',text:debtPoints.map((p,n)=>n===debtPoints.length-1?' Total debt':''),textposition:'middle right'}),line(debtPoints.map(p=>({date:p.date,value:p.debt_held_by_public/1e12})),'value','Debt held by public','#5995b0',{mode:'lines+text',text:debtPoints.map((p,n)=>n===debtPoints.length-1?' Held by public':''),textposition:'middle right'})],{xaxis:{autorange:true,type:'date',automargin:true},yaxis:{title:{text:'Trillions of U.S. dollars'},automargin:true}})}</section>`;
  const auctionPoints=data.series?.treasury_auctions||[];
  if(auctionPoints.length)html+=`<section class="panel"><h2>Recent auction demand by security type</h2><p class="caption">Bills, notes, and bonds differ in structure; compare like security types and terms. Line colors separate security types; endpoint labels identify each term.</p><h3>Bid-to-cover ratio by security type</h3>${plot([...Object.entries(Object.groupBy?Object.groupBy(auctionPoints,p=>p.security_type||p.security_term||'Other'):auctionPoints.reduce((g,p)=>((g[p.security_type||p.security_term||'Other']??=[]).push(p),g),{})).map(([type,points],i)=>line(points.map(p=>({date:p.date,value:p.bid_to_cover_ratio})),'value',type,palette[i%palette.length],{mode:'lines+markers+text',text:points.map((p,n)=>n===points.length-1?type:''),textposition:'middle right',textfont:{size:11}}))],{xaxis:{autorange:true,type:'date',automargin:true},yaxis:{title:{text:'Ratio'},automargin:true}})}<h3>High auction yield</h3>${plot([...Object.entries(Object.groupBy?Object.groupBy(auctionPoints,p=>p.security_type||p.security_term||'Other'):auctionPoints.reduce((g,p)=>((g[p.security_type||p.security_term||'Other']??=[]).push(p),g),{})).map(([type,points],i)=>line(points.map((p,n)=>({date:p.date,value:p.high_yield_pct,name:n===points.length-1?type:''})),'value',type,palette[(i+2)%palette.length],{mode:'lines+markers+text',text:points.map((p,n)=>n===points.length-1?type:''),textposition:'middle right',textfont:{size:11}}))],{xaxis:{autorange:true,type:'date',automargin:true},yaxis:{title:{text:'Percent'},automargin:true}})}</section>`;
  const flowPoints=data.series?.capital_flows||[],flowLatest=[...data.series?.capital_flows||[]].reverse().find(p=>Number.isFinite(p.total_net_inflows_millions));
  if(flowPoints.length)html+=`<section class="panel"><h2>${flowLatest?(flowLatest.total_net_inflows_millions>=0?'U.S. portfolio inflows reached $'+fmt(flowLatest.total_net_inflows_millions/1000,1)+' billion':'U.S. portfolio flows recorded $'+fmt(Math.abs(flowLatest.total_net_inflows_millions)/1000,1)+' billion in net outflows'):'U.S. portfolio flows · reading unavailable'}</h2><p class="caption">Monthly Treasury TIC net inflows in billions of dollars. These portfolio flows exclude direct investment and may be revised.</p>${plot([line(flowPoints.map(p=>({date:p.date,value:p.total_net_inflows_millions/1000})),'value','Total net inflows','#8164a3',{mode:'lines+text',text:flowPoints.map((p,n)=>n===flowPoints.length-1?' Total':''),textposition:'middle right'}),line(flowPoints.map(p=>({date:p.date,value:p.private_net_inflows_millions/1000})),'value','Private','#5995b0',{mode:'lines+text',text:flowPoints.map((p,n)=>n===flowPoints.length-1?' Private':''),textposition:'middle right'}),line(flowPoints.map(p=>({date:p.date,value:p.official_net_inflows_millions/1000})),'value','Official','#d79b45',{mode:'lines+text',text:flowPoints.map((p,n)=>n===flowPoints.length-1?' Official':''),textposition:'middle right'})],{xaxis:{autorange:true,type:'date',automargin:true},yaxis:{title:{text:'Billions of U.S. dollars'},automargin:true}})}</section>`;
  const tradeEntries=Object.entries(data.series?.trade||{}).filter(([,points])=>points.length);
  const tradeTitle=tradeHeading(data.series?.trade,sources);
  if(tradeEntries.length)html+=`<section class="panel"><h2>${esc(tradeTitle)}</h2><p class="caption">Monthly seasonally adjusted balance-of-payments exports and imports, distributed by FRED from BEA. This is U.S. trade data, not global trade coverage.</p>${plot(tradeEntries.map(([kind,points],n)=>line(points.map(p=>({date:p.date,value:p.value_millions/1000})),'value',kind==='exports'?'Exports':'Imports',palette[n%palette.length],{mode:'lines+text',text:points.map((p,i)=>i===points.length-1?' '+(kind==='exports'?'Exports':'Imports'):''),textposition:'middle right'})) ,{xaxis:{autorange:true,type:'date',automargin:true},yaxis:{title:{text:'Billions of U.S. dollars'},automargin:true}})}</section>`;
  html+='</details>';
  const visibleSignals=signals.filter(s=>s.status==='watch'||s.status==='context')
    .sort((a,b)=>Number(b.status==='watch')-Number(a.status==='watch'));
  html+='<section id="watchlist" class="panel watchlist"><div class="panel-heading"><div><div class="eyebrow">Watchlist</div><h2 tabindex="-1">Current signals</h2><p class="caption">These are exploratory indicators. Expand the list for thresholds and source limitations.</p></div>'+download('Export watch signals',signals.map(s=>({Area:s.id,Name:s.name,Status:s.status,'Data status':s.data_status,Observation:s.observed_at,Rule:s.rule,Notes:s.id?.startsWith('chokepoint')?PORTWATCH_REASON:null})), 'mosaic-macro-watch.csv')+'</div>';
  html+=visibleSignals.length?'<div class="macro-signal-grid">'+visibleSignals.map(macroSignalCard).join('')+'</div>':empty('No active watch signals or context readings are available.');
  html+='<details class="all-signals"><summary>See all watch areas and rules ('+signals.length+')</summary><div class="macro-signal-grid">'+signals.map(macroSignalCard).join('')+'</div></details><p class="caption">'+esc(data.method_note||'')+'</p></section>';
  if(sourceAlerts.length)html+='<details class="panel"><summary>Sources needing an update ('+sourceAlerts.length+')</summary><ul>'+
    sourceAlerts.map(s=>'<li><strong>'+esc(statText(s))+' · '+esc(s.name)+'</strong><p>Last observation '+esc(s.latest_observation||'unavailable')+' · '+esc(s.note||'Check the source and publication status.')+'</p></li>').join('')+'</ul></details>';
  const patterns=data.watches?.shipping_patterns||[];
  if(patterns.length)html+='<section class="panel"><h2>Shipping rerouting assessment paused</h2><p class="caption">No rerouting inference is evaluated while acquisition and publication are paused.</p><div class="macro-signal-grid">'+patterns.map(p=>'<article class="macro-signal-card"><div class="macro-signal-top"><h3>'+esc(p.name)+'</h3><span class="badge">'+esc(p.status)+'</span></div><p>'+esc(p.rule)+'</p></article>').join('')+'</div></section>';
  html+=`<section class="panel"><details><summary><strong>Source freshness</strong></summary><p class="caption">Observation age, retrieval, and publication coverage are separate. ECB fixings are expected around 16:00 Frankfurt time on TARGET working days, excluding weekends and TARGET closures; Mosaic allows two additional hours. A snapshot predating the latest deadline cannot establish whether the publisher released that fixing. A previously confirmed missing fixing remains missing until a newer observation clears it; its confirmed date is shown separately from the latest expected date. We do not carry old values forward as current signals.</p>${table(sources.map(s=>({Domain:s.domain||'—',Publisher:s.publisher||'—',Source:s.name,Status:statText(s),'Observation status':s.observation_status,Observation:s.latest_observation,Age:s.age_days==null?'—':`${s.age_days} days`,Budget:`${s.freshness_budget_days} days`,Retrieved:s.retrieved?new Date(s.retrieved).toLocaleString():'—','Retrieval status':s.retrieval_status||(s.error||s.status==='unavailable'?'unavailable':typeof s.retrieved==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(s.retrieved)&&Number.isFinite(Date.parse(s.retrieved))&&Date.parse(s.retrieved)<=Date.now()+300000?'success':'unknown'),'Publication status':s.publication_status||'Not calendar-assessed','Expected fixing':s.expected_observation_date||'—','Publication deadline':s.publication_deadline||'—','Confirmed missing fixing':s.missed_observation_date||'—','Confirmed missed deadline':s.missed_publication_deadline||'—',Cadence:s.cadence,Notes:s.error||s.note})))}</details></section>`;
  const registry=data.source_registry||{};
  html+=`<section class="panel"><details><summary><strong>Source governance</strong></summary><p class="caption">The registry records publisher, source URL, cadence, expected lag, expected age, revision behavior and reuse notes. Current status comes from the latest published payload.</p>${table(Object.entries(registry).map(([id,r])=>({Source:id,Domain:r.domain,Publisher:r.publisher,URL:r.source_url,Cadence:r.cadence,'Expected lag':`${r.expected_lag_days} days`,'Freshness budget':`${r.freshness_budget_days} days`,Revisions:r.revision_policy,Reuse:r.reuse_status})))}</details></section>`;
  html+=`<section class="panel source-notes"><h2>How to read this first release</h2><p>Currency watches flag a large change in an ECB reference cross-rate against the U.S. dollar over 30 or 90 calendar days. Shared dollar moves can affect multiple currencies together; these readings should not be counted as independent crisis signals. Shipping watches compare a recent seven-day average with a seasonal baseline when enough historical data is available. The climate watch compares a recent global seven-day anomaly with the same-season 95th percentile in the 1991–2020 period.</p><p>These are exploratory screens. A global temperature anomaly is not a local weather alert or an insurance-loss estimate. PortWatch transit calls are AIS-derived activity estimates, not official trade statistics. All source dates and age budgets remain visible so missing or delayed data cannot look like a clean reading.</p></section>`;
  return html;
}

function contextWarnings(data){
  const bad=data.metrics.filter(m=>contextMetricStatus(m,data.generated)!=='current');
  const groups=new Map(),ageWarnings=[];
  for(const m of bad){
    const coverage=Date.parse(catalog.expires)>Date.now()?datedHouseholdCoverage(m,data.generated):null;
    if(coverage){
      const key=[coverage.publisher,coverage.through,coverage.published].join('|');
      if(!groups.has(key))groups.set(key,{...coverage,labels:[]});
      groups.get(key).labels.push(coverage.label);
    }else{
      const age=m.name+': '+statusLabel(contextMetricStatus(m,data.generated))+(m.latest_observation?' (last '+date(m.latest_observation)+')':'');
      ageWarnings.push(age+(m.release_evidence?.coverage_status==='matched'&&m.points?.at(-1)?.value==null?' · Final value missing':''));
    }
  }
  const lag=[...groups.values()].map(g=>{
    const publication=g.month?new Date(g.published+'-01T00:00:00Z').toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'}):date(g.published);
    return g.publisher+' · '+g.labels.join(' and ')+' through '+date(g.through)+'. Published '+publication+'.';
  });
  const mismatchWarnings=data.metrics.filter(m=>m.release_evidence?.coverage_status==='mismatch').map(m=>m.name+': publisher-listed period '+m.release_evidence.reported_through+' differs from the downloaded archive; investigate source.');
  const warnings=[...ageWarnings,...mismatchWarnings];
  const issues=warnings.length?(data.metrics.some(m=>m.release_evidence)?noticeList('',warnings):notice(warnings.join(' · '))):'';
  return issues+(lag.length?'<div class="notice info dated-coverage"><strong>Historical readings</strong><p>These observations are older than the current-data window. The files matched the periods listed by each publisher when checked.</p><ul>'+lag.map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul></div>':'');
}
function contextTile(m,data){
  const current=contextMetricStatus(m,data.generated)==='current'&&m?.release_evidence?.coverage_status!=='mismatch';
  const latest=m?.points?.filter(p=>Number.isFinite(p.value)).at(-1);
  return metric(m?.name||'Unavailable',latest?valueWithUnit(latest.value,m.unit,1):'—',(current?'':'Historical / not current · ')+(latest?date(latest.date):'Unavailable'));
}
function contextChart(data,ids,title,unit){
  const ms=ids.map(id=>data.metrics.find(m=>m.id===id)).filter(Boolean);
  const series=ms.map((m,i)=>({metric:m,color:palette[i],points:clip(m.points||[],state.years)})).filter(m=>m.points.some(p=>Number.isFinite(p.value)));
  return '<section class="panel"><h2>'+esc(title)+'</h2>'+keysHtml(series.map(x=>x.metric.name),series.map(x=>x.color))+(series.length?plot(series.map(x=>line(x.points,'value',x.metric.name,x.color,{mode:'lines+markers',marker:{size:5}})),{yaxis:{title:{text:unit}}},false,true,title):empty('No source observations in this history window.'))+'</section>';
}
function erpWarning(r){
  return r.status==='within_window'?'':notice(r.status==='late'?'Past update or unverified snapshot window. The last model estimate is historical, not current.'+(r.missing?' Model history also has '+r.missing+' missing month(s); historical percentile withheld.':''):r.status==='partial'?'Model history has '+r.missing+' missing month(s); historical percentile withheld.':'The model history is unavailable or could not be verified.');
}
async function erpPanel(){
  const title='<section class="panel" aria-label="Implied equity risk premium"><h2>U.S. implied equity risk premium</h2>';
  const sources='<p class="caption">'+esc(ERP_METADATA.attribution)+' <a href="'+ERP_METADATA.source_url+'">Author’s latest estimates</a> · <a href="'+ERP_METADATA.rights_url+'">Author’s reuse statement</a>.</p>';
  try{
    const data=await load('implied-erp'),r=erpSummary(data,catalog);
    let html=title+erpWarning(r);
    if(r.latest){
      html+='<div class="metrics">'+metric(r.status==='within_window'?'Latest monthly model estimate':'Last reported model estimate',fmt(r.latest.value,2)+'%',date(r.latest.date));
      if(r.reference)html+=metric('Prior monthly median',fmt(r.reference.median,2)+'%',r.reference.n+' prior model estimates')+metric('Historical percentile',fmt(r.reference.percentile,1)+'%',date(r.reference.first)+'–'+date(r.reference.last));
      html+='</div>';
      html+=plot([line(clip(data.points,state.years),'value','Implied ERP',palette[0],{mode:'lines+markers',marker:{size:4}})],{yaxis:{title:{text:'Implied premium (%)'}}},false,true,'Sustainable-payout implied equity risk premium history');
    }
    html+='<p class="caption">Monthly model estimate based on the S&P 500. Not a realized excess return or a Mosaic return forecast. Model output begins January 2016; earlier calendar entries are intentionally blank. The reference excludes the latest estimate and uses the prior available model history, independent of the chart history selector.</p>';
    return html+'<details><summary>Source, method and freshness</summary><p>'+esc(ERP_METADATA.method)+'</p><p>Percentile is the share of earlier model estimates below the latest, plus half the share tied. Missing months suppress the comparison. The 40-day age window is operational, not proof of the latest publication. '+esc(ERP_METADATA.cadence)+'.</p><p>'+esc(ERP_METADATA.reuse)+'</p>'+table([{Retrieved:data.retrieved??'Unavailable','Model coverage start':r.latest?'Jan 2016':'Unavailable','Latest estimate date':r.latest?.date??'Unavailable'}])+'</details>'+sources+'</section>';
  }catch(e){rethrowViewError(e);return title+notice('Implied ERP model history could not be verified.')+sources+'</section>';}
}
function annualEarningsPanel(){
  const header='<section class="panel" aria-label="Archived U.S. aggregate earnings valuation"><h2>Archived U.S. aggregate earnings valuation</h2>';
  const rows=annualEarningsArchive();
  if(!rows)return header+notice('The archived valuation exhibit could not be verified.')+'</section>';
  return header+notice('Historical annual snapshots, not a current market valuation. Company coverage changes each year; these are not a fixed-universe comparison.')+
    '<p class="caption">Total market capitalization divided by total net income of companies in the author’s U.S. dataset, including loss-makers. Not an average P/E, an index P/E, or a forecast. The dates are workbook update dates, not synchronized market prices or company reporting dates.</p>'+
    table([...rows].reverse().map(r=>({'Workbook update date':date(r.date),'Companies covered':r.firms.toLocaleString('en-US'),'Aggregate cap / net income (×)':fmt(r.multiple,2)})))+
    '<p class="caption">Four qualified January archives, 2023–2026. Earlier workbook schemas and source coverage vary. No historical rank is calculated. The chart history selector does not alter this fixed exhibit.</p>'+
    '<details><summary>Sources, archive dates and integrity</summary><p>'+esc(ANNUAL_SOURCE.attribution)+' · Sources consulted '+esc(date(ANNUAL_SOURCE.checked))+'. The author permits reuse of processed data with attribution; raw workbooks and underlying company data are not republished here.</p><p><a href="'+ANNUAL_SOURCE.archive+'">Author’s annual archives</a> · <a href="'+ANNUAL_SOURCE.method+'">Aggregate multiple methodology</a> · <a href="'+ANNUAL_SOURCE.rights+'">Author’s reuse statement</a></p>'+
    '<ul>'+[...rows].reverse().map(r=>'<li><a href="'+esc(r.source)+'">'+esc(r.date)+' source workbook</a> · '+esc(String(r.bytes))+' bytes · SHA-256 <code style="overflow-wrap:anywhere">'+esc(r.sha256)+'</code></li>').join('')+'</ul></details></section>';
}
async function marketPePanel(){
  const source=MARKET_PE_SOURCE,rows=await marketPeArchive();
  const header='<section class="panel market-pe" aria-label="Historical market P/E ratios"><h2>Market P/E ratios · February–April 2026</h2>';
  const attribution='<p class="caption">Taiwan · '+esc(source.agency)+' (2026). <a href="'+source.dataset+'" lang="zh-Hant">'+esc(source.title)+'</a> (dataset 103937, first listed in 2019), announced '+date(source.announcement)+'. Mosaic translated the labels, transposed the table and formatted the unchanged ratios to two decimals.</p>'+
    '<p class="caption">The public may reuse this data under the terms of the <a href="'+source.license+'">Open Government Data License, version 1.0</a> · <a href="'+source.english+'">English terms</a>.</p>';
  if(!rows)return header+notice('The archived market ratios could not be verified.')+attribution+'</section>';
  return header+notice('Historical data only. Read each row separately. The source does not establish a common stock selection, weighting method or earnings period. Market labels do not identify specific indexes.')+
    '<p>Each number shows the reported price as a multiple of earnings (P/E). The three months stay fixed when you change History.</p>'+
    '<div class="table-wrap" tabindex="0" role="region" aria-label="Monthly market ratios"><table aria-label="Price divided by earnings, 2026"><thead><tr><th scope="col">Market</th><th scope="col">Feb</th><th scope="col">Mar</th><th scope="col">Apr</th></tr></thead><tbody>'+
    rows.map(row=>'<tr><th scope="row">'+esc(row.market)+'</th>'+row.values.map(value=>'<td class="number">'+fmt(value,2)+'×</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+attribution+
    '<details><summary>Archive and source file</summary><p>Retrieved '+date(source.retrieved)+' UTC. The <a href="'+source.csv+'">agency CSV</a> may change. This table uses the archived '+source.bytes+' bytes in the original market order.</p><p>SHA-256 <code style="overflow-wrap:anywhere">'+source.sha256+'</code></p></details></section>';
}
async function valuationView(){
  let html=intro('EQUITY CONDITIONS','Corporate valuation','Explore U.S. corporate equity, net worth and debt, historical market P/E ratios and implied risk premiums when available.');
  const view=activeView,archives=annualEarningsPanel()+await marketPePanel();
  assertViewCurrent(view,task,refreshEpoch,catalog);
  if(catalog.corporate_valuation_schema!==1)return html+notice('Corporate valuation data are not included in this snapshot.')+archives+(catalog.implied_erp_schema===1?await erpPanel():'');
  let data;
  const ids=['NCBCEPNW','NCBCMDPNWMV','NCBCMDPMVCE'];
  try{
    data=await load('corporate-valuation');
    if(data.generated!==catalog.generated||data.schema!==1||data.metrics?.length!==ids.length||ids.some(id=>!data.metrics.some(m=>m.id===id)))throw new Error('Release mismatch');
  }catch(e){rethrowViewError(e);return html+notice('The corporate valuation snapshot could not be loaded or belongs to a different release.')+archives+(catalog.implied_erp_schema===1?await erpPanel():'');}
  html+=contextWarnings(data);
  html+=archivedReadings(data.metrics.filter(m=>m.status==='unavailable'&&m.error&&!m.points?.length).map(m=>m.id));
  const equityNet=data.metrics.find(m=>m.id==='NCBCEPNW');
  const latest=equityNet.points?.at(-1);
  const current=contextMetricStatus(equityNet,data.generated)==='current'&&Number.isFinite(latest?.value);
  const reference=equityHistoryReference(equityNet,data.generated);
  if(!reference)html+=notice('20-year historical comparison unavailable: a current reading and 80 consecutive preceding observed quarters are required.');
  html+=answerPanel(current?'Market equity was '+fmt(latest.value/100,2)+' times net worth for U.S. nonfinancial corporations. This is a balance-sheet ratio, not a market-wide P/E.':'Current corporate valuation cannot be verified. Historical observations remain visible where available.',current?latest.date:'');
  html+='<div class="metrics">'+ids.map(id=>contextTile(data.metrics.find(m=>m.id===id),data)).join('')+'</div>';
  if(reference)html+='<section class="panel"><h2>How unusual is market equity relative to net worth?</h2><div class="metrics">'+metric('Historical percentile',fmt(reference.percentile,2)+'%','As of '+date(reference.observation))+metric('Prior 20-year median',fmt(reference.median,2)+'% of net worth',reference.n+' observed quarters')+'</div><p class="caption">Reference: '+esc(quarter(reference.first))+'–'+esc(quarter(reference.last))+'. Percentile is the share of prior readings below the latest plus half the share tied. The latest quarter is excluded; the chart history selector does not change this fixed comparison. Federal Reserve Z.1, revised historical data, not a market-wide P/E, fair value estimate or return forecast.</p></section>';
  html+=archives;
  if(catalog.implied_erp_schema===1)html+=await erpPanel();
  html+=contextChart(data,['NCBCEPNW'],'How has market equity compared with net worth?','Percent of net worth');
  html+=contextChart(data,['NCBCMDPNWMV'],'How much debt is there relative to net worth?','Percent of net worth');
  html+=contextChart(data,['NCBCMDPMVCE'],'How much debt is there relative to market equity?','Percent of market equity');
  html+='<section class="panel"><details><summary>Source dates, definitions and limitations</summary><p>'+esc(data.method)+'</p><p><a href="https://www.federalreserve.gov/releases/Z1/current/html/S11_1_b.htm">Federal Reserve Z.1 table S11.1.b</a> · <a href="https://fred.stlouisfed.org/series/NCBCEPNW">Market equity / net worth</a> · <a href="https://fred.stlouisfed.org/series/NCBCMDPNWMV">Debt / net worth</a> · <a href="https://fred.stlouisfed.org/series/NCBCMDPMVCE">Debt / market equity</a></p>'+table(data.metrics.map(m=>({Measure:m.name,Publisher:m.publisher,Denominator:m.denominator,Observation:m.latest_observation,Status:contextMetricStatus(m,data.generated),Retrieved:m.retrieved,Reason:m.error})))+'</details></section>';
  return html;
}
function twseLabel(status){
  return ({within_window:'Within age window; latest session not verified',partial:'Some selected fields unavailable',late:'Past age or snapshot window',unavailable:'Unavailable'})[status];
}
function twseWarning(state){
  return state.status==='within_window'?'':notice(state.status==='late'?'Past age or snapshot window. Previously retrieved observations remain visible with their date.':state.status==='partial'?'Some selected listings or measures are unavailable. Blank readings do not mean zero.':'The TWSE snapshot is unavailable or could not be verified.');
}
function twseScatterPanel(data){
  const model=twseScatter(data,catalog),rows=twseScatterRows(model);
  let html='<section class="panel" data-twse-scatter><h2>P/E and P/B · selected Taiwan listings</h2>'+
    '<p class="caption">Compare two reported valuation multiples (times) for fixed TWSE local listings on the same trading date and newest eligible financial-report quarter. P/E uses the trailing four reported quarters; P/B uses reported book value per share. These three issuers are illustrative, not a representative market, a correlation study or investment advice.</p>';
  if(model.available<2)html+=notice('At least two current, same-report-quarter paired multiples are needed for a scatterplot. No unmatched or stale reading is plotted.');
  else{
    if(model.available<model.total)html+=notice('One or more listings lack comparable paired multiples for the newest report quarter. No older or missing ratio is substituted.',true);
    html+='<p><strong>'+model.available+' of '+model.total+' selected listings · TWSE trading date '+esc(model.trading)+' · financial report '+esc(model.quarter)+'</strong></p>';
    const points=model.points,maxPE=Math.max(...points.map(p=>p.pe)),maxPB=Math.max(...points.map(p=>p.pb));
    html+=plot([{type:'scatter',mode:'markers+text',x:points.map(p=>p.pe),y:points.map(p=>p.pb),
      text:points.map(p=>p.codes.join(' / ')),textposition:points.map(p=>(p.pb>=maxPB/2?'bottom':'top')+' '+(p.pe>=maxPE/2?'left':'right')),
      textfont:{size:12,color:'#244e78'},cliponaxis:false,marker:{color:'#477c9f',size:13,line:{color:'#244e78',width:1}},
      customdata:points.map(p=>p.names.join(' · ')),hovertemplate:'%{customdata}<br>P/E %{x}×<br>P/B %{y}×<extra></extra>'}],
      {height:350,margin:{t:25,r:30,b:55,l:60},hovermode:'closest',
      xaxis:{title:{text:'P/E (times)'},autorange:true,rangemode:'tozero'},yaxis:{title:{text:'P/B (times)'},autorange:true,rangemode:'tozero'}},
      false,false,'Same-session Taiwan listing price-to-earnings versus price-to-book multiples',null,true);
    html+='<p class="caption">Each label is a TWSE code. Exactly coincident coordinates share a label; inspect the individual issuer values in the table. No line of best fit or risk inference is drawn. The exchange trading date is not calendar-verified as the latest session.</p>';
  }
  html+='<details><summary>View paired valuation data, report periods and download</summary>'+
    table(rows.map(({Attribution,...row})=>row))+'<div class="download-row">'+download('Export attributed TWSE scatter values',rows,'twse-valuation-scatter.csv')+'</div></details>';
  return html+'<p class="caption">'+esc(TWSE_METADATA.attribution)+' <a href="'+TWSE_METADATA.dataset_url+'">Official dataset</a> · <a href="'+TWSE_METADATA.license_url+'">Open Government Data License v1.0</a>. Chart-only download is disabled so that the data attribution travels with the CSV.</p></section>';
}

async function stockValuationView(){
  let html=intro('LISTED EQUITIES','Listed-stock valuation','Official Taiwan Stock Exchange after-hours readings for three selected local listings. Not U.S. ADRs or a market-wide valuation measure.');
  if(catalog.twse_valuation_schema!==1)return html+notice('Taiwan-listed valuation data are not included in this snapshot.');
  let data,state;
  try{data=await load('twse-valuation');state=twseStatus(data,Date.now(),catalog.expires);}
  catch(e){rethrowViewError(e);return html+notice('The TWSE valuation snapshot could not be verified or belongs to a different release.');}
  const proof=twseProvenance(data,state);
  html+=twseWarning(state);
  html+=answerPanel(state.status==='within_window'||state.status==='partial'?'Latest downloaded trading-day observations. The exact latest exchange session is not calendar-verified.':state.status==='late'?'The latest exchange session cannot be verified; prior readings remain visible.':'No trading-day observations are available.',proof.tradingDate);
  html+=twseScatterPanel(data);
  const reading=(row,key,suffix='',places=2)=>state.status!=='unavailable'&&row.listed&&Number.isFinite(row[key])?fmt(row[key],places)+suffix:'Unavailable';
  html+='<section class="panel"><h2>Selected Taiwan Stock Exchange local listings</h2><p class="caption">Same trading date; company-specific accounting periods. Reported close in TWD per share may be a rule-determined substitute, not a closing trade. P/E and P/B in times. These companies are illustrative, not representative of the Taiwan or global stock market.</p>'+table(data.listings.map((r,i)=>({Listing:TWSE_LISTINGS[i].name+' (TWSE:'+TWSE_LISTINGS[i].code+')','Reported close (TWD)':reading(r,'close_twd'),'P/E (×)':reading(r,'pe'),'P/B (×)':reading(r,'pb'),'Dividend yield':reading(r,'yield_pct','%'),'Financial report':state.status!=='unavailable'&&r.listed?r.report_quarter??'Unavailable':'Unavailable','Dividend year':state.status!=='unavailable'&&r.listed?r.dividend_year??'Unavailable':'Unavailable'})))+'</section>';
  html+='<section class="panel"><h2>Source and methodology</h2><p>'+esc(TWSE_METADATA.method)+'</p><p>'+esc(TWSE_METADATA.freshness_note)+'</p><p>'+esc(TWSE_METADATA.attribution)+'</p><p><a href="https://data.gov.tw/en/datasets/11764">Official government open dataset</a> · <a href="https://www.twse.com.tw/en/trading/historical/bwibbu.html">TWSE methodology</a> · <a href="https://data.gov.tw/en/license">Open Government Data License v1.0</a></p>'+table([{Cadence:TWSE_METADATA.cadence,'Trading date':proof.tradingDate??'Unavailable',Retrieved:proof.retrieved??'Unavailable','Market time zone':'Asia/Taipei','Age (days)':proof.age??'Unavailable',Status:twseLabel(state.status),'Source rows':proof.sourceRows??'Unavailable'}])+'</section>';
  return html;
}
async function companyResearchView(){
  let data=null;
  if(catalog.company_research_schema===1&&catalog.release_id){
    try{const candidate=await load('company-research');if(!validateCompanyResearch(candidate))throw Error('Unverified company research');data=candidate;}
    catch(e){rethrowViewError(e);}
  }
  const macro=[];
  for(const [id,label] of [['DGS10','10-year U.S. Treasury yield'],['CPIAUCSL','U.S. CPI']]){
    const item=catalog.indicators.find(i=>i.series_id===id);
    if(!item||item.live_ok!==true)continue;
    const reading=obs(item);
    if(reading.status==='fresh'&&Number.isFinite(reading.value)&&reading.observed_at)
      macro.push({label:id==='CPIAUCSL'?'U.S. headline CPI (12-month change)':label,value:reading.value,date:String(reading.observed_at).slice(0,10),unit:item.unit});
  }
  return renderCompanyResearch(data,{intro,notice,metric,table,plot,download,esc,fmt,macro,sourceMode:catalog.mode,expires:catalog.expires,expired:expiry(catalog)});
}
function resetFields(){
  const first=resetInputs.stage==='first';
  const fields=[
    ['balance','Remaining balance ($)',0.01,100000000],
    ['months','Remaining months',1,480],['initial','Initial rate (%)'],
    ...(first?[]:[['current','Current rate (%)']]),
    ['index','Index at next reset (%)'],['margin','Margin (percentage points)'],
    first?['firstCap','First adjustment cap (percentage points)']:['periodicCap','Later adjustment cap (percentage points)'],
    ['lifetimeCap','Lifetime increase cap (percentage points)'],['floor','Rate floor (%)'],
  ];
  return fields.map(([key,label,min=0,max=40])=>{
    const value=Number.isFinite(resetInputs[key])?resetInputs[key]:'';
    return `<label>${esc(label)} <input type="number" data-reset="${key}" value="${value}" required min="${min}" max="${max}" step="${key==='months'?1:'any'}"></label>`;
  }).join('');
}
function resetResult(){
  const result=mortgageReset(resetInputs);
  if(!result)return notice('Complete each field. Use a balance from $0.01 to $100,000,000, 1–480 whole months and rates and caps from 0 to 40. The starting rate must fall between the floor and the initial rate plus the lifetime cap.');
  const rate=v=>v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:5})+'%';
  const payment=v=>(Math.abs(v)<0.005?0:v).toLocaleString('en-US',{style:'currency',currency:'USD'});
  return `<p>Index plus margin gives ${rate(resetInputs.index+resetInputs.margin)}. The allowed range for this adjustment is ${rate(result.lower)} to ${rate(result.upper)}.</p>
    <div class="metrics">${metric('Next illustrative rate',rate(result.reset))}${metric('Current monthly P&I',payment(result.before))}${metric('New monthly P&I',payment(result.after))}${metric('Monthly change',payment(result.change))}</div>`;
}
const budgetInputs={income:6000,housing:1800,other:1900,debt:400,flexible:900,savings:15000,loss:25,increase:10,linked:false};
function householdPanel(){
  const names={income:'Take-home pay',housing:'Housing',other:'Other essentials',debt:'Other debt payments',
    flexible:'Flexible spending',savings:'Emergency savings',loss:'Income drop (%)',increase:'Other essentials increase (%)'};
  return `<section class="panel lab-controls" id="household-budget"><h2>Could you cover a household shock?</h2>
    <p>Try the example or enter your monthly amounts in dollars. Emergency savings is a single balance. These figures stay in this tab.</p>
    <div class="form-grid">${Object.entries(names).map(([key,name])=>`<label class="field">${name}
      <input data-house="${key}" type="number" min="0" step="any" value="${Number.isFinite(budgetInputs[key])?budgetInputs[key]:''}"></label>`).join('')}</div>
    <label class="check"><input type="checkbox" data-house="linked" ${budgetInputs.linked?'checked':''}>Add principal and interest from the adjustable-rate example below</label>
    <p class="caption">If linked, exclude that loan payment from housing and other debt. Keep taxes, insurance and other housing costs in housing. The cost increase applies only to other essentials.</p>
    <div id="household-result" role="status">${householdResult()}</div></section>`;
}
function householdResult(){
  const budget=householdBudget(budgetInputs,mortgageReset(resetInputs));
  if(!budget)return notice('Check the amounts and linked loan. Use nonnegative figures and shocks from 0% to 100%.');
  const {before,after}=budget;
  const cash=n=>(n<0?'−':'')+money(Math.abs(n));
  const months=n=>n===null?'—':fmt(n,1)+' months';
  const rows=[
    ['Take-home income',r=>money(r.pay)],['Essential expenses',r=>money(r.essentials)],
    ['Housing share of take-home pay',r=>pct(r.housingShare)],['Debt share including linked loan',r=>pct(r.debtShare)],
    ['Left after all spending',r=>cash(r.margin)],['Shortfall after cutting flexible spending',r=>money(r.gap)],
    ['Savings coverage with no income',r=>months(r.emergencyMonths)]
  ];
  if(budgetInputs.linked)rows.splice(1,0,['Linked principal and interest',r=>money(r.loan)]);
  const conclusion=after.gap?`After cutting flexible spending, essentials still exceed income by ${money(after.gap)} a month. Savings cover ${months(after.monthsUntilEmpty)} of that gap.`:
    after.margin<0?`Cutting flexible spending by ${money(-after.margin)} per month would cover the gap in this example.`:
    `The stressed budget has ${money(after.margin)} left per month after all spending.`;
  return '<p class="budget-outcome">'+esc(conclusion)+'</p>'+table(rows.map(([measure,read])=>({Measure:measure,Before:read(before),'After shock':read(after)})))+
    '<p class="caption">The shock persists each month. Savings earn no interest. Housing and debt shares overlap when a loan is linked. An empty ratio has no positive denominator.</p>'+
    (after.essentials+after.flexible>0?'<button data-use-household>Use stressed expenses in Retirement Income</button><p class="caption">Replaces the working budget with 12 months of stressed expenses. Keeps other retirement inputs and saved plans unchanged.</p>':'');
}

async function householdView(){
  let data;
  let html=intro('HOUSEHOLD CONDITIONS','Household financial stress','Mortgage exposure, observed delinquency and a transparent adjustable-rate payment scenario.');
  try{data=await load('household-stress');if(data.generated!==catalog.generated)throw new Error('Release mismatch');}catch(e){rethrowViewError(e);data={generated:null,metrics:[]};html+=notice(e instanceof ReleaseMismatch?e.message:'Mortgage context data could not be loaded.');}
  const get=id=>data.metrics.find(m=>m.id===id);
  html+=contextWarnings(data);
  const arm=get('arm_count_share'),balance=get('arm_balance_share');
  const count=arm?.points?.at(-1),bal=balance?.points?.at(-1);
  html+=answerPanel(contextMetricStatus(arm,data.generated)==='current'&&contextMetricStatus(balance,data.generated)==='current'&&[arm,balance].every(m=>m?.release_evidence?.coverage_status!=='mismatch')&&Number.isFinite(count?.value)&&Number.isFinite(bal?.value)&&count.date===bal.date
    ?fmt(count.value,1)+'% of outstanding loans were adjustable-rate, representing '+fmt(bal.value,1)+'% of unpaid principal balances. Actual reset dates are not observed.'
    :'Current national ARM exposure cannot be verified. Historical readings are shown where available.',arm?.latest_observation);
  html+='<div class="metrics">'+['arm_count_share','arm_balance_share','coupon_under4','arm_origination_share'].map(id=>contextTile(get(id),data)).join('')+'</div>';
  html+=householdPanel();
  html+='<section class="panel"><h2>How much of the mortgage market faces a reset?</h2>'+table([
    ['New adjustable-rate loans','arm_origination_share','New loans'],
    ['Outstanding adjustable-rate loans','arm_count_share','Outstanding loans'],
    ['Outstanding adjustable-rate balances','arm_balance_share','Unpaid principal']
  ].map(([Measure,id,Base])=>{
    const m=get(id),v=m?.points?.filter(p=>Number.isFinite(p.value)).at(-1);
    return {Measure,Base,Share:v?fmt(v.value,2)+'%':'Unavailable',Period:v?.date,Status:m?.release_evidence?.coverage_status==='mismatch'?'Coverage mismatch':contextMetricStatus(m,data.generated)};
  }).concat([{Measure:'Already adjusting',Base:'Outstanding loans',Share:'Unavailable',Period:null,Status:'No schedule'},
    {Measure:'First reset in the next year',Base:'Outstanding loans',Share:'Unavailable',Period:null,Status:'No schedule'}]))+
    '<p class="caption">Loan age alone cannot tell us when a rate first changes. Contracts have different fixed periods, and some loans refinance or pay off before the reset.</p></section>';
  html+=contextChart(data,['arm_count_share','arm_balance_share'],'How much mortgage exposure is adjustable-rate?','% of separate denominators');
  html+=contextChart(data,['arm_recent','arm_older'],'When were outstanding adjustable-rate loans originated?','% of outstanding loan count');
  html+=contextChart(data,['arm_origination_share','refinance_share'],'How are new mortgage originations changing?','% of new loan count');
  if(get('fhfa_past_due_30_89')||get('fhfa_past_due_90_plus')){
    html+='<section class="panel"><h2>Quarterly mortgage performance (FHFA)</h2><p class="caption">Separately reported quarter-end past-due rates. FHFA and CFPB use different treatment of missing performance records; these histories are not spliced.</p><div class="metrics">'+['fhfa_past_due_30_89','fhfa_past_due_90_plus'].map(id=>contextTile(get(id),data)).join('')+'</div></section>';
    html+=contextChart(data,['fhfa_past_due_30_89','fhfa_past_due_90_plus'],'Quarterly past-due mortgage history (FHFA)','% of active loans');
  }
  html+=contextChart(data,['delinquency_30_89','delinquency_90_plus'],'Monthly delinquency history (CFPB)','% of mortgage sample');
  const baseline=['MORTGAGE30US','MORTGAGE15US','SOFR','TDSP','DRSFRMACBS','DRCLACBS','DRCCLACBS','HOUST','MSACSR','CSUSHPINSA'].map(id=>catalog.indicators.find(i=>i.series_id===id)).filter(Boolean);
  html+='<section class="panel"><h2>Household borrowing and housing conditions</h2>'+referenceRateNotices(baseline.map(i=>i.series_id))+(baseline.some(i=>['MORTGAGE15US','MORTGAGE30US'].includes(i.series_id)&&publicationHeld(i.series_id))?'<p><a href="https://www.freddiemac.com/pmms" target="_blank" rel="noopener noreferrer">See the latest 15-year and 30-year mortgage rates at Freddie Mac</a></p><details><summary>Mortgage rates are available at the source only</summary>'+notice(heldReason('MORTGAGE30US'))+'<p><a href="'+esc(heldPublisherEvidence('MORTGAGE30US'))+'" target="_blank" rel="noopener noreferrer">Freddie Mac content use and syndication terms</a></p></details>':'')+table(baseline.map(i=>({Indicator:i.name,Value:obs(i).value,Units:i.unit,Date:obs(i).observed_at,Status:publicationHeld(i.series_id)?'Source only':obs(i).status})))+'</section>';
  html+=`<section class="panel">
    <h2>Illustrative next payment reset</h2>
    <p>Model one loan using the balance and term remaining at the reset. Inputs stay in this browser. This example cannot estimate national exposure or predict reset dates.</p>
    <label>Next adjustment <select id="reset-stage">
      <option value="first"${resetInputs.stage==='first'?' selected':''}>First adjustment</option>
      <option value="later"${resetInputs.stage==='later'?' selected':''}>Later adjustment</option>
    </select></label>
    <div class="reset-fields" id="reset-fields">${resetFields()}</div>
    <div id="reset-result" role="status" aria-atomic="true">${resetResult()}</div>
    <p class="caption">Use your loan’s <a href="https://www.consumerfinance.gov/ask-cfpb/what-are-rate-caps-with-an-adjustable-rate-mortgage-arm-and-how-do-they-work-en-1951/">adjustment caps</a>. The first adjustment starts from the initial rate. Later adjustments start from the current rate. This example applies the same adjustment cap up and down, a rate floor and a lifetime ceiling based on the initial rate.</p>
    <p class="caption">Fully amortizing principal and interest only. Excludes taxes, insurance, fees, negative amortization and payment caps.</p>
  </section>`;
  html+='<section class="panel"><details><summary>Source dates, interpretation and coverage</summary><p>FHFA NMDB national estimates: age of ARM origination is not a reset schedule. Coupon is the rate at origination. No future reset calendar or already-adjusted share is available from these aggregates. CFPB delinquency uses its published national row, not a mean of state rates. FHFA quarterly past-due rates use active loans and its stale-account rule; they are not substituted for CFPB observations. Source vintages may be revised. Publisher listing dates and reference periods are separate from observation age and download retrieval; a matching listing does not make older data current.</p>'+table(data.metrics.map(m=>({Measure:m.name,Publisher:m.publisher,Denominator:m.denominator,Observation:m.latest_observation,'Observation age':statusLabel(contextMetricStatus(m,data.generated)),Retrieved:m.retrieved,'Archive retrieval':m.retrieved?'Verified':'Unverified','Listed publication':m.release_evidence?.published,'Listed through':m.release_evidence?.reported_through,'Listing comparison':publicationCoverageLabel(m),'Listing checked':m.release_evidence?.checked_at,Cadence:m.cadence,Source:m.source_url,Reason:m.error})))+'<p><a href="https://www.fhfa.gov/data/nmdb">FHFA national mortgage statistics</a> · <a href="https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/">CFPB published data</a></p></details></section>';
  return html;
}

function sovereignMapPanel(data){
  const model=sovereignMap(data,catalog),rows=sovereignMapRows(model);
  let html='<section class="panel" data-sovereign-map><h2>Government debt map</h2>'+
    '<p class="caption">Regional country tiles, not geographic boundaries or relative land areas. The eight economies are a selected BIS series set, not global coverage. Values are consolidated gross core general-government debt as a percentage of GDP.</p>';
  if(!model.available)html+=notice('No current, comparable country observations are verified. The tiles show missing coverage, not zero debt.');
  else{
    if(model.available<model.total)html+=notice('Some countries have no verified current reading for the newest available quarter. They are not colored using an older quarter.',true);
    html+='<p><strong>'+model.available+' of '+model.total+' selected economies · quarter ending '+esc(model.date)+'</strong></p>';
    if(model.available<2)html+='<p class="caption">Only one country has a verified latest-quarter reading; a cross-country comparison is not available.</p>';
  }
  html+='<div class="sovereign-map-regions" aria-label="Schematic regional country tiles, debt as percentage of GDP">'+SOVEREIGN_REGIONS.map(region=>
    '<section class="sovereign-map-region"><h3>'+esc(region.name)+'</h3><ul class="sovereign-map-countries">'+
    model.tiles.filter(row=>row.region===region.name).map(row=>
      '<li class="sovereign-map-tile debt-band-'+row.band+'" data-country="'+row.code+'" data-band="'+row.band+'">'+
      '<span class="sovereign-map-code">'+row.code+'</span><span class="sovereign-map-country">'+esc(row.name)+'</span>'+
      '<strong class="sovereign-map-value">'+(row.value===null?'Not comparable':esc(String(row.value))+'%')+'</strong>'+
      (row.value===null?'<span class="sovereign-map-status">'+esc(row.status)+'</span>':'')+'</li>').join('')+'</ul></section>').join('')+'</div>';
  html+='<ul class="sovereign-map-legend" aria-label="Debt to GDP bands">'+SOVEREIGN_BANDS.map(b=>
    '<li><span aria-hidden="true" class="debt-band-'+b.id+'"></span>'+esc(b.label)+'</li>').join('')+'</ul>'+
    '<p class="caption">Darker blue means a larger published ratio, not a risk grade or forecast. Unequal latest quarters, stale data and unverified observations are withheld. History changes the time-series chart, not this comparison.</p>'+
    '<details><summary>View selected country values, periods and sources</summary>'+
    table(rows)+'<div class="download-row">'+download('Export sovereign debt map values',rows,'sovereign-debt-map.csv')+'</div></details>';
  return html+'<p class="caption">Source: <a href="https://data.bis.org/topics/TOTAL_CREDIT" target="_blank" rel="noopener noreferrer">Bank for International Settlements (BIS), Credit to the non-financial sector, WS_TC 2.0</a> · <a href="https://data.bis.org/help/legal" target="_blank" rel="noopener noreferrer">Statistical reuse terms</a>. No BIS endorsement implied. Country coverage/proxies differ; ratios do not establish borrowing needs or default probabilities.</p></section>';
}

async function sovereignView(){
  let data;
  let html=intro('SOVEREIGN CONDITIONS','Global sovereign debt','Compare general-government core debt relative to GDP using a consistent BIS definition.');
  try{data=await load('global-sovereign');if(data.generated!==catalog.generated)throw new Error('Release mismatch');}catch(e){rethrowViewError(e);return html+notice(e instanceof ReleaseMismatch?e.message:'The sovereign debt snapshot could not be loaded.');}
  html+=contextWarnings(data);
  if(data.transport==='BIS compact bulk')html+=notice('The primary BIS service was unavailable. These readings use the same definitions from the BIS bulk download.',true);
  const current=data.metrics.filter(m=>contextMetricStatus(m,data.generated)==='current');
  // Do not compare asynchronous quarter observations as if they were contemporaneous.
  const dates=new Set(current.map(m=>m.latest_observation));
  html+=answerPanel(current.length&&dates.size===1?current.length+' of '+data.metrics.length+' economies have current, same-quarter BIS debt readings. Debt ratios do not measure immediate refinancing needs.':'Coverage is incomplete or dates differ. Compare each economy on its own observation date.',dates.size===1?[...dates][0]:'');
  html+=sovereignMapPanel(data);
  html+='<div class="metrics">'+data.metrics.map(m=>contextTile(m,data)).join('')+'</div>';
  if(data.metrics.length===8&&data.metrics.every(m=>!m.points.length)){
    const archive={US:115.4,JP:191.7,GB:102.7,DE:63.3,FR:118.9,CA:101.9,CN:101.7,AU:51.7};
    html+='<section class="panel"><h2>Historical reference · June 2026</h2><p>Current figures unavailable. This fixed quarter is excluded from current readings and comparisons.</p>'+
      table(data.metrics.filter(m=>Object.hasOwn(archive,m.id)).map(m=>({Economy:m.name,'June 2026 debt / GDP':fmt(archive[m.id],1)+'%'})))+
      '<p class="caption">Bank for International Settlements, WS_TC 2.0 · <a href="https://data.bis.org/bulkdownload">BIS bulk download</a> retrieved December 23, 2026. Figures may be revised.</p></section>';
  }
  html+=contextChart(data,['US','JP','GB','DE','FR','CA','CN','AU'],'How have national government debt ratios changed?','% of GDP');
  html+='<section class="panel"><h2>Latest reported observations</h2>'+table(data.metrics.map(m=>({Economy:m.name,'Debt / GDP (%)':m.points.filter(p=>Number.isFinite(p.value)).at(-1)?.value,Observation:m.latest_observation,Status:contextMetricStatus(m,data.generated)})))+'<details><summary>Source, definitions and limitations</summary><p>'+esc(data.method)+'</p><p>Source: Bank for International Settlements (BIS), Credit to the non-financial sector, series WS_TC 2.0. Nominal debt values; excludes liabilities outside core debt instruments. No inference of reset dates, maturity schedules, or default risk. U.S. federal Treasury stock/auctions on Global Macro Watch use a different scope.</p><p><a href="https://data.bis.org/topics/TOTAL_CREDIT">BIS data and methodology</a> · <a href="https://data.bis.org/help/legal">BIS statistical reuse terms</a></p>'+table(data.metrics.map(m=>({Economy:m.name,Publisher:m.publisher,Source:m.source_url,Retrieved:m.retrieved,Reason:m.error})))+'</details></section>';
  return html;
}
async function render(editedField=null){
  nav();
  if(refreshing||!catalog)return;
  if(rendering){rerender=true;task++;return;}
  rendering=true;
  const current=++task;activeView={task:current,epoch:refreshEpoch,catalog};plots=[];downloads=new Map();
  try{
    let html=['regimes','fiscal','lookalikes'].includes(state.view)?await studies.view(catalog):state.view==='method'?methodView():state.view==='jst'?jstView():state.view==='cycles'?await cyclesView():state.view==='boomer'?await boomerView():state.view==='health'?await healthView():state.view==='sovereign'?await sovereignView():state.view==='valuation'?await valuationView():state.view==='stocks'?await stockValuationView():state.view==='companies'?await companyResearchView():state.view==='household'?await householdView():state.view==='macro'?await macroWatchView():state.view==='flows'?await flowAtlasView():state.view==='history'?await historyView():state.view==='portfolio'?await portfolioView():state.view==='compare'?await compareView():state.view==='income'?lab.incomeView(await load('portfolio')):['cpi','gdp'].includes(state.view)?await macroView():await riskView();
    if(current!==task)return;
    if(state.view==='income'){
      lab.mountIncome($('#content'),html,editedField);
      lab.trials.labelTables();
    }
    else if(state.view==='cycles'){
      $('#content').innerHTML=html.html;
      bindCycles($('#content'),html.audit,html.portfolio,{esc,pct,download});
    }
    else $('#content').innerHTML=html;
    if(state.view==='companies')mountCompanyResearch($('#content'),{rerender:()=>render()});
    // Keep attribution beside the first chart without preceding the main insight.
    const brief=$('.overview-brief');
    if(brief)brief.after(fredNotice);
    else $('#snapshot-status').before(fredNotice);
    $('#snapshot-status').innerHTML=['history','portfolio','compare','income','regimes','lookalikes','fiscal','method','health','jst','cycles','boomer'].includes(state.view)?'':expiry(catalog)?notice('The current-data snapshot is overdue. Previously retrieved readings remain visible; watch conditions and direction are withheld. Historical tools still work.'):catalog.mode==='offline'?notice('Current feeds are not connected yet. Historical cases and portfolio tools use verified bundled data.'): `<div class="snapshot">${state.view==='overview'?'Updated':'Data snapshot retrieved'} ${esc(date(catalog.generated))} <button id="reload" style="margin-left:10px;font-size:.75rem;min-height:30px;padding:3px 9px">Check for update</button></div>`;
    let focusTarget=null;
    if(pendingFocus==='spotlight'){
      pendingFocus=null;
      $('.overview-metrics [aria-pressed="true"]')?.focus({preventScroll:true});
    }else if(pendingFocus){
      const target=pendingFocus==='detail'?$('#indicator-detail h2')||$('#content h1'):$('#content h1');
      pendingFocus=null;
      if(target&&!$('#main').inert){
        focusTarget=target;target.setAttribute('tabindex','-1');
        target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
      }
    }
    for(const p of plots){if(current!==task)break;const el=document.getElementById(p.id);if(el?.closest('details:not([open])'))continue;await mountPlot(p);}
    // Plotly may increase the height of charts above the detail after initial
    // focus. Keep the browsed heading visible unless the person moved focus.
    if(current===task&&focusTarget&&document.activeElement===focusTarget)focusTarget.scrollIntoView({block:'start'});
    if(current===task){
      if(state.view!=='overview')showImpact=false;
      if(state.view==='overview'&&$('.visit-brief'))visits.commit();
      retryBudget.reset();
    }
  }catch(e){
    if(current===task&&!(e instanceof ViewSuperseded)){
      if(retryBudget.claim(e))void refreshSnapshot({automatic:true,cause:e});
      else if(e instanceof ReleaseMismatch)releaseFailure(e);
      else{$('#content').innerHTML=notice(e.message)+'<button id="retry">Try again</button>';console.error(e);}
    }
  }finally{activeView=null;rendering=false;if(rerender){rerender=false;render();}}
}
function setMenu(open,restoreFocus=false){
  const show=open&&mobileNavigation.matches;
  $('#sidebar').classList.toggle('open',show);
  $('#menu-toggle').setAttribute('aria-expanded',String(show));
  $('#menu-backdrop').hidden=!show;
  $('#main').inert=show;
  if(show){
    const target=$('#navigation [aria-current="page"]')||$('#navigation a');
    const group=target?.closest('details');if(group)group.open=true;
    target?.focus();
  }
  else if(restoreFocus&&mobileNavigation.matches)$('#menu-toggle').focus();
}
function navigate(query){
  showImpact=false;
  const route=readRoute(query,names,aliases,{inheritedYears:state.yearsCustomized?state.years:null,inheritedRegime:state.regime});
  Object.assign(state,route,{filter:'All',search:''});
  history.pushState({},'',routeSearch(state));
  setMenu(false);
  $('#main').focus({preventScroll:true});
  pendingFocus=route.series?'detail':'heading';
  window.scrollTo(0,0);
  render();
}
document.addEventListener('toggle',e=>{if(e.target?.tagName!=='DETAILS'||!e.target.open)return;for(const p of plots){const el=document.getElementById(p.id);if(el&&e.target.contains(el))mountPlot(p);}},true);
document.addEventListener('click',e=>{
  if(e.target.closest('.watch-jump')){
    const target=$('#watchlist h2');
    target.focus({preventScroll:true});target.scrollIntoView({block:'start'});return;
  }
  const choice=e.target.closest('[data-spotlight]');
  if(choice){
    if(choice.getAttribute('aria-pressed')!=='true'){
      state.spotlight=choice.dataset.spotlight;pendingFocus='spotlight';render();
    }
    return;
  }
  const a=e.target.closest('a[href^="?view="]');if(a&&isPlainLinkClick(e)&&!a.target&&!a.hasAttribute('download')){e.preventDefault();navigate(new URL(a.href).search);return;}
  const downloadButton=e.target.closest('[data-download]');if(downloadButton){const d=downloads.get(downloadButton.dataset.download);if(d){const url=URL.createObjectURL(new Blob([toCSV(d.rows)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=d.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}return;}
  const row=e.target.closest('[data-series]');
  if(row&&!e.target.closest('a,input,select,textarea')&&(!e.target.closest('button')||e.target.closest('button[data-series]'))){
    state.series=row.dataset.series;history.replaceState({},'',routeSearch(state));pendingFocus='detail';render();return;
  }
  const filter=e.target.closest('[data-filter]');if(filter){state.filter=filter.dataset.filter;if(state.filter==='All'&&publicationHeld(state.series))state.series=null;render();return;}
  const months=e.target.closest('[data-months]');if(months){state.months=Number(months.dataset.months);render();return;}
  if(e.target.hasAttribute('data-plan-impact')){showImpact=!showImpact;render();return;}
  if(e.target.dataset.windowStart){
    state.start=Number(e.target.dataset.windowStart);state.end=Number(e.target.dataset.windowEnd);
    state.scenario=-1;navigate('?view=compare');return;
  }
  if(e.target.dataset.replay){
    state.start=state.end=Number(e.target.dataset.replay);
    state.scenario=-1;state.highlight='Custom';navigate('?view=portfolio');return;
  }
  if(e.target.dataset.pin){
    const id=e.target.dataset.pin;
    try{
      const items=pins();
      if(items.has(id))items.delete(id);else items.add(id);
      localStorage.setItem(pinKey,JSON.stringify([...items]));
      render();
    }catch{e.target.textContent='Storage unavailable. Check browser settings.';}
    return;
  }
  const plan=e.target.closest('[data-plan]');
  if(plan){lab.manage(plan,navigate,render);return;}
  if(e.target.hasAttribute('data-use-household')){
    const budget=householdBudget(budgetInputs,mortgageReset(resetInputs));
    if(budget){lab.useHousehold(budget.after);navigate('?view=income');}
    return;
  }
  if(e.target.hasAttribute('data-jump-trial')){
    $('#trial-topic').focus({preventScroll:true});$('#experiments').scrollIntoView({block:'start'});return;
  }
  if(e.target.dataset.budget){lab.budget(Number(e.target.dataset.budget));pendingFocus='heading';render();return;}
  if(e.target.hasAttribute('data-print-income')){window.print();return;}
  if(e.target.hasAttribute('data-income-result')){
    const summary=$('#income-summary');
    summary.focus({preventScroll:true});summary.scrollIntoView({block:'start'});return;
  }
  if(e.target.hasAttribute('data-import-mix')){lab.copy();render();return;}
  if(e.target.hasAttribute('data-worst')){lab.edit('start',Number(e.target.dataset.worst));pendingFocus='heading';render();return;}
  if(e.target.hasAttribute('data-all-years')){lab.full();pendingFocus='heading';render();return;}
  const scenario=e.target.closest('[data-scenario]');if(scenario){state.scenario=Number(scenario.dataset.scenario);state.start=null;state.highlight='Custom';render();return;}
  if(e.target.id==='reload'||e.target.id==='retry')void refreshSnapshot();
});
document.addEventListener('submit',e=>{
  if(e.target.id==='experiment-form'){e.preventDefault();lab.trials.calculate(e.target);}
});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.closest('#experiment-form')){$('#experiment-output').textContent='Calculate to update this comparison.';return;}
  if(t.dataset.house){
    budgetInputs[t.dataset.house]=t.type==='checkbox'?t.checked:t.valueAsNumber;
    $('#household-result').innerHTML=householdResult();return;
  }
  if(!t.matches('input[data-reset]'))return;
  resetInputs[t.dataset.reset]=t.valueAsNumber;
  $('#reset-result').innerHTML=resetResult();
  if(budgetInputs.linked)$('#household-result').innerHTML=householdResult();
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='trial-topic'){lab.trials.change(t.value);return;}
  if(t.id==='plan-baseline'){lab.compareAgainst(t.value);render();return;}
  if(t.dataset.study){studies.change(t);render();return;}
  if(t.id==='reset-stage'){
    resetInputs.stage=t.value;
    $('#reset-fields').innerHTML=resetFields();
    $('#reset-result').innerHTML=resetResult();
  if(budgetInputs.linked)$('#household-result').innerHTML=householdResult();
    return;
  }
  if(t.id==='history'){state.yearsCustomized=true;state.years=Number(t.value);history.replaceState({},'',routeSearch({...state,series:new URLSearchParams(location.search).get('series')}));}
  else if(t.id==='search')state.search=t.value;
  else if(t.id==='details')state.details=t.checked;
  else if(t.id==='regime'){state.regime=t.value;history.replaceState({},'',routeSearch(state));}
  else if(t.id==='pre-only')state.pre=t.checked;
  else if(t.id==='cpi-approximate')state.cpiApproximate=t.checked;
  else if(t.id==='macro-recent')state.macroRecent=t.checked;
  else if(t.dataset.cpiSeries){state.cpiSeries=t.checked?[...state.cpiSeries,t.dataset.cpiSeries]:state.cpiSeries.filter(s=>s!==t.dataset.cpiSeries);}
  else if(t.id==='historical-cpi')lab.edit('inflation',t.checked?null:2.5);
  else if(t.id==='income-start'||t.id==='income-end'){
    lab.setPeriod($('#income-start').valueAsNumber,$('#income-end').valueAsNumber);
  }
  else if(t.id==='income-market')lab.edit('start',Number(t.value));
  else if(t.id.startsWith('income-')){
    const value=t.type==='checkbox'?t.checked:t.id==='income-rule'?t.value:
      t.id==='income-compareStart'?Number(t.value):t.valueAsNumber;
    lab.edit(t.id.slice(7),value);
  }
  else if(t.dataset.weight){state.weights[t.dataset.weight]=t.valueAsNumber;state.highlight='Custom';}
  else if(['balance','start','end'].includes(t.id)){state[t.id]=t.valueAsNumber;if(t.id!=='balance')state.scenario=-1;}
  else if(['real','log'].includes(t.id))state[t.id]=t.checked;
  else if(t.id==='highlight')state.highlight=t.value;
  else if(t.id==='budget-period'){
    state.budgetPeriod=t.value;
    render().then(()=>$('#budget-period')?.focus({preventScroll:true}));
    return;
  }
  else return;
  render(t.closest('#household,#income-calendar')?t.id:null);
});
$('#menu-toggle').addEventListener('click',()=>{const open=$('#sidebar').classList.contains('open');setMenu(!open,open);});
$('#menu-backdrop').addEventListener('click',()=>setMenu(false,true));
mobileNavigation.addEventListener('change',()=>setMenu(false));
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&$('#sidebar').classList.contains('open')){e.preventDefault();setMenu(false,true);}
});
window.addEventListener('popstate',()=>{
  const route=readRoute(location.search,names,aliases);
  Object.assign(state,route,{filter:'All',search:''});
  setMenu(false);
  pendingFocus=route.series?'detail':'heading';
  render();
});
$('#year').textContent=new Date().getFullYear();
await refreshSnapshot();
let lastFreshnessStamp=catalog?`${new Date().toISOString().slice(0,10)}:${expiry(catalog)}`:'';
setInterval(()=>{if(!catalog)return;const stamp=`${new Date().toISOString().slice(0,10)}:${expiry(catalog)}`;if(stamp!==lastFreshnessStamp){lastFreshnessStamp=stamp;render();}},60000);
