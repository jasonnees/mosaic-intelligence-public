import {claiming,essentialsStress,longevity,sequence,spendingGrid,workLonger} from './experiments.js';
import {rules} from './income.js';

const topics={budget:'Sustainable spending',work:'Retirement timing',benefit:'Social Security',sequence:'Return order',prices:'Essential costs',life:'Longevity'};

export function experiments({input,money,monthly,table,notice,download,esc,pct}){
  let selected='budget',context;
  const count=(n,total)=>n+' of '+total;
  const gap=run=>({'Years below essentials':String(run.gapYears),'Worst monthly gap':monthly(run.worstGap),
    'Years below budget':String(run.below),'Real ending balance':money(run.ending)});
  function result(values){
    const {p,data,study}=context;
    const r=study.selected;
    try{
      if(selected==='budget'){
        const {from,to,step}=values;
        const finalStart=to-p.years+1;
        if(![from,to].every(Number.isInteger)||from<data[0].year||to>data.at(-1).year||from>finalStart)
          throw Error('Choose at least '+p.years+' consecutive calendar '+(p.years===1?'year':'years')+' within '+data[0].year+'–'+data.at(-1).year+'.');
        const rows=spendingGrid(data,p,from,finalStart,step);
        const periods=finalStart===from?'One period tested, '+from+'–'+to:
          (finalStart-from+1)+' periods tested, from '+from+'–'+(from+p.years-1)+' through '+finalStart+'–'+to;
        const covered=p.essentials>0?rows.filter(x=>!x.excluded&&x.covered===x.total).at(-1):null;
        const full=rows.filter(x=>!x.excluded&&x.funded===x.total).at(-1);
        const message=!p.essentials?'Enter essential expenses to test coverage.':covered?'The highest tested budget that covered essentials every year in every selected period was '+money(covered.spend)+'.':'No eligible tested budget covered essentials in every selected period.';
        return `<p class="caption">${periods}.</p><p><strong>${message}</strong> ${full?'The highest tested budget fully funded every year was '+money(full.spend)+'.':'No eligible tested budget was fully funded every year.'}</p>
          <p class="caption">The grid holds essentials at ${money(p.essentials)} and tests 20 increments plus your current budget. Higher spending can draw down savings faster. Results are specific to these tested amounts and overlapping historical starts. A dash means the initial reserve exceeds savings.</p>
          ${table(rows.map(x=>({'Annual budget':money(x.spend)+(x.spend===p.spend?' · current':''),
            'Essentials every year':x.excluded?'—':count(x.covered,x.total),'Full budget every year':x.excluded?'—':count(x.funded,x.total),
            'Money left':x.excluded?'—':count(x.survived,x.total),'Largest monthly gap':x.excluded?'—':monthly(x.gap)})))}
          <div class="download-row">${covered&&covered.spend!==p.spend?`<button data-budget="${covered.spend}">Try ${money(covered.spend)} in the lab</button>`:''}
          ${download('Download spending grid',rows,'spending-grid.csv')}</div>`;
      }
      if(selected==='work'){
        const rows=workLonger(data,p,values.contribution);
        return '<p>Hold the final year at '+(p.planStart+p.years-1)+'. Work income covers expenses until retirement. Add the same real savings at each year end. Benefits retain their calendar start, with pre-retirement payments excluded.</p>'+
          table(rows.map(x=>({'Extra work years':String(x.delay),'Retire in':String(p.planStart+x.delay),'Years retired':String(x.plan.years),
            'Real opening balance':money(x.opening),...(x.run?gap(x.run):{'Real ending balance':'Reserve too large'})})))+
          '<p class="caption">The full starting portfolio follows your mix while working. The cash reserve begins at retirement. Only delays leaving at least one retirement year are shown.</p>';
      }
      if(selected==='benefit'){
        const rows=claiming(data,p,values.delay,values.amount);
        return '<p>Use your own benefit estimate for the alternative start. The comparison keeps your inflation setting, pension and spending rule. It does not calculate eligibility or claiming adjustments.</p>'+
          table(rows.map((x,i)=>({Scenario:i?'Alternative':'Current','First year':x.delay<p.years?String(p.planStart+x.delay):'After plan',
            'Annual benefit':money(x.amount),'Lifetime spending':money(x.run.total),...gap(x.run),'Starts covering essentials':count(x.covered,x.count)})));
      }
      if(selected==='sequence'){
        const s=sequence(data,p);
        const ranked=study.runs.map(run=>({run,early:run.rows.slice(0,s.n).reduce((n,row)=>n*(1+row.nominal)/(1+row.cpi),1)-1}))
          .sort((a,b)=>a.early-b.early);
        return '<p>Reverse the first '+s.n+' years of asset returns together, holding inflation and benefits on their original dates. This isolates the order of returns in a hypothetical replay.</p>'+
          table([s.original,s.reversed].map((run,i)=>({Order:i?'Reversed':'Historical','Lifetime spending':money(run.total),...gap(run)})))+
          '<h3>Weakest starts for this allocation</h3><p class="caption">Ranked by cumulative real return on the investment mix over those opening years, before withdrawals and any separate reserve.</p>'+
          table(ranked.slice(0,5).map(({run,early})=>({'Market start':run.start,'Opening return':pct(early),...gap(run)})));
      }
      if(selected==='prices'){
        const rows=[0,values.extra].map(v=>essentialsStress(r,p,v));
        return '<p>Raise inflation on essentials only. Keep benefits, portfolio payments and the inflation rate for flexible spending unchanged. Flexible spending absorbs higher costs first.</p>'+
          table(rows.map((x,i)=>({'Extra inflation':(i?values.extra:0)+' pp','Final annual need':money(x.rows.at(-1).need),
            'First gap':String(x.first??'None'),'Years below essentials':String(x.count),'Largest monthly gap':monthly(x.worst),'Total gap':money(x.total)})))+
          download('Download stressed expenses',rows[1].rows,'essential-costs.csv');
      }
      return '<p>Retirement starts in '+p.planStart+' using markets from '+p.start+'. Longer retirements have fewer complete historical periods. A dash means there is too little history for that replay.</p>'+
        table(longevity(data,p).map(x=>({Years:String(x.years),'Plan ends':String(p.planStart+x.years-1),'Selected gap years':x.run?String(x.run.gapYears):'—',
          'Real ending balance':x.run?money(x.run.ending):'—','Essentials every year':x.count?count(x.covered,x.count):'—',
          'Full budget every year':x.count?count(x.funded,x.count):'—'})));
    }catch(e){return notice(e.message);}
  }
  function content(){
    const {p,data}=context;
    const fields={
      budget:[['from','History from',data[0].year],['to','History through',data.at(-1).year],['step','Annual increment ($)',Math.max(1,Math.round(p.balance*.0025))]],
      work:[['contribution','Additional savings per year ($)',0]],
      benefit:[['delay','Alternative delay (years)',Math.min(p.years-1,p.ssDelay+1)],['amount','Alternative benefit ($/year)',p.ss]],
      prices:[['extra','Extra inflation (percentage points)',2]]
    }[selected]??[];
    const values=Object.fromEntries(fields.map(([key,,v])=>[key,v]));
    const form=fields.length?`<form id="experiment-form" class="toolbar">${fields.map(([k,label,v])=>input('trial-'+k,label,v,'required')).join('')}<button>Calculate</button></form>`:'';
    const scope=selected==='budget'?`<p>Your plan runs from ${p.planStart} through ${p.planStart+p.years-1}. Test the same ${p.years}-year budget in every complete period within the history below. These dates only change the comparison.</p>`:'';
    return scope+form+'<div id="experiment-output" aria-live="polite">'+result(values)+'</div>';
  }
  function view(data,p,study){
    context={data,p,study};
    return `<section class="panel experiment" id="experiments"><h2>What could change the outcome?</h2>
      <p class="caption">${esc(rules[p.rule])} · Starting-year dollars. These comparisons use your current plan. Changing the plan resets comparison inputs.</p>
      <label class="field">Compare scenarios<select id="trial-topic">${Object.entries(topics).map(([key,label])=>`<option value="${key}" ${key===selected?'selected':''}>${label}</option>`).join('')}</select></label>
      <div id="trial-body">${content()}</div></section>`;
  }
  function labelTables(){
    for(const grid of document.querySelectorAll('#experiment-output table')){
      const headers=[...grid.querySelectorAll('thead th')].map(cell=>cell.textContent);
      for(const cell of grid.querySelectorAll('tbody td'))cell.dataset.column=headers[cell.cellIndex];
      grid.classList.add('scenario-grid');
    }
  }
  function change(topic){
    if(!Object.hasOwn(topics,topic))return;
    selected=topic;
    document.getElementById('trial-body').innerHTML=content();
    labelTables();
  }
  function calculate(form){
    const values=Object.fromEntries([...form.querySelectorAll('input')].map(t=>[t.id.slice(6),t.valueAsNumber]));
    document.getElementById('experiment-output').innerHTML=result(values);
    labelTables();
  }
  return {view,change,calculate,labelTables};
}
