// Store only changes for numbered services. Dates change at 05:00 JST.
// Never retain the entire board text (it also contains unrelated messages).
function serviceDay(ts) {
  const t = Date.parse(ts);
  return Number.isFinite(t) ? new Date(t + 4 * 3600000).toISOString().slice(0, 10) : null;
}

const code = /(日本航空|全日空|エアドゥ|スカイマーク|ソラシド|スターフライヤー|ANA|JAL|ADO|SKY|SNA|SFJ)\s*0*(\d{1,4})(?!\d)/;
function compact(text) {
  return String(text ?? '').normalize('NFKC').toUpperCase().replace(/\s/g, '');
}

export function updatePaxHistory(previous, notice) {
  const ts = notice.updatedAt;
  const day = serviceDay(ts);
  if (!day) return [];
  const history = (Array.isArray(previous) ? previous : []).filter(h =>
    h && serviceDay(h.updatedAt) === h.day && h.day <= day && Date.parse(day) - Date.parse(h.day) < 7 * 86400000);
  const text = compact(notice.flightNoticeText || notice.liveText);
  for (const f of notice.lateFlights?.flights ?? []) {
    if (!Number.isInteger(f.pax) || f.pax <= 0) continue;
    const name = compact(f.name);
    const match = name.match(code);
    if (!match) continue;
    const id = match[1] + match[2];
    const start = text.indexOf(match[0]);
    const rest = start < 0 ? '' : text.slice(start + match[0].length, start + match[0].length + 96);
    const section = rest.split(code)[0].split(/[●・]|第\d乗り場|客列|合計|合わせて/)[0];
    const raw = section.match(/(約|およそ|概ね)?(\d+)(?:人|名)(程度|前後|ほど|程|くらい|位)?/);
    const paxApprox = !raw || Number(raw[2]) !== f.pax || !!(raw[1] || raw[3]);
    const old = history.findLast(h => h.day === day && h.id === id);
    const stall = [1,2,3,4].includes(f.stall) ? f.stall : old?.stall ?? null;
    if (old && (old.updatedAt >= ts || (!old.paxApprox && paxApprox)
        || (old.pax === f.pax && old.paxApprox === paxApprox && old.stall === stall))) continue;
    history.push({ day, updatedAt: ts, id, name: name.slice(0,60), pax: f.pax, paxApprox, stall });
  }
  return history.slice(-400);
}
