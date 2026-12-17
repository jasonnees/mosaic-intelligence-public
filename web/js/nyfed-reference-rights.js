// Fixed, reviewed source terms apply even to an older cached catalog/payload.
const TERMS='https://www.newyorkfed.org/privacy/termsofuse';
const notice=name=>`The ${name} is subject to the Terms of Use posted at newyorkfed.org. The New York Fed is not responsible for publication of the ${name} by Mosaic Income, does not endorse any particular republication, and has no liability for your use.`;
const RIGHTS=Object.freeze({
  SOFR:Object.freeze({notice:notice('Secured Overnight Financing Rate (SOFR)'),terms_url:TERMS,source_lineage:'Federal Reserve Bank of New York, via FRED (SOFR).',publisher_url:'https://www.newyorkfed.org/markets/reference-rates/sofr'}),
  DFF:Object.freeze({notice:notice('Effective Federal Funds Rate (EFFR)'),terms_url:TERMS,source_lineage:'Federal Reserve Board H.15 via FRED (DFF), Daily, 7-Day; the New York Fed publishes EFFR for the prior business day. From March 1, 2016, H.15 uses the FR 2420 volume-weighted median methodology; earlier DFF observations use the volume-weighted mean of brokered trades.',publisher_url:'https://www.newyorkfed.org/markets/reference-rates/effr'})
});
export const referenceRateRights=id=>Object.hasOwn(RIGHTS,id)?RIGHTS[id]:null;
export const referenceRateIds=Object.freeze(Object.keys(RIGHTS));
export function referenceRateRows(rows,seriesId=null){
  return rows.map(row=>{
    const rights=referenceRateRights(seriesId??row.Series??row.series_id);
    if(!rights)return row;
    return {...row,'Publisher notice':rights.notice,'Publisher terms':rights.terms_url,'Source lineage':rights.source_lineage,'Publisher source':rights.publisher_url};
  });
}
// Raw JSON/evidence exports retain these fields. In the rendered table the
// full notice is presented adjacent to the table instead of a wide text cell.
export function referenceRateTableRows(rows){
  return rows.map(({'Publisher notice':_notice,'Publisher terms':_terms,'Source lineage':_lineage,'Publisher source':_source,...row})=>row);
}
