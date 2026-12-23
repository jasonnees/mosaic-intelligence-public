import {simulate,PRESETS} from './model.js';
import {aging,correlation,dimensions,fiscalStudy,forward,nearest,quarters,regimes} from './studies.js';
import {countries,retrieved} from './research-sample.js';

const bank='<a href="https://data.worldbank.org/indicator/SP.POP.65UP.TO.ZS">Population 65+</a> and <a href="https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG">real GDP growth</a> from World Bank, World Development Indicators, including UN population estimates and national accounts. Adapted by Mosaic Income under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.';
const returns='<a href="https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html">Aswath Damodaran, NYU Stern</a> · U.S. large-cap total return, modeled 10-year Treasury return, bill rate proxy and December CPI inflation.';
const tools={lookalikes:'Lookalikes',regimes:'Regimes',fiscal:'Debt & diversification'};
const portfolioLink='<a href="?view=portfolio">Test your portfolio</a>';
const assets={stocks:'Stocks',treasuries:'Treasuries',cash:'Bills'};
const periods=[1,3,5,10];
const groups={silent:'Silent and earlier',boomer:'Baby Boomers',genx:'Gen X',millennial:'Millennials'};
export function research({state,intro,answerPanel,notice,table,keysHtml,plot,line,esc,fmt,pct,palette,load,rethrowViewError}){
  const settings={anchor:'latest',extended:false,omit:'',asset:'stocks',cut:2,span:10};
  function field(id,title,choices){
    return `<label class="field">${title}<select data-study="${id}">${Object.entries(choices).map(([value,label])=>
      `<option value="${esc(value)}" ${String(settings[id])===value?'selected':''}>${esc(label)}</option>`).join('')}</select></label>`;
  }
  function change(t){
    const id=t.dataset.study;
    if(id==='extended'){settings.anchor='latest';settings.omit='';}
    settings[id]=t.type==='checkbox'?t.checked:['span','cut'].includes(id)?Number(t.value):t.value;
  }
  const nav=()=>'<div class="pill-nav">'+Object.entries(tools).map(([key,name])=>`<a class="${key===state.view?'active':''}" href="?view=${key}">${name}</a>`).join('')+'</div>';
  const chart=(series,y,title,extra={})=>plot(series,{yaxis:{title:{text:y}},...extra},false,false,title);
  const panel=(title,content)=>'<section class="panel"><h2>'+esc(title)+'</h2>'+content+'</section>';
  const foot=text=>'<p class="caption">'+text+'</p>';
  async function lookalikes(catalog,returnsData){
    let html=intro('HISTORICAL LOOKALIKES','When did conditions look similar?',
      'Compare a completed quarter with earlier years. Change one assumption to see how easily the closest match moves.')+nav();
    const dataset={};
    const keys=Object.keys(dimensions).slice(0,settings.extended?8:6);
    const unavailable=[];
    await Promise.all(keys.filter(k=>k!=='stocks').map(async key=>{
      try{
        if(key==='NCBCEPNW'){
          if(catalog.corporate_valuation_schema===1)
            dataset[key]=(await load('corporate-valuation')).metrics.find(m=>m.id===key)?.points;
        }else{
          const item=catalog.indicators.find(i=>i.series_id===key);
          if(item){
            const payload=await load('series/'+key);
            if(payload.series_id===key)dataset[key]=payload.points;
            if(!item.live_ok)unavailable.push(key);
          }
        }
      }catch(e){rethrowViewError(e);}
      if(!dataset[key]?.length)unavailable.push(key);
    }));
    if(unavailable.length||Date.now()>Date.parse(catalog.expires))
      html+=notice('Current conditions cannot be verified. Only dated historical comparisons are eligible.'+
        (unavailable.length?' Check coverage for '+[...new Set(unavailable)].join(', ')+'.':''));
    const grid=quarters(dataset,returnsData,keys,catalog.generated.slice(0,10));
    const eligible=grid.filter((r,i)=>grid.slice(0,i).filter(p=>p.quarter===r.quarter).length>=5);
    const anchor=settings.anchor==='latest'?eligible.at(-1):eligible.find(r=>r.stamp===settings.anchor);
    const controls=`<section class="panel lab-controls"><div class="form-grid">
      ${field('anchor','Reference quarter',{latest:'Latest common quarter',...Object.fromEntries(eligible.slice().reverse().map(r=>[r.stamp,r.stamp]))})}
      ${field('omit','Leave out one factor',{'':'Use all factors',...Object.fromEntries(keys.map(k=>[k,dimensions[k][0]]))})}
      ${field('asset','Subsequent return',assets)}
      <label class="check"><input data-study="extended" type="checkbox" ${settings.extended?'checked':''}>Include valuation and household debt service</label></div></section>`;
    if(!anchor)return html+controls+notice('No common quarter with five prior comparisons. Try the core factors or another reference quarter.');
    const active=keys.filter(k=>settings.omit!==k);
    const baseline=nearest(grid,anchor,keys),rank=nearest(grid,anchor,active),best=rank[0];
    const differences=active.map(k=>({k,gap:Math.abs(anchor[k]-best[k])/dimensions[k][1]})).sort((a,b)=>a.gap-b.gap);
    const year=anchor.year-(anchor.quarter===4?0:1);
    html+=answerPanel('The closest of '+rank.length+' earlier periods to '+anchor.stamp+' was '+best.stamp+
      '. The closest measure was '+dimensions[differences[0].k][0]+'. The largest gap was in '+dimensions[differences.at(-1).k][0].replace(' (%)','')+'.'+
      (settings.omit?' With every factor included, the closest was '+baseline[0].stamp+'.':''))+controls;
    html+=panel('Where the comparison fits and breaks',table(keys.map(k=>({Measure:dimensions[k][0],
      [anchor.stamp]:anchor[k],[best.stamp]:best[k],'Gap (reference − match)':anchor[k]-best[k],
      Scale:settings.omit===k?'Excluded':dimensions[k][1]})))+
      foot('Latest complete common reading in this snapshot is '+eligible.at(-1).stamp+'. A close match is relative to this sample. Large gaps can remain.'));
    const outcomes=rank.slice(0,5).map(r=>({Period:r.stamp,Distance:r.distance,
      ...Object.fromEntries(periods.map(n=>[n+'y',pct(forward(returnsData,r.year,n,settings.asset,year))]))}));
    html+=panel('What followed for '+assets[settings.asset].toLowerCase()+'?',table(outcomes)+
      foot('Nominal annualized returns from the next January. A dash means a full window was unavailable by the reference quarter. Closely spaced matches can share return years. No outcome enters the ranking.')+
      '<div class="segmented">'+rank.slice(0,5).map(r=>`<button data-replay="${r.year}">Replay ${r.year}</button>`).join('')+'</div>'+foot('Replay opens the full calendar year containing the match in Portfolio Stress Lab.'));
    const mix=PRESETS.find(m=>m.label===state.highlight)?.weights??state.weights;
    const headings=periods.map(n=>'<th scope="col">'+n+' yr</th>').join('');
    let matched;
    try{matched=rank.slice(0,5).map(r=>{
      const cells=periods.map(n=>{
        if(forward(returnsData,r.year,n,settings.asset,year)===null)return '<td>—</td>';
        const start=r.year+1,end=r.year+n;
        const change=simulate(returnsData,mix,start,end,state.balance,state.real).annualized;
        return `<td><button data-window-start="${start}" data-window-end="${end}" aria-label="Compare my mix from ${start} through ${end}">${pct(change)}</button></td>`;
      });
      return '<tr><th scope="row">'+esc(r.stamp)+'</th>'+cells.join('')+'</tr>';
    });}catch{
      matched=['<tr><td colspan="5">Check your balance and allocation in Compare before replaying a period.</td></tr>'];
    }
    html+=panel('Replay your allocation after each match',
      foot(esc(state.highlight)+' · '+mix.stocks+'% stocks, '+mix.treasuries+'% Treasuries, '+mix.cash+'% bills · $'+fmt(state.balance,0)+
        ' starting balance. Select a '+(state.real?'real':'nominal')+' annualized return to compare allocations over those exact years. No withdrawals.')+
      '<div class="table-wrap replay-windows"><table><thead><tr><th>Match</th>'+headings+'</tr></thead><tbody>'+matched.join('')+'</tbody></table></div>'+
      '<a href="?view=compare">Edit allocation or inflation basis</a>');
    return html+panel('How sensitive is the ranking?',table(keys.map(k=>{
      const top=nearest(grid,anchor,keys.filter(v=>v!==k))[0];
      return {'Excluded factor':dimensions[k][0],Closest:top.stamp,'Distance without factor':top.distance};
    }))+foot('Each comparison uses the same complete cases and quarter of the year. Distance is the root mean square of gaps divided by the fixed scales above. The scales are illustrative. Revised history and publication lags prevent a real-time backtest. These matches cannot predict market returns.')+
    foot('Last month of each quarter for CPI and industrial production growth over 12 months and unemployment. Last available yield and financial conditions reading that month. Stocks use the prior calendar year. The optional shorter sample adds quarterly nonfinancial corporate equity relative to net worth and household debt service. '+
      keys.filter(k=>k!=='stocks').map(k=>'<a href="https://fred.stlouisfed.org/series/'+k+'">'+k+'</a>').join(' · ')+'. '+returns));
  }
  function regimeView(data){
    const list=regimes(data,settings.cut);
    const last=list.find(g=>g.rows.at(-1).year===2025);
    const names=Object.values(assets);
    return intro('ECONOMIC REGIME EXPLORER','How did assets perform across economic conditions?',
      'Group U.S. calendar years by real economic growth and inflation. Compare the purchasing power of three assets.')+nav()+
      answerPanel('2025 fell in the '+last.label.toLowerCase()+' group. It includes '+last.rows.length+' years. Stocks averaged '+fmt(last.stocks,1)+'% real returns and Treasuries averaged '+fmt(last.treasuries,1)+'%.',2025)+
      panel('Average annual real returns',field('cut','Real GDP growth cutoff',{0:'0% · expansion vs contraction',2:'2% · moderate growth',3:'3% · strong growth'})+
        foot('Faster growth includes the cutoff. High inflation starts at 3%. Averages give each year equal weight.')+
        keysHtml(names)+chart(Object.keys(assets).map((k,i)=>({type:'bar',x:list.map((_,i)=>'Group '+(i+1)),
          y:list.map(g=>g[k]),name:names[i],marker:{color:palette[i]}})),'Real return (%)','Mean annual real returns in each economic regime',{barmode:'group'})+
        table(list.map((g,i)=>({Group:String(i+1),Conditions:g.label,Years:String(g.rows.length),'Stocks (%)':g.stocks,
          'Treasuries (%)':g.treasuries,'Bills (%)':g.cash})),{heat:true}))+
      panel('Test an individual year',list.map(g=>`<details><summary>${g.label} · ${g.rows.length} years</summary><div class="segmented">${g.rows.map(r=>`<button data-replay="${r.year}">${r.year}</button>`).join('')}</div></details>`).join('')+
        foot('Select a year to use your own allocation. Revised annual GDP and December inflation are only known afterward. These historical groups cannot signal when to trade.')+
        foot('1970–2025 · retrieved '+retrieved+'. '+bank+' '+returns));
  }
  function fiscalView(data){
    const {observations:rows,rolling}=fiscalStudy(data,settings.span);
    const last=rolling.at(-1),latest=rows.at(-1);
    const stats=['debt','interest'].map(k=>{
      const lagged=rows.filter(r=>Number.isFinite(r.next));
      return {Measure:k==='debt'?'Debt / GDP':'Interest / GDP','Same year':correlation(rows,r=>r[k],r=>r.inflation),
        'Following year':correlation(lagged,r=>r[k],r=>r.next),'Paired years':rows.length+' / '+lagged.length};
    });
    return intro('DEBT & DIVERSIFICATION','When did stocks and bonds fall together?',
      'Explore two separate questions. Did Treasuries cushion stock losses, and did heavier federal interest costs coincide with higher inflation?')+nav()+
      answerPanel('Over the '+settings.span+' years ending in '+last.year+', stocks and Treasuries both lost money in '+last.joint+
        ' years. Their annual return correlation was '+fmt(last.rho)+'.',last.year)+
      panel('Did diversification weaken?',field('span','Rolling window',{5:'5 years',10:'10 years',20:'20 years',30:'30 years'})+
        chart([line(rolling,'rho','Stock–Treasury correlation')],'Correlation','Rolling correlation of annual stock and Treasury returns',{yaxis:{range:[-1,1]}})+
        foot('Positive correlation means returns tended to move together. Short windows can swing with a single observation. Select a joint loss year to see the effect on your mix.')+
        '<div class="segmented">'+data.filter(r=>r.stocks<0&&r.treasuries<0).map(r=>`<button data-replay="${r.year}">${r.year}</button>`).join('')+'</div>'+foot(returns))+
      panel('Does debt pressure explain inflation?',`<p>In ${latest.year}, total federal debt reached ${fmt(latest.debt,1)}% of GDP in the fourth quarter. Federal interest outlays were ${fmt(latest.interest,1)}% of GDP for the fiscal year. The same-year correlation between interest cost and inflation was ${fmt(stats[1]['Same year'])} across the sample.</p>`+
        keysHtml(['Interest / GDP','CPI inflation'])+chart([line(rows,'interest','Interest / GDP'),line(rows,'inflation','CPI inflation',palette[1])],'%','Interest burden and annual inflation')+
        table(stats)+foot('Pearson correlations with December CPI inflation, using fiscal years by ending year and Q4 debt. The following-year column pairs each fiscal reading with next year’s inflation. Trends, recessions and rate changes can affect both sides. Fiscal dominance would require evidence that debt financing constrained monetary policy. These correlations cannot establish that mechanism.')+
        '<details><summary>Annual fiscal observations</summary>'+table(rows.slice().reverse().map(r=>({Year:r.year,'Debt / GDP (%)':r.debt,'Interest / GDP (%)':r.interest,'CPI (%)':r.inflation})))+'</details>'+
        foot('1966–2025 · retrieved '+retrieved+' via FRED. U.S. OMB and Federal Reserve Bank of St. Louis, <a href="https://fred.stlouisfed.org/series/GFDEGDQ188S">total public debt</a> and <a href="https://fred.stlouisfed.org/series/FYOIGDA188S">interest outlays</a>. ' +portfolioLink));
  }
  function boomer(dfa,cohort){
    const grid=dfa?.generations;
    const valid=cohort&&grid?.length===cohort.points.length&&grid.every((r,i)=>{
      const p=cohort.points[i];
      return r.year===p.year&&r.quarter===p.quarter&&['netWorth','equities','realEstate'].every(k=>
        r.boomer?.[k]===p[k]&&Object.keys(groups).every(g=>Number.isFinite(r[g]?.[k]))&&
        Math.abs(Object.keys(groups).reduce((s,g)=>s+r[g][k],0)-100)<=.5);
    });
    const a=aging();
    return panel('Which generations gained share?',valid?
      table(Object.entries(groups).map(([g,name])=>({Generation:name,'Net worth (%)':grid.at(-1)[g].netWorth,
        'Annual change (pp)':grid.at(-1)[g].netWorth-grid.at(-5)[g].netWorth,
        'Equities (%)':grid.at(-1)[g].equities,'Real estate (%)':grid.at(-1)[g].realEstate})))+
      foot('Federal Reserve DFA through '+grid.at(-1).year+' Q'+grid.at(-1).quarter+'. A rising share can reflect saving or price appreciation. Identifying transfers would require direct evidence of gifts and inheritances.'):
      notice('The four-generation breakdown is unavailable in this snapshot.'))+
      panel('Did economies grow more slowly as populations aged?',
        '<p>Across '+a.panel.length+' five-year comparisons, the correlation between the rise in the share aged 65+ and subsequent real GDP growth was '+fmt(a.raw)+'. After accounting for persistent country differences and common period effects, it was '+fmt(a.within)+'.</p>'+
        table(Object.entries(countries).map(([name,rows])=>({Country:name,'1970 (%)':rows[0][1],'2000 (%)':rows[30][1],
          '2025 (%)':rows.at(-1)[1],'Change since 2000 (pp)':rows.at(-1)[1]-rows[30][1]})))+
        foot('G7 and South Korea · five-year changes in population share paired with average annual real GDP growth in the next five years. As a timing check, future aging correlated '+fmt(a.placebo)+' with past growth after the same adjustments. Migration, productivity and labor supply can influence both measures. This comparison cannot isolate the effect of retirement on returns.')+
        foot('1970–2025 · retrieved '+retrieved+'. '+bank));
  }
  async function view(catalog){
    const {returns:data}=await load('portfolio');
    if(state.view==='lookalikes')return lookalikes(catalog,data);
    return state.view==='regimes'?regimeView(data):fiscalView(data);
  }
  return {view,change,boomer};
}
