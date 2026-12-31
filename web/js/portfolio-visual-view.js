import {allocationMix,stressOutcomes,retirementDistribution,incomeFlow} from './portfolio-visuals.js';
import {rules} from './income.js';

const labels={stocks:'U.S. stocks',treasuries:'Treasuries',cash:'Treasury bills / cash'};
const mixColors=['#315e8e','#3a8c7b','#d79b45'];
const fanColors={outer:'#dce9f0',inner:'#96bad0',median:'#244e78',selected:'#94602d'};

export function portfolioVisualView({notice,table,download,keysHtml,plot,esc,money}){
  const source=(manifest)=>`<p class="caption">Historical annual returns and inflation: <a href="${esc(manifest.source_notes)}" target="_blank" rel="noopener noreferrer">Aswath Damodaran, NYU Stern</a> · ${manifest.first_year}–${manifest.last_year} coverage · workbook updated ${esc(manifest.source_updated)}. Annual observations omit intrayear moves.</p>`;
  const context=manifest=>({'Source':'Aswath Damodaran, NYU Stern','Source URL':manifest.source_notes,'Source updated':manifest.source_updated,'Source first year':manifest.first_year,'Source last year':manifest.last_year});
  function allocation(data,weights,balance,name){
    const mix=allocationMix(weights,balance);
    if(!mix)return '';
    const rows=mix.map(m=>({Asset:labels[m.asset],'Target share (%)':m.share,'Starting dollars ($)':m.dollars}));
    const bars=mix.map((m,i)=>({type:'bar',orientation:'h',x:[m.share],y:['Target mix'],name:labels[m.asset],
      marker:{color:mixColors[i]},hovertemplate:esc(labels[m.asset])+' · %{x:.2f}%<extra></extra>'}));
    return `<section class="panel" id="portfolio-target-mix"><h2>What is in this modeled portfolio?</h2>
      <p class="caption">${esc(name)} · ${money(balance)} starting portfolio. These are entered target weights, not actual holdings. The historical model rebalances annually; it does not track individual trades.</p>
      ${keysHtml(mix.map(m=>labels[m.asset]),mixColors)}
      ${plot(bars,{height:220,barmode:'stack',bargap:.5,xaxis:{range:[0,100],ticksuffix:'%',dtick:20},yaxis:{showticklabels:false},margin:{l:18,r:30,b:45,t:15}},true,false,'Modeled target allocation shares')}
      ${table(rows)}<div class="download-row">${download('Download modeled target allocation',rows.map(r=>({...r,'Starting portfolio ($)':balance,Allocation:name})),'portfolio-target-mix.csv')}</div></section>`;
  }
  function stresses(data,weights,balance,real,name){
    const results=stressOutcomes(data,weights,balance,real);
    if(!results)return '';
    const basis=real?'Starting-year dollars (inflation-adjusted)':'Nominal dollars';
    const rows=results.map(r=>({Scenario:r.scenario,From:String(r.start),Through:String(r.end),
      'Opening balance ($)':r.opening,'Year-end balance ($)':r.closing,'Change ($)':r.change,'Period return (%)':r.rate}));
    const chart=(key,label,axis,hover)=>plot([{
      type:'bar',orientation:'h',x:results.map(r=>r[key]),y:results.map(r=>esc(r.scenario.split(' · ')[0])),
      customdata:results.map(r=>esc(r.scenario)),name:label,marker:{color:results.map(r=>r[key]<0?'#b96077':r[key]>0?'#237e80':'#788b9d')},
      hovertemplate:'%{customdata}<br>'+hover+'<extra></extra>'
    }],{height:350,hovermode:'closest',margin:{l:8,r:16,t:8,b:45},xaxis:{...axis,zeroline:true,zerolinecolor:'#9cabb9',zerolinewidth:2},yaxis:{autorange:'reversed',automargin:true}},false,false,label);
    return `<section class="panel" id="portfolio-stress-change"><h2>How much did the same starting portfolio gain or lose?</h2>
      <p class="caption">${esc(name)} · ${money(balance)} reset at each scenario start · ${basis}. Compounded change across each entire stress window, including reinvested income and annual rebalancing. No withdrawals, fees or taxes; not a forecast.</p>
      ${keysHtml(['Gain','Loss','No change'],['#237e80','#b96077','#788b9d'])}
      <div class="grid-equal"><div style="min-width:0"><h3>Change in value ($)</h3>${chart('change','Dollar gain or loss by historical stress window',{tickprefix:'$',tickformat:'~s'},'Change: $%{x:,.2f}')}</div>
      <div style="min-width:0"><h3>Compounded return (%)</h3>${chart('rate','Compound percentage gain or loss by historical stress window',{ticksuffix:'%'},'Return: %{x:.2f}%')}</div></div>
      <details><summary>View stress values and dates</summary>${table(rows)}<div class="download-row">${download('Download stress changes',rows.map(r=>({...r,Allocation:name,Basis:basis,...context(data.manifest)})),'portfolio-stress-changes.csv')}</div></details>
      ${source(data.manifest)}</section>`;
  }
  function distribution(data,p,study,axis){
    const d=retirementDistribution(study,p,data.manifest);
    if(!d)return `<section class="panel" id="retirement-distribution"><h2>Historical retirement paths</h2>${notice('The replay distribution is unavailable because the complete cohort values could not be verified.')}</section>`;
    const summary=d.kind==='percentiles'?
      'Shaded bands mark the 10th–90th and 25th–75th percentiles of the replay values at each plan year. Percentiles use linear interpolation across the observed values.':
      d.kind==='range'?'With fewer than 10 historical starts, only the full observed range and its median are shown.':
      'Only one complete historical period fits this duration. There is no distribution; the single selected replay is shown.';
    const keys=d.kind==='percentiles'?['10th–90th percentile','25th–75th percentile','Median','Selected replay']:
      d.kind==='range'?['Minimum to maximum','Median','Selected replay']:['Selected replay'];
    const colors=d.kind==='percentiles'?[fanColors.outer,fanColors.inner,fanColors.median,fanColors.selected]:
      d.kind==='range'?[fanColors.outer,fanColors.median,fanColors.selected]:[fanColors.selected];
    function exhibit(points,heading,label,filename){
      const x=points.map(r=>r.year),traces=[];
      const trace=(key,name,color,extra={})=>({type:'scatter',mode:points.length===1?'markers':'lines',name,x,y:points.map(r=>r[key]),
        line:{color,width:2.5},marker:{color,size:7},connectgaps:false,hovertemplate:name+': $%{y:,.2f}<extra></extra>',...extra});
      const band=(lo,hi,lowLabel,highLabel,color)=>{
        if(points.length===1){
          // A filled polygon has no area at a single horizon. Show a
          // vertical span so the observed bounds remain visible.
          traces.push({type:'scatter',mode:'lines+markers',name:lowLabel+' – '+highLabel,
            x:[x[0],x[0]],y:[points[0][lo],points[0][hi]],line:{color,width:9},marker:{color,size:8},
            text:[lowLabel,highLabel],hovertemplate:'%{text}: $%{y:,.2f}<extra></extra>'});
          return;
        }
        // Adjacent low/high traces ensure each fill is bounded by the
        // observed pointwise series rather than extending to zero.
        traces.push(trace(lo,lowLabel,color,{mode:'lines',line:{color,width:1}}),
          trace(hi,highLabel,color,{mode:'lines',line:{color,width:1},fill:'tonexty',fillcolor:color}));
      };
      if(d.kind==='percentiles'){
        band('p10','p90','10th percentile','90th percentile',fanColors.outer);
        band('p25','p75','25th percentile','75th percentile',fanColors.inner);
      }else if(d.kind==='range')band('min','max','Minimum','Maximum',fanColors.outer);
      if(d.kind!=='single')traces.push(trace('median','Median',fanColors.median));
      traces.push(trace('selected','Selected replay',fanColors.selected,{line:{color:fanColors.selected,width:2.5,dash:'dash'}}));
      const rows=points.map(r=>({'Plan year':String(r.year),'Historical starts':r.count,
        ...(d.kind==='percentiles'?{'10th percentile ($)':r.p10,'25th percentile ($)':r.p25,'50th percentile ($)':r.median,
          '75th percentile ($)':r.p75,'90th percentile ($)':r.p90}:
          d.kind==='range'?{'Minimum ($)':r.min,'Median ($)':r.median,'Maximum ($)':r.max}:{}),
        'Selected replay ($)':r.selected}));
      const exports=rows.map(r=>({...r,'Rule':rules[p.rule],Basis:'Starting-year dollars','First market start':d.firstStart,
        'Last market start':d.lastStart,'Selected market start':d.selectedStart,...context(data.manifest)}));
      return `<h3>${heading}</h3>${keysHtml(keys,colors)}
        ${plot(traces,{height:324,xaxis:{...axis,title:{text:'Plan year'}},yaxis:{tickprefix:'$',rangemode:'tozero'},hovermode:'x unified'},false,false,label)}
        <details><summary>View ${heading.toLowerCase()} values</summary>${table(rows)}<div class="download-row">${download('Download '+heading.toLowerCase()+' paths',exports,filename)}</div></details>`;
    }
    const balance=exhibit(d.real,'Real year-end balance','Historical distribution of real year-end retirement balances','retirement-balance-distribution.csv');
    const spending=exhibit(d.spending,'Real annual spending','Historical distribution of real annual retirement spending','retirement-spending-distribution.csv');
    return `<section class="panel" id="retirement-distribution"><h2>How widely did retirement outcomes vary?</h2>
      <p class="caption">${d.count} complete ${p.years}-year historical replay${d.count===1?'':'s'} · market starts ${d.firstStart}–${d.lastStart} · ${esc(rules[p.rule])} rule · selected ${p.start}–${p.start+p.years-1}. All values are in starting-year dollars and use the current household settings.</p>
      <p>${summary} ${p.years===1&&d.kind!=='single'?'For a one-year plan, the ranges are vertical spans. ':''}The ${p.years===1?'selected point':'dashed path'} is the selected historical replay. The other paths summarize one plan year at a time, not a single historical retirement or forecast. Overlapping U.S. periods share returns and cannot estimate future probabilities.</p>
      ${balance}<details><summary>Show historical annual spending fan</summary>${spending}</details>${source(data.manifest)}</section>`;
  }
  function cashFlow(data,p,r){
    const flow=incomeFlow(r);
    if(!flow)return `<section class="panel" id="retirement-cash-flow"><h2>What funded the modeled spending?</h2>${notice('The spending amounts could not be reconciled; the diagram is withheld.')}</section>`;
    const rows=[['Benefits used',flow.benefits],['Portfolio withdrawals',flow.withdrawals],['Total spending',flow.spending],
      ['Essentials paid',flow.essentials],['Other spending',flow.other],['Essential spending not funded (not a flow)',flow.gap]].map(([Measure,value])=>({Measure,'Starting-year dollars ($)':value}));
    const linkSource=[],linkTarget=[],values=[],linkColors=[],nodeLabels=[],nodeColors=[],labelsToIds=new Map();
    const node=(label,color)=>{if(!labelsToIds.has(label)){labelsToIds.set(label,nodeLabels.length);nodeLabels.push(label);nodeColors.push(color);}return labelsToIds.get(label);};
    const link=(from,to,value,color)=>{if(value>0){linkSource.push(from);linkTarget.push(to);values.push(value);linkColors.push(color);}};
    const hub=node('Total spending','#244e78');
    if(flow.benefits>0)link(node('Benefits used','#338475'),hub,flow.benefits,'rgba(51,132,117,.46)');
    if(flow.withdrawals>0)link(node('Portfolio withdrawals','#4977a5'),hub,flow.withdrawals,'rgba(73,119,165,.46)');
    if(flow.essentials>0)link(hub,node('Essentials paid','#338475'),flow.essentials,'rgba(51,132,117,.46)');
    if(flow.other>0)link(hub,node('Other spending','#4977a5'),flow.other,'rgba(73,119,165,.46)');
    const trace={type:'sankey',orientation:'h',arrangement:'snap',valueformat:',.0f',
      node:{label:nodeLabels,color:nodeColors,pad:24,thickness:18,line:{color:'#fff',width:1},hoverinfo:'skip'},
      link:{source:linkSource,target:linkTarget,value:values,color:linkColors,hovertemplate:'%{source.label} → %{target.label}<br>$%{value:,.2f}<extra></extra>'}};
    const charts=flow.spending>0?`<div class="flow-chart-scroll" role="region" aria-label="Retirement household spending flow; scroll horizontally if needed" tabindex="0">
      ${plot([trace],{height:295,hovermode:'closest',margin:{t:16,b:16,l:24,r:24}},false,false,'Reconciled modeled benefits and withdrawals funding essential and other spending')}</div>`:
      '<p>No spending was funded in this historical replay.</p>';
    return `<section class="panel" id="retirement-cash-flow"><h2>What funded the modeled spending?</h2>
      <p class="caption">Selected replay · plan ${p.planStart}–${p.planStart+p.years-1} · historical markets ${p.start}–${p.start+p.years-1} · cumulative ${money(flow.spending)} spent in starting-year dollars. Unfunded essentials: ${money(flow.gap)} (not a flow).</p>
      <details><summary>Show household spending flow and values</summary>${charts}
        <p class="caption">Benefits actually used and portfolio withdrawals combine into household spending. Essentials are paid first, then remaining spending is assigned to other expenses. The model does not allocate combined benefits by payer, model taxes or retain unused benefit payments as savings. The diagram excludes them rather than inventing flows.</p>
        ${table(rows)}<div class="download-row">${download('Download reconciled spending flows',rows.map(row=>({...row,'Plan start':p.planStart,'Plan end':p.planStart+p.years-1,'Market start':p.start,'Market end':p.start+p.years-1,Rule:rules[p.rule],...context(data.manifest)})),'retirement-spending-flows.csv')}</div></details>
      ${source(data.manifest)}</section>`;
  }
  return {allocation,stresses,distribution,cashFlow};
}
