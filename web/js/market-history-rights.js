// The daily academic return history is withheld in all views, including when
// the browser encounters a previously cached catalog or a legacy payload.
export const MARKET_HISTORY_HOLD='market_history_publication_hold';
export const MARKET_HISTORY_SOURCE=Object.freeze({
  name:'Kenneth French Data Library · U.S. broad equity total return',
  url:'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html',
  definition_url:'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_factors.html',
  publication_rights:'withheld',
  reason:'The source prohibits redistribution of data, including in distributed software. No redistribution permission has been verified.'
});
const CASES=new Set(['depression','stagflation','volcker','crash1987','ltcm','dotcom','gfc','euro','tightening2018','pandemic','inflation2022','banks2023']);
const SERIES=new Set(['CPIAUCNS','CPIAUCSL','PCEPI','INDPRO','UNRATE','PERMIT','HOUST','IC4WSA','NFCI','STLFSI4','GS10','TB3MS','DGS10','T10Y2Y','T10Y3M','DFF','BUSLOANS','TEMPHELPS','PAYEMS','DRTSCILM']);
const caseFields=['id','button','title','kind','start','end','view_start','view_end','context','stresses','investigate','blind_spot','indicators','source_title','source_url','archive_peak','variants','archives'];
const sourceFields=['caution','frequency','method','name','raw_sha256','raw_units','reference_rate_rights','request','retrieved_at','seasonal_adjustment','snapshot_end','snapshot_start','source_title','url'];
const rateFields=['Publisher notice','Publisher source','Publisher terms','Source lineage'];
const evidenceFields=['Before reference date','Before reference end','Before stress','Coverage','Indicator','Role','Series','Source','Stress maximum','Stress minimum','Unit',...rateFields];
const archiveFields=['Archive result','Archived value','As of','Indicator','Reference period','Unit','series_id',...rateFields];
const definitionFields=['frequency','name','reference_rate_rights','role','transform','unit'];
const forbidden=new Set(['return_pct','wealth','index_100','drawdown_pct']);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const only=(v,keys)=>object(v)&&Object.keys(v).every(k=>keys.includes(k));
const exact=(v,keys)=>only(v,keys)&&Object.keys(v).length===keys.length;
const sourceMatch=v=>exact(v,Object.keys(MARKET_HISTORY_SOURCE))&&Object.entries(MARKET_HISTORY_SOURCE).every(([k,x])=>v[k]===x);
const empty=v=>Array.isArray(v)&&v.length===0;
const numeric=v=>v===null||typeof v==='number'&&Number.isFinite(v);
const scalar=v=>typeof v==='string'||numeric(v);
export const marketHoldMarked=obj=>object(obj)&&obj[MARKET_HISTORY_HOLD]===1;
export function verifiedTeachingHistory(data){
  try{
    const manifest=data?.manifest, cases=data?.cases;
    if(!marketHoldMarked(data)||!exact(data,[MARKET_HISTORY_HOLD,'manifest','cases'])||!marketHoldMarked(manifest)
      ||!exact(manifest,[MARKET_HISTORY_HOLD,'schema_version','built_at','snapshot_cutoff','classification','sources','files'])
      ||manifest.schema_version!==1||!exact(manifest.files,['macro.csv.gz','vintages.csv.gz'])
      ||!Object.values(manifest.files).every(v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v))
      ||!exact(manifest.sources,[...SERIES,'market','vintages'])||!sourceMatch(manifest.sources.market)
      ||!Object.entries(manifest.sources).every(([k,v])=>k==='market'||only(v,sourceFields))
      ||!Array.isArray(cases)||cases.length!==CASES.size||new Set(cases.map(c=>c.id)).size!==CASES.size
      ||!cases.every(c=>CASES.has(c.id)&&exact(c,caseFields)&&Array.isArray(c.indicators)&&c.indicators.every(x=>SERIES.has(x))
        &&Array.isArray(c.archives)&&c.archives.every(r=>only(r,archiveFields)&&Object.values(r).every(scalar)&&SERIES.has(r.series_id))
        &&exact(c.variants,['full','pre'])&&Object.values(c.variants).every(v=>exact(v,['market','evidence','indicators'])&&empty(v.market)
          &&Array.isArray(v.evidence)&&v.evidence.every(r=>only(r,evidenceFields)&&Object.values(r).every(scalar)&&SERIES.has(r.Series))
          &&exact(v.indicators,c.indicators)&&Object.values(v.indicators).every(item=>exact(item,['definition','points'])
            &&only(item.definition,definitionFields)&&Array.isArray(item.points)&&item.points.every(p=>exact(p,['date','value'])&&typeof p.date==='string'&&numeric(p.value))))))
      return false;
    const noFormerMarketData=(v,path=[])=>{
      if(Array.isArray(v))return v.every((r,i)=>noFormerMarketData(r,[...path,i]));
      if(!object(v))return true;
      return Object.entries(v).every(([k,r])=>!forbidden.has(k)
        &&(k!=='market'||(path.length===2&&path[0]==='manifest'&&path[1]==='sources'&&sourceMatch(r))||
           (path.length===4&&path[0]==='cases'&&path[2]==='variants'&&['pre','full'].includes(path[3])&&empty(r)))
        &&noFormerMarketData(r,[...path,k]));
    };
    return noFormerMarketData(data);
  }catch(e){return false;}
}
