import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendars,markers,panicStudy,returnStudy,assets} from '../web/js/benner.js';
import {simulate} from '../web/js/model.js';
import portfolio from '../web/data/portfolio.json' with {type:'json'};

test('both source diagrams and shifted boundary years follow the documented intervals',()=>{
  for(const [kind,c] of Object.entries(calendars)){
    assert.deepEqual(markers(kind,c.history[0],c.printed.at(-1)),[...c.history,...c.printed]);
    assert.deepEqual(markers(kind,1877,2025),markers(kind,1877,2025,c.next.reduce((s,x)=>s+x)));
  }
  assert.deepEqual(markers('panic',1877,1913),[1891,1911]);
  assert.deepEqual(markers('panic',1877,1913,4),[1877,1895]);
  assert.deepEqual(markers('high',1900,1927),[1908,1918,1926]);
  assert.deepEqual(markers('low',1900,1927),[1904,1915,1924]);
});

test('score published and extended calls separately, with single use of events',()=>{
  const exact=panicStudy(0,false);
  assert.deepEqual(exact.missed,[1893,1907]);
  assert.deepEqual([exact.hits,exact.falseAlarms,exact.flagged,exact.atLeast,exact.others],[0,2,2,48,48]);
  assert.equal(panicStudy(1,false).hits,0);
  assert.equal(panicStudy(1,true).pairs[0].event,1890);
  assert.equal(panicStudy(2,false).pairs[0].event,1893);
  const broad=panicStudy(2,true);
  assert.equal(broad.pairs[0].event,1890);
  assert.ok(broad.missed.includes(1893));
  assert.equal(broad.flagged,10);
  assert.equal(broad.hits+broad.missed.length,10);
  assert.throws(()=>panicStudy(3,true));
});

test('return windows start next January and match Portfolio Stress Lab for every option',()=>{
  for(const kind of Object.keys(calendars))for(const asset of Object.keys(assets))for(const n of [1,5,10]){
    const r=returnStudy(portfolio,kind,asset,n);
    assert.equal(r.windows,portfolio.returns.length-n+1);
    assert.ok(r.selected.length>0&&r.atLeast<=r.others);
    const weights={stocks:0,treasuries:0,cash:0,[asset]:100};
    for(const {year,rate} of r.selected){
      const ref=simulate(portfolio.returns,weights,year+1,year+n,100,true);
      assert.ok(Math.abs(rate-ref.annualized)<1e-12);
    }
  }
});

test('incomplete windows, gaps and invalid data never become partial or zero returns',()=>{
  const data={manifest:{first_year:1928,last_year:1932},returns:portfolio.returns.slice(0,5)};
  assert.equal(returnStudy(data,'panic','cash',5).selected[0].year,1927);
  assert.equal(returnStudy(data,'panic','cash',10),null);
  for(const invalid of [{year:1931},{cash:-1},{inflation:null},{cash:NaN}]){
    const bad=structuredClone(data);
    Object.assign(bad.returns[2],invalid);
    assert.equal(returnStudy(bad,'panic','cash',5),null);
  }
  assert.equal(returnStudy(null,'panic','stocks',5),null);
});

test('constant real returns tie every comparable calendar, including the all-period baseline',()=>{
  const returns=Array.from({length:98},(_,i)=>({year:1928+i,stocks:0.08,inflation:0.08}));
  const data={returns,manifest:{first_year:1928,last_year:2025}};
  for(const kind of Object.keys(calendars)){
    const r=returnStudy(data,kind,'stocks',5);
    assert.equal(r.windows,94);
    assert.equal(r.baseline,0);
    assert.equal(r.rate,0);
    assert.equal(r.atLeast,r.others);
    assert.ok(r.others>0);
  }
});

test('shifts rotate the full periodic pattern before clipping the event window',()=>{
  const study=panicStudy(2,false);
  const calls=[1891,1911,1927];
  let comparable=0,matched=0;
  for(let offset=1;offset<54;offset++){
    const shifted=calls.map(y=>1877+(y-1877+offset)%54).filter(y=>y<=1913);
    if(shifted.length!==2||shifted.some(y=>y<1879||y>1911))continue;
    comparable++;
    if(shifted.some(y=>Math.abs(y-1893)<=2||Math.abs(y-1907)<=2))matched++;
  }
  assert.deepEqual([study.others,study.atLeast],[comparable,matched]);
});
