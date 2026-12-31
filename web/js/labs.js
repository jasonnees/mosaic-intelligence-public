import {experiments} from './experiment-view.js';
import {household, incomeStudy, onPlanCalendar, periodError, planStudy, rolling, rules} from './income.js';
import {retirementReport} from './retirement-report.js';
import {simulate, PRESETS, ASSETS} from './model.js';
import {portfolioVisualView} from './portfolio-visual-view.js';

const recovery=(r,last)=>r.trough===null?'No decline':r.recovery??'Unrecovered by '+last;
const label={stocks:'Stocks (%)',treasuries:'10-year Treasuries (%)',cash:'Treasury bills / cash (%)'};
const initial={planStart:new Date().getFullYear()+1,start:1966,years:30,spend:4000,reserve:0,flex:20,inflation:null,rule:'real'};

export function labs({state,intro,metric,answerPanel,notice,table,download,keysHtml,plot,line,esc,money,fmt,pct,palette,tabs}){
  const visuals=portfolioVisualView({notice,table,download,keysHtml,plot,esc,money});
  let retirement=null;
  const input=(key,title,value,attrs='')=>`<label class="field">${title}<input id="${key}" type="number" step="any" value="${Number.isFinite(value)?value:''}" ${attrs}></label>`;
  function dates(data){
    const range='min="'+data.manifest.first_year+'" max="'+data.manifest.last_year+'"';
    return input('start','Start year',state.start,range)+input('end','End year',state.end,range);
  }
  function init(data){
    if(state.start!==null)return;
    if(state.view==='compare'){
      state.scenario=-1;state.start=data.manifest.first_year;state.end=data.manifest.last_year;
    }else [state.start,state.end]=Object.values(data.scenarios)[state.scenario];
  }
  function analysis(data,weights,name){
    const {start,end,balance,real}=state;
    const results=[false,true].map(basis=>simulate(data.returns,weights,start,end,balance,basis));
    const rows=results.map((r,i)=>({Basis:i?'Purchasing power':'Nominal','Ending balance':money(r.endingValue),
      'Total return':pct(r.periodReturn),'Largest decline':pct(r.drawdown),'Peak year':r.peak,'Trough year':r.trough,
      Recovery:recovery(r,data.manifest.last_year)}));
    const series=rolling(results[+real].annual,end);
    const summary=[5,10,20,30].flatMap(n=>{
      const windows=series.filter(w=>w.n===n).sort((a,b)=>a.rate-b.rate);
      if(!windows.length)return [];
      const low=windows[0],high=windows.at(-1),mid=windows.length/2;
      const outcome=w=>pct(w.rate)+' ('+w.start+'–'+w.end+')';
      return [{Window:n+' years',Periods:String(windows.length),Worst:outcome(low),
        Median:pct((windows[Math.floor(mid)].rate+windows[Math.ceil(mid)-1].rate)/2),Best:outcome(high)}];
    });
    return `<section class="panel"><h2>Did purchasing power recover?</h2>${table(rows)}
      <p class="caption">${esc(name)} · Each row tracks its own peak before the largest year-end loss. Recovery can occur after ${end}. The search ends in ${data.manifest.last_year}.</p>
      <h3>Rolling annualized returns</h3>${summary.length?table(summary)+
        '<p class="caption">'+(real?'Real':'Nominal')+' compound returns for overlapping periods entirely inside '+start+'–'+end+'.</p>'+
        download('Download rolling returns',series,'rolling-returns-decimal.csv'):
        '<p>Choose at least five calendar years for rolling returns.</p>'}
      <button type="button" data-all-years>Use full history</button></section>`+visuals.allocation(data,weights,balance,name)+visuals.stresses(data,weights,balance,real,name);
  }
  let flexible;
  function prepare(plan){
    const p=household(plan);
    flexible=Number((p.spend-p.essentials).toPrecision(14));
    return p;
  }
  function edit(id,value){
    if(!retirement)return;
    if(id==='start'&&value===retirement.compareStart)retirement.compareStart=retirement.start;
    if(ASSETS.includes(id))retirement.weights[id]=value;
    else if(id==='flexible')flexible=value;
    else retirement[id]=value;
    if(id==='essentials'||id==='flexible')retirement.spend=retirement.essentials+flexible;
  }
  const duration=n=>n+(n===1?' year':' years');
  const monthly=gap=>gap>0&&gap<6?'<$1':money(gap/12);
  const trials=experiments({input,money,monthly,table,notice,download,esc,pct});
  const report=retirementReport({table,esc,money,download,monthly});
  let compareName=null,focusAfterRender=null;
  function planActions(){
    const plans=JSON.parse(displayed??'[]').filter(row=>row.view==='income');
    if(!plans.some(row=>row.name===compareName))compareName=null;
    return `<div class="toolbar plan-actions">
      <button data-plan="jump">Save this plan</button>
      ${plans.length?`<label>Compare with <select id="plan-baseline">
        <option value="">Choose a saved plan</option>
        ${plans.map(row=>`<option value="${esc(row.name)}" ${row.name===compareName?'selected':''}>${esc(row.name)}</option>`).join('')}
      </select></label>`:'<span class="caption">Save a plan here to compare it with your next edit.</span>'}
    </div>`;
  }
  function calendar(data,p){
    const bounds='min="1000" max="9999" aria-describedby="income-duration"';
    const error=periodError(p,data.returns.length);
    const windows=error?[]:data.returns.slice(0,data.returns.length-p.years+1).map(r=>r.year);
    const selected=windows.includes(p.start);
    const options=windows.map(y=>`<option value="${y}" ${y===p.start?'selected':''}>${y}${p.years>1?'–'+(y+p.years-1):''}</option>`).join('');
    const placeholder=selected?'':`<option disabled selected value="">${error?'Check plan dates':'Choose a period'}</option>`;
    const description=error||duration(p.years)+' of spending.'+(selected?
      ' Market returns from '+p.start+' apply to '+p.planStart+'. Changing the replay keeps your plan dates fixed.':' Choose a complete market period for this duration.');
    return {options:placeholder+options,description,disabled:!!error,html:`<section class="panel lab-controls" id="income-calendar" aria-label="Plan dates and market history">
      <div class="plan-calendar">
        ${input('income-start','Retirement start year',p.planStart,bounds)}
        ${input('income-end','Plan end year',p.planStart+p.years-1,bounds)}
        <label class="field">Historical market period<select id="income-market" aria-describedby="income-duration" ${error?'disabled':''}>${placeholder+options}</select></label>
      </div>
      <p class="caption" id="income-duration" aria-live="polite">${description}</p>
    </section>`};
  }
  function householdControls(p){
    const field=(k,title,value=p[k])=>input('income-'+k,title,value);
    const check=(id,title,active)=>`<label class="check"><input type="checkbox" id="${id}" ${active?'checked':''}>${title}</label>`;
    const benefit=(key,name)=>`<div class="payment" role="group" aria-label="${name}">
      ${field(key,name+' ($/year)')}${field(key+'Delay','Years until start')}
      ${check('income-'+key+'Indexed','Adjust for inflation',p[key+'Indexed'])}</div>`;
    const options=Object.entries(rules).map(([k,v])=>`<option value="${k}" ${k===p.rule?'selected':''}>${v}</option>`).join('');
    return `<section class="panel lab-controls" id="household">
      <h2>Household budget</h2>
      <div class="form-grid">${field('essentials','Essentials ($/year)')}${field('flexible','Flexible spending ($/year)',flexible)}
      ${field('balance','Starting balance ($)')}
      <label class="field">Spending rule<select id="income-rule">${options}</select></label></div>
      <p class="caption">Enter the balance and expenses you expect at retirement. Amounts are in retirement-year dollars.</p>
      <div class="payments">${benefit('ss','Social Security')}${benefit('pension','Pension')}</div>
      <p class="caption">Enter annual payments. A delay of 0 starts at retirement. With inflation adjustment off, the dollar payment stays fixed, even if it starts later.</p>
      <p class="caption">Payments starting after the end of the plan contribute nothing.</p>
      <h3>Inflation and portfolio mix</h3>
      <div class="form-grid">
        ${check('historical-cpi','Use historical inflation',p.inflation===null)}
        ${input('income-inflation','Constant inflation (%)',p.inflation,p.inflation===null?'disabled':'')}</div>
      <div class="form-grid">${ASSETS.map(k=>field(k,label[k],p.weights[k])).join('')}
      ${field('reserve','Cash reserve (years)')}</div>
      <p class="caption">The reserve covers this many years of the initial net portfolio withdrawal. The allocation applies to the remaining balance.</p>
      <div class="toolbar">${field('flex','Guardrail flexibility (±%)')}
      <button type="button" data-import-mix>Copy Stress Lab balance and mix</button>
      <button type="button" data-income-result>View results ↑</button></div></section>`;
  }
  function coverageChart(r,p,axis){
    const colors=['#338475','#4977a5','#cb6247','#183752'];
    const labels=['Benefits used','Portfolio withdrawal','Unmet essentials','Essentials'];
    const bars=['incomeUsed','realPaid','gap'].map((key,i)=>({
      type:'bar',x:r.rows.map(row=>row.year),y:r.rows.map(row=>row[key]),
      name:labels[i],marker:{color:colors[i]},hovertemplate:labels[i]+' · $%{y:,.2f}<extra></extra>'
    }));
    const floor=line(r.rows,'essentials',labels[3],colors[3],{mode:p.years===1?'markers':'lines',line:{color:colors[3],width:2,dash:'dash'}});
    return `<section class="panel" id="income-sources"><h2>What paid for everyday expenses?</h2>
      <p>Annual target <strong>${money(p.spend)}</strong> · Essentials <strong>${money(p.essentials)}</strong> · First portfolio withdrawal <strong>${money(r.rows[0].paid)}</strong></p>
      ${keysHtml(labels,colors)}
      ${plot([...bars,floor],{barmode:'stack',xaxis:axis,yaxis:{tickprefix:'$',rangemode:'tozero'}},false,false,'Annual income, portfolio withdrawals and gaps below essential expenses')}
      <p class="caption">Starting-year dollars. The dark marker shows essential expenses. Orange shows the amount missing in years when spending fell short.</p>
      ${report.cuts(r)}
      <details><summary>Year-by-year spending and shortfalls</summary>
      ${table(r.rows.map(row=>({'Plan year':String(row.year),'Market year':String(row.marketYear),'Benefits used':money(row.incomeUsed),'Portfolio draw':money(row.realPaid),
        Spending:money(row.spending),'Rule cut':money(row.ruleCut),'Unfunded budget':money(row.unfundedCut),'Essential gap':money(row.gap),'Ending balance':money(row.real)})))}</details></section>`;
  }
  function compareStarts(p,r,runs){
    if(runs.length===1)return '';
    const choices=runs.filter(s=>s.start!==r.start).sort((a,b)=>a.start-b.start);
    const other=onPlanCalendar(choices.find(s=>s.start===p.compareStart)??choices.find(s=>s.start>r.start)??choices.at(-1),p.planStart);
    const rows=[
      ['Years below essentials',s=>s.gapYears],['First gap',s=>s.firstGap??'None'],
      ['Largest monthly gap',s=>monthly(s.worstGap)],['Longest stretch below essentials',s=>duration(s.longest)],
      ['Longest stretch below full budget',s=>duration(s.longestCut)],['Lifetime spending',s=>money(s.total)],
      ['Portfolio exhausted',s=>s.depleted??'No'],['Ending balance',s=>money(s.ending)]
    ];
    p.compareStart=other.start;
    const period=s=>s.start+'–'+(s.start+p.years-1);
    return `<section class="panel" id="income-compare"><div class="toolbar"><h2>How would another market period change the plan?</h2>
      <label>Compare market start ${p.start} with <select id="income-compareStart">${choices.map(s=>`<option ${s.start===other.start?'selected':''}>${s.start}</option>`).join('')}</select></label></div>
      <p class="caption">Column headings show historical markets. Both columns report gaps and depletion on your ${p.planStart}–${p.planStart+p.years-1} plan calendar.</p>
      ${table(rows.map(([measure,read])=>({Measure:measure,[period(r)]:String(read(r)),[period(other)]:String(read(other))})))}
      <button data-worst="${other.start}">Use ${period(other)} markets</button></section>`;
  }
  function incomeView(data){
    if(!retirement)retirement=prepare({...initial,weights:{...state.weights},balance:state.balance,spend:state.balance*.04});
    const p=retirement;
    const heading=intro('RETIREMENT INCOME STRESS LAB','Could you cover the essentials?',
      'Enter the first and last years you want to fund. Test them against historical U.S. markets, one year at a time.')+tabs();
    const controls=householdControls(p),dates=calendar(data,p);
    let study;
    try{study=planStudy(data.returns,p);}catch(e){return {heading,dates,summary:notice(e.message),controls,body:shelf(data,false)};}
    const {selected:r,runs,survived,covered,cohorts}=study;
    const end=p.planStart+p.years-1;
    const worst=runs[0];
    const result=!p.essentials?'No essential expenses entered.':r.gapYears?`Spending would first fall below essentials in ${r.firstGap}. The largest gap would average ${monthly(r.worstGap)} a month in ${r.worstYear}.`:
      `Spending would cover ${money(p.essentials)} in annual essentials for ${duration(p.years)}.`;
    const outcome=r.depleted?'would exhaust the portfolio in '+r.depleted:'would leave '+money(r.ending)+' in starting-year dollars';
    const axis={dtick:Math.max(1,Math.ceil(p.years/8)),tickformat:'d'};
    const scenarios=shelf(data,true);
    const actions=`<div class="income-actions">${displayed?planActions():''}
      <button type="button" data-jump-trial>Explore scenarios ↓</button>
      <button type="button" data-print-income>Print summary</button></div>`;
    const against=compareName&&displayed?JSON.parse(displayed).find(row=>row.name===compareName&&row.view==='income'):null;
    const baseline=against?planStudy(data.returns,against.plan):null;
    const comparison=against?report.compare(p,study,against,baseline):'';
    const print=report.printable(p,study,against,baseline,data.manifest);
    const history=p.essentials&&runs.length>1
      ?`<p class="replay-context">The plan covered essentials every year in <strong>${covered} of ${runs.length}</strong> historical periods. These counts do not predict future odds.</p>`:'';
    const summary=`<div class="income-result ${r.gapYears?'has-gap':''}">
      ${answerPanel(result+' '+rules[p.rule]+' spending '+outcome+'.')}
      <p class="caption replay-basis">Plan ${p.planStart}–${end} · Markets ${p.start}–${p.start+p.years-1} · ${money(p.balance)} starting balance · ${money(p.spend)} annual budget · ${money(r.rows[0].incomeUsed)} first-year benefits used</p>
      <div class="metrics">${metric('Essentials covered',(p.years-r.gapYears)+' of '+p.years+(p.years===1?' year':' years'),r.longest?duration(r.longest)+' in a row below essentials':'No essential shortfall')}
      ${metric('Worst monthly gap',monthly(r.worstGap),r.worstYear?'Annual gap ÷ 12 in '+r.worstYear:'Against essential expenses')}
      ${metric('Below full budget',duration(r.below),r.longestCut?duration(r.longestCut)+' in the longest stretch':'Full budget met every year')}
      ${metric('Lifetime spending',money(r.total),'In starting-year dollars')}</div>${history}</div>`+actions+comparison;
    let html=coverageChart(r,p,axis)+trials.view(data.returns,p,study)+compareStarts(p,r,runs);

    const paths=cohorts.map(c=>({name:rules[c.strategy],points:[{year:p.planStart-1,real:p.balance},...c.selected.rows]}));
    html+=`<section class="panel"><h2>How did the spending rules compare?</h2>
      <p class="caption">With ${esc(rules[p.rule].toLowerCase())} spending, the largest decline in purchasing power was ${pct(r.drawdown)}, including withdrawals. Previous peak recovery · ${recovery(r,end)}</p>
      <h3>Portfolio balance in starting-year dollars</h3>
      ${keysHtml(paths.map(v=>v.name))}${plot(paths.map((v,i)=>line(v.points,'real',v.name,palette[i],{opacity:v.name===rules[p.rule]?1:.55})),
        {yaxis:{tickprefix:'$'},xaxis:axis},false,false,'Real year-end balance under four spending rules')}
      <h3>Annual spending in starting-year dollars</h3>
      ${plot(paths.map((v,i)=>line(v.points.slice(1),'spending',v.name,palette[i],{mode:'lines+markers'})),
        {height:265,yaxis:{tickprefix:'$',rangemode:'tozero'},xaxis:axis},true,false,'Inflation-adjusted household spending by rule')}
      ${table(cohorts.map(({selected:s})=>({Rule:rules[s.strategy],'Years below essentials':String(s.gapYears),'Worst monthly gap':monthly(s.worstGap),'Total spent':money(s.total),'Lowest spending':money(s.minimum),
        'First unpaid request':String(s.shortfall??'None'),'Depletion year':String(s.depleted??'None'),'Real balance':money(s.ending)})))}
      <div class="download-row">${download('Download yearly paths',cohorts.flatMap(c=>c.selected.rows.map(row=>({rule:rules[c.strategy],...row}))),'retirement-paths.csv')}</div></section>`;
    html+=visuals.distribution(data,p,study,axis)+visuals.cashFlow(data,p,r);
    const cohortRows=runs.map(s=>({'Market start':s.start,'Years below essentials':String(s.gapYears),'Longest essential gap (years)':String(s.longest),'Worst monthly gap':s.worstGap/12,'Real spending':s.total,'Lowest spending':s.minimum,'Years below target':String(s.below),
      'Historical depletion year':String(s.depleted??'None'),'Ending real balance':s.ending,'Real decline (%)':100*s.drawdown}));
    html+=`<section class="panel"><h2>Which historical markets were hardest?</h2>
      <p>For ${esc(rules[p.rule].toLowerCase())}, ${survived} of ${runs.length} retirements finished with money left. ${covered} covered essentials every year. The lowest lifetime spending came from markets starting in ${worst.start}, with ties ranked by ending balance.</p>
      ${table(cohorts.map(c=>({Rule:rules[c.strategy],'Covered essentials every year':c.covered+' of '+runs.length,'Positive ending balance':c.survived+' of '+runs.length,
        'Met spending target every year':c.funded+' of '+runs.length,'Lowest total spending':money(c.runs[0].total)})))}
      <p class="caption">Overlapping ${p.years}-year U.S. periods share many of the same returns. These counts cannot estimate the odds of future success. A percentage rule can keep a balance by cutting spending sharply.</p>
      <h3>Lowest spending by historical period</h3>${table(cohortRows.slice(0,5))}
      <div class="download-row"><button data-worst="${worst.start}">Use ${worst.start} markets</button>
      ${download('Download all start years',cohortRows,'retirements.csv')}</div></section>
      <section class="panel"><details><summary>Withdrawal rules and assumptions</summary>
      <p>Withdraw at the start of each year, using the separate Treasury bill reserve first. It earns the cash return and is never replenished. Rebalance the remaining investment account annually. Apply returns and inflation after spending. Real values use the selected inflation path. The constant setting changes inflation alone.</p>
      <p>Each rule sets the household budget before benefits. Social Security and pension payments start after the selected number of full years. Indexed amounts follow the chosen inflation path from retirement. Income reduces the portfolio request dollar for dollar. If payments exceed a reduced budget, they can restore spending up to the full inflation-adjusted target. Further surplus is excluded and earns no return.</p>
      <p>Inflation-linked keeps the initial budget’s buying power. Fixed dollars repeats its nominal amount. Percent of balance budgets ${pct(p.spend/p.balance)} of the opening total each year, using the unrounded initial rate.</p>
      <p>Guardrails start at the inflation-linked amount. From year two, if the planned rate exceeds 120% of the initial rate, trim the real budget 10%. Below 80%, raise it 10%. Carry the result forward within ±${fmt(p.flex,1)}% of initial purchasing power. All withdrawals stop at available funds.</p>
      <p>Depletion includes spending the last dollar in the final year. Recovery means regaining the previous real high after the largest year-end decline within retirement. Essentials take priority over flexible spending. Monthly gaps are annual shortfalls divided by 12. No taxes, fees or benefit eligibility calculations. Annual data miss intrayear moves. <a href="${esc(data.manifest.source_notes)}">Annual returns and CPI from Aswath Damodaran, NYU Stern</a>.</p></details></section>`;
    return {heading,dates,summary,controls,body:html+scenarios+print};
  }
  function mountIncome(root,{heading,dates,summary,controls,body},editing){
    // A number input fires change before Tab reaches the next field. Keep
    // the actual controls mounted while rebuilding the results around them.
    if(editing&&root.querySelector('#household')){
      root.querySelector('#income-summary').innerHTML=summary;
      root.querySelector('#income-report').innerHTML=body;
      root.querySelector('#income-duration').textContent=dates.description;
      if(editing==='income-start'||editing==='income-end'){
        const markets=root.querySelector('#income-market');
        markets.innerHTML=dates.options;
        markets.disabled=dates.disabled;
      }
      const inflation=root.querySelector('#income-inflation');
      inflation.disabled=retirement.inflation===null;
      if(editing==='historical-cpi')inflation.value=retirement.inflation??'';
      return;
    }
    const comparing=document.activeElement?.id==='income-compareStart';
    root.innerHTML=heading+dates.html+'<div id="income-summary" tabindex="-1" aria-live="polite">'+summary+'</div>'+controls+
      '<div id="income-report">'+body+'</div>';
    if(comparing)root.querySelector('#income-compareStart')?.focus({preventScroll:true});
    if(focusAfterRender){
      const target=root.querySelector(focusAfterRender);
      focusAfterRender=null;
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'start'});
    }
  }
  const key='mosaic.scenarios.v1';
  let displayed,validatedRaw,validatedData;
  function compareAgainst(name){
    compareName=name||null;
    focusAfterRender=name?'#plan-comparison':'#plan-baseline';
  }
  function snapshot(){
    if(state.view==='income')return structuredClone(retirement);
    const {weights,balance,real,start,end,highlight,log,scenario}=state;
    return {weights:{...weights},balance,real,start,end,highlight,log,scenario};
  }
  function saved(data){
    const raw=localStorage.getItem(key)??'[]';
    // Avoid rerunning four historical studies per saved plan on every edit.
    // Parse a fresh copy so editing an opened plan cannot change its baseline.
    if(displayed&&raw===validatedRaw&&validatedData===data)return JSON.parse(displayed);
    const entries=JSON.parse(raw);
    if(!Array.isArray(entries)||entries.length>30)throw Error('Invalid list');
    const checked=entries.map(({name,view,plan})=>{
      if(typeof name!=='string'||name.length>48||!['income','portfolio','compare'].includes(view))throw Error('Invalid scenario');
      const {weights,balance,start,end,real,highlight,log,scenario}=plan;
      if(view==='income'){
        if(typeof plan.rule!=='string')throw Error('Invalid rule');
        planStudy(data.returns,plan);
        return {name,view,plan};
      }
      if(!['Custom',...PRESETS.map(r=>r.label)].includes(highlight)||typeof log!=='boolean'||typeof real!=='boolean'||
        !Number.isInteger(scenario)||scenario< -1||scenario>=Object.keys(data.scenarios).length)throw Error('Invalid selection');
      simulate(data.returns,weights,start,end,balance,real);
      return {name,view,plan:{weights,balance,start,end,real,highlight,log,scenario}};
    });
    validatedData=data;
    validatedRaw=raw;
    displayed=JSON.stringify(checked);
    return checked;
  }
  let source;
  function shelf(data,valid=true){
    source=data;
    let entries;
    try{entries=saved(data);}catch{displayed=null;return notice('Saved scenarios are inaccessible or invalid in this browser. Calculations still work.');}
    return `<section class="panel" id="scenarios"><h2>Saved scenarios</h2>
      <p class="caption">Only on this browser. Anyone using this profile can see saved amounts. Delete a plan here or clear site storage.</p>
      ${valid?'<div class="toolbar"><label>Scenario name <input id="plan-name" maxlength="48" autocomplete="off"></label><button data-plan="save">Save scenario</button></div>':''}
      ${entries.map(({name,view},i)=>`<div class="plan-row"><strong>${esc(name)}</strong> <span>${view==='income'?'Retirement':'Portfolio'}</span><button data-plan="load" data-index="${i}">Open</button>${valid&&view==='income'&&state.view==='income'?`<button data-plan="compare" data-index="${i}">Compare</button>`:''}<button data-plan="delete" data-index="${i}">Delete</button></div>`).join('')}
      <span role="status" id="storage-status"></span></section>`;
  }
  function impact(data){
    let entries;
    try{entries=saved(data);}catch{return notice('Saved plans are unavailable in this browser.');}
    if(!entries.length)return '<p>Save a plan in the <a href="?view=income">Retirement Income Lab</a> or <a href="?view=portfolio">Portfolio Stress Lab</a> to replay it here.</p>';
    const rows=entries.map(({plan:p,view,name})=>{
      const weights=PRESETS.find(m=>view==='compare'&&m.label===p.highlight)?.weights??p.weights;
      const balance=view==='income'?incomeStudy(data.returns,{...p,start:2022,years:1,inflation:null}).selected.ending:
        simulate(data.returns,weights,2022,2022,p.balance,true).endingValue;
      return {Plan:name,Type:view==='income'?'Retirement':'Portfolio','Start':money(p.balance),
        'Real year-end':money(balance),'Change including withdrawals':pct(balance/p.balance-1)};
    });
    return '<h3>What if your first year looked like 2022?</h3><p class="caption">Replay the 2022 inflation and rate shock with historical CPI. Retirement plans include the first withdrawal and any immediate benefits. Portfolio plans have no withdrawals. This fixed example is independent of today’s readings.</p>'+table(rows);
  }
  function manage(button,navigate,render){
    const {plan:action,index}=button.dataset;
    if(action==='jump'){
      const target=document.querySelector('#plan-name');
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'center'});return;
    }
    if(action==='stop'){compareAgainst(null);render();return;}
    const status=document.querySelector('#storage-status');
    try{
      const previous=displayed;
      const entries=saved(source);
      if(displayed!==previous){render();return;}
      if(action==='compare'){compareAgainst(entries[index].name);render();return;}
      if(action==='load'){
        const {view,plan}=entries[index];
        if(view==='income'){
          if(compareName===entries[index].name)compareName=null;
          retirement=prepare(plan);
        }
        else Object.assign(state,plan);
        navigate('?view='+view);return;
      }
      if(action==='save'){
        const name=document.querySelector('#plan-name').value.trim();
        if(!name||entries.some(p=>p.name===name)){status.textContent='Give this scenario a unique name.';return;}
        if(entries.length>=30){status.textContent='Delete one of the 30 scenarios to save another.';return;}
        entries.push({name,view:state.view,plan:snapshot()});
      }else if(action==='delete')entries.splice(Number(index),1);
      else return;
      localStorage.setItem(key,JSON.stringify(entries));render();
    }catch{status.textContent='Could not change saved scenarios. Check browser storage settings.';}
  }
  return {analysis,init,dates,impact,trials,
    setPeriod(start,end){
      retirement.planStart=start;
      retirement.years=end-start+1;
    },
    useHousehold(costs){
      if(!retirement)retirement=prepare({...initial,weights:{...state.weights},balance:state.balance});
      edit('essentials',Math.round(costs.essentials*1200)/100);
      edit('flexible',Math.round(costs.flexible*1200)/100);
    },
    budget(total){edit('flexible',total-retirement.essentials);},incomeView,mountIncome,compareAgainst,edit,shelf,manage,
    copy(){retirement.balance=state.balance;retirement.weights={...state.weights};},
    full(){state.start=source.manifest.first_year;state.end=source.manifest.last_year;state.scenario=-1;}};
}
