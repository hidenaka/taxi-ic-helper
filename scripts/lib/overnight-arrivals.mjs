import { normalizeFlightNumber } from './haneda-exits.mjs';

// During the night ODPT may already return tomorrow's schedule. Keep the
// previous operating day and only accept explicit overnight times for its flights.
export function updateOvernight(previous, fresh, checkedAt) {
  const yesterday = new Date(Date.parse(checkedAt.slice(0, 10)) - 86400000).toISOString().slice(0, 10);
  if (previous?.updatedAt?.slice(0, 10) !== yesterday || !Array.isArray(previous.flights)) return null;
  const key = f => [f.flightNumber, f.from, f.scheduledTime].join('/');
  const overnight = t => /^(?:0?[0-5]|2[4-9]):[0-5]\d$/.test(t);
  const byFlight = new Map();
  for (const f of fresh) {
    if (!f.flightNumber || !f.from || !/^(?:1[2-9]|2[0-3]):/.test(f.scheduledTime)) continue;
    if (!overnight(f.actualTime) && !overnight(f.estimatedTime)) continue;
    if (!byFlight.get(key(f))?.actualTime) byFlight.set(key(f), f);
  }
  const flights = previous.flights.map(f => {
    const n = byFlight.get(key(f));
    if (!n || f.status === '欠航') return f;
    // Mark a previous overnight poll's result, never a duplicate from an older schedule.
    if (f.status === '到着' || (f.actualTime && f.actualTime !== 'to be determined')) {
      if (previous.overnightUpdatedAt && overnight(f.actualTime) && f.actualTime === n.actualTime) {
        return { ...f, overnightActual: true };
      }
      return f;
    }
    const actualTime = overnight(n.actualTime) ? n.actualTime : null;
    return { ...f, actualTime, overnightActual: !!actualTime, estimatedTime: overnight(n.estimatedTime) ? n.estimatedTime : f.estimatedTime,
      status: actualTime ? '到着' : (n.status ?? f.status), lobbyExitTime: null };
  });
  return { ...previous, flights, overnightUpdatedAt: checkedAt };
}


// Only use the airport's confirmed arrival field. The same change_time field
// also contains estimates while a flight is still in the air.
export function supplementHanedaActuals(data, board) {
  const serviceDay = data.updatedAt.slice(0, 10);
  const nextDay = new Date(Date.parse(serviceDay) + 86400000).toISOString().slice(0, 10);
  const checked = Date.parse(data.overnightUpdatedAt ?? data.updatedAt);
  const key = (no, terminal, scheduled) => [normalizeFlightNumber(no), terminal, scheduled].join('/');
  const actuals = new Map();
  for (const row of board?.flightlists ?? []) {
    if (row?.direction !== 'arrival' || row.flightType !== 'domestic' ||
        row.status?.category !== 'arrived' || row.date?.key !== serviceDay.replaceAll('-', '')) continue;
    const day = row.date.change_date?.replaceAll('/', '-');
    const t = row.change_time;
    if ((day !== serviceDay && day !== nextDay) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)) continue;
    if (!(Date.parse(day + 'T' + t + ':00+09:00') <= checked)) continue;
    const terminal = row.terminal?.terminal;
    if (!['T1', 'T2'].includes(terminal) || !row.on_time) continue;
    for (const carrier of row.airlines ?? []) {
      if (!carrier?.flightNumber) continue;
      const id = key(carrier.flightNumber, terminal, row.on_time);
      const value = { time: t, overnight: day === nextDay };
      if (actuals.has(id)) {
        const prior = actuals.get(id);
        if (!prior || prior.time !== t || prior.overnight !== value.overnight) actuals.set(id, null);
      } else actuals.set(id, value);
    }
  }

  let matched = 0;
  for (const f of data.flights) {
    if (f.isInternational || f.status === '欠航' || (f.actualTime && f.actualTime !== 'to be determined')) continue;
    const actual = actuals.get(key(f.flightNumber, f.terminal, f.scheduledTime));
    if (!actual) continue;
    f.actualTime = actual.time;
    f.overnightActual = actual.overnight;
    f.actualSource = 'haneda';
    f.status = '到着';
    if (actual.overnight) f.lobbyExitTime = null;
    matched++;
  }
  return matched;
}
