// Diagram inputs come from the same calculations as the tables and downloads.
export function riskReturn(results,highlight){
  if(!results.length||results.some(({result:r})=>!Number.isFinite(r.volatility)||
    r.volatility<0||!Number.isFinite(r.annualized)))return null;
  const groups=new Map();
  for(const {label,result} of results){
    const x=result.volatility*100,y=result.annualized*100,key=x+','+y;
    if(!groups.has(key))groups.set(key,{x,y,labels:[]});
    groups.get(key).labels.push(label);
  }
  const points=[...groups.values()],chosen=points.find(p=>p.labels.includes(highlight));
  if(!chosen)return null;
  const trace=(rows,focus)=>({
    type:'scatter',mode:'markers',name:focus?'Highlighted':'Other mixes',
    x:rows.map(p=>p.x),y:rows.map(p=>p.y),text:rows.map(p=>p.labels.join(' · ')),
    marker:{size:focus?15:10,color:focus?'#a84325':'#315e8e',symbol:focus?'diamond':'circle',
      line:{width:1.5,color:'#fff'}},
    hovertemplate:'<b>%{text}</b><br>Annual volatility %{x:.2f}%<br>Annualized return %{y:.2f}%<extra></extra>'
  });
  return [trace(points.filter(p=>p!==chosen),false),trace([chosen],true)];
}

export function errorRows(predictions){
  if(!predictions.length||predictions.some((p,i)=>!Number.isInteger(p.year)||
    !Number.isInteger(p.trainEnd)||p.trainEnd>=p.year||(i>0&&p.year!==predictions[i-1].year+1)||
    ![p.model,p.baseline,p.actual].every(Number.isFinite)))return [];
  return predictions.map(p=>({
    Year:p.year,'Trained through':String(p.trainEnd),
    'Model error (pp)':100*Math.abs(p.model-p.actual),
    'Mean error (pp)':100*Math.abs(p.baseline-p.actual)
  }));
}
