#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { updateOvernight, supplementHanedaActuals } from './lib/overnight-arrivals.mjs';
import { fetchHndArrivals } from './lib/odpt-client.mjs';
import { transformArrivals } from './lib/arrival-transformer.mjs';
import { buildEffectiveTransitShare } from './lib/correction-engine.mjs';
import { fetchHanedaArrivalsRaw, buildWingMap, normalizeFlightNumber, poolLane } from './lib/haneda-exits.mjs';

const TOKEN = process.env.ODPT_TOKEN;
if (!TOKEN) {
  console.error('ERROR: ODPT_TOKEN env var is required');
  process.exit(1);
}

const seatsMaster = JSON.parse(readFileSync('./data/aircraft-seats.json', 'utf8'));
const factorsMaster = JSON.parse(readFileSync('./data/load-factors.json', 'utf8'));
const transitShareMaster = JSON.parse(readFileSync('./data/transit-share.json', 'utf8'));
let coefficientCorrections = null;
try {
  coefficientCorrections = JSON.parse(readFileSync('./data/coefficient-corrections.json', 'utf8'));
} catch {
  coefficientCorrections = null; // 欠損・不正時は補正なし (係数 1.0)
}
const effectiveTransitShare = buildEffectiveTransitShare(transitShareMaster, coefficientCorrections);
const routesMaster = JSON.parse(readFileSync('./data/last-mile-routes.json', 'utf8'));
const egressMaster = JSON.parse(readFileSync('./data/terminal-egress.json', 'utf8'));

let railStatusOperators = null;
try {
  railStatusOperators = JSON.parse(readFileSync('./data/rail-status.json', 'utf8')).operators;
} catch {
  railStatusOperators = { Keikyu: { status: 'OnTime', delayMinutes: 0 }, TokyoMonorail: { status: 'OnTime', delayMinutes: 0 } };
}

let aircraftFallbackMaster = null;
try {
  const byFn = JSON.parse(readFileSync('./data/aircraft-by-flight-number.json', 'utf8'));
  const byRt = JSON.parse(readFileSync('./data/aircraft-by-route.json', 'utf8'));
  aircraftFallbackMaster = {
    byFlightNumber: byFn.flights ?? {},
    byRoute: byRt.routes ?? {}
  };
} catch (e) {
  console.error(`[fetch-arrivals] aircraft fallback masters not loaded: ${e.message}`);
  aircraftFallbackMaster = null;
}

let weatherContext = null;
try {
  const w = JSON.parse(readFileSync('./data/weather.json', 'utf8'));
  weatherContext = {
    weatherCode: w.current?.weatherCode ?? null,
    lightningActive: !!w.current?.lightningActive,
    lightningRecoveryStartHHMM: w.lightningRecoveryStartHHMM ?? null,
    temperature: w.current?.temperature ?? null,
    precipitation: w.current?.precipitation ?? null,
    cloudCover: w.current?.cloudCover ?? null
  };
} catch {
  weatherContext = null;
}

const jstNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));
const dayOfWeek = jstNow.getDay();
const dayType = (dayOfWeek === 0 || dayOfWeek === 6) ? 'holiday' : 'weekday';

const odptData = await fetchHndArrivals(TOKEN);
if (odptData.length === 0) {
  console.error('No arrival data fetched. Skipping write to preserve previous JSON.');
  process.exit(0);
}

const out = transformArrivals(
  odptData,
  seatsMaster,
  factorsMaster,
  {
    transitShare: effectiveTransitShare,
    routes: routesMaster,
    egress: egressMaster,
    railStatus: railStatusOperators,
    dayType,
    weatherContext
  },
  aircraftFallbackMaster
);

const outPath = './data/arrivals.json';
if (Number(out.updatedAt.slice(11, 13)) < 5) {
  if (existsSync(outPath)) {
    const previous = JSON.parse(readFileSync(outPath, 'utf8'));
    const night = updateOvernight(previous, out.flights, out.updatedAt);
    if (night) {
      try {
        const board = await fetchHanedaArrivalsRaw(previous.updatedAt.slice(0, 10).replaceAll('-', ''));
        console.log('Haneda confirmed overnight supplement:', supplementHanedaActuals(night, board));
      } catch (e) {
        console.warn('Haneda supplement unavailable, keeping ODPT results:', e.message);
      }
      writeFileSync(outPath, JSON.stringify(night, null, 2), 'utf8');
      console.log('Overnight check completed for', previous.updatedAt.slice(0, 10));
    }
  }
  process.exit(0);
}

// 到着出口 → 北/南ウイング を best-effort で付与する。
// 羽田公式サイトの非公開 API（国内線 T1/T2 のみ）。取得失敗しても arrivals.json は壊さない。
// 各便に wing: '北'|'南'|null を必ず付ける（表示側は wing があれば併記する）。
for (const f of out.flights) f.wing = null;
try {
  const wingTableFull = JSON.parse(readFileSync('./data/haneda-exit-wing.json', 'utf8'));
  const board = await fetchHanedaArrivalsRaw(out.updatedAt.slice(0, 10).replaceAll('-', ''));
  const wingMap = buildWingMap(board, wingTableFull.wing);
  console.log('Haneda confirmed supplement:', supplementHanedaActuals(out, board));
  let matched = 0;
  for (const f of out.flights) {
    const w = wingMap[normalizeFlightNumber(f.flightNumber)];
    if (w) { f.wing = w; matched++; }
  }
  out.stats.wingMatched = matched;
  console.log(`[fetch-arrivals] wing matched ${matched}/${out.flights.length} flights`);
} catch (e) {
  console.error(`[fetch-arrivals] wing enrichment skipped: ${e.message}`);
}

// タクシープール乗り場番号(号)。T1=wingのみ/T3=4号/T2=wing優先・国際はwing無しでも4号。
for (const f of out.flights) {
  f.poolLane = poolLane(f.terminal, f.wing, f.isInternational);
}

const newJson = JSON.stringify(out, null, 2);

if (existsSync(outPath)) {
  const prev = readFileSync(outPath, 'utf8');
  const stripUpdatedAt = s => s.replace(/"updatedAt":\s*"[^"]+",?/, '');
  if (stripUpdatedAt(prev) === stripUpdatedAt(newJson)) {
    console.log('No content change. Skipping write.');
    process.exit(0);
  }
}

writeFileSync(outPath, newJson, 'utf8');
console.log(`Wrote ${out.flights.length} flights to ${outPath}`);
