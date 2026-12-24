import {household,pairedStarts,rules,spendingCuts} from './income.js';

const period=(a,b)=>a===b?String(a):a+'–'+b;
const windowLabel=p=>period(p.planStart,p.planStart+p.years-1);
const ruleReasons={
  real:'Spending kept pace with inflation until available funds fell short.',
  nominal:'Fixed payments bought less when prices rose.',
  share:'The percentage rule reduced spending as the real portfolio balance fell.',
  bands:'The guardrails reduced the budget when the planned spending rate rose.'
};

export function retirementReport({table,esc,money,download,monthly}){
  function cuts(run){
    const spells=spendingCuts(run.rows);
    if(!spells.length)return '';
    const worst=spells.reduce((a,b)=>a.total>=b.total?a:b);
    const amounts=[];
    if(worst.rule>1e-7)amounts.push(money(worst.rule)+' from the spending rule');
    if(worst.unfunded>1e-7)amounts.push(money(worst.unfunded)+' from insufficient savings');
    const why=worst.rule>1e-7?ruleReasons[run.strategy]:'The portfolio could no longer fund the requested withdrawals.';
    const flexible=worst.total-worst.gap;
    const breakdown=worst.gap>0?
      (flexible>1e-7?money(flexible)+' came from flexible expenses and ':'')+money(worst.gap)+' of essential expenses went unpaid.':
      'Flexible spending absorbed the entire cut.';
    return `<div class="spending-cuts"><h3>Why did spending fall below budget?</h3>
      <p>The largest cumulative cut was <strong>${money(worst.total)}</strong> in ${period(worst.start,worst.end)}. ${why} ${breakdown}</p>
      <p class="caption">Starting-year dollars · ${amounts.join(' · ')}. The biggest single cut in this stretch averaged ${monthly(worst.peak.cut)} per month in ${worst.peak.year}.</p>
      ${spells.length>1?`<details><summary>All ${spells.length} stretches below budget</summary>
        ${table(spells.map(s=>({Period:period(s.start,s.end),'Total cut':money(s.total),'Rule cut':money(s.rule),
          'Insufficient savings':money(s.unfunded),'Unmet essentials':money(s.gap)})))}</details>`:''}</div>`;
  }
  function assumptions(p){
    const benefit=key=>p[key]===0?'None':money(p[key])+' per year, '+
      (p[key+'Delay']?'after '+p[key+'Delay']+(p[key+'Delay']===1?' year':' years'):'at retirement')+
      (p[key+'Indexed']?', indexed':', fixed');
    return {
      'Plan years':windowLabel(p),'Historical markets':period(p.start,p.start+p.years-1),'Starting balance':money(p.balance),
      'Essential expenses':money(p.essentials),'Flexible spending':money(p.spend-p.essentials),
      'Social Security':benefit('ss'),Pension:benefit('pension'),
      'Spending rule':rules[p.rule]+(p.rule==='bands'?' (±'+p.flex+'%)':''),
      'Stocks / bonds / cash':[p.weights.stocks,p.weights.treasuries,p.weights.cash].map(v=>v+'%').join(' / '),
      'Cash reserve':p.reserve+(p.reserve===1?' year':' years'),
      Inflation:p.inflation===null?'Historical':p.inflation+'% per year'
    };
  }
  function outcomes(run){
    return {
      'Years below essentials':String(run.gapYears),'First essential gap':String(run.firstGap??'None'),
      'Worst monthly gap':monthly(run.worstGap),'Years below full budget':String(run.below),
      'Average annual spending':money(run.total/run.rows.length),'Lifetime spending':money(run.total),
      'Portfolio exhausted':String(run.depleted??'No'),'Ending balance':money(run.ending)
    };
  }
  function compare(p,current,entry,saved){
    const q=household(entry.plan);
    const rows=(a,b)=>Object.keys(a).map(k=>({Measure:k,Current:a[k],Saved:b[k]}));
    const changes=rows(assumptions(p),assumptions(q)).filter(x=>x.Current!==x.Saved);
    const pairs=pairedStarts(current,saved);
    const counts=['Both','Current only','Saved only','Neither'].map(label=>
      ({label,count:pairs.filter(pair=>pair.coverage===label).length}));
    const caution=p.years!==q.years?'Different retirement lengths. Compare annual spending instead of lifetime totals. Matched history requires the same duration.':
      p.start!==q.start?'Different historical markets. The selected results reflect both market timing and any changes to the plan.':
      p.planStart!==q.planStart?'Plan dates differ. Both plans replay the same historical markets, with benefits timed from retirement.':'';
    return `<section class="panel plan-comparison" id="plan-comparison" tabindex="-1">
      <h2>Current plan vs. ${esc(entry.name)}</h2>
      ${caution?`<p class="notice info">${caution}</p>`:''}
      ${changes.length?`<h3>What changed?</h3>${table(changes)}`:'<p>The two plans use the same assumptions.</p>'}
      <h3>Selected retirements</h3>
      <p class="caption">Current · ${windowLabel(p)} &nbsp; Saved · ${windowLabel(q)}. Each column uses its own starting-year dollars.</p>
      ${table(rows(outcomes(current.selected),outcomes(saved.selected)))}
      ${pairs.length?`<h3>Which plans covered essentials every year?</h3>
        <p>${pairs.length} matching ${p.years}-year market periods starting in ${period(pairs[0].start,pairs.at(-1).start)}. Each plan uses its own essential budget.</p>
        <div class="paired-counts">${counts.map(c=>`<div><strong>${c.count}</strong>${c.label}</div>`).join('')}</div>
        <p class="caption">These overlapping historical periods share returns. The counts do not estimate future odds.</p>
        ${download('Download matched periods',pairs,'retirement-comparison.csv')}`:''}
      <button data-plan="stop">Close comparison</button></section>`;
  }
  function printable(p,current,entry,saved,manifest){
    const q=entry?household(entry.plan):null;
    const rows=(a,b)=>Object.keys(a).map(k=>({Measure:k,Current:a[k],...(b?{Saved:b[k]}:{})}));
    const results=rows(outcomes(current.selected),saved&&outcomes(saved.selected));
    const history=s=>s.covered+' of '+s.runs.length+' starts';
    results.push({'Measure':'Essentials covered every year',Current:history(current),...(saved?{Saved:history(saved)}:{})});
    return `<article id="income-print">
      <p class="print-brand">MOSAIC INCOME &nbsp; / &nbsp; RETIREMENT INCOME STRESS LAB</p>
      <h2 class="print-title">Retirement spending summary</h2>
      <p>Annual amounts in starting-year dollars unless marked fixed. ${q?'Saved plan · '+esc(entry.name):''}</p>
      ${q&&p.years!==q.years?'<p>Different retirement lengths. Compare annual spending instead of lifetime totals.</p>':''}
      <h3>Household assumptions</h3>
      ${table(rows(assumptions(p),q&&assumptions(q)))}
      <h3>Replay outcomes by plan year</h3>
      ${table(results)}
      <p>Monthly gaps equal annual essential shortfalls divided by 12. Benefits offset the household budget before beginning-of-year withdrawals. Fixed benefits stay flat in nominal dollars. Taxes, fees and eligibility calculations are excluded.</p>
      <p>Annual U.S. returns and CPI · Aswath Damodaran, NYU Stern · ${manifest.first_year}–${manifest.last_year}. Overlapping historical periods cannot estimate future probabilities. Educational illustration only.</p>
      <p>mosaicincome.com/?view=income</p>
    </article>`;
  }
  return {cuts,compare,printable};
}
