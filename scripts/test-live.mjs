// Fixture tests for scripts/live.mjs. Run: node scripts/test-live.mjs
import { buildLive, buildHistory, histPlan, histSql, blockedSet, bpsOf, displayVenues, DEFAULT_BLOCKED } from './live.mjs';
const now = Date.UTC(2026, 11, 3, 0, 20, 0), t = Math.floor(now / 1000) - 20;
const px = (o) => o;
const cfw = { collector: 'cfw', minute: 1, doc: { t, px: px({
  bitstamp: { 'USDT/USD': [0.9987, 0.9988], 'USDC/USD': [0.9999, 1.0001] }, bitfinex: { 'USDT/USD': [0.9986, 0.9988] },
  cryptocom: { 'USDT/USD': [0.9987, 0.9989], 'USD1/USD': [0.9990, 0.9992] },
  coinbase: { 'USDT/USD': [0.5, 0.5], 'USD1/USD': [0.5, 0.5] }, kraken: { 'USD1/USD': [0.6, 0.6] },
  gate: { 'USD1/USDT': [1.0004, 1.0006] }, upbit: { 'USD1/KRW': [1400, 1401] },
}), dex: { 'uni.eth.USD1/USDT': 0.9998 } } };
const gha = { collector: 'gha', minute: 2, doc: { t: t - 100, px: px({ okx: { 'USD1/USDT': [0.4, 0.4] }, binance: { 'USD1/USDT': [1.0010, 1.0012] }, gate: { 'USD1/USDT': [9, 9] } }) } };
const out = buildLive([cfw, gha], { blocked: blockedSet('coinbase,okx,kraken'), now });
const s = JSON.stringify(out);
for (const v of ['coinbase', 'okx', 'kraken']) if (s.includes(v)) throw new Error('blocked venue leaked: ' + v);
if (s.includes('KRW') || s.includes('upbit')) throw new Error('KRW venue leaked');
const q = out.coins.USD1.quotes, by = (v) => q.find((x) => x.venue === v);
if (by('gate').collector !== 'cfw' || by('gate').bid !== 1.0004) throw new Error('newest collector must win per venue/pair');
const mid = (1.0004 + 1.0006) / 2, ref = (((0.9987 + 0.9988) / 2) + ((0.9986 + 0.9988) / 2) + ((0.9987 + 0.9989) / 2)) / 3;
const refMid = [ (0.9987 + 0.9988) / 2, (0.9986 + 0.9988) / 2, (0.9987 + 0.9989) / 2 ].sort()[1];
if (Math.abs(out.ref_usdt_usd.mid - refMid) > 1e-6) throw new Error('ref mid');
if (Math.abs(by('gate').bps - bpsOf(mid)) > 0.01) throw new Error('bps vs quote');
if (Math.abs(by('gate').bps_usd - bpsOf(mid * refMid)) > 0.01) throw new Error('bps usd via ref');
const cd = by('cryptocom'); if (cd.quote !== 'USD' || Math.abs(cd.bps_usd - bpsOf(0.9991)) > 0.01) throw new Error('USD quoted bps');
if (out.venues.includes('coinbase') || !out.venues.includes('binance')) throw new Error('venues list');
if (out.state !== 'live') throw new Error('state ' + out.state);
// fail closed: missing/empty config still blocks the default three
for (const raw of [undefined, '', '  ,']) { const b = blockedSet(raw); for (const v of DEFAULT_BLOCKED) if (displayVenues(b).includes(v)) throw new Error('fail-closed'); }
// history: only displayed venues are queried
const plan = histPlan('USD1', 6, blockedSet(undefined)), sql = histSql(plan);
for (const v of ['coinbase', 'okx', 'kraken', 'upbit']) if (sql.includes(v)) throw new Error('blocked venue in SQL: ' + v);
if (plan.step !== 2) throw new Error('step ' + plan.step);
const col = (venue, pair) => plan.cols.findIndex((c) => c.venue === venue && c.pair === pair);
const mk = (minute, tt, o) => { const r = { minute, collector: 'cfw', t: tt }; plan.cols.forEach((_, i) => { r['b' + i] = null; r['a' + i] = null; }); for (const [k, [b, a]] of Object.entries(o)) { const [v, p] = k.split('|'); r['b' + col(v, p)] = b; r['a' + col(v, p)] = a; } return r; };
const h = buildHistory('USD1', 6, [mk(100, 6000, { 'gate|USD1/USDT': [1.0004, 1.0006], 'bitstamp|USDT/USD': [0.9990, 0.9992] }), mk(101, 6060, { 'gate|USD1/USDT': [1.0000, 1.0002] })], plan, { now });
const g = h.series.find((x) => x.venue === 'gate'); if (!g || g.points.length !== 1) throw new Error('bucket downsample: ' + JSON.stringify(g));
const pt = g.points[0]; if (pt[0] !== 6060 || Math.abs(pt[2] - bpsOf(1.0001)) > 0.01 || Math.abs(pt[3] - bpsOf(1.0001 * 0.9991)) > 0.01) throw new Error('history point ' + JSON.stringify(pt));
console.log('ok live tests');
