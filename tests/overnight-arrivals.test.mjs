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
