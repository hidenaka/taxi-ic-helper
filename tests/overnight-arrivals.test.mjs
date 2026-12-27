import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateOvernight } from '../scripts/lib/overnight-arrivals.mjs';

const at = '2026-12-27T02:45:00+09:00';
const old = {flightNumber:'JL518', from:'CTS', scheduledTime:'19:00', estimatedTime:'00:42', poolLane:1};
const prev = { updatedAt:'2026-12-26T23:45:00+09:00', flights:[old] };
test('post-midnight update retains operating day, routes and lane', () => {
  const out = updateOvernight(prev, [{...old, estimatedTime:'02:54', poolLane:null}], at);
  assert.equal(out.updatedAt, prev.updatedAt);
  assert.equal(out.overnightUpdatedAt,at);
  assert.equal(out.flights[0].estimatedTime,'02:54');
  assert.equal(out.flights[0].poolLane,1);
  assert.equal(out.flights[0].lobbyExitTime,null);
});
test('actual after midnight wins, tomorrow timetable and partial outages cannot erase it', () => {
  const out = updateOvernight(prev,[{...old, actualTime:'25:12'}],at);
  assert.equal(out.flights[0].actualTime,'25:12');
  for (const next of [[],[{...old,estimatedTime:'19:00'}],[{...old,from:'NRT'}],[{...old,estimatedTime:'03:10'}]]) {
    assert.deepEqual(updateOvernight(out,next,at).flights,out.flights);
  }
  assert.equal(updateOvernight(prev,[old],'2026-12-28T00:05:00+09:00'),null);
});

import { supplementHanedaActuals } from '../scripts/lib/overnight-arrivals.mjs';

const row = {
  flightType: 'domestic', direction: 'arrival',
  airlines: [{flightNumber:'HD38'}, {flightNumber:'NH4738'}],
  date: {key:'20261226', change_date:'2026/12/27'},
  terminal: {terminal:'T2'}, on_time:'22:40', change_time:'00:19',
  status: {category:'arrived', text:'到着済み'},
};
const nh = {flightNumber:'NH4738', terminal:'T2', scheduledTime:'22:40', estimatedTime:'24:18', status:'不明'};
const night = () => ({...prev, overnightUpdatedAt:at, flights:[{...nh}]});

test('confirmed codeshare or unpadded ANA number matches the service day and terminal', () => {
  for (const [flightNumber, airlines] of [['NH4738',row.airlines],['NH082',[{flightNumber:'NH82'}]]]) {
    const a = night();
    a.flights[0].flightNumber = flightNumber;
    assert.equal(supplementHanedaActuals(a,{flightlists:[{...row,airlines}]}),1);
    assert.equal(a.flights[0].actualTime,'00:19');
    assert.equal(a.flights[0].overnightActual,true);
    assert.equal(a.flights[0].status,'到着');
    assert.equal(a.flights.length,1);
    assert.equal(supplementHanedaActuals(a,{flightlists:[row]}),0);
    assert.equal(updateOvernight(a,[nh],at).flights[0].actualTime,'00:19');
  }
});

test('do not use a prediction, wrong day, different schedule, future time, missing time or wrong terminal', () => {
  for (const patch of [{status:{category:'delayed'}},{direction:'departure'}, {date:{...row.date,key:'20261225'}},
    {date:{...row.date,change_date:'2026/12/28'}},{terminal:{terminal:'T1'}},{on_time:'22:45'},
    {change_time:'-'},{change_time:'02:46'},{change_time:'23:75'}]) {
    const a = night();
    assert.equal(supplementHanedaActuals(a,{flightlists:[{...row,...patch}]}),0);
    assert.deepEqual(a.flights,[nh]);
  }
});

test('keep recorded actuals and cancellations and ignore conflicting airport matches', () => {
  const a = night();
  a.flights.push({...nh,actualTime:'00:20',status:'到着'},{...nh,status:'欠航'});
  assert.equal(supplementHanedaActuals(a,{flightlists:[row,{...row,change_time:'00:24'}]}),0);
  assert.equal(supplementHanedaActuals(a,{flightlists:[row]}),1);
  assert.equal(a.flights[1].actualTime,'00:20');
  assert.equal(a.flights[2].status,'欠航');
});

test('same-day arrival is not marked overnight, including before the first night poll', () => {
  const a = { ...prev, flights: [{...nh}] };
  const board = { flightlists:[{...row, date:{...row.date,change_date:'2026/12/26'},change_time:'23:15'}] };
  assert.equal(supplementHanedaActuals(a, {flightlists:[row]}),0);
  assert.equal(supplementHanedaActuals(a, board),1);
  assert.equal(a.flights[0].actualTime,'23:15');
  assert.equal(a.flights[0].overnightActual,false);
});
