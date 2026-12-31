// Public SEC annual fundamentals and user-entered research scenarios only.
// No market-data vendor feed, price scraping, or financial recommendation.
import {annualMetrics,dcfe,reverseDcf,sensitivityGrid,sectorGuidance,macroScenarioInputs,peerFcfComparison,historicalFcfMultipleSummary} from './company-valuation.js';

import {incomeBridge,cashBridge,companyFlowFresh,companySankey,signedUSD} from './company-flows.js';

const SOURCE='https://data.sec.gov/api/xbrl/companyfacts/';
export const COMPANY_UNIVERSE=Object.freeze({
  AAPL:320193,ABBV:1551152,AMD:2488,AMZN:1018724,CAT:18230,COST:909832,CRM:1108524,
  CSCO:858877,HD:354950,IBM:51143,INTC:50863,JNJ:200406,KO:21344,LOW:60667,MCD:63908,
  MRK:310158,MSFT:789019,NVDA:1045810,ORCL:1341439,PEP:77476,PG:80424,QCOM:804328,
  TSLA:1318605,TXN:97476,WMT:104169,
});
const TAGS={
  operating_cash_flow:['NetCashProvidedByUsedInOperatingActivities'],
  capital_expenditures:['PaymentsToAcquireProductiveAssets','PaymentsToAcquirePropertyPlantAndEquipment'],
  revenue:['RevenueFromContractWithCustomerExcludingAssessedTax','Revenues','SalesRevenueNet'],
  net_income:['NetIncomeLoss'],
  diluted_shares:['WeightedAverageNumberOfDilutedSharesOutstanding'],
};
const tickerList=Object.keys(COMPANY_UNIVERSE);
const SEC_CONTACT_UNCONFIGURED='SEC contact identity not configured; source not requested.';
const sourceUrl=cik=>SOURCE+'CIK'+String(cik).padStart(10,'0')+'.json';
const fallbackCompanies=()=>tickerList.map(ticker=>({ticker,cik:COMPANY_UNIVERSE[ticker],name:null,annual:[],error:'SEC data unavailable or not verified.'}));
const dateNumber=s=>{
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
  const n=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n:null;
};
const DAY=86400000;
const n=v=>typeof v==='number'&&Number.isFinite(v);
const exactKeys=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const completeAnnual=a=>n(a?.free_cash_flow);
const age=(a,now)=>a?Math.floor((now-dateNumber(a.end))/DAY):Infinity;

// Browser-side integrity checks mirror the exporter contract. The app separately
// checks the release pointer and generation binding before passing this payload.
export function validateCompanyResearch(data){
  if(!exactKeys(data,['schema','generated','source','companies'])||data.schema!==1||data.source!==SOURCE||
    typeof data.generated!=='string'||!/(?:Z|[+-]\d{2}:\d{2})$/.test(data.generated)||!Number.isFinite(Date.parse(data.generated))||Date.parse(data.generated)>Date.now()+300000||
    !Array.isArray(data.companies)||data.companies.length!==tickerList.length)return false;
  const currentDate=dateNumber(data.generated.slice(0,10));
  if(currentDate===null)return false;
  for(const [i,c] of data.companies.entries()){
    const ticker=tickerList[i],cik=COMPANY_UNIVERSE[ticker];
    if(!exactKeys(c,['ticker','cik','name','source_url','source_sha256','error','annual'])||
       c.ticker!==ticker||c.cik!==cik||c.source_url!==sourceUrl(cik)||!Array.isArray(c.annual)||c.annual.length>11)return false;
    if(c.error!==null){
      if(!['Offline preview; source not requested.','SEC data unavailable or not verified.','SEC access limited; remaining issuer requests paused.','SEC retrieval paused after consecutive source failures.','SEC retrieval time budget reached; remaining issuer requests paused.',SEC_CONTACT_UNCONFIGURED].includes(c.error)||
        c.name!==null||c.source_sha256!==null||c.annual.length)return false;
      continue;
    }
    if(typeof c.name!=='string'||!c.name.trim()||typeof c.source_sha256!=='string'||!/^[a-f0-9]{64}$/.test(c.source_sha256))return false;
    let previous=-Infinity;
    for(const a of c.annual){
      if(!exactKeys(a,['start','end','filed','accession','facts','free_cash_flow']))return false;
      const start=dateNumber(a.start),end=dateNumber(a.end),filed=dateNumber(a.filed);
      if(start===null||end===null||filed===null||start<=previous||end>filed||filed>currentDate||
        (end-start)/DAY+1<350||(end-start)/DAY+1>380||
        typeof a.accession!=='string'||!/^\d{10}-\d{2}-\d{6}$/.test(a.accession)||!exactKeys(a.facts,Object.keys(TAGS)))return false;
      previous=end;
      for(const [k,tags] of Object.entries(TAGS)){
        const f=a.facts[k];
        if(f===null)continue;
        if(!exactKeys(f,['tag','value'])||!tags.includes(f.tag)||!n(f.value)||
          (k==='capital_expenditures'&&f.value<0)||(k==='diluted_shares'&&f.value<=0))return false;
      }
      const cfo=a.facts.operating_cash_flow?.value,capex=a.facts.capital_expenditures?.value;
      if((a.free_cash_flow!==null&&!n(a.free_cash_flow))||a.free_cash_flow!==(n(cfo)&&n(capex)?cfo-capex:null))return false;
    }
  }
  return true;
}

export function companyDataStatus(data,now=Date.now()){
  const valid=validateCompanyResearch(data),companies=valid?data.companies:fallbackCompanies();
  const unavailable=[],late=[],partialHistory=[];
  for(const c of companies){
    const latest=c.annual.at(-1);
    if(!completeAnnual(latest))unavailable.push(c.ticker);
    if(latest&&age(latest,now)>460)late.push(c.ticker);
    if(c.annual.length<11||c.annual.some(a=>!completeAnnual(a))||
      new Set(c.annual.map(a=>a.facts.capital_expenditures?.tag).filter(Boolean)).size>1||
      c.annual.some((a,i)=>i>0&&dateNumber(a.start)-dateNumber(c.annual[i-1].end)!==DAY))partialHistory.push(c.ticker);
  }
  return {unavailable,late,partialHistory,available:companies.length-unavailable.length,total:companies.length};
}

// Count issuers with an actually drawable, current, verified accounting
// bridge. Having a schema-valid unavailable row does not count as coverage.
export function companyFlowCoverage(data,{expires,sourceMode,expired,now=Date.now()}={}){
  const total=tickerList.length;
  if(!validateCompanyResearch(data))return {available:0,total,contactMissing:false};
  const contactMissing=data.companies.every(c=>c.error===SEC_CONTACT_UNCONFIGURED);
  const available=data.companies.filter(c=>{
    const latest=c.annual.at(-1);
    if(!companyFlowFresh({generated:data.generated,expires,sourceMode,expired,latest,now}))return false;
    return (incomeBridge(latest)?.links.length??0)>0||(cashBridge(latest)?.links.length??0)>0;
  }).length;
  return {available,total,contactMissing};
}
export function companyFlowCoverageText(coverage){
  return coverage.available+' / '+coverage.total+' issuers have current verified financial diagrams.'+
    (coverage.contactMissing?' SEC contact identity is not configured; no source request was made.':'')+
    (!coverage.available?' No company financial diagrams are available in this snapshot.':'');
}

const defaults=()=>({cashFlow:'',marketCap:'',shares:'',growth:'5',discount:'10',terminalGrowth:'2',multiple:''});
let selected='AAPL',inputs=defaults(),peerInputs={date:'',caps:{}},historicalCaps={},sectorFilter='All',capexFilter='All',sortBy='ticker',currentView=null;
const toNumber=s=>typeof s==='string'&&s.trim()===''?null:Number.isFinite(Number(s))?Number(s):null;
const B=1e9;
const isFiniteNumber=n;
const validPositive=v=>n(v)&&v>0;
const bill=(ctx,v)=>n(v)?'$'+ctx.fmt(v/B,2)+'B':'Unavailable';
const modelBill=(ctx,v)=>n(v)?'$'+ctx.fmt(v,2)+'B':'Unavailable';
const dollars=(ctx,v)=>n(v)?'$'+ctx.fmt(v,2):'Unavailable';
const percent=(ctx,v)=>n(v)?ctx.fmt(v,1)+'%':'Unavailable';
const times=(ctx,v)=>n(v)?ctx.fmt(v,1)+'×':'Unavailable';
const selectedCompany=companies=>companies.find(c=>c.ticker===selected)||companies[0];
const selectTicker=ticker=>{if(tickerList.includes(ticker)&&ticker!==selected){selected=ticker;inputs=defaults();peerInputs={date:'',caps:{}};historicalCaps={};}};
const field=(ctx,key,label,{min,max,step='any',placeholder=''})=>`<label class="field" for="company-${key}">${ctx.esc(label)}
  <input id="company-${key}" data-company-input="${key}" type="number" min="${min}" max="${max}" step="${step}" value="${ctx.esc(inputs[key])}" placeholder="${ctx.esc(placeholder)}" autocomplete="off"></label>`;

function cashFlowHistory(company,metrics,ctx){
  if(!metrics.history.length)return `<section class="panel"><h2>Free cash flow history</h2>${ctx.notice('No complete annual cash flow observations are available for this issuer.')}</section>`;
  const rows=metrics.history;
  const annual=company.annual;
  const chart=rows.some(r=>isFiniteNumber(r.freeCashFlow))?ctx.plot([{type:'bar',name:'Free cash flow',x:rows.map(r=>r.end),
    y:rows.map(r=>n(r.freeCashFlow)?r.freeCashFlow/B:null),marker:{color:rows.map(r=>r.freeCashFlow<0?'#bd6379':'#315e8e')},
    hovertemplate:'FY ended %{x|%b %d, %Y}<br>FCF $%{y:,.2f} B<extra></extra>'}],
    {xaxis:{type:'date',title:'Fiscal period end',autorange:true},yaxis:{title:'USD billions',zeroline:true},showlegend:false,bargap:.28},false,false,'Annual free cash flow, USD billions'):ctx.notice('No complete annual FCF observations are available; the table shows available individual facts.');
  const rowsHTML=rows.slice().reverse().map(r=>`<tr><th scope="row">${ctx.esc(r.end)}</th><td class="number">${ctx.esc(bill(ctx,r.operatingCashFlow))}</td><td class="number">${ctx.esc(bill(ctx,r.capitalExpenditures))}</td><td>${ctx.esc(capexBasis(r.capexTag))}</td><td class="number">${ctx.esc(bill(ctx,r.freeCashFlow))}</td><td class="number">${ctx.esc(percent(ctx,r.fcfMargin))}</td><td class="number">${ctx.esc(dollars(ctx,r.fcfPerShare))}</td><td>${ctx.esc(r.filed)}</td><td><a href="https://www.sec.gov/Archives/edgar/data/${company.cik}/${r.accession.replace(/-/g,'')}/${r.accession}-index.html" target="_blank" rel="noopener noreferrer">10-K filing</a></td></tr>`).join('');
  const evidenceRows=annual.slice().reverse().map(a=>({FiscalEnd:a.end,Filed:a.filed,Accession:a.accession,
    'Operating cash flow tag':a.facts.operating_cash_flow?.tag??null,'Cash capex tag':a.facts.capital_expenditures?.tag??null,'Revenue tag':a.facts.revenue?.tag??null,'Net income tag':a.facts.net_income?.tag??null,'Diluted shares tag':a.facts.diluted_shares?.tag??null}));
  return `<section class="panel"><h2>Free cash flow history</h2>
    <p class="caption">Nominal USD; each observation is a reported annual fiscal period. Blank periods are not estimated. Cash capex is shown as a positive cash outflow. Definitions can differ across issuers and reporting years; see each observation’s capex tag.</p>
    ${chart}<div class="table-wrap" tabindex="0" aria-label="Annual cash flow history"><table><thead><tr><th scope="col">Fiscal end</th><th scope="col">Operating cash flow</th><th scope="col">Cash capex</th><th scope="col">Cash capex basis</th><th scope="col">FCF</th><th scope="col">FCF margin</th><th scope="col">FCF / diluted share (as filed)</th><th scope="col">Filed</th><th scope="col">Evidence</th></tr></thead><tbody>${rowsHTML}</tbody></table></div>
    <details><summary>Fact tags and filing provenance</summary><p class="caption">The values for each observation are from the same annual filing and matching start/end dates. Cash capital expenditure tags distinguish property, plant and equipment from broader productive assets; neither is necessarily the issuer’s complete reinvestment measure. Historical observations may be repeated or restated in later filings. Diluted shares are filing-specific weighted averages, not a current share count or independently split-adjusted series. A stock split can make adjacent fiscal-period per-share ratios noncomparable.</p>
    ${ctx.table(evidenceRows)}
    <p><a href="${sourceUrl(company.cik)}" target="_blank" rel="noopener noreferrer">SEC Company Facts JSON</a> · <a href="https://www.sec.gov/edgar/browse/?CIK=${company.cik}" target="_blank" rel="noopener noreferrer">SEC issuer filings</a></p>
    <p class="caption jst-digest">Retrieved source SHA-256: ${ctx.esc(company.source_sha256)}</p></details></section>`;
}

// Existing source validation and latest-period selection remain authoritative.
function companyFlowPanel(company,row,data,ctx,now,valid){
  const fresh=valid&&companyFlowFresh({generated:data.generated,expires:ctx.expires,sourceMode:ctx.sourceMode,expired:ctx.expired,latest:row,now});
  const intro='<section class="panel" aria-labelledby="company-flow-heading"><h2 id="company-flow-heading">Company financial flows</h2>';
  if(!fresh)return intro+ctx.notice('Company financial diagrams are withheld without a current verified SEC release and an annual fiscal period within 460 days. No earlier period is substituted.')+'</section>';
  const filing=`https://www.sec.gov/Archives/edgar/data/${company.cik}/${row.accession.replace(/-/g,'')}/${row.accession}-index.html`;
  const models=[
    {id:'income',title:'Revenue to net income',bridge:incomeBridge(row),note:'Revenue equals net income plus the derived net reduction. That difference combines every intervening cost, expense, tax, nonoperating item and other adjustment; it is not a reported expense line. A negative net loss or net increase is a signed accounting offset, not a source of cash.'},
    {id:'cash',title:'Operating cash flow to free cash flow',bridge:cashBridge(row),note:'Operating cash flow less tagged cash capital expenditure equals the free cash flow proxy. A negative operating cash flow runs in reverse; a negative FCF is an accounting deficit, not a financing source. These bands do not trace borrowing or payments. The exact cash capex tag is in the table; it may omit other reinvestment. FCF is not FCFE or cash available to distribute.'},
  ];
  return intro+`<p class="caption">${ctx.esc(company.ticker)} · Fiscal period ${ctx.esc(row.start)} to ${ctx.esc(row.end)} · Filed ${ctx.esc(row.filed)} · Snapshot ${ctx.esc(data.generated)} · Nominal USD billions in chart; signed nominal USD in tables and CSV.</p>
    <p><a href="${filing}" target="_blank" rel="noopener noreferrer">Source annual filing</a> · <a href="${sourceUrl(company.cik)}" target="_blank" rel="noopener noreferrer">SEC Company Facts JSON</a>. All facts within each diagram share the same annual filing and period.</p>`+models.map(({id,title,bridge,note})=>{
      if(!bridge)return `<section data-company-flow="${id}"><h3>${title}</h3>${ctx.notice('Diagram unavailable: the latest annual facts are missing or cannot be reconciled exactly. No prior year or zero is substituted.')}</section>`;
      const trace=companySankey(bridge,ctx.esc),chart=trace?ctx.plot([trace],{height:275,margin:{l:12,r:12,t:8,b:8},font:{size:11,color:'#34495e'}},false,false,title+', USD billions'):ctx.notice('All reconciled terms are zero; there are no nonzero bands.');
      const rows=bridge.rows.map(r=>({Company:company.ticker,'Fiscal start':row.start,'Fiscal end':row.end,Filed:row.filed,Accession:row.accession,Metric:r.label,'Signed USD':signedUSD(r.cents),Basis:r.source,'Source filing':filing}));
      return `<section data-company-flow="${id}"><h3>${title}</h3>${chart}<p class="caption">${ctx.esc(note)} Link widths are absolute magnitudes; signed values are below.</p>
        <details><summary>Signed accounting reconciliation</summary>${ctx.table(rows.map(r=>({Metric:r.Metric,'Signed USD':r['Signed USD'],Basis:r.Basis})))}<div class="download-row">${ctx.download('Download '+(id==='income'?'income':'cash')+' reconciliation CSV',rows,company.ticker+'-'+id+'-reconciliation.csv')}</div></details></section>`;
    }).join('')+'</section>';
}

function macroContext(ctx){
  const rows=Array.isArray(ctx.macro)?ctx.macro.filter(r=>r&&typeof r.label==='string'&&typeof r.date==='string'&&dateNumber(r.date)!==null&&n(r.value)):[];
  if(!rows.length)return '<p class="caption">No verified current rate context is available. Enter your own cost of equity.</p>';
  return `<div class="metrics">${rows.map(r=>ctx.metric(r.label,ctx.fmt(r.value,2)+(r.unit?.startsWith('%')?'':' ')+(r.unit??'%'),'Observed '+r.date)).join('')}</div>
    <p class="caption">Market-rate context only. These readings are neither an individual company’s cost of equity nor an automatic model input.</p>`;
}

function modelHTML(company,ctx){
  const marketCap=toNumber(inputs.marketCap),cashFlow=toNumber(inputs.cashFlow);
  const shares=toNumber(inputs.shares),growth=toNumber(inputs.growth),discount=toNumber(inputs.discount),terminalGrowth=toNumber(inputs.terminalGrowth),multiple=toNumber(inputs.multiple);
  const assumptions={cashFlow,growth,discount,terminalGrowth,years:10};
  const marketValid=validPositive(marketCap)&&marketCap<=1e7,sharesValid=validPositive(shares)&&shares<=1e7;
  const cashValid=validPositive(cashFlow)&&cashFlow<=1e7;
  const multipleValid=validPositive(multiple)&&multiple<=1000;
  const measured=annualMetrics(company.annual,marketValid?marketCap*B:null);
  const model=cashValid&&n(growth)&&n(discount)&&n(terminalGrowth)?dcfe(assumptions):null;
  const reverse=cashValid&&marketValid&&n(discount)&&n(terminalGrowth)?reverseDcf({...assumptions,marketValue:marketCap}):null;
  const fcf=measured.latest?.freeCashFlow;
  let html=`<div class="metrics">
    ${ctx.metric('Annual FCF yield',percent(ctx,measured.fcfYield),'Latest fiscal FCF ÷ entered market cap')}
    ${ctx.metric('Price / annual FCF',times(ctx,measured.priceToFcf),'Entered market cap ÷ positive annual FCF')}
    ${ctx.metric('Scenario equity value',modelBill(ctx,model?.equityValue),'10-year FCFE model')}
    ${ctx.metric('Implied growth',percent(ctx,reverse?.growth),'Reverse DCF using entered market cap')}
    </div>`;
  if(marketValid)html+='<p class="caption">Market capitalization is an undated user-entered scenario value, not an independently verified market quote.</p>';
  if(!marketValid)html+='<p class="caption">Enter a positive market cap to estimate annual FCF yield and reverse DCF. No live quote is provided.</p>';
  if(multipleValid&&validPositive(fcf)){
    html+=`<p><strong>Reference P/FCF scenario:</strong> ${ctx.esc(modelBill(ctx,fcf/B*multiple))} at the entered ${ctx.esc(times(ctx,multiple))} multiple of reported annual FCF. This is a user assumption, not an observed historical or peer multiple.</p>`;
  }
  if(!model)return html+ctx.notice('Enter positive normalized annual free cash flow to equity and valid growth / discount assumptions. The cost of equity must exceed terminal growth. No fair value estimate is available yet.',true);
  if(marketValid)html+=`<p><strong>Scenario gap to entered market cap:</strong> ${ctx.esc(percent(ctx,(model.equityValue/marketCap-1)*100))}. This is an assumption-dependent valuation difference, not an expected return.</p>`;
  if(sharesValid)html+=`<p><strong>Scenario value per entered share:</strong> ${ctx.esc(dollars(ctx,model.equityValue*1000/shares))}, assuming ${ctx.esc(ctx.fmt(shares,1))} million shares. Future dilution is not projected.</p>`;
  html+=`<p>Years 1–10 projected cash flows contribute <strong>${ctx.esc(modelBill(ctx,model.pvCashFlows))}</strong> in present value; discounted terminal cash flows contribute <strong>${ctx.esc(modelBill(ctx,model.pvTerminalValue))}</strong> (${ctx.esc(percent(ctx,model.terminalSharePct))} of scenario equity value).</p>
    <h3>How sensitive is the model?</h3>
    <p class="caption">Total equity value in USD billions. Each cell varies annual explicit-period growth and cost of equity; terminal growth stays fixed. Unavailable means the assumptions are invalid.</p>`;
  const sensitivity=sensitivityGrid(assumptions);
  if(sensitivity)html+=`<div class="table-wrap" tabindex="0" aria-label="Valuation sensitivity table"><table><thead><tr><th scope="col">Cost of equity / growth</th>${sensitivity.growthRates.map(g=>`<th scope="col">${ctx.esc(percent(ctx,g))}</th>`).join('')}</tr></thead><tbody>${sensitivity.rows.map(r=>`<tr><th scope="row">${ctx.esc(percent(ctx,r.discount))}</th>${r.values.map((v,i)=>`<td class="number ${r.discount===discount&&sensitivity.growthRates[i]===growth?'heat-pos':''}">${ctx.esc(modelBill(ctx,v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const shock=macroScenarioInputs(assumptions,{growthShock:-2,discountShock:1});
  const stressed=shock?dcfe(shock):null;
  html+=`<h3>Illustrative macro stress</h3><p>Reduce explicit growth by 2 percentage points and raise cost of equity by 1 percentage point, with terminal growth unchanged. Stressed scenario equity value: <strong>${ctx.esc(modelBill(ctx,stressed?.equityValue))}</strong>. Not calibrated to a historical recession or a prediction for this company.</p>`;
  html+=`<details><summary>Projected equity cash flows</summary>${ctx.table(model.projections.map(r=>({Year:r.year,'Projected FCFE':modelBill(ctx,r.cashFlow),'Discounted FCFE':modelBill(ctx,r.presentValue)})))}</details>`;
  return html;
}

function modelPanel(company,ctx){
  return `<section class="panel" id="company-valuation"><h2>Company valuation scenarios</h2>
    <p>Use a total-equity DCF, a reverse DCF, and a reference P/FCF multiple. Enter market and normalization assumptions in this browser; no market quote or proprietary fair value estimate is supplied.</p>
    <p class="guidance">Reported FCF = operating cash flow minus cash capital expenditure. It is not necessarily free cash flow to equity (FCFE). Consider normalized working capital, debt financing and repayment, reinvestment, stock-based compensation and dilution before specifying FCFE.</p>
    <form id="company-assumptions"><div class="form-grid">
      ${field(ctx,'cashFlow','Normalized FCFE ($B)',{min:0.001,max:1e7,placeholder:'User estimate'})}
      ${field(ctx,'marketCap','Market capitalization ($B)',{min:0.001,max:1e7,placeholder:'User input'})}
      ${field(ctx,'shares','Shares outstanding (millions, optional)',{min:0.001,max:1e7,placeholder:'User input'})}
      ${field(ctx,'growth','Annual FCFE growth (%)',{min:-99.9,max:100})}
      ${field(ctx,'discount','Cost of equity (%)',{min:0.01,max:100})}
      ${field(ctx,'terminalGrowth','Terminal FCFE growth (%)',{min:-99.9,max:20})}
      ${field(ctx,'multiple','Reference P/FCF multiple (×, optional)',{min:0.001,max:1000,placeholder:'User estimate'})}
      </div><p class="caption">Illustrative default rates: 5% growth, 10% cost of equity, 2% terminal growth. No company valuation is assumed. Model inputs are held only in page memory.</p>
      <button type="button" id="company-reset">Reset assumptions</button>
    </form>
    <div id="company-results" aria-live="polite" aria-atomic="true">${modelHTML(company,ctx)}</div>
    <details><summary>Market-rate context for assumptions</summary>
      ${macroContext(ctx)}<p><a href="?view=rates">Interest rates</a> · <a href="?view=credit">Credit stress</a> · <a href="?view=valuation">Aggregate corporate valuation</a> · <a href="?view=history">Historical regimes</a></p></details>
    <p class="caption">Research scenarios, not personalized investment advice. Growth and discount-rate sensitivity do not account for future debt financing, buybacks or changes in share count unless reflected in your inputs.</p>
    </section>`;
}


const peerReasons={
  'missing-fcf':'Missing annual FCF',
  'not-yet-filed':'Filing not available by entered date',
  'stale-fiscal-period':'Older fiscal period',
  'mismatched-fiscal-period':'Noncomparable fiscal end',
  'missing-market-cap':'No entered market cap',
  'nonpositive-or-unavailable-multiple':'No positive P/FCF',
  'mismatched-capex-scope':'Noncomparable capex definition',
  'subject-period-unavailable':'Subject fiscal period unavailable',
};
const capDollars=raw=>{const x=toNumber(raw);return validPositive(x)&&x<=1e7?x*B:null;};
function peerResults(companies,company,ctx){
  const caps=Object.fromEntries(Object.entries(peerInputs.caps).map(([k,v])=>[k,capDollars(v)]));
  caps[company.ticker]=capDollars(inputs.marketCap);
  if(dateNumber(peerInputs.date)===null||dateNumber(peerInputs.date)>Date.now())return ctx.notice('Enter the common market-cap date to compare issuers. Matching financial and market dates matters.',true);
  const result=peerFcfComparison(companies,company.ticker,caps,peerInputs.date);
  if(!result)return ctx.notice('Comparable peer valuation is unavailable.',true);
  const rows=[result.subject,...result.peers].filter(Boolean).map(r=>({Ticker:r.ticker,'Fiscal end':r.fiscalEnd??'Unavailable','Filed':r.filed??'Unavailable',
    'Entered cap':bill(ctx,r.marketCap),'Annual FCF':bill(ctx,r.freeCashFlow),'P/FCF':times(ctx,r.priceToFcf),'FCF yield':percent(ctx,r.fcfYield),'Comparison':r.reason?(peerReasons[r.reason]??'Unavailable'):'Comparable'}));
  return `<div class="metrics">${ctx.metric('Peer median P/FCF',times(ctx,result.medianPeerMultiple),'Requires at least two comparable peers')}${ctx.metric('Subject premium to median',percent(ctx,result.subjectPremiumPct),'Difference in multiples, not projected return')}${ctx.metric('Comparable peers',String(result.comparisonCount),'Same illustrative research group')}</div>${ctx.table(rows)}`;
}
function historicalResults(company,ctx){
  const caps=Object.fromEntries(Object.entries(historicalCaps).map(([k,v])=>[k,capDollars(v)]));
  const result=historicalFcfMultipleSummary(company.annual,caps);
  if(!result)return ctx.notice('No comparable annual multiples are available.',true);
  const warning=result.mixedCapexScope?ctx.notice('Entered historical ratios use different tagged capex scopes. The historical median and range are withheld.'):'';
  return warning+`<div class="metrics">${ctx.metric('Entered historical median P/FCF',times(ctx,result.medianMultiple),'Only comparable tagged capex definitions')}${ctx.metric('Minimum multiple',times(ctx,result.minMultiple))}${ctx.metric('Maximum multiple',times(ctx,result.maxMultiple))}${ctx.metric('Positive multiple observations',String(result.comparisonCount))}</div>${ctx.table(result.rows.map(r=>({'Fiscal end':r.end,'Reported in filing':r.filed,'Entered market cap':bill(ctx,r.marketCap),'P/FCF':times(ctx,r.priceToFcf),'FCF yield':percent(ctx,r.fcfYield)})))}`;
}
function comparisonPanel(companies,company,ctx,now){
  const peers=companies.filter(c=>c.ticker!==company.ticker&&sectorGuidance(c.ticker).sector===sectorGuidance(company.ticker).sector);
  return `<section class="panel"><h2>Historical and peer valuation</h2>
    <p>Supply verified market caps to examine valuation multiples. There is no automatic price feed and no market cap estimate from Mosaic Income.</p>
    <details><summary>Compare same-group companies</summary><p class="caption">Use market caps for the same date and in USD. Subject cap comes from the valuation assumptions above. Peer medians require at least two comparable positive multiples with like capex scope and fiscal ends within 183 days; the most recent annual filings must have been available by the entered date. Research groups are illustrative, not formal classifications.</p>
    <form id="company-peer-form"><div class="form-grid"><label class="field" for="company-peer-date">Common market-cap date <input type="date" id="company-peer-date" max="${new Date(now).toISOString().slice(0,10)}" value="${ctx.esc(peerInputs.date)}"></label>
      ${peers.map(c=>`<label class="field" for="company-peer-${c.ticker}">${c.ticker} market cap ($B)<input type="number" id="company-peer-${c.ticker}" data-company-peer="${c.ticker}" min="0.001" max="10000000" step="any" value="${ctx.esc(peerInputs.caps[c.ticker]??'')}" placeholder="User input"></label>`).join('')}</div></form>
      <div id="company-peer-results" aria-live="polite">${peerResults(companies,company,ctx)}</div></details>
    <details><summary>Historical P/FCF multiples</summary>
      <p class="caption">Enter total market cap on each exact fiscal end. These calculations use reported annual FCF, which may not have been public on that date and may be restated later. They are retrospective ratios, not verified historical market valuations or a point-in-time backtest.</p>
      ${company.annual.length?`<form id="company-historical-form"><div class="form-grid">
        ${company.annual.slice().reverse().map(a=>`<label class="field" for="company-history-${a.end}">${a.end} cap ($B)<input type="number" id="company-history-${a.end}" data-company-fiscal-end="${a.end}" min="0.001" max="10000000" step="any" value="${ctx.esc(historicalCaps[a.end]??'')}" placeholder="User input"></label>`).join('')}</div></form><div id="company-historical-results" aria-live="polite">${historicalResults(company,ctx)}</div>`:ctx.notice('No annual observations to compare.',true)}
    </details></section>`;
}

const capexBasis=tag=>tag==='PaymentsToAcquireProductiveAssets'?'Productive assets':tag==='PaymentsToAcquirePropertyPlantAndEquipment'?'PP&E':'Unavailable';
function screenerRows(companies,ctx,now){
  const rows=companies.map(c=>{
    const m=annualMetrics(c.annual);
    return {c,m,sector:sectorGuidance(c.ticker).sector};
  }).filter(r=>(sectorFilter==='All'||r.sector===sectorFilter)&&(capexFilter==='All'||capexBasis(r.m.latest?.capexTag)===capexFilter));
  const key={margin:r=>r.m.latest?.fcfMargin,growth:r=>r.m.growth[5],fcf:r=>r.m.latest?.freeCashFlow}[sortBy];
  rows.sort((a,b)=>{
    if(!key)return a.c.ticker.localeCompare(b.c.ticker);
    const av=key(a),bv=key(b);
    return n(bv)&&n(av)?bv-av||a.c.ticker.localeCompare(b.c.ticker):n(bv)?1:n(av)?-1:a.c.ticker.localeCompare(b.c.ticker);
  });
  return `<div class="table-wrap" tabindex="0" aria-label="Issuer fundamentals screener"><table><thead><tr><th scope="col">Company</th><th scope="col">Sector</th><th scope="col">Fiscal end</th><th scope="col">Cash capex basis</th><th scope="col">FCF</th><th scope="col">FCF margin</th><th scope="col">5-year FCF CAGR</th><th scope="col">Coverage</th></tr></thead><tbody>${rows.map(({c,m,sector})=>{
    const latest=c.annual.at(-1),complete=completeAnnual(latest),status=!complete?'Unavailable':age(latest,now)>460?'Older fiscal data':'Annual filing';
    return `<tr><th scope="row"><button class="table-link" type="button" data-company-open="${c.ticker}" aria-label="Research ${c.ticker}">${c.ticker}</button>${c.name?`<span class="series-id">${ctx.esc(c.name)}</span>`:''}</th><td>${ctx.esc(sector)}</td><td>${ctx.esc(m.latest?.end??'Unavailable')}</td><td>${ctx.esc(capexBasis(m.latest?.capexTag))}</td><td class="number">${ctx.esc(bill(ctx,m.latest?.freeCashFlow))}</td><td class="number">${ctx.esc(percent(ctx,m.latest?.fcfMargin))}</td><td class="number">${ctx.esc(percent(ctx,m.growth[5]))}</td><td>${status}</td></tr>`;
  }).join('')}</tbody></table></div><p class="caption">${rows.length} issuers shown. Unavailable metrics are sorted last; period ends and capex definitions may differ. This does not rank expected returns.</p>`;
}

function screener(companies,ctx,now){
  const sectors=['All',...new Set(companies.map(c=>sectorGuidance(c.ticker).sector))].sort((a,b)=>a==='All'?-1:b==='All'?1:a.localeCompare(b));
  const opts=[['margin','FCF margin'],['growth','5-year FCF growth'],['fcf','Annual FCF'],['ticker','Ticker (A–Z)']];
  return `<section class="panel" id="company-screener"><h2>Company fundamentals screener</h2><p>Compare a fixed illustrative set of U.S. nonfinancial issuers across reported fiscal years. The sample is not representative of an index. Automated historical and peer market multiples require a licensed price and share-count source.</p><p class="caption">Cash capex definitions differ: productive-assets purchases may include software and other intangible assets; PP&amp;E is narrower. Filter by capex basis before comparing cash-flow margins or growth. Even within one basis, fiscal periods and accounting policies can differ.</p>
    <div class="toolbar"><label for="company-sector">Sector <select id="company-sector" aria-label="Sector">${sectors.map(s=>`<option value="${ctx.esc(s)}"${s===sectorFilter?' selected':''}>${ctx.esc(s)}</option>`).join('')}</select></label>
    <label for="company-capex-basis">Cash capex basis <select id="company-capex-basis" aria-label="Cash capex basis">${['All','PP&E','Productive assets','Unavailable'].map(v=>`<option value="${ctx.esc(v)}"${v===capexFilter?' selected':''}>${ctx.esc(v)}</option>`).join('')}</select></label>
    <label for="company-sort">Sort by <select id="company-sort" aria-label="Sort by">${opts.map(([value,label])=>`<option value="${value}"${value===sortBy?' selected':''}>${label}</option>`).join('')}</select></label></div>
    <div id="company-screen-rows" aria-live="polite">${screenerRows(companies,ctx,now)}</div></section>`;
}

export function renderCompanyResearch(data,ctx){
  const valid=validateCompanyResearch(data),companies=valid?data.companies:fallbackCompanies();
  const now=Date.now(),status=companyDataStatus(data,now),company=selectedCompany(companies);
  const metrics=annualMetrics(company.annual),latest=metrics.latest,latestAnnual=company.annual.at(-1);
  const guidance=sectorGuidance(company.ticker);
  currentView={companies,company,ctx,now};
  let html=ctx.intro('INDIVIDUAL COMPANY RESEARCH','Company research','Historical cash generation and transparent valuation scenarios for 25 selected U.S. nonfinancial issuers.');
  if(ctx.expired)html+=ctx.notice('This data snapshot is overdue. Previously verified historical annual figures remain visible, but current filing coverage has not been checked.');
  if(!valid)html+=ctx.notice('The SEC company research snapshot is unavailable or could not be verified. No issuer fundamentals are shown.');
  else if(status.unavailable.length||status.late.length||status.partialHistory.length){
    const parts=[status.unavailable.length?`${status.unavailable.length} issuers lack complete latest annual FCF`:'',status.late.length?`${status.late.length} have a fiscal period more than 460 days old`:'',status.partialHistory.length?`${status.partialHistory.length} have incomplete or noncomparable annual history`:''].filter(Boolean);
    html+=ctx.notice(parts.join('; ')+'. Missing readings are not zero. Annual data are not trailing-twelve-month measures or a verification of the very latest filing.');
  }
  const coverage=companyFlowCoverage(data,{expires:ctx.expires,sourceMode:ctx.sourceMode,expired:ctx.expired,now});
  html+=coverage.available?`<p class="caption">${ctx.esc(companyFlowCoverageText(coverage))}</p>`:ctx.notice(companyFlowCoverageText(coverage));
  html+=`<section class="panel" aria-label="Select company">
    <label class="field" for="company-select">Company <select id="company-select" aria-label="Company">${companies.map(c=>`<option value="${c.ticker}"${c.ticker===selected?' selected':''}>${ctx.esc(c.ticker+(c.name?' · '+c.name:''))}</option>`).join('')}</select></label>
    <h2>${ctx.esc(company.name?company.name+' · '+company.ticker:company.ticker)}</h2>
    <p class="caption">${ctx.esc(guidance.sector)} · USD nominal · SEC issuer CIK ${company.cik}${valid?' · Snapshot '+ctx.esc(data.generated.slice(0,10))+' UTC':''}</p>
    </section>`;
  if(!completeAnnual(latestAnnual))html+=ctx.notice('Latest annual free cash flow is unavailable for this issuer. No earlier period is substituted as the latest figure.');
  if(latestAnnual&&age(latestAnnual,now)>460)html+=ctx.notice('This issuer’s latest available fiscal period is more than 460 days old. Historical readings remain visible and dated.');
  if(latestAnnual&&completeAnnual(latestAnnual))html+=`<section class="answer-panel"><p>${ctx.esc(company.ticker)} had calculated free cash flow of ${ctx.esc(bill(ctx,latest.freeCashFlow))} for its fiscal year ended ${ctx.esc(latest.end)}.</p><span>Annual observation · Filing dated ${ctx.esc(latest.filed)} · Not a market quote</span></section>`;
  html+=`<div class="metrics">${ctx.metric('Annual free cash flow',bill(ctx,latest?.freeCashFlow),'Operating cash flow − cash capex')}
    ${ctx.metric('FCF margin',percent(ctx,latest?.fcfMargin),'Relative to annual revenue')}
    ${ctx.metric('FCF per diluted share',dollars(ctx,latest?.fcfPerShare),'Reported annual weighted-average diluted shares')}
    ${ctx.metric('5-year FCF growth',percent(ctx,metrics.growth[5]),'Annualized; contiguous fiscal years with consistent capex scope required')}</div>`;
  html+=`<section class="panel"><h2>Cash generation</h2><p class="caption">Latest reported annual period: ${ctx.esc(latest?.end??'Unavailable')}. Annual figures are not adjusted for inflation.</p>
    <div class="metrics">${ctx.metric('Operating cash flow',bill(ctx,latest?.operatingCashFlow))}${ctx.metric('Cash capex',bill(ctx,latest?.capitalExpenditures))}${ctx.metric('Net income',bill(ctx,latest?.netIncome))}${ctx.metric('FCF / net income',percent(ctx,latest?.fcfConversion),'Only when net income is positive')}</div>
    ${ctx.table([{'1-year FCF growth':percent(ctx,metrics.growth[1]),'3-year FCF CAGR':percent(ctx,metrics.growth[3]),'5-year FCF CAGR':percent(ctx,metrics.growth[5]),'10-year FCF CAGR':percent(ctx,metrics.growth[10])}])}
    <p class="caption">Growth is unavailable when comparable positive start/end FCF, complete contiguous annual periods, or consistent capex scope are absent. No interpolation or split adjustment is assumed.</p></section>`;
  html+=companyFlowPanel(company,latestAnnual,data,ctx,now,valid)+cashFlowHistory(company,metrics,ctx)+modelPanel(company,ctx)+comparisonPanel(companies,company,ctx,now)+screener(companies,ctx,now);
  html+=`<section class="panel"><h2>Research considerations</h2>
    <p><strong>${ctx.esc(guidance.sector)}:</strong> ${ctx.esc(guidance.method)}</p><p>${ctx.esc(guidance.caution)}</p>
    <details><summary>Coverage, valuation and data limitations</summary>
      <ul class="source-notes">
      <li>Source: SEC EDGAR Company Facts. <a href="https://www.sec.gov/search-filings/edgar-application-programming-interfaces">API information</a> · <a href="https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data">Fair access policy</a>. Company statements are dynamically revisable. Only supported annual 10-K/10-K/A facts are used.</li>
      <li>FCF is operating cash flow less tagged cash capital expenditures, either property, plant and equipment or broader productive assets (which may include software or intangible assets). The broader valid aggregate is used when reported; overlapping expenditures are never summed. Issuer-specific capex definitions and accounting presentation differ. Missing cash capex is never assumed to be zero. FCF is not necessarily FCFE, FCFF or distributable cash.</li>
      <li>Historical filings may differ because of acquisition accounting, reorganizations, fiscal calendar changes or restatements. This is not point-in-time backtesting data. Valuation for banks, insurers, REITs and international issuers requires sector- and currency-specific adjustments and is not in this sample.</li>
      <li>No live-market quotes, market capitalization or third-party research estimates are imported. Vendor public display, redistribution and derived-data rights must be confirmed before using Eulerpool. No proprietary data are published here.</li>
      </ul></details></section>`;
  return html;
}

export function mountCompanyResearch(container,{rerender}={}){
  if(!container||!currentView)return;
  const {companies,company,ctx,now}=currentView;
  const query=s=>container.querySelector(s);
  const select=query('#company-select');
  if(!select)return;
  async function openCompany(ticker,{scroll=false}={}){
    selectTicker(ticker);
    await rerender?.();
    const replacement=container.querySelector('#company-select');
    replacement?.focus({preventScroll:true});
    if(scroll)replacement?.scrollIntoView({block:'center'});
  }
  select.addEventListener('change',e=>void openCompany(e.target.value));
  function updateModel(){
    query('#company-results').innerHTML=modelHTML(company,ctx);
  }
  const form=query('#company-assumptions');
  form?.addEventListener('submit',e=>e.preventDefault());
  form?.addEventListener('input',e=>{
    const key=e.target.dataset.companyInput;
    if(Object.hasOwn(inputs,key)){inputs[key]=e.target.value;updateModel();if(key==='marketCap')updatePeer();}
  });
  query('#company-reset')?.addEventListener('click',()=>{
    inputs=defaults();
    form.querySelectorAll('[data-company-input]').forEach(el=>{el.value=inputs[el.dataset.companyInput];});
    updateModel();updatePeer();
  });
  const peer=query('#company-peer-form'),historical=query('#company-historical-form');
  function updatePeer(){const el=query('#company-peer-results');if(el)el.innerHTML=peerResults(companies,company,ctx);}
  function updateHistorical(){const el=query('#company-historical-results');if(el)el.innerHTML=historicalResults(company,ctx);}
  peer?.addEventListener('submit',e=>e.preventDefault());
  peer?.addEventListener('input',e=>{if(e.target.id==='company-peer-date')peerInputs.date=e.target.value;else if(e.target.dataset.companyPeer)peerInputs.caps[e.target.dataset.companyPeer]=e.target.value;updatePeer();});
  historical?.addEventListener('submit',e=>e.preventDefault());
  historical?.addEventListener('input',e=>{if(e.target.dataset.companyFiscalEnd){historicalCaps[e.target.dataset.companyFiscalEnd]=e.target.value;updateHistorical();}});
  const screen=query('#company-screen-rows');
  function updateScreen(){screen.innerHTML=screenerRows(companies,ctx,now);}
  query('#company-sector')?.addEventListener('change',e=>{sectorFilter=e.target.value;updateScreen();});
  query('#company-capex-basis')?.addEventListener('change',e=>{capexFilter=e.target.value;updateScreen();});
  query('#company-sort')?.addEventListener('change',e=>{sortBy=e.target.value;updateScreen();});
  screen?.addEventListener('click',e=>{
    const button=e.target.closest('[data-company-open]');
    if(button)void openCompany(button.dataset.companyOpen,{scroll:true});
  });
}
