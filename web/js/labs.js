import {incomeStudy, rolling, rules} from './income.js';
import {simulate, PRESETS, ASSETS} from './model.js';

const recovery=(r,last)=>r.trough===null?'No decline':r.recovery??'Unrecovered by '+last;
const label={stocks:'Stocks (%)',treasuries:'10-year Treasuries (%)',cash:'Treasury bills / cash (%)'};
const initial={start:1966,years:30,spend:4000,reserve:0,flex:20,inflation:null,rule:'real'};

export function labs({state,intro,metric,answerPanel,notice,table,download,keysHtml,plot,line,esc,money,fmt,pct,palette,tabs}){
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
      <button type="button" data-all-years>Use full history</button></section>`;
  }
  function edit(id,value){
    if(!retirement)return;
    if(ASSETS.includes(id))retirement.weights[id]=value;
    else retirement[id]=value;
  }
  function incomeView(data){
    if(!retirement)retirement={...initial,weights:{...state.weights},balance:state.balance,spend:state.balance*.04};
    const p=retirement;
    const field=(k,title,value=p[k])=>input('income-'+k,title,value);
    const options=Object.entries(rules).map(([k,v])=>`<option value="${k}" ${k===p.rule?'selected':''}>${v}</option>`).join('');
    let html=intro('RETIREMENT INCOME STRESS LAB','How long did the money last?',
      'Compare four withdrawal rules across U.S. market history.')+tabs();
    const controls=
      `<section class="panel lab-controls"><div class="form-grid">
      ${field('balance','Starting balance ($)')}${field('spend','First withdrawal ($)')}
      ${field('start','Retirement year')}${field('years','Years in retirement')}
      ${ASSETS.map(k=>field(k,label[k],p.weights[k])).join('')}${field('reserve','Cash reserve (years)')}
      <label class="field">Withdrawal rule<select id="income-rule">${options}</select></label>
      ${field('flex','Guardrail flexibility (±%)')}
      <label class="check"><input type="checkbox" id="historical-cpi" ${p.inflation===null?'checked':''}>Use historical inflation</label>
      ${input('income-inflation','Constant inflation (%)',p.inflation,p.inflation===null?'disabled':'')}</div>
      <p class="caption">Choose a start and duration inside ${data.manifest.first_year}–${data.manifest.last_year}. The reserve comes out of the starting balance. The mix applies to the rest.</p>
      <button type="button" data-import-mix>Copy Stress Lab balance and mix</button></section>`;
    let study;
    try{study=incomeStudy(data.returns,p);}catch(e){return html+notice(e.message)+controls+shelf(data,false);}
    const {selected:r,runs,survived,funded,cohorts}=study;
    const end=p.start+p.years-1;
    const worst=runs[0];
    html+=answerPanel(rules[p.rule]+' spending for a '+p.start+' retirement '+(r.depleted?'exhausted the portfolio in '+r.depleted:'left '+money(r.ending)+' in starting-year dollars')+
      '. '+(r.below?'Spending fell below the initial buying power in '+r.below+' of '+p.years+' years.':'Spending kept its initial buying power for all '+p.years+' years.'),end)+controls+
      '<div class="metrics">'+metric('Lifetime spending',money(r.total),'Starting-year dollars')+
      metric('Lowest annual spending',money(r.minimum),'Starting-year dollars')+
      metric('Largest real decline',pct(r.drawdown),'Includes withdrawals')+
      metric('Peak recovered',recovery(r,end),'After the deepest loss')+'</div>';
    const paths=cohorts.map(c=>({name:rules[c.strategy],points:[{year:p.start-1,real:p.balance},...c.selected.rows]}));
    html+=`<section class="panel"><h2>What remained after withdrawals?</h2>
      ${keysHtml(paths.map(v=>v.name))}${plot(paths.map((v,i)=>line(v.points,'real',v.name,palette[i],{opacity:v.name===rules[p.rule]?1:.55})),
        {yaxis:{tickprefix:'$'},xaxis:{dtick:Math.max(1,Math.ceil(p.years/8))}},false,false,'Real year-end balance under four spending rules')}
      <h3>Annual spending in starting-year dollars</h3>
      ${plot(paths.map((v,i)=>line(v.points.slice(1),'realPaid',v.name,palette[i],{mode:'lines+markers'})),
        {height:265,yaxis:{tickprefix:'$',rangemode:'tozero'},xaxis:{dtick:Math.max(1,Math.ceil(p.years/8))}},true,false,'Inflation-adjusted annual withdrawals by rule')}
      ${table(cohorts.map(({selected:s})=>({Rule:rules[s.strategy],'Total spent':money(s.total),'Lowest spending':money(s.minimum),
        'First unpaid request':String(s.shortfall??'None'),'Depletion year':String(s.depleted??'None'),'Real balance':money(s.ending)})))}
      <div class="download-row">${download('Download yearly paths',cohorts.flatMap(c=>c.selected.rows.map(row=>({rule:rules[c.strategy],...row}))),'retirement-paths.csv')}</div></section>`;
    const cohortRows=runs.map(s=>({Year:s.start,'Real spending':s.total,'Lowest spending':s.minimum,'Years below target':String(s.below),
      'Depletion year':String(s.depleted??'None'),'Ending real balance':s.ending,'Real decline (%)':100*s.drawdown}));
    html+=`<section class="panel"><h2>Which retirements were hardest?</h2>
      <p>For ${esc(rules[p.rule].toLowerCase())}, ${survived} of ${runs.length} retirements finished with money left. ${funded} maintained the initial spending power every year. The lowest lifetime spending began in ${worst.start}, with ties ranked by ending balance.</p>
      ${table(cohorts.map(c=>({Rule:rules[c.strategy],'Positive ending balance':c.survived+' of '+runs.length,
        'Met spending target every year':c.funded+' of '+runs.length,'Lowest total spending':money(c.runs[0].total)})))}
      <p class="caption">Overlapping ${p.years}-year U.S. periods share many of the same returns. These counts cannot estimate the odds of future success. A percentage rule can keep a balance by cutting spending sharply.</p>
      <h3>Lowest spending under the selected rule</h3>${table(cohortRows.slice(0,5))}
      <div class="download-row"><button data-worst="${worst.start}">Inspect ${worst.start}</button>
      ${download('Download all start years',cohortRows,'retirements.csv')}</div></section>
      <section class="panel"><details><summary>Withdrawal rules and assumptions</summary>
      <p>Withdraw at the start of each year, using the separate Treasury bill reserve first. It earns the cash return and is never replenished. Rebalance the remaining investment account annually. Apply returns and inflation after spending. Real values use the selected inflation path. The constant setting changes inflation alone.</p>
      <p>Inflation-linked keeps the first withdrawal’s buying power. Fixed dollars repeats its nominal amount. Percent of balance takes ${pct(p.spend/p.balance)} of the opening total each year, using the unrounded initial rate.</p>
      <p>Guardrails start at the inflation-linked amount. From year two, if the planned rate exceeds 120% of the initial rate, trim the real budget 10%. Below 80%, raise it 10%. Carry the result forward within ±${fmt(p.flex,1)}% of initial purchasing power. All withdrawals stop at available funds.</p>
      <p>Depletion includes spending the last dollar in the final year. Recovery means regaining the previous real high after the largest year-end decline within retirement. No taxes, expenses, benefits or other income. Annual data miss intrayear moves. <a href="${esc(data.manifest.source_notes)}">Annual returns and CPI from Aswath Damodaran, NYU Stern</a>.</p></details></section>`;
    return html+shelf(data,true);
  }
  const key='mosaic.scenarios.v1';
  let displayed;
  function snapshot(){
    if(state.view==='income')return structuredClone(retirement);
    const {weights,balance,real,start,end,highlight,log,scenario}=state;
    return {weights:{...weights},balance,real,start,end,highlight,log,scenario};
  }
  function saved(data){
    const entries=JSON.parse(localStorage.getItem(key)??'[]');
    if(!Array.isArray(entries)||entries.length>30)throw Error('Invalid list');
    return entries.map(({name,view,plan})=>{
      if(typeof name!=='string'||name.length>48||!['income','portfolio','compare'].includes(view))throw Error('Invalid scenario');
      const {weights,balance,start,end,real,highlight,log,scenario}=plan;
      if(view==='income'){
        if(typeof plan.rule!=='string')throw Error('Invalid rule');
        incomeStudy(data.returns,plan);
        return {name,view,plan};
      }
      if(!['Custom',...PRESETS.map(r=>r.label)].includes(highlight)||typeof log!=='boolean'||typeof real!=='boolean'||
        !Number.isInteger(scenario)||scenario< -1||scenario>=Object.keys(data.scenarios).length)throw Error('Invalid selection');
      simulate(data.returns,weights,start,end,balance,real);
      return {name,view,plan:{weights,balance,start,end,real,highlight,log,scenario}};
    });
  }
  let source;
  function shelf(data,valid=true){
    source=data;
    let entries;
    try{entries=saved(data);displayed=JSON.stringify(entries);}catch{return notice('Saved scenarios are inaccessible or invalid in this browser. Calculations still work.');}
    return `<section class="panel" id="scenarios"><h2>Saved scenarios</h2>
      <p class="caption">Only on this browser. Anyone using this profile can see saved amounts. Delete a plan here or clear site storage.</p>
      ${valid?'<div class="toolbar"><label>Scenario name <input id="plan-name" maxlength="48" autocomplete="off"></label><button data-plan="save">Save scenario</button></div>':''}
      ${entries.map(({name,view},i)=>`<div class="plan-row"><strong>${esc(name)}</strong> <span>${view==='income'?'Retirement':'Portfolio'}</span><button data-plan="load" data-index="${i}">Open</button><button data-plan="delete" data-index="${i}">Delete</button></div>`).join('')}
      <span role="status" id="storage-status"></span></section>`;
  }
  function manage(button,navigate,render){
    const {plan:action,index}=button.dataset;
    const status=document.querySelector('#storage-status');
    try{
      const entries=saved(source);
      if(JSON.stringify(entries)!==displayed){render();return;}
      if(action==='load'){
        const {view,plan}=entries[index];
        if(view==='income')retirement=plan;
        else Object.assign(state,plan);
        navigate('?view='+view);return;
      }
      if(action==='save'){
        const name=document.querySelector('#plan-name').value.trim();
        if(!name||entries.some(p=>p.name===name)){status.textContent='Give this scenario a unique name.';return;}
        if(entries.length>=30){status.textContent='Delete one of the 30 scenarios to save another.';return;}
        entries.push({name,view:state.view,plan:snapshot()});
      }else entries.splice(Number(index),1);
      localStorage.setItem(key,JSON.stringify(entries));render();
    }catch{status.textContent='Could not change saved scenarios. Check browser storage settings.';}
  }
  return {analysis,init,dates,incomeView,edit,shelf,manage,
    copy(){retirement.balance=state.balance;retirement.weights={...state.weights};},
    full(){state.start=source.manifest.first_year;state.end=source.manifest.last_year;state.scenario=-1;}};
}
