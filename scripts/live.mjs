// Pure read-side logic for GET /api/live and GET /api/live/history (no I/O, unit-tested in test-live.mjs).
// Inputs are rows of table obs written by the two collectors. Output is what the site may show.
// DISPLAY FILTER (server-side, fail-closed): venues in the block list never appear in any response, not even as names or counts.
import { COLLECTED, byId } from './venues.mjs';

export const COINS = ['USDT', 'USDC', 'USD1'];
export const DEFAULT_BLOCKED = ['coinbase', 'okx', 'kraken'];   // used when the env var is missing or empty (fail closed)
export const PEG = 1;                                           // 1 USD (quote unit = 1 for USD and for USDT-quoted pairs)
export const REF_VENUES = ['bitstamp', 'bitfinex', 'cryptocom']; // displayed venues that quote USDT/USD (reference for USDT-quoted pairs)
const round = (x, d) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
export const bpsOf = (price, peg = PEG) => (price / peg - 1) * 10000;
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const iso = (sec) => new Date(sec * 1000).toISOString().replace('.000Z', 'Z');

export function blockedSet(raw) {
  const l = String(raw ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return new Set(l.length ? l : DEFAULT_BLOCKED);
}
// Venues that may be shown: collected, not blocked. KRW quotes (Upbit) are never output here (no FX reference, no peg comparison).
export const displayVenues = (blocked) => COLLECTED.filter((id) => !blocked.has(id));
export function parsePair(pair) {
  const [base, quote] = String(pair).split('/');
  return COINS.includes(base) && (quote === 'USD' || quote === 'USDT') && base !== quote ? { base, quote } : null;
}
// all (venue, pair) combinations a venue can deliver, from the declarative venue list
export function displayPairs(blocked) {
  const out = [];
  for (const id of displayVenues(blocked)) for (const c of byId[id].calls) for (const w of c.want) { const p = parsePair(w); if (p) out.push({ venue: id, pair: w, ...p }); }
  return out;
}

export const stateOf = (ageSec) => (ageSec == null ? 'unavailable' : ageSec <= 150 ? 'live' : ageSec <= 600 ? 'delayed' : ageSec <= 1800 ? 'stale' : 'unavailable');

// rows: [{collector, minute, doc}] (newest row of each collector); now in ms.
export function buildLive(rows, { blocked = blockedSet(), now = Date.now(), maxAgeSec = 1800, freshSec = 420 } = {}) {
  const nowS = Math.floor(now / 1000), allowed = new Set(displayVenues(blocked));
  const best = new Map();                                              // venue|pair -> newest quote across collectors
  for (const r of rows) {
    const d = r.doc; if (!d || !d.px) continue;
    for (const [venue, pairs] of Object.entries(d.px)) {
      if (!allowed.has(venue)) continue;                                // <- blocked venues are dropped here, before anything is built
      for (const [pair, ba] of Object.entries(pairs)) {
        const p = parsePair(pair); if (!p || !Array.isArray(ba) || !(ba[0] > 0) || !(ba[1] > 0)) continue;
        const key = venue + '|' + pair, cur = best.get(key);
        if (!cur || d.t > cur.t || (d.t === cur.t && r.collector === 'cfw')) best.set(key, { venue, pair, ...p, bid: ba[0], ask: ba[1], t: d.t, collector: r.collector });
      }
    }
  }
  const fresh = (q) => nowS - q.t <= freshSec;
  const refMids = [...best.values()].filter((q) => q.pair === 'USDT/USD' && REF_VENUES.includes(q.venue) && fresh(q));
  const refMid = median(refMids.map((q) => (q.bid + q.ask) / 2));
  const ref = refMid ? { pair: 'USDT/USD', mid: round(refMid, 6), bps: round(bpsOf(refMid), 2), venues: refMids.map((q) => q.venue).sort() } : null;
  const coins = {}; let newest = 0;
  for (const c of COINS) coins[c] = { quotes: [], summary: null };
  for (const q of best.values()) {
    const age = nowS - q.t; if (age > maxAgeSec) continue;
    const mid = (q.bid + q.ask) / 2;
    const usd = q.quote === 'USD' ? mid : refMid ? mid * refMid : null;
    newest = Math.max(newest, q.t);
    coins[q.base].quotes.push({
      venue: q.venue, collector: q.collector, pair: q.pair, quote: q.quote, t_utc: iso(q.t), age_s: age, stale: age > freshSec,
      bid: q.bid, ask: q.ask, mid: round(mid, 6), peg: PEG,
      bps: round(bpsOf(mid), 2),                                         // vs 1 unit of the quote asset: (mid / peg - 1) x 10000
      usd_mid: usd == null ? null : round(usd, 6),                      // USD-quoted: mid; USDT-quoted: mid x displayed USDT/USD reference
      bps_usd: usd == null ? null : round(bpsOf(usd), 2),
    });
  }
  for (const c of COINS) {
    const qs = coins[c].quotes.sort((a, b) => a.venue.localeCompare(b.venue) || a.pair.localeCompare(b.pair));
    const f = qs.filter((q) => !q.stale && q.bps_usd != null), v = f.map((q) => q.bps_usd);
    coins[c].summary = { venues: new Set(f.map((q) => q.venue)).size, quotes: f.length, median_bps_usd: round(median(v), 2), min_bps_usd: v.length ? Math.min(...v) : null, max_bps_usd: v.length ? Math.max(...v) : null };
  }
  const dexRow = rows.filter((r) => r.doc?.dex && Object.keys(r.doc.dex).length).sort((a, b) => b.doc.t - a.doc.t)[0];
  const age = newest ? nowS - newest : null;
  return {
    v: 1, generated_utc: iso(nowS), state: stateOf(age), newest_t_utc: newest ? iso(newest) : null, age_s: age,
    peg: PEG, bps_formula: '(price / peg - 1) x 10000', ref_usdt_usd: ref,
    venues: displayVenues(blocked).filter((id) => Object.values(coins).some((c) => c.quotes.some((q) => q.venue === id))),
    coins,
    dex: dexRow ? { t_utc: iso(dexRow.doc.t), collector: dexRow.collector, values: dexRow.doc.dex } : null,
  };
}

// ---- history ------------------------------------------------------------------------------------------------------
export const histPlan = (coin, hours, blocked) => {
  const pairs = displayPairs(blocked).filter((p) => p.base === coin);
  const ref = coin === 'USDT' ? [] : displayPairs(blocked).filter((p) => p.pair === 'USDT/USD' && REF_VENUES.includes(p.venue));
  const cols = [...pairs, ...ref.filter((r) => !pairs.some((p) => p.venue === r.venue && p.pair === r.pair))];
  const step = Math.max(1, Math.ceil((hours * 60) / 180));
  return { pairs, cols, step };
};
// SQL: only identifiers from our own venue list are interpolated (never user input); coin/hours are validated before.
export function histSql(plan) {
  const sel = plan.cols.flatMap((c, i) => [`json_extract(doc,'$.px.${c.venue}."${c.pair}"[0]') AS b${i}`, `json_extract(doc,'$.px.${c.venue}."${c.pair}"[1]') AS a${i}`]);
  return `SELECT minute, collector, json_extract(doc,'$.t') AS t, ${sel.join(', ')} FROM obs WHERE minute >= ?1 AND ((collector='cfw' AND minute % ?2 = 0) OR collector='gha') ORDER BY minute`;
}
export function buildHistory(coin, hours, rows, plan, { now = Date.now() } = {}) {
  const series = {}, bucketLast = {}; let refLast = null;
  for (const r of rows) {
    const refs = plan.cols.map((c, i) => (c.pair === 'USDT/USD' && REF_VENUES.includes(c.venue) && r['b' + i] > 0 && r['a' + i] > 0 ? (r['b' + i] + r['a' + i]) / 2 : null)).filter((x) => x);
    if (refs.length) refLast = { v: median(refs), t: r.t };
    const ref = refLast && r.t - refLast.t <= 600 ? refLast.v : null;
    plan.pairs.forEach((p, i) => {
      const b = r['b' + i], a = r['a' + i]; if (!(b > 0) || !(a > 0)) return;
      const mid = (b + a) / 2, usd = p.quote === 'USD' ? mid : ref ? mid * ref : null;
      const k = p.venue + '|' + p.pair, bucket = Math.floor(r.minute / histStep(plan)), s = (series[k] ??= { venue: p.venue, pair: p.pair, quote: p.quote, collectors: new Set(), points: new Map() });
      s.collectors.add(r.collector);
      s.points.set(bucket, [r.t, round(mid, 6), round(bpsOf(mid), 2), usd == null ? null : round(bpsOf(usd), 2)]);   // newest row of a bucket wins
    });
  }
  return {
    v: 1, generated_utc: iso(Math.floor(now / 1000)), coin, hours, step_min: plan.step, peg: PEG, bps_formula: '(price / peg - 1) x 10000',
    point: '[t_epoch_s, mid, bps_vs_quote, bps_usd]',
    series: Object.values(series).map((s) => ({ venue: s.venue, pair: s.pair, quote: s.quote, collectors: [...s.collectors].sort(), points: [...s.points.values()].sort((x, y) => x[0] - y[0]) }))
      .sort((x, y) => x.venue.localeCompare(y.venue) || x.pair.localeCompare(y.pair)),
  };
}
const histStep = (plan) => plan.step;
