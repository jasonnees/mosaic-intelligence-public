// A descriptive matrix of the exact existing Benner calendar experiments.
// No new series, forecasts, probabilities, or re-tuning of the calendar.
import {assets,calendars,returnStudy} from './benner.js';
export const horizons=[1,5,10];
export const source='https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html';
export function cycleMatrix(data,asset){
  if(!Object.hasOwn(assets,asset))return [];
  return Object.entries(calendars).flatMap(([kind,calendar])=>horizons.map(horizon=>{
    const r=returnStudy(data,kind,asset,horizon);
    const base={kind,calendar:calendar.name,asset:assets[asset],horizon};
    if(!r)return {...base,status:'unavailable'};
    return {...base,status:'available',first:r.first,last:r.last,marked:r.selected.length,windows:r.windows,
      mean:r.rate*100,baseline:r.baseline*100,difference:(r.rate-r.baseline)*100,comparators:r.others,atLeast:r.atLeast};
  }));
}
// Fixed display bands communicate direction and magnitude, not statistical significance.
export function differenceBand(pp){
  if(!Number.isFinite(pp))return 'unavailable';
  return pp<=-3?'lower-strong':pp<-0.005?'lower':pp>=3?'higher-strong':pp>0.005?'higher':'neutral';
}
export function matrixRows(cells){
  return cells.map(r=>({Calendar:r.calendar,Asset:r.asset,'Years after date':r.horizon,Status:r.status,
    'First data year':r.first??null,'Last data year':r.last??null,'Marked periods':r.marked??null,
    'All complete periods':r.windows??null,'Marked average annualized real return (%)':r.mean??null,
    'All-period average annualized real return (%)':r.baseline??null,'Difference (pp)':r.difference??null,
    'Comparable shifted calendars':r.comparators??null,'Shifted calendars with equal or higher average':r.atLeast??null,
    Source:source}));
}
