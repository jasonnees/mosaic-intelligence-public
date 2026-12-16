import test from 'node:test';
import assert from 'node:assert/strict';
import {readRoute, routeSearch, isPlainLinkClick} from '../web/js/navigation.js';

const views={overview:'Overview',cpi:'CPI',rates:'Rates',history:'History',portfolio:'Portfolio'};
const aliases={'Interest-rate risk':'rates','CPI & components':'cpi'};
const read=(query,options)=>readRoute(query,views,aliases,options);

test('review links retain the specific indicator and user-selected history window',()=>{
  const route=read('?view=rates&series=DGS10',{inheritedYears:10});
  assert.deepEqual(route,{view:'rates',series:'DGS10',years:10,yearsCustomized:true,regime:'gfc'});
  assert.equal(routeSearch(route),'?view=rates&series=DGS10&years=10');
  assert.deepEqual(read(routeSearch(route)),route);
});

test('direct entry and browser history restore the documented view defaults',()=>{
  for(const [query,view,years] of [
    ['','overview',5],['?view=cpi','cpi',20],['?view=CPI+%26+components','cpi',20],
    ['?view=Interest-rate+risk','rates',5],['?view=missing','overview',5],
    ['?view=constructor','overview',5],['?view=__proto__','overview',5],
    ['?view=cpi&years=','cpi',20],['?view=cpi&years=-1','cpi',20],
    ['?view=rates&years=99','rates',5],['?view=rates&years=NaN','rates',5],
  ]){
    const route=read(query);
    assert.equal(route.view,view,query);
    assert.equal(route.years,years,query);
    assert.equal(route.yearsCustomized,false,query);
  }
  assert.equal(read('?view=cpi&years=0').years,0);
  assert.equal(read('?view=cpi&years=0').yearsCustomized,true);
  assert.equal(read('?view=cpi&years=2',{inheritedYears:10}).years,2);
  assert.equal(read('?view=cpi',{inheritedYears:0}).years,0);
  assert.equal(routeSearch(read('?view=cpi')),'?view=cpi');
});

test('historical case and only intended public navigation state are serialized',()=>{
  const state={...read('?view=history&regime=depression&years=10'),balance:1000000,weights:{stocks:80},reset:{balance:500000},search:'personal note'};
  assert.equal(routeSearch(state),'?view=history&years=10&regime=depression');
  assert.equal(read(routeSearch(state)).regime,'depression');
  assert.equal(routeSearch({...state,view:'portfolio'}),'?view=portfolio&years=10');
  assert.equal(read('?view=history',{inheritedRegime:'gfc'}).regime,'gfc');
});

test('modified, middle-button and already prevented clicks preserve native link behavior',()=>{
  assert.equal(isPlainLinkClick({button:0}),true);
  for(const event of [{button:1},{button:2},{button:0,ctrlKey:true},{button:0,metaKey:true},
    {button:0,shiftKey:true},{button:0,altKey:true},{button:0,defaultPrevented:true}]){
    assert.equal(isPlainLinkClick(event),false,JSON.stringify(event));
  }
});
