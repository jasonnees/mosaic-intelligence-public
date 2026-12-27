// Pure, unit-agnostic valuation calculations. Rates and shocks are percentage
// points (8 = 8%). Cash flows, market equity value, and output must use the
// same currency and basis (total equity OR per share, never mixed).
// SEC-reported CFO less tagged cash capital outlays is a descriptive FCF proxy, not
// necessarily distributable FCFE. DCF requires a separate user assumption.

export const VALUATION_LIMITS = Object.freeze({
  growthMin: -99.9, growthMax: 100, discountMin: 0.01, discountMax: 100,
  terminalMin: -99.9, terminalMax: 20, maxYears: 30,
});
const finite = Number.isFinite;
const numberOrNull = n => finite(n) ? n : null;
const positive = n => finite(n) && n > 0;
const range = (n,min,max) => finite(n) && n >= min && n <= max;

function dcfInputsValid({cashFlow,growth,discount,terminalGrowth,years=10}={}){
  const l=VALUATION_LIMITS;
  return positive(cashFlow) && range(growth,l.growthMin,l.growthMax)
    && range(discount,l.discountMin,l.discountMax)
    && range(terminalGrowth,l.terminalMin,l.terminalMax) && discount>terminalGrowth
    && Number.isInteger(years) && years>=1 && years<=l.maxYears;
}

/** Two-stage, end-of-year nominal free-cash-flow-to-equity (FCFE) DCF.
 * Assumes positive normalized base FCFE, constant first-stage growth, cost of
 * equity, and perpetual terminal growth. No separate net-debt subtraction or
 * addition of debt financing after the FCFE input. Returns null if unsolvable. */
export function dcfe(args={}){
  if(!args || !dcfInputsValid(args)) return null;
  const {cashFlow,growth,discount,terminalGrowth,years=10}=args;
  const g=1+growth/100, r=1+discount/100, t=1+terminalGrowth/100;
  const projections=[];
  let pvCashFlows=0, cf=cashFlow;
  for(let year=1;year<=years;year++){
    cf*=g;
    const presentValue=cf/Math.pow(r,year);
    if(!finite(cf)||!finite(presentValue))return null;
    pvCashFlows+=presentValue;
    projections.push({year,cashFlow:cf,presentValue});
  }
  // Gordon growth uses year N+1 FCFE and a strictly positive discount spread.
  const terminalValue=cf*t/((discount-terminalGrowth)/100);
  const pvTerminalValue=terminalValue/Math.pow(r,years);
  const equityValue=pvCashFlows+pvTerminalValue;
  const terminalSharePct=100*(pvTerminalValue/equityValue);
  if(!positive(equityValue)||![pvCashFlows,terminalValue,pvTerminalValue,terminalSharePct].every(finite))return null;
  return {equityValue,pvCashFlows,terminalValue,pvTerminalValue,terminalSharePct,projections};
}

/** Market-implied constant first-stage growth, all other assumptions held
 * constant. Bounded monotonic bisection; null if invalid or outside the range.
 * This solves a model identity, not the market's actual consensus growth. */
export function reverseDcf(args={}){
  if(!args||typeof args!=='object')return null;
  const {cashFlow,marketValue,discount,terminalGrowth,years=10}=args;
  if(!positive(marketValue))return null;
  let lo=VALUATION_LIMITS.growthMin,hi=VALUATION_LIMITS.growthMax;
  const at=growth=>dcfe({cashFlow,growth,discount,terminalGrowth,years});
  let a=at(lo),b=at(hi);
  if(!a||!b||marketValue<a.equityValue||marketValue>b.equityValue)return null;
  // Solve with full precision; do not round first-stage growth before pricing.
  const tolerance=Math.max(Number.MIN_VALUE,marketValue*1e-12);
  if(Math.abs(a.equityValue-marketValue)<=tolerance)return {growth:lo,equityValue:a.equityValue,marketValue};
  if(Math.abs(b.equityValue-marketValue)<=tolerance)return {growth:hi,equityValue:b.equityValue,marketValue};
  let growth,value;
  for(let i=0;i<100;i++){
    growth=lo+(hi-lo)/2;
    value=at(growth)?.equityValue;
    if(!finite(value))return null;
    if(Math.abs(value-marketValue)<=tolerance)return {growth,equityValue:value,marketValue};
    if(value<marketValue)lo=growth;else hi=growth;
  }
  // Avoid claiming a valid root when the input exceeds floating-point accuracy.
  return Math.abs(value-marketValue)<=marketValue*1e-9?{growth,equityValue:value,marketValue}:null;
}

/** 3 × 3 sensitivity table using the same model, not a confidence interval. */
export function sensitivityGrid(args={}, options={}){
  if(!options||typeof options!=='object')return null;
  const {growthStep=2,discountStep=1}=options;
  if(!args||!dcfInputsValid(args)||!positive(growthStep)||!positive(discountStep))return null;
  const growthRates=[args.growth-growthStep,args.growth,args.growth+growthStep];
  const discountRates=[args.discount-discountStep,args.discount,args.discount+discountStep];
  if(![...growthRates,...discountRates].every(finite))return null;
  return {growthRates,discountRates,rows:discountRates.map(discount=>({
    discount,values:growthRates.map(growth=>dcfe({...args,growth,discount})?.equityValue??null),
  }))};
}

// Filing facts and dates. Fiscal endpoints (including 52/53-week years) are
// taken from the reviewed SEC rows, not inferred from calendar-year labels.
const DAY=86400000;
function dateMs(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;
  const t=Date.parse(s);
  return finite(t)&&new Date(t).toISOString().slice(0,10)===s?t:NaN;
}
const fact=(row,key)=>numberOrNull(row?.facts?.[key]?.value);
const CAPEX_TAGS=new Set(['PaymentsToAcquirePropertyPlantAndEquipment','PaymentsToAcquireProductiveAssets']);
function annualRow(row){
  if(!row||!row.facts)return null;
  const {start,end,filed,accession}=row;
  const first=dateMs(start),last=dateMs(end),when=dateMs(filed);
  const span=(last-first)/DAY+1;
  if(![first,last,when].every(finite)||span<350||span>380||when<last
     ||typeof accession!=='string'||!/^\d{10}-\d{2}-\d{6}$/.test(accession))return null;
  const operatingCashFlow=fact(row,'operating_cash_flow');
  const capitalExpenditures=fact(row,'capital_expenditures');
  const capexTag=capitalExpenditures===null?null:row.facts.capital_expenditures?.tag;
  const revenue=fact(row,'revenue'), netIncome=fact(row,'net_income');
  const dilutedShares=fact(row,'diluted_shares');
  if((capitalExpenditures!==null&&(capitalExpenditures<0||!CAPEX_TAGS.has(capexTag)))
    ||(dilutedShares!==null&&dilutedShares<=0))return null;
  const freeCashFlow=operatingCashFlow===null||capitalExpenditures===null?null:numberOrNull(operatingCashFlow-capitalExpenditures);
  // Recalculate and reconcile the supplied derived value; no missing = zero.
  if(row.free_cash_flow!==freeCashFlow)return null;
  return {start,end,filed,accession,operatingCashFlow,capitalExpenditures,capexTag,
    freeCashFlow,revenue,netIncome,dilutedShares,
    fcfMargin:freeCashFlow!==null&&positive(revenue)?numberOrNull(freeCashFlow/revenue*100):null,
    fcfConversion:freeCashFlow!==null&&positive(netIncome)?numberOrNull(freeCashFlow/netIncome*100):null,
    fcfPerShare:freeCashFlow!==null&&positive(dilutedShares)?numberOrNull(freeCashFlow/dilutedShares):null,
  };
}

/** Growth is based on complete, contiguous fiscal periods, not nearest years.
 * No CAGR across different capex tag scope or for a nonpositive start/end; negative intermediate FCF is not
 * ignored for history reporting but does not invalidate positive endpoints. */
function annualGrowth(history,years){
  if(history.length<years+1)return null;
  const window=history.slice(-years-1);
  if(!window.every((r,i)=>i===0||dateMs(r.start)-dateMs(window[i-1].end)===DAY))return null;
  if(window.some(r=>r.freeCashFlow===null||r.capexTag!==window[0].capexTag))return null;
  const first=window[0].freeCashFlow, last=window.at(-1).freeCashFlow;
  return positive(first)&&positive(last)?numberOrNull(Math.expm1((Math.log(last)-Math.log(first))/years)*100):null;
}

/** Descriptive annual FCF proxy metrics. Market cap is optional user evidence,
 * in total USD, NOT an automatic quote. Negative FCF yield is meaningful;
 * P/FCF is undefined for nonpositive FCF. Per-share history uses reported
 * weighted-average diluted shares, not current share count or split-adjusted
 * time series. Tagged cash capex may comprise PP&E or the broader productive
 * assets measure; no acquisition, lease principal, or net borrowing adjustment. */
export function annualMetrics(annual,marketCap=null){
  if(!Array.isArray(annual))return null;
  const history=annual.map(annualRow);
  if(history.some((r,i)=>!r||(i&&r.end<=history[i-1].end)))return null;
  const latest=history.at(-1)??null;
  const growth=Object.fromEntries([1,3,5,10].map(years=>[years,annualGrowth(history,years)]));
  const cap=positive(marketCap)?marketCap:null, fcf=latest?.freeCashFlow??null;
  return {latest,history,growth,marketCap:cap,
    fcfYield:cap!==null&&fcf!==null?numberOrNull(fcf/cap*100):null,
    priceToFcf:cap!==null&&positive(fcf)?numberOrNull(cap/fcf):null,
  };
}

/** Historical FCF multiples only when a corresponding, externally verified
 * total equity market cap for the exact fiscal end is supplied. Never apply a
 * current cap to earlier FCF and label it historical market valuation. This
 * uses fiscal-year FCF (not necessarily known on the fiscal end); it is not
 * a point-in-time backtest. */
export function historicalFcfMultiples(annual,marketCapsByFiscalEnd={}){
  const metrics=annualMetrics(annual);
  if(!metrics||!marketCapsByFiscalEnd||typeof marketCapsByFiscalEnd!=='object')return null;
  return metrics.history.map(({end,filed,freeCashFlow,capexTag})=>{
    const supplied=Object.hasOwn(marketCapsByFiscalEnd,end)?marketCapsByFiscalEnd[end]:null;
    const marketCap=positive(supplied)?supplied:null;
    return {end,filed,capexTag,marketCap,priceToFcf:marketCap!==null&&positive(freeCashFlow)?numberOrNull(marketCap/freeCashFlow):null,
      fcfYield:marketCap!==null&&freeCashFlow!==null?numberOrNull(freeCashFlow/marketCap*100):null};
  });
}

function median(values){
  if(!values.length)return null;
  const sorted=[...values].sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
  // Halve first to avoid overflow at very large valid multiples.
  return sorted.length%2?sorted[mid]:sorted[mid-1]/2+sorted[mid]/2;
}

/** Retrospective, descriptive historical multiples from exact fiscal-end cap
 * inputs. The annual FCF may not have been known at the fiscal end. */
export function historicalFcfMultipleSummary(annual,marketCapsByFiscalEnd={}){
  const rows=historicalFcfMultiples(annual,marketCapsByFiscalEnd);
  if(!rows)return null;
  const eligible=rows.filter(r=>positive(r.priceToFcf));
  const multiples=eligible.map(r=>r.priceToFcf);
  const mixedCapexScope=new Set(eligible.map(r=>r.capexTag)).size>1;
  return {rows,comparisonCount:multiples.length,mixedCapexScope,
    medianMultiple:!mixedCapexScope&&multiples.length>=2?median(multiples):null,
    minMultiple:!mixedCapexScope&&multiples.length?Math.min(...multiples):null,
    maxMultiple:!mixedCapexScope&&multiples.length?Math.max(...multiples):null};
}

// Illustrative research groups for the seed universe; not licensed industry
// classifications or sector-wide estimates. Diversified issuers may not fit
// neatly into one group; these are qualitative research starting points.
const sectorByTicker=Object.freeze({
  AAPL:'Technology & software', ABBV:'Health care & pharmaceuticals', AMD:'Semiconductors', AMZN:'Consumer & retail',
  CAT:'Industrials & cyclicals', COST:'Consumer & retail', CRM:'Technology & software', CSCO:'Technology & software',
  HD:'Consumer & retail', IBM:'Technology & software', INTC:'Semiconductors', JNJ:'Health care & pharmaceuticals',
  KO:'Consumer & retail', LOW:'Consumer & retail', MCD:'Consumer & retail', MRK:'Health care & pharmaceuticals',
  MSFT:'Technology & software', NVDA:'Semiconductors', ORCL:'Technology & software', PEP:'Consumer & retail',
  PG:'Consumer & retail', QCOM:'Semiconductors', TSLA:'Industrials & cyclicals', TXN:'Semiconductors', WMT:'Consumer & retail',
});
const guidance=Object.freeze({
  'Technology & software':{
    method:'Normalized FCFE DCF and cash-flow multiples with dilution sensitivity.',
    caution:'Stock-based compensation, buybacks, capitalized development, data-center investment and competitive risk can materially change cash available to equity.'},
  'Semiconductors':{
    method:'Through-cycle cash-flow normalization and margin/capex scenarios.',
    caution:'Foundry vs. fabless capital needs, inventory cycles and large investment programs make single-year FCF misleading.'},
  'Health care & pharmaceuticals':{
    method:'Normalize FCFE, then stress-test product and patent-expiry cash flows.',
    caution:'Pipeline success, loss of exclusivity, acquisitions and regulatory changes are not captured by a constant-growth assumption.'},
  'Consumer & retail':{
    method:'Normalized cash-flow margin, working-capital and same-business growth scenarios.',
    caution:'Seasonality, inventory, operating and financing leases, franchise structures and inflation can distort comparisons; review segment mix.'},
  'Industrials & cyclicals':{
    method:'Through-cycle FCFE normalization and demand/capex scenarios.',
    caution:'Cyclicality, maintenance vs. growth capex, working capital and financing subsidiaries can make CFO less tagged cash capex unrepresentative.'},
  'Banks & insurers':{
    method:'Residual income, dividend discount and regulatory-capital analysis.',
    caution:'Do not use an operating-cash-flow-minus-capex industrial valuation proxy; financing assets and liabilities are integral to operations.'},
  'REITs':{
    method:'FFO/AFFO, dividend coverage and net asset value with asset-level assumptions.',
    caution:'Reported earnings and industrial CFO-minus-capex measures do not reliably capture property economics; reconcile lease and maintenance items.'},
  'Other / unclassified':{
    method:'Choose a valuation framework consistent with the issuer’s economics.',
    caution:'Review the actual cash-flow statement and financing before estimating distributable FCFE. Do not assume comparability.'},
});
export function sectorGuidance(sectorOrTicker){
  const key=typeof sectorOrTicker==='string'?sectorOrTicker.trim():'';
  const sector=Object.hasOwn(sectorByTicker,key.toUpperCase())?sectorByTicker[key.toUpperCase()]
    :Object.hasOwn(guidance,key)?key:'Other / unclassified';
  return {sector,...guidance[sector]};
}

export const PEER_FISCAL_TOLERANCE_DAYS=183;
export const PEER_MAX_FISCAL_AGE_DAYS=460;
/** Descriptive P/annual FCF comparison in a coarse research group, not a
 * representative index, stock recommendation, or automated fair value.
 * Each cap is manually supplied in USD at one common asOf date. The latest
 * annual filings must have been available on that date; independently stale
 * annual periods and fiscal ends farther than 183 days apart, and different
 * cash-capex tag scopes, are excluded.
 * Positive FCF is required for the multiple (negative yield may be shown).
 * At least two eligible positive peer multiples are needed for a median. */
export function peerFcfComparison(companies,subjectTicker,marketCapsByTicker={},asOf){
  const asOfMs=dateMs(asOf);
  if(!Array.isArray(companies)||typeof subjectTicker!=='string'||!marketCapsByTicker
    ||typeof marketCapsByTicker!=='object'||!finite(asOfMs))return null;
  const sector=sectorGuidance(subjectTicker).sector;
  // A coarse research group is deliberately not inferred for unknown issuers.
  if(sector==='Other / unclassified'||sector==='Banks & insurers'||sector==='REITs')return null;
  const unique=new Set();
  for(const c of companies){
    if(!c||typeof c.ticker!=='string'||unique.has(c.ticker))return null;
    unique.add(c.ticker);
  }
  const subject=companies.find(c=>c.ticker===subjectTicker);
  if(!subject)return null;
  const subjectLatest=annualMetrics(subject.annual)?.latest??null;
  const subjectEnd=subjectLatest?.end??null;
  const subjectTag=subjectLatest?.capexTag??null;
  function comparisonRow(c,compareFiscalEnd,compareCapexTag){
    const cap=Object.hasOwn(marketCapsByTicker,c.ticker)&&positive(marketCapsByTicker[c.ticker])
      ?marketCapsByTicker[c.ticker]:null;
    const m=annualMetrics(c.annual,cap);
    const latest=m?.latest;
    const row={ticker:c.ticker,fiscalEnd:latest?.end??null,filed:latest?.filed??null,
      freeCashFlow:latest?.freeCashFlow??null,capexTag:latest?.capexTag??null,marketCap:cap,fcfYield:null,priceToFcf:null,reason:null};
    if(!latest||latest.freeCashFlow===null)row.reason='missing-fcf';
    else if(dateMs(latest.filed)>asOfMs)row.reason='not-yet-filed';
    else if((asOfMs-dateMs(latest.end))/DAY>PEER_MAX_FISCAL_AGE_DAYS)row.reason='stale-fiscal-period';
    else if(compareFiscalEnd&&Math.abs(dateMs(latest.end)-dateMs(compareFiscalEnd))/DAY>PEER_FISCAL_TOLERANCE_DAYS)
      row.reason='mismatched-fiscal-period';
    else if(compareCapexTag&&latest.capexTag!==compareCapexTag)row.reason='mismatched-capex-scope';
    else if(cap===null)row.reason='missing-market-cap';
    else {
      row.fcfYield=m.fcfYield;
      row.priceToFcf=m.priceToFcf;
      if(!positive(row.priceToFcf))row.reason='nonpositive-or-unavailable-multiple';
    }
    return row;
  }
  const subjectRow=comparisonRow(subject,null);
  const peers=companies.filter(c=>c.ticker!==subjectTicker&&sectorGuidance(c.ticker).sector===sector)
    .map(c=>comparisonRow(c,subjectEnd,subjectTag));
  // If the subject does not have comparable fiscal evidence, we cannot
  // establish the peer period cohort. Retain rows, but withhold a summary.
  const comparableSubject=subjectEnd!==null&&!['missing-fcf','not-yet-filed','stale-fiscal-period'].includes(subjectRow.reason);
  if(!comparableSubject)for(const row of peers){
    if(row.reason===null)row.reason='subject-period-unavailable';
    row.fcfYield=null;
    row.priceToFcf=null;
  }
  const values=peers.filter(p=>p.reason===null).map(p=>p.priceToFcf).filter(positive);
  const medianPeerMultiple=values.length>=2?median(values):null;
  const subjectPremiumPct=medianPeerMultiple!==null&&positive(subjectRow.priceToFcf)
    ?numberOrNull((subjectRow.priceToFcf/medianPeerMultiple-1)*100):null;
  return {asOf,sector,subject:subjectRow,peers,medianPeerMultiple,subjectPremiumPct,
    comparisonCount:values.length,fiscalToleranceDays:PEER_FISCAL_TOLERANCE_DAYS};
}

/** Scenario shock assumptions, in percentage points. No automatic connection
 * between observed macro rates and company-specific growth or required return.
 * Shifts are user-selected hypotheses. */
export function macroScenarioInputs(base,options={}){
  if(!options||typeof options!=='object')return null;
  const {growthShock=0,discountShock=0,terminalGrowthShock=0}=options;
  if(!base||!dcfInputsValid(base)||![growthShock,discountShock,terminalGrowthShock].every(finite))return null;
  const shifted={...base,growth:base.growth+growthShock,discount:base.discount+discountShock,
    terminalGrowth:base.terminalGrowth+terminalGrowthShock};
  return dcfInputsValid(shifted)?shifted:null;
}

/** Optional user-input CAPM identity. A dated nominal risk-free observation
 * may inform the risk-free input; it is not itself a cost of equity. */
export function costOfEquity(args={}){
  if(!args||typeof args!=='object')return null;
  const {riskFree,beta,equityRiskPremium}=args;
  if(!finite(riskFree)||!finite(beta)||!finite(equityRiskPremium)||equityRiskPremium<0)return null;
  return numberOrNull(riskFree+beta*equityRiskPremium);
}
