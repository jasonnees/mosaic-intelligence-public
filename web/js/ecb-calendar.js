// ECB reference-rate publication calendar. The two-hour grace is Mosaic policy.
export const PUBLICATION_TIMEZONE = 'Europe/Berlin';
export const PUBLICATION_GRACE_HOURS = 2;
const DAY = 86400000;
const isoDay = date => date.toISOString().slice(0, 10);
const formatter = new Intl.DateTimeFormat('en-CA', {timeZone: PUBLICATION_TIMEZONE,
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const parts = date => Object.fromEntries(formatter.formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
function easter(year) {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;
  return new Date(Date.UTC(year,month-1,day));
}
export function isEcbBusinessDay(day) {
  if (!(day instanceof Date) || !Number.isFinite(day.getTime())) return false;
  const weekday=day.getUTCDay(), suffix=isoDay(day).slice(5), sunday=easter(day.getUTCFullYear());
  return weekday!==0&&weekday!==6&&!['01-01','05-01','12-25','12-26'].includes(suffix)
    &&isoDay(day)!==isoDay(new Date(+sunday-2*DAY))&&isoDay(day)!==isoDay(new Date(+sunday+DAY));
}
function deadline(day) {
  // Offset at18:00 avoids ambiguous/nonexistent DST transition hours.
  let stamp=new Date(+day+18*3600000);
  const p=parts(stamp), local=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);
  return new Date(+stamp-(local-+stamp));
}
function expected(now) {
  const p=parts(now);
  let day=new Date(Date.UTC(+p.year,+p.month-1,+p.day));
  while (!isEcbBusinessDay(day)||deadline(day)>now) day=new Date(+day-DAY);
  return {day:isoDay(day), deadline:deadline(day).toISOString()};
}
function parseDay(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const stamp=new Date(value+'T00:00:00Z');
  return Number.isFinite(+stamp)&&isoDay(stamp)===value?stamp:null;
}
export function assessPublication(source, now=new Date()) {
  now=new Date(now);
  if(!Number.isFinite(+now))throw new RangeError('Invalid assessment time');
  const exp=expected(now), result={publication_status:'invalid',expected_observation_date:exp.day,
    publication_deadline:exp.deadline,missed_observation_date:null,missed_publication_deadline:null,publication_timezone:PUBLICATION_TIMEZONE,publication_grace_hours:PUBLICATION_GRACE_HOURS};
  if(source?.status==='unavailable'||source?.retrieval_status==='unavailable'||source?.error||source?.latest_observation==null){result.publication_status='unavailable';return result;}
  const observed=parseDay(source?.latest_observation), raw=source?.retrieved;
  const retrieved=typeof raw==='string'&&parseDay(raw.slice(0,10))&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(raw)?new Date(raw):null;
  if(source?.status==='invalid'||!observed||!retrieved||!Number.isFinite(+retrieved)||retrieved>new Date(+now+5*60000)
    ||source?.retrieval_status&&source.retrieval_status!=='success'||!isEcbBusinessDay(observed)
    ||source.latest_observation>`${parts(now).year}-${parts(now).month}-${parts(now).day}`
    ||source.latest_observation>`${parts(retrieved).year}-${parts(retrieved).month}-${parts(retrieved).day}`)return result;
  const confirmed=expected(new Date(Math.min(+retrieved,+now)));
  if(source.latest_observation>=exp.day)result.publication_status='current';
  else if(source.latest_observation<confirmed.day){
    result.publication_status='expected_release_missing';
    result.missed_observation_date=confirmed.day;
    result.missed_publication_deadline=confirmed.deadline;
  }else result.publication_status='snapshot_behind';
  return result;
}
