// Deterministic test statements, never read by the exporter or deployed app.
export function syntheticBudget(generated){
  const d=new Date(generated),end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),0));
  const receipts=['1.1','1.2','1.3.1','1.3.2','1.3.3','1.4','1.5','1.6','1.7'];
  const outlays=Array.from({length:19},(_,i)=>'2.'+(i+1));
  function period(extra){
    const side=(ids,add)=>ids.map((id,i)=>({id,label:'Test '+id,cents:(i===1?-1:i===0?1+add:1)*1e11}));
    return {receipts:side(receipts,extra),outlays:side(outlays,0),totals:{
      receipts:(7+extra)*1e11,outlays:17e11,balance:(extra-10)*1e11}};
  }
  return {schema:1,status:'available',source:'https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/',
    generated,period_end:end.toISOString().slice(0,10),fiscal_year:end.getUTCFullYear()+(end.getUTCMonth()>=9?1:0),
    unit:'USD cents',periods:{month:period(0),fytd:period(20)},
    sha256:{latest:'a'.repeat(64),mts_table_9:'b'.repeat(64),mts_table_3:'c'.repeat(64)}};
}
