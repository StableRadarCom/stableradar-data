// Declarative list of public, unauthenticated market-data endpoints (no API keys, read-only) for USDT / USDC / USD1 pairs.
// One entry per venue; each venue is 1+ HTTP calls; each call parses to [{pair, bid, ask}] using "BASE/QUOTE" pair names.
// Used by BOTH collectors (Cloudflare Worker, GitHub runner) so the data is identical in shape. Zero dependencies.
const n = (x) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? v : null; };
const P = (pair, bid, ask) => ({ pair, bid: n(bid), ask: n(ask) });
const sym = (m) => (s) => m[s];

const BINANCE_MAP = { USDCUSDT: 'USDC/USDT', USD1USDT: 'USD1/USDT' };
const one = (url, want, parse) => ({ url, want, parse });

export const VENUES = [
  { id: 'binance', name: 'Binance (data-api.binance.vision, market-data-only host)',
    calls: [one('https://data-api.binance.vision/api/v3/ticker/bookTicker?symbols=%5B%22USDCUSDT%22,%22USD1USDT%22%5D', ['USDC/USDT', 'USD1/USDT'],
      (j) => j.map((x) => P(BINANCE_MAP[x.symbol], x.bidPrice, x.askPrice)))] },
  { id: 'bybit', name: 'Bybit', calls: [['USDCUSDT', 'USDC/USDT'], ['USD1USDT', 'USD1/USDT']].map(([s, p]) =>
    one(`https://api.bybit.com/v5/market/tickers?category=spot&symbol=${s}`, [p], (j) => { if (j.retCode !== 0) return []; const t = j.result?.list?.[0]; return t ? [P(p, t.bid1Price, t.ask1Price)] : []; })) },
  { id: 'okx', name: 'OKX', calls: [['USDC-USDT', 'USDC/USDT'], ['USD1-USDT', 'USD1/USDT']].map(([s, p]) =>
    one(`https://www.okx.com/api/v5/market/ticker?instId=${s}`, [p], (j) => { const t = j.code === '0' ? j.data?.[0] : null; return t ? [P(p, t.bidPx, t.askPx)] : []; })) },
  { id: 'coinbase', name: 'Coinbase Exchange', calls: [['USDT-USD', 'USDT/USD'], ['USD1-USD', 'USD1/USD']].map(([s, p]) =>
    one(`https://api.exchange.coinbase.com/products/${s}/ticker`, [p], (j) => [P(p, j.bid, j.ask)])) },
  { id: 'kraken', name: 'Kraken', calls: [one('https://api.kraken.com/0/public/Ticker?pair=USDTUSD,USDCUSD,USD1USD', ['USDT/USD', 'USDC/USD', 'USD1/USD'], (j) => {
    if (!Array.isArray(j.error) || j.error.length) return [];
    return Object.entries(j.result || {}).map(([k, t]) => { const b = k.startsWith('USDT') ? 'USDT' : k.startsWith('USDC') ? 'USDC' : k.startsWith('USD1') ? 'USD1' : null; return b ? P(b + '/USD', t.b?.[0], t.a?.[0]) : null; }).filter(Boolean);
  })] },
  { id: 'gate', name: 'Gate', calls: [['USDC_USDT', 'USDC/USDT'], ['USD1_USDT', 'USD1/USDT']].map(([s, p]) =>
    one(`https://api.gateio.ws/api/v4/spot/tickers?currency_pair=${s}`, [p], (j) => { const t = Array.isArray(j) ? j[0] : null; return t ? [P(p, t.highest_bid, t.lowest_ask)] : []; })) },
  { id: 'bitget', name: 'Bitget', calls: [['USDCUSDT', 'USDC/USDT'], ['USD1USDT', 'USD1/USDT']].map(([s, p]) =>
    one(`https://api.bitget.com/api/v2/spot/market/tickers?symbol=${s}`, [p], (j) => { const t = j.code === '00000' ? j.data?.[0] : null; return t ? [P(p, t.bidPr, t.askPr)] : []; })) },
  { id: 'kucoin', name: 'KuCoin (Unified Account ticker)', calls: [['USDC-USDT', 'USDC/USDT'], ['USD1-USDT', 'USD1/USDT']].map(([s, p]) =>
    one(`https://api.kucoin.com/api/ua/v1/market/ticker?tradeType=SPOT&symbol=${s}`, [p], (j) => { const t = j.code === '200000' ? j.data?.list?.[0] : null; return t ? [P(p, t.bestBidPrice, t.bestAskPrice)] : []; })) },
  { id: 'mexc', name: 'MEXC', calls: [['USDCUSDT', 'USDC/USDT'], ['USD1USDT', 'USD1/USDT']].map(([s, p]) =>
    one(`https://api.mexc.com/api/v3/ticker/bookTicker?symbol=${s}`, [p], (j) => [P(p, j.bidPrice, j.askPrice)])) },
  { id: 'htx', name: 'HTX (no USD1 market listed on 2 Dec 2026)', calls: [
    one('https://api.huobi.pro/market/detail/merged?symbol=usdcusdt', ['USDC/USDT'], (j) => (j.status === 'ok' && j.tick ? [P('USDC/USDT', j.tick.bid?.[0], j.tick.ask?.[0])] : []))] },
  { id: 'bitstamp', name: 'Bitstamp', calls: [['usdtusd', 'USDT/USD'], ['usdcusd', 'USDC/USD']].map(([s, p]) =>
    one(`https://www.bitstamp.net/api/v2/ticker/${s}/`, [p], (j) => [P(p, j.bid, j.ask)])) },
  { id: 'bitfinex', name: 'Bitfinex (tUSTUSD = USDT, tUDCUSD = USDC)', calls: [one('https://api-pub.bitfinex.com/v2/tickers?symbols=tUSTUSD,tUDCUSD', ['USDT/USD', 'USDC/USD'],
    (j) => j.map((r) => P(r[0] === 'tUSTUSD' ? 'USDT/USD' : r[0] === 'tUDCUSD' ? 'USDC/USD' : null, r[1], r[3])))] },
  { id: 'cryptocom', name: 'Crypto.com Exchange', calls: [['USDT_USD', 'USDT/USD'], ['USD1_USD', 'USD1/USD']].map(([s, p]) =>
    one(`https://api.crypto.com/exchange/v1/public/get-tickers?instrument_name=${s}`, [p], (j) => { const t = j.code === 0 ? j.result?.data?.[0] : null; return t ? [P(p, t.b, t.k)] : []; })) },
  { id: 'upbit', name: 'Upbit (quotes are KRW, need an FX reference before comparing)', calls: [one('https://api.upbit.com/v1/orderbook?markets=KRW-USDT,KRW-USDC,KRW-USD1', ['USDT/KRW', 'USDC/KRW', 'USD1/KRW'],
    (j) => j.map((o) => { const u = o.orderbook_units?.[0]; const b = String(o.market).split('-')[1]; return u ? P(b + '/KRW', u.bid_price, u.ask_price) : null; }).filter(Boolean))] },
  // Extra egress-only probe (not collected): the main Binance host, to see whether it is geo-blocked from a provider.
  { id: 'binance-api', name: 'Binance (api.binance.com, egress probe only)', probeOnly: true,
    calls: [one('https://api.binance.com/api/v3/ticker/bookTicker?symbol=USDCUSDT', ['USDC/USDT'], (j) => [P('USDC/USDT', j.bidPrice, j.askPrice)])] },
];

export const COLLECTED = VENUES.filter((v) => !v.probeOnly).map((v) => v.id);
export const byId = Object.fromEntries(VENUES.map((v) => [v.id, v]));

// Which venues each collector attempts every run. Decided from egress results (README "Venue split"); every 30 minutes the
// Cloudflare Worker also re-probes the venues it normally skips, so a changed block is noticed.
//   cfw skips: binance (HTTP 403 from every Cloudflare location tested), bitget (403), okx (HTTP 429 on most runs: shared Cloudflare IPs).
//   gha skips: bybit (CloudFront geo-block, HTTP 403, from GitHub runners).
export const ASSIGN = {
  cfw: ['bybit', 'coinbase', 'kraken', 'gate', 'kucoin', 'mexc', 'htx', 'bitstamp', 'bitfinex', 'cryptocom', 'upbit'],
  gha: COLLECTED.filter((id) => id !== 'bybit'),
};


// --- collection consent flag ---------------------------------------------------------------------------------------
// COLLECT_BLOCKED_VENUES (Worker variable / workflow env): venues that are NOT requested at all (no price, candle, probe or re-probe)
// until written consent exists. Fail closed: missing or empty => the default list below. Re-enable only by setting an explicit list,
// e.g. COLLECT_BLOCKED_VENUES=none (nothing blocked) or COLLECT_BLOCKED_VENUES=coinbase.
export const DEFAULT_NOT_COLLECTED = ['coinbase', 'okx', 'kraken'];
export function notCollectedSet(raw) {
  const l = String(raw ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (l.length === 1 && l[0] === 'none') return new Set();
  return new Set(l.length ? l : DEFAULT_NOT_COLLECTED);
}
export const collectable = (ids, raw) => { const b = notCollectedSet(raw); return ids.filter((id) => !b.has(id)); };

// --- runner -------------------------------------------------------------------------------------------------------
const UA = 'StableRadar-collector/0.1 (+https://stableradar.com)';
export async function runCall(call, timeoutMs = 6000, fetchFn = fetch) {
  const t0 = Date.now();
  try {
    const r = await fetchFn(call.url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': UA, accept: 'application/json' } });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch { /* not JSON */ }
    if (!r.ok || j == null) return { ok: false, status: r.status, ms: Date.now() - t0, pairs: [], err: (r.ok ? 'not JSON: ' : 'HTTP ' + r.status + ': ') + txt.slice(0, 70).replace(/\s+/g, ' ') };
    let pairs = []; try { pairs = (call.parse(j) || []).filter((p) => p && p.pair); } catch { /* shape mismatch */ }
    const good = call.want.every((w) => pairs.some((p) => p.pair === w && p.bid && p.ask && p.ask >= p.bid * 0.9));
    return { ok: good, status: r.status, ms: Date.now() - t0, pairs, ...(good ? {} : { err: 'unexpected shape: ' + txt.slice(0, 70).replace(/\s+/g, ' ') }) };
  } catch (e) { return { ok: false, status: 0, ms: Date.now() - t0, pairs: [], err: String(e && e.message || e).slice(0, 90) }; }
}

// Runs the calls of the given venues with limited concurrency (Workers allow 6 simultaneous outgoing connections).
// Returns px: {venue: {pair: [bid, ask]}}, st: {venue: [callsOk, calls, maxMs, firstErrStatusOr0]}, calls: number of HTTP subrequests made.
export async function collectPrices(venueIds, { concurrency = 6, fetchFn = fetch, notCollected } = {}) {
  venueIds = collectable(venueIds, notCollected);   // consent guard: blocked venues are dropped before any request is built
  const jobs = []; for (const id of venueIds) for (const c of byId[id].calls) jobs.push({ id, c });
  const res = new Array(jobs.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => { while (i < jobs.length) { const k = i++; res[k] = await runCall(jobs[k].c, 6000, fetchFn); } }));
  const px = {}, st = {};
  jobs.forEach((j, k) => {
    const r = res[k], s = (st[j.id] ??= [0, 0, 0, 0]);
    s[1]++; s[2] = Math.max(s[2], r.ms);
    if (r.ok) { s[0]++; for (const p of r.pairs) (px[j.id] ??= {})[p.pair] = [p.bid, p.ask]; } else if (!s[3]) s[3] = r.status || -1;
  });
  return { px, st, calls: jobs.length, detail: res.map((r, k) => ({ venue: jobs[k].id, ok: r.ok, status: r.status, ms: r.ms, ...(r.err ? { err: r.err } : {}) })) };
}
