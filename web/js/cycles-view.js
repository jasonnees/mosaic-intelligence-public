import {assets, calendars, markers, panicStudy, returnStudy} from './benner.js';
import {cycleMatrix,differenceBand,horizons,matrixRows} from './cycle-matrix.js';

const select=(id,label,entries,selected)=>`<label class="field">${label}
  <select id="${id}">${Object.entries(entries).map(([key,value])=>
    `<option value="${key}" ${key===selected?'selected':''}>${value}</option>`).join('')}</select></label>`;
const source='https://upload.wikimedia.org/wikipedia/commons/7/78/Benner%27s_prophecies_of_future_ups_and_downs_in_prices._What_years_to_make_money_on_pig-iron%2C_hogs%2C_corn_and_provisions_%28IA_bennersprophecie03benn%29.pdf';
const link=(href,label)=>`<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const years=list=>list.map(y=>`<span>${y}</span>`).join('');
const calendarOptions=Object.fromEntries(Object.entries(calendars).map(([k,c])=>[k,c.name]));

function timeline(){
  return Object.entries(calendars).map(([key,c])=>`<div class="cycle-line">
    <h3>${c.name}</h3><div class="cycle-years" role="group" aria-label="Past examples">${years(c.history)}</div>
    <div class="cycle-years printed" role="group" aria-label="Published calls">${years(c.printed)}</div>
    <div class="cycle-years extended" role="group" aria-label="Mosaic extension">${years(markers(key,c.printed.at(-1)+1,1913))}</div></div>`).join('');
}

export function bennerPanel(){
  return `<section class="panel benner" aria-labelledby="benner-heading">
    <div class="eyebrow">Benner Cycle · Independent study</div>
    <h2 id="benner-heading">Could a calendar have predicted a panic?</h2>
    <p>Samuel Benner saw gaps of 18, 20 and 16 years between four panics. He expected the pattern to repeat and called for another panic in <strong>1891</strong>.</p>
    <p class="caption">The U.S. record we use covers 1877–1913. It contains one published call and one extension by Mosaic. Two dates cannot establish forecasting skill.</p>
    <div class="benner-controls">
      ${select('panic-window','Timing window',{0:'Exact year',1:'Within one year',2:'Within two years'})}
      ${select('panic-scope','U.S. banking panics',{national:'Nationwide only',all:'Regional or nationwide'})}
    </div>
    <div id="panic-result" role="status"></div>
    <details><summary>See the three calendars and sources</summary>
      <p>Benner used pig-iron prices to describe good and hard times. A high and a panic can share a year. These dates show his rules through 1913.</p>
      <div class="cycle-key"><b>Calendar</b><b>Past examples</b><b>Published calls</b><b>Mosaic extension</b></div>
      ${timeline()}
      <p class="caption">Read ${link(source,'Benner’s book')} (pig iron and pp. 105–108), the ${link('https://www.buchananlibrary.org/files/0be56f891/1889-04-04_BR.pdf#page=1','1889 newspaper forecast')} and ${link('https://www.federalreservehistory.org/essays/banking-panics-of-the-gilded-age','Federal Reserve History')}. The U.S. events cover only part of his worldwide claim.</p>
      <p class="caption">We start in 1877, the first full year after publication, and stop in 1913 when the chronology ends. Each call gets the closest eligible event, with ties going to the earlier year. We count each event once. Shifting the repeating 54-year pattern one year at a time gives 53 alternatives. We keep those with the same number of calls and years flagged.</p>
    </details>
  </section>
  <section class="panel benner" aria-labelledby="benner-assets">
    <div class="eyebrow">Benner Cycle · Market history</div>
    <h2 id="benner-assets">What happened after those dates?</h2>
    <p>Mosaic extended the three calendars into the years with U.S. returns. These dates stay fixed when you change the panic scoring rules above.</p>
    <div class="benner-controls assets">
      ${select('cycle-calendar','Calendar',calendarOptions)}
      ${select('cycle-asset','U.S. asset',assets)}
      ${select('cycle-years','Years after each date',{1:'1 year',5:'5 years',10:'10 years'},'5')}
    </div>
    <div id="cycle-performance"></div>
    <div id="cycle-matrix"></div>
    <details><summary>How the return comparison works</summary>
      <p>We compound inflation-adjusted returns starting the next January, annualize each complete period and average those rates equally. The overall average includes every possible start, including marked dates. We compare every other shift of the same calendar with equally many complete periods.</p>
      <p>Periods can overlap. The small samples and many possible comparisons make the results descriptive. This exercise does not measure iron price accuracy or provide trading signals.</p>
      <p class="caption">${link('https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html','Aswath Damodaran · NYU Stern')} · U.S. stocks include dividends and use earlier indexes before 1957. Treasury returns model a 10-year bond. Bills approximate cash with the three-month rate. We use December-to-December CPI and exclude taxes and fees.</p>
    </details>
  </section>`;
}

function panicTimeline(r,radius){
  const years=Array.from({length:37},(_,i)=>1877+i);
  const row=(name,cell)=>`<div class="panic-track"><span>${name}</span><div>${years.map(y=>`<i class="${cell(y)}" title="${y}"></i>`).join('')}</div></div>`;
  const calls=r.pairs.map(p=>p.call);
  const hits=r.pairs.map(p=>p.event).filter(Number.isInteger);
  return `<div class="panic-timeline" role="img" aria-label="1877 to 1913. Published call ${calls[0]}, Mosaic extension ${calls[1]}. Observed panics: ${r.events.join(', ')}. Matched years: ${hits.join(', ')||'none'}">
    ${row('Call window',y=>calls.includes(y)?'call':calls.some(c=>Math.abs(c-y)<=radius)?'window':'')}
    ${row('Panics',y=>hits.includes(y)?'matched':r.events.includes(y)?'observed':'')}
    <div class="panic-axis"><span>1877</span><span>1889</span><span>1901</span><span>1913</span></div>
    </div><p class="caption">Each column spans one year. Dark ticks mark calls, shading marks the timing window, and diamonds show matched panics. Circles show missed panics.</p>`;
}

function panicResult(radius,regional){
  const r=panicStudy(radius,regional);
  return `<div class="cycle-answer"><strong>${r.hits} of ${r.pairs.length} dates matched</strong> · ${r.falseAlarms} false alarm${r.falseAlarms===1?'':'s'} · ${r.missed.length} missed</div>
    ${panicTimeline(r,radius)}
    <div class="panic-pairs">${r.pairs.map(({call,event,regional})=>`<div>
      <span>${call} · ${call===1891?'Published forecast':'Mosaic extension'}</span>
      <strong>${event?`${event} · ${regional?'Regional':'Nationwide'} panic`:'No match'}</strong></div>`).join('')}</div>
    <p class="caption">Unmatched panic years · ${r.missed.join(', ')||'None'}</p>
    <p class="caption">The rule flagged ${r.flagged} of 37 years. ${r.atLeast} of ${r.others} comparable shifted calendars matched at least as many panics.</p>`;
}

function performance(data,calendar,asset,horizon,pct){
  const r=returnStudy(data,calendar,asset,horizon);
  if(!r)return '<p role="status" class="notice">Complete annual returns or inflation data are unavailable for this comparison.</p>';
  const max=Math.max(...r.selected.map(p=>Math.abs(p.rate)),0.001);
  return `<div role="status"><p class="cycle-answer"><strong>${pct(r.rate)} per year</strong> after ${r.selected.length} calendar dates, compared with <strong>${pct(r.baseline)}</strong> across all ${r.windows} complete periods.</p>
    <p class="caption">${assets[asset]} · Real annualized returns · ${r.first}–${r.last} · ${r.others?`${r.atLeast} of ${r.others} comparable shifted calendars had an equal or higher average.`:'No other shift had the same number of complete periods.'}</p></div>
    <div class="cycle-bars" role="table" aria-label="Real annualized returns after each calendar date"><div class="cycle-bar" role="row"><b role="columnheader">Marker</b><b role="columnheader">Return years</b><b role="columnheader">Annual return</b></div>
    ${r.selected.map(({year,rate})=>`<div class="cycle-bar" role="row"><strong role="rowheader">${year}</strong><span role="cell">${year+1}${horizon>1?'–'+(year+horizon):''}</span>
      <div class="cycle-track" aria-hidden="true"><i class="${rate<0?'loss':'gain'}" style="width:${Math.abs(rate)/max*50}%"></i></div><b role="cell">${pct(rate)}</b></div>`).join('')}</div>`;
}

function matrixPanel(data,asset,{esc,download}){
  const cells=cycleMatrix(data,asset);
  const label='Average real annualized return after marked dates minus all complete periods (percentage points)';
  const signed=n=>Math.abs(n)<.005?'0.00':(n>0?'+':'')+n.toFixed(2);
  const fmt=n=>n.toFixed(2)+'%';
  const available=cells.some(r=>r.status==='available');
  if(!available)return '<h3>Compare the three calendars</h3><p class="notice">Complete historical periods are unavailable for this matrix.</p>';
  const first=cells.find(r=>r.status==='available');
  const cell=r=>r?.status==='available'
    ? `<td class="cycle-matrix-cell ${differenceBand(r.difference)}"><strong>${signed(r.difference)} pp</strong><small>n=${r.marked}</small><span class="cycle-matrix-detail">Marked ${fmt(r.mean)} · all ${fmt(r.baseline)} · ${r.windows} windows</span></td>`
    : '<td class="cycle-matrix-cell unavailable">Unavailable</td>';
  const rows=Object.entries(calendars).map(([kind,c])=>`<tr><th scope="row">${esc(c.name)}</th>${horizons.map(h=>cell(cells.find(r=>r.kind===kind&&r.horizon===h))).join('')}</tr>`).join('');
  return `<h3>Compare the three calendars</h3>
    <p class="caption">${esc(assets[asset])} · ${first.first}–${first.last} · ${label}. Each cell uses the same calculation as the selected calendar above. Blue indicates a higher average, rose a lower average; the number and n (marked periods) are the evidence.</p>
    <div class="table-wrap"><table class="cycle-heatmap" aria-label="${label}"><thead><tr><th scope="col">Calendar</th>${horizons.map(h=>`<th scope="col">${h}-year</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="caption">Periods may overlap and marked samples are small. These are revised historical comparisons, not out-of-sample probability estimates, statistical significance or trading signals. All-period baselines include marked dates.</p>
    <div class="download-row">${download('Download calendar comparison',matrixRows(cells),'benner-calendar-comparison.csv')}</div>`;
}

const labels={crisisJST:'Banking crisis indicator',tloans:'Private sector loans',thh:'Household loans',tbus:'Business loans',tmort:'Mortgage loans',
  hpnom:'House prices',eq_tr:'Equity total returns',housing_tr:'Housing total returns',bond_tr:'Government bond returns',cpi:'Consumer prices'};
const groups={credit:['crisisJST','tloans','tmort','thh','tbus'],returns:['hpnom','eq_tr','housing_tr','bond_tr','cpi']};
export function coveragePanel(audit){
  if(!audit)return '';
  const entries={};
  for(const [key,title] of [['credit','Credit and crises'],['returns','Prices and returns']]){
    if(audit.coverage_by_variable.some(v=>groups[key].includes(v.variable)))entries[key]=title;
  }
  entries.all='All fields by coverage';
  return `<details class="panel cycle-coverage"><summary>Explore coverage across 48 measures</summary>
    <p>Each percentage counts recorded values out of ${audit.row_count.toLocaleString('en-US')} country-years. The crisis indicator includes years without a crisis. Combining measures and allowing for lags can reduce the usable sample.</p>
    ${select('cycle-topic','Show measures',entries)}<div id="cycle-coverage"></div></details>`;
}

// Update only the related output, preserving keyboard focus and open disclosures.
export function bindCycles(root,audit,data,{esc,pct,download}){
  const el=id=>root.querySelector('#'+id);
  const bind=(ids,render)=>{
    const update=()=>render(...ids.map(id=>el(id).value));
    for(const id of ids)el(id).addEventListener('change',update);
    update();
  };
  bind(['panic-window','panic-scope'],(w,s)=>{el('panic-result').innerHTML=panicResult(Number(w),s==='all');});
  bind(['cycle-calendar','cycle-asset','cycle-years'],(c,a,y)=>{
    el('cycle-performance').innerHTML=performance(data,c,a,Number(y),pct);
    el('cycle-matrix').innerHTML=matrixPanel(data,a,{esc,download});
  });
  if(audit)bind(['cycle-topic'],topic=>{
    const rows=audit.coverage_by_variable.filter(v=>topic==='all'||groups[topic].includes(v.variable))
      .sort((a,b)=>b.observations-a.observations);
    el('cycle-coverage').innerHTML=rows.map(v=>{
      const name=esc(Object.hasOwn(labels,v.variable)?labels[v.variable]:v.variable);
      return `<div><span>${name}</span><b>${pct(v.observations/audit.row_count)}</b>
        <progress aria-label="${name}" value="${v.observations}" max="${audit.row_count}"></progress>
        <small>${v.observations.toLocaleString('en-US')} country-years · ${esc(v.variable)}</small></div>`;
    }).join('');
  });
}
