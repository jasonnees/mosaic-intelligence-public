import {createHash} from 'node:crypto';
import {TWSE_METADATA,TWSE_LISTINGS} from '../../web/js/twse-valuation.js';

// Entirely synthetic, used only to verify the view contract.
export function twseScatterFixture(now=new Date('2026-12-31T07:00:00Z')){
  const generated=new Date(+now-60000).toISOString(),retrieved=new Date(+now-50000).toISOString();
  const session=new Date(+now-86400000);
  while([0,6].includes(session.getUTCDay()))session.setUTCDate(session.getUTCDate()-1);
  const quarter=offset=>{
    const d=new Date(Date.UTC(session.getUTCFullYear(),Math.floor(session.getUTCMonth()/3)*3-offset*3,0));
    return d.getUTCFullYear()+'Q'+(Math.floor(d.getUTCMonth()/3)+1);
  };
  const latest=quarter(0),prior=quarter(1),trading=session.toISOString().slice(0,10);
  const catalog={mode:'scheduled',generated,expires:new Date(+now+3600000).toISOString(),
    twse_valuation_schema:1,release_id:createHash('sha256').update(generated).digest('hex')};
  const data={schema:1,generated,...TWSE_METADATA,trading_date:trading,source_row_count:3,
    source_sha256:'a'.repeat(64),retrieved,error:null,
    listings:TWSE_LISTINGS.map((r,i)=>({...r,listed:true,close_twd:[200,20,30][i],
      pe:[10,24,36][i],pb:[2,8,6][i],yield_pct:1,dividend_year:session.getUTCFullYear()-1,
      report_quarter:i===2?prior:latest}))};
  return {now,catalog,data,latest,prior,trading};
}
