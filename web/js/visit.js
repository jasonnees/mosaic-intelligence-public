// One baseline per page load, even when switching tabs or history ranges.
export function visitHistory(){
  const key='mosaic.overview.v1';
  let prior,latest;
  return {
    read(current){
      if(prior===undefined){
        try{prior=JSON.parse(localStorage.getItem(key))??null;}
        catch{prior=null;}
      }
      latest=current;
      return prior;
    },
    commit(){
      if(!latest||!latest.rows.length)return;
      try{
        const existing=JSON.parse(localStorage.getItem(key));
        if(Date.parse(existing?.generated)>Date.parse(latest.generated))return;
      }catch{/* A malformed baseline can be replaced. */}
      try{localStorage.setItem(key,JSON.stringify(latest));}catch{/* Private browsing */}
    }
  };
}

export function changesSince(prior,current,pinned=new Set()){
  if(!Array.isArray(prior?.rows)||!Number.isFinite(Date.parse(prior.visited))||
     !Number.isFinite(Date.parse(prior.generated))||Date.parse(prior.generated)>Date.parse(current.generated)||
     Date.parse(prior.visited)>Date.parse(current.visited))return null;
  const old=new Map(prior.rows.filter(r=>r&&typeof r.id==='string'&&Number.isFinite(r.value)&&
    Number.isFinite(Date.parse(r.date))).map(r=>[r.id,r]));
  if(!old.size)return null;
  return current.rows.flatMap(row=>{
    const prev=old.get(row.id);
    if(!prev||row.unit!==prev.unit||row.transform!==prev.transform||row.date<prev.date)return [];
    const next=row.date>prev.date;
    if(!next&&row.value===prev.value)return [];
    const turn=next&&Number.isFinite(prev.direction)&&prev.direction*row.direction<0;
    const type=!next?'Revised':turn?'Direction reversed':'New observation';
    return [{...row,type,then:prev.value,previousDate:prev.date,priority:2*Number(pinned.has(row.id))+Number(turn)}];
  }).sort((a,b)=>b.priority-a.priority||b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}

export function historicalPosition(rows,id,day,value){
  const before=rows.filter(r=>r.date?.slice(0,10)<day&&Number.isFinite(r[id]));
  if(before.length<12||!Number.isFinite(value))return null;
  const below=before.filter(r=>r[id]<value).length;
  const above=before.filter(r=>r[id]>value).length;
  const n=before.length;
  return {n,below,above,extreme:Math.max(below,above)>=.9*n};
}
