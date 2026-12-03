// Public, unauthenticated 1-minute high/low candles for the same venues as scripts/venues.mjs.
// Field order differs by venue (documented next to each parser). Used by the GitHub collector to
// pack the last few minutes of high/low into one D1 row per run. Zero dependencies.
import { collectable } from './venues.mjs';
const n = (x) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? v : null; };
const minuteOfTs = (t) => {
  const v = Number(t);
  if (!Number.isFinite(v) || v <= 0) return null;
  return Math.floor((v > 1e12 ? v / 1000 : v) / 60);   // accept ms or seconds
};
// Compact bar: [minute, high, low]. high == low is valid (no movement in that minute).
const hl = (t, high, low) => {
  const m = minuteOfTs(t), h = n(high), l = n(low);
  if (m == null || !h || !l || h < l) return null;
  return [m, h, l];
};
const one = (id, pair, url, parse) => ({ id, pair, url, parse });

// url(nowMs) so time-bounded venues (Coinbase, Kraken, KuCoin) do not return hundreds of extra candles.
export const CANDLES = [
  // Binance / MEXC: [openTime_ms, open, high, low, close, volume, ...]
  ...[['USDCUSDT', 'USDC/USDT'], ['USD1USDT', 'USD1/USDT']].flatMap(([s, p]) => [
    one('binance', p, () => `https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=1m&limit=8`,
      (j) => (Array.isArray(j) ? j.map((r) => hl(r[0], r[2], r[3])).filter(Boolean) : [])),
    one('mexc', p, () => `https://api.mexc.com/api/v3/klines?symbol=${s}&interval=1m&limit=8`,
      (j) => (Array.isArray(j) ? j.map((r) => hl(r[0], r[2], r[3])).filter(Boolean) : [])),
  ]),
  // OKX: [ts_ms, o, h, l, c, ...], newest first; last field "0" = still open.
  ...[['USDC-USDT', 'USDC/USDT'], ['USD1-USDT', 'USD1/USDT']].map(([s, p]) =>
    one('okx', p, () => `https://www.okx.com/api/v5/market/candles?instId=${s}&bar=1m&limit=8`,
      (j) => (j.code === '0' && Array.isArray(j.data) ? j.data.map((r) => hl(r[0], r[2], r[3])).filter(Boolean) : []))),
  // Bitget: [ts_ms, open, high, low, close, ...]
  ...[['USDCUSDT', 'USDC/USDT'], ['USD1USDT', 'USD1/USDT']].map(([s, p]) =>
    one('bitget', p, () => `https://api.bitget.com/api/v2/spot/market/candles?symbol=${s}&granularity=1min&limit=8`,
      (j) => (j.code === '00000' && Array.isArray(j.data) ? j.data.map((r) => hl(r[0], r[2], r[3])).filter(Boolean) : []))),
  // Coinbase: [time_s, low, high, open, close, volume]  (low before high)
  ...[['USDT-USD', 'USDT/USD'], ['USD1-USD', 'USD1/USD']].map(([s, p]) =>
    one('coinbase', p, (now) => {
      const a = new Date(now - 8 * 60000).toISOString(), b = new Date(now + 60000).toISOString();
      return `https://api.exchange.coinbase.com/products/${s}/candles?granularity=60&start=${a}&end=${b}`;
    }, (j) => (Array.isArray(j) ? j.map((r) => hl(r[0], r[2], r[1])).filter(Boolean) : []))),
  // Kraken: [time_s, open, high, low, close, vwap, volume, count]
  ...[['USDTUSD', 'USDT/USD'], ['USDCUSD', 'USDC/USD'], ['USD1USD', 'USD1/USD']].map(([s, p]) =>
    one('kraken', p, (now) => `https://api.kraken.com/0/public/OHLC?pair=${s}&interval=1&since=${Math.floor(now / 1000) - 8 * 60}`,
      (j) => {
        if (!Array.isArray(j.error) || j.error.length) return [];
        const result = j.result || {};
        const key = Object.keys(result).find((k) => k !== 'last');
        return key && Array.isArray(result[key]) ? result[key].map((r) => hl(r[0], r[2], r[3])).filter(Boolean) : [];
      })),
  // Gate: [time_s, quote_vol, close, high, low, open, base_vol, window_closed]
  ...[['USDC_USDT', 'USDC/USDT'], ['USD1_USDT', 'USD1/USDT']].map(([s, p]) =>
    one('gate', p, () => `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${s}&interval=1m&limit=8`,
      (j) => (Array.isArray(j) ? j.map((r) => hl(r[0], r[3], r[4])).filter(Boolean) : []))),
  // KuCoin: [time_s, open, close, high, low, volume, turnover]
  ...[['USDC-USDT', 'USDC/USDT'], ['USD1-USDT', 'USD1/USDT']].map(([s, p]) =>
    one('kucoin', p, (now) => {
      const a = Math.floor(now / 1000) - 8 * 60, b = Math.floor(now / 1000) + 60;
      return `https://api.kucoin.com/api/v1/market/candles?type=1min&symbol=${s}&startAt=${a}&endAt=${b}`;
    }, (j) => (j.code === '200000' && Array.isArray(j.data) ? j.data.map((r) => hl(r[0], r[3], r[4])).filter(Boolean) : []))),
  // HTX: { id: time_s, open, close, low, high, ... }  (no USD1 market)
  one('htx', 'USDC/USDT', () => 'https://api.huobi.pro/market/history/kline?symbol=usdcusdt&period=1min&size=8',
    (j) => (j.status === 'ok' && Array.isArray(j.data) ? j.data.map((r) => hl(r.id, r.high, r.low)).filter(Boolean) : [])),
  // Bitstamp: { data: { ohlc: [{ timestamp, open, high, low, close, volume }] } }
  ...[['usdtusd', 'USDT/USD'], ['usdcusd', 'USDC/USD']].map(([s, p]) =>
    one('bitstamp', p, () => `https://www.bitstamp.net/api/v2/ohlc/${s}/?step=60&limit=8`,
      (j) => ((j.data?.ohlc || []).map((r) => hl(r.timestamp, r.high, r.low)).filter(Boolean)))),
  // Bitfinex: [MTS_ms, open, close, high, low, volume]
  ...[['tUSTUSD', 'USDT/USD'], ['tUDCUSD', 'USDC/USD']].map(([s, p]) =>
    one('bitfinex', p, () => `https://api-pub.bitfinex.com/v2/candles/trade:1m:${s}/hist?limit=8`,
      (j) => (Array.isArray(j) ? j.map((r) => hl(r[0], r[3], r[4])).filter(Boolean) : []))),
  // Crypto.com: { result: { data: [{ t, o, h, l, c, v }] } }
  ...[['USDT_USD', 'USDT/USD'], ['USD1_USD', 'USD1/USD']].map(([s, p]) =>
    one('cryptocom', p, () => `https://api.crypto.com/exchange/v1/public/get-candlestick?instrument_name=${s}&timeframe=1m`,
      (j) => (j.code === 0 && Array.isArray(j.result?.data) ? j.result.data.map((r) => hl(r.t, r.h, r.l)).filter(Boolean) : []))),
  // Upbit: { candle_date_time_utc, high_price, low_price, ... }
  ...[['KRW-USDT', 'USDT/KRW'], ['KRW-USDC', 'USDC/KRW'], ['KRW-USD1', 'USD1/KRW']].map(([s, p]) =>
    one('upbit', p, () => `https://api.upbit.com/v1/candles/minutes/1?market=${s}&count=8`,
      (j) => (Array.isArray(j) ? j.map((r) => hl(Date.parse(String(r.candle_date_time_utc) + 'Z'), r.high_price, r.low_price)).filter(Boolean) : []))),
];

const UA = 'StableRadar-collector/0.1 (+https://stableradar.com)';

export function barsInWindow(rows, lo, hi) {
  return (rows || []).filter((b) => b && b[0] >= lo && b[0] <= hi).sort((a, b) => a[0] - b[0]);
}

async function runCall(call, now, timeoutMs, fetchFn) {
  const t0 = Date.now();
  try {
    const r = await fetchFn(call.url(now), { signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': UA, accept: 'application/json' } });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch { /* not JSON */ }
    if (!r.ok || j == null) return { ok: false, status: r.status, ms: Date.now() - t0, bars: [], err: (r.ok ? 'not JSON: ' : 'HTTP ' + r.status + ': ') + txt.slice(0, 70).replace(/\s+/g, ' ') };
    let bars = []; try { bars = (call.parse(j) || []).filter(Boolean); } catch { /* shape mismatch */ }
    return { ok: bars.length > 0, status: r.status, ms: Date.now() - t0, bars, ...(bars.length ? {} : { err: 'unexpected shape: ' + txt.slice(0, 70).replace(/\s+/g, ' ') }) };
  } catch (e) { return { ok: false, status: 0, ms: Date.now() - t0, bars: [], err: String(e && e.message || e).slice(0, 90) }; }
}

// Returns hl: {venue: {pair: [[minute, high, low], ...]}}, st: {venue: [callsOk, calls, maxMs, firstErrStatusOr0]}, calls.
export async function collectCandles(venueIds, { concurrency = 6, fetchFn = fetch, now = Date.now(), windowMin = 6, timeoutMs = 8000, notCollected } = {}) {
  const want = new Set(collectable(venueIds, notCollected));   // consent guard (same flag as collectPrices)
  const jobs = CANDLES.filter((c) => want.has(c.id));
  const res = new Array(jobs.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
    while (i < jobs.length) { const k = i++; res[k] = await runCall(jobs[k], now, timeoutMs, fetchFn); }
  }));
  const lo = Math.floor(now / 60000) - windowMin, hi = Math.floor(now / 60000);
  const hlOut = {}, st = {};
  jobs.forEach((j, k) => {
    const r = res[k], s = (st[j.id] ??= [0, 0, 0, 0]);
    s[1]++; s[2] = Math.max(s[2], r.ms);
    const bars = barsInWindow(r.bars, lo, hi);
    if (r.ok && bars.length) { s[0]++; (hlOut[j.id] ??= {})[j.pair] = bars; } else if (!s[3]) s[3] = r.status || -1;
  });
  return { hl: hlOut, st, calls: jobs.length, detail: res.map((r, k) => ({ venue: jobs[k].id, pair: jobs[k].pair, ok: r.ok, status: r.status, ms: r.ms, bars: r.bars?.length || 0, ...(r.err ? { err: r.err } : {}) })) };
}
