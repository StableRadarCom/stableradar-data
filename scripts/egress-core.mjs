// Egress test shared by the GitHub Actions runner (Node 22) and the Cloudflare Worker (Workers runtime).
// Zero dependencies. Only public, unauthenticated, read-only endpoints. Each probe: 1 request, 6 s timeout.
// It answers one question: "does this provider's network get a usable answer from each venue / RPC?"
const UA = 'StableRadar-egress-test/0.1 (+https://stableradar.com)';
const T = 6000;

// Expected-value validators: a 200 with the wrong shape counts as a failure (silent-empty protection).
const num = (x) => Number.isFinite(Number(x)) && Number(x) > 0;
export const VENUES = [
  { id: 'binance-data-api', url: 'https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=USDCUSDT', ok: (j) => num(j.bidPrice) && num(j.askPrice) },
  { id: 'binance-api', url: 'https://api.binance.com/api/v3/ticker/bookTicker?symbol=USDCUSDT', ok: (j) => num(j.bidPrice) },
  { id: 'bybit', url: 'https://api.bybit.com/v5/market/tickers?category=spot&symbol=USDCUSDT', ok: (j) => j.retCode === 0 && num(j.result?.list?.[0]?.bid1Price) },
  { id: 'okx', url: 'https://www.okx.com/api/v5/market/ticker?instId=USDC-USDT', ok: (j) => j.code === '0' && num(j.data?.[0]?.bidPx) },
  { id: 'coinbase', url: 'https://api.exchange.coinbase.com/products/USDT-USD/ticker', ok: (j) => num(j.bid) && num(j.ask) },
  { id: 'kraken', url: 'https://api.kraken.com/0/public/Ticker?pair=USDTUSD', ok: (j) => Array.isArray(j.error) && j.error.length === 0 && Object.keys(j.result || {}).length > 0 },
  { id: 'gate', url: 'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=USDC_USDT', ok: (j) => Array.isArray(j) && num(j[0]?.highest_bid) },
  // The two venues the USD1 incident analysis depended on:
  { id: 'binance-usd1', url: 'https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=USD1USDT', ok: (j) => num(j.bidPrice) },
  { id: 'bybit-usd1', url: 'https://api.bybit.com/v5/market/tickers?category=spot&symbol=USD1USDT', ok: (j) => j.retCode === 0 && num(j.result?.list?.[0]?.bid1Price) },
];

// RPC fail-over lists from PLAN section 1 / 4.4. Probe = eth_blockNumber, then a small eth_getLogs that MUST be non-empty
// (silent-empty detection): Ethereum USDC Transfer over the last 10 blocks; BNB Chain USD1 Transfer over the last 30 blocks.
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', USD1 = '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d';
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export const RPCS = [
  ...['https://eth.drpc.org', 'https://gateway.tenderly.co/public/mainnet', 'https://rpc.mevblocker.io', 'https://ethereum-rpc.publicnode.com']
    .map((url) => ({ id: 'eth:' + new URL(url).host, url, addr: USDC, span: 10 })),
  ...['https://rpc-bsc.48.club', 'https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.binance.org']
    .map((url) => ({ id: 'bsc:' + new URL(url).host, url, addr: USD1, span: 30 })),
];

async function timed(fn) {
  const t0 = Date.now();
  try { return { ...(await fn()), ms: Date.now() - t0 }; }
  catch (e) { return { ok: false, status: 0, ms: Date.now() - t0, err: String(e && e.message || e).slice(0, 120) }; }
}

export const probeVenue = (v) => timed(async () => {
  const r = await fetch(v.url, { signal: AbortSignal.timeout(T), headers: { 'user-agent': UA, accept: 'application/json' } });
  const status = r.status; const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch { /* not JSON */ }
  if (!r.ok || !j) return { ok: false, status, err: (r.ok ? 'not JSON: ' : 'HTTP ' + status + ': ') + txt.slice(0, 80).replace(/\s+/g, ' ') };
  let good = false; try { good = !!v.ok(j); } catch { /* shape mismatch */ }
  return { ok: good, status, ...(good ? {} : { err: 'unexpected shape: ' + txt.slice(0, 80).replace(/\s+/g, ' ') }) };
});

const rpc = async (url, method, params) => {
  const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(T), headers: { 'content-type': 'application/json', 'user-agent': UA }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch { /* */ }
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status + ': ' + txt.slice(0, 80).replace(/\s+/g, ' ')), { status: r.status });
  if (!j) throw new Error('not JSON');
  if (j.error) throw new Error('rpc error: ' + String(j.error.message).slice(0, 80));
  return j.result;
};

export const probeRpc = (p) => timed(async () => {
  const head = parseInt(await rpc(p.url, 'eth_blockNumber', []), 16);
  if (!(head > 0)) return { ok: false, status: 200, err: 'bad blockNumber' };
  const to = head - 2, from = to - p.span;
  const logs = await rpc(p.url, 'eth_getLogs', [{ address: p.addr, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics: [TRANSFER] }]);
  if (!Array.isArray(logs)) return { ok: false, status: 200, head, err: 'logs not array' };
  if (logs.length === 0) return { ok: false, status: 200, head, err: 'silent empty: 0 logs where >0 expected', logs: 0 };
  return { ok: true, status: 200, head, logs: logs.length };
});

// Runs all probes with limited concurrency (Workers allow 6 simultaneous outgoing connections).
export async function runEgress(provider, extra = {}, concurrency = 6) {
  const jobs = [
    ...VENUES.map((v) => ({ kind: 'venue', id: v.id, run: () => probeVenue(v) })),
    ...RPCS.map((p) => ({ kind: 'rpc', id: p.id, run: () => probeRpc(p) })),
  ];
  const out = new Array(jobs.length); let i = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => { while (i < jobs.length) { const k = i++; out[k] = { kind: jobs[k].kind, id: jobs[k].id, ...(await jobs[k].run()) }; } }));
  const iso = new Date().toISOString();
  return {
    schema: 'stableradar-egress-1', provider, utc: iso, ...extra,
    summary: { venues_ok: out.filter((x) => x.kind === 'venue' && x.ok).length, venues_total: VENUES.length, rpc_ok: out.filter((x) => x.kind === 'rpc' && x.ok).length, rpc_total: RPCS.length },
    results: out,
  };
}
