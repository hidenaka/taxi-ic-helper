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
