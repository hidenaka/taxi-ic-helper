import test from 'node:test';
import assert from 'node:assert/strict';
import { updatePaxHistory } from '../scripts/lib/flight-pax-history.mjs';
import { parseFlightNotice } from '../scripts/lib/notice-flights.mjs';
const board = (updatedAt, text) => ({updatedAt:updatedAt+'+09:00',flightNoticeText:text,lateFlights:parseFlightNotice(text)});
const a='4号側\nADO44札幌 1時55分 約80人';
const b='4号側\nADO44札幌 2時38分 108人';
test('changes before arrival, midnight, duplicate, disappearance and expiry',()=>{
  let h=[];
  for(const [t,s] of [['01:30',a],['01:36',b],['02:50',b],['02:55',a],['03:00','']])
    h=updatePaxHistory(h,board('2026-12-28T'+t+':00',s));
  assert.deepEqual(h.map(r=>[r.day,r.id,r.pax,r.paxApprox,r.stall]),[['2026-12-27','ADO44',80,true,4],['2026-12-27','ADO44',108,false,4]]);
  assert.equal(updatePaxHistory(h,board('2026-12-28T05:00:00',a)).length,3);
  assert.deepEqual(updatePaxHistory(h,board('2027-01-03T05:00:00','')),[]);
});
test('numbered ANA and JAL only, time approximation is independent of headcount',()=>{
  const n=board('2026-12-27T23:50:00','ANA82札幌 0時10分 約350人\nJAL530札幌 0時30分 100人');
  n.lateFlights.flights.push({name:'札幌',pax:900});
  assert.deepEqual(updatePaxHistory(null,n).map(r=>[r.id,r.paxApprox]),[['ANA82',true],['JAL530',false]]);
});
