import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPublication, isEcbBusinessDay} from '../web/js/ecb-calendar.js';
const source=(retrieved,observed='2026-12-11')=>({status:'current',retrieved,latest_observation:observed});
test('Sunday and Monday before grace retain Friday fixing',()=>{
  for(const now of ['2026-12-13T12:00:00Z','2026-12-14T16:59:59Z']){
    const r=assessPublication(source(now),new Date(now));
    assert.equal(r.publication_status,'current');assert.equal(r.expected_observation_date,'2026-12-11');
  }
});
test('successful postdeadline retrieval distinguishes missing fixing from old snapshot',()=>{
  const now=new Date('2026-12-14T17:01:00Z');
  assert.equal(assessPublication(source('2026-12-14T17:00:00Z'),now).publication_status,'expected_release_missing');
  assert.equal(assessPublication(source('2026-12-14T16:00:00Z'),now).publication_status,'snapshot_behind');
  assert.equal(assessPublication(source('2026-12-14T17:00:00Z','2026-12-14'),now).publication_status,'current');
});
test('TARGET holidays include Easter and do not include December24 or31',()=>{
  for(const day of ['2026-01-01','2026-04-03','2026-04-06','2026-05-01','2026-12-25','2026-12-26'])assert.equal(isEcbBusinessDay(new Date(day+'T00:00:00Z')),false,day);
  for(const day of ['2026-12-24','2026-12-31'])assert.equal(isEcbBusinessDay(new Date(day+'T00:00:00Z')),true,day);
  const r=assessPublication(source('2026-12-25T18:00:00Z','2026-12-24'),new Date('2026-12-25T19:00:00Z'));
  assert.equal(r.publication_status,'current');assert.equal(r.expected_observation_date,'2026-12-24');
});
test('Frankfurt deadlines follow winter and summer DST offsets',()=>{
  for(const [now,deadline] of [['2026-03-27T18:00:00Z','2026-03-27T17:00:00.000Z'],['2026-03-30T17:00:00Z','2026-03-30T16:00:00.000Z'],['2026-10-23T18:00:00Z','2026-10-23T16:00:00.000Z'],['2026-10-26T18:00:00Z','2026-10-26T17:00:00.000Z']]){
    const r=assessPublication(source(now,now.slice(0,10)),new Date(now));
    assert.equal(r.publication_deadline,deadline);assert.equal(r.publication_timezone,'Europe/Berlin');
  }
});
test('invalid or missing metadata never proves a successful source retrieval',()=>{
  const now=new Date('2026-12-14T18:00:00Z');
  for(const retrieved of [null,'bad','2026-12-14T17:00:00','2026-12-14T18:06:00Z','2026-02-30T17:00:00Z'])assert.equal(assessPublication(source(retrieved),now).publication_status,'invalid');
  for(const observed of ['2026-12-15','2026-12-13','2026-02-30','bad'])assert.equal(assessPublication(source('2026-12-14T18:00:00Z',observed),now).publication_status,'invalid');
  assert.equal(assessPublication(source('2026-12-10T17:00:00Z'),now).publication_status,'invalid');
  assert.equal(assessPublication({...source(null),latest_observation:null},now).publication_status,'unavailable');
  assert.equal(assessPublication({...source(null),error:'Timeout'},now).publication_status,'unavailable');
  assert.equal(assessPublication({...source('2026-12-14T18:00:00Z'),status:'snapshot_behind'},now).publication_status,'expected_release_missing');
});


test('confirmed missing fixing persists when a later deadline passes without retrieval',()=>{
  const old=source('2026-12-14T17:01:00Z');
  for(const now of ['2026-12-14T17:02:00Z','2026-12-15T16:59:00Z','2026-12-15T17:01:00Z']){
    const r=assessPublication(old,new Date(now));
    assert.equal(r.publication_status,'expected_release_missing');
    assert.equal(r.missed_observation_date,'2026-12-14');
    assert.equal(r.missed_publication_deadline,'2026-12-14T17:00:00.000Z');
  }
  const later=assessPublication(old,new Date('2026-12-15T17:01:00Z'));
  assert.equal(later.expected_observation_date,'2026-12-15');
  assert.equal(later.publication_deadline,'2026-12-15T17:00:00.000Z');
});
test('new Monday fixing clears Monday fault but cannot establish Tuesday publication',()=>{
  const monday=source('2026-12-14T17:01:00Z','2026-12-14');
  const before=assessPublication(monday,new Date('2026-12-15T16:59:00Z'));
  const after=assessPublication(monday,new Date('2026-12-15T17:01:00Z'));
  assert.equal(before.publication_status,'current');
  assert.equal(after.publication_status,'snapshot_behind');
  for(const r of [before,after]){
    assert.equal(r.missed_observation_date,null);assert.equal(r.missed_publication_deadline,null);
  }
});
test('small tolerated future retrieval is capped at assessment time',()=>{
  const r=assessPublication(source('2026-12-14T17:01:00Z'),new Date('2026-12-14T16:59:00Z'));
  assert.equal(r.publication_status,'current');assert.equal(r.missed_observation_date,null);
});
