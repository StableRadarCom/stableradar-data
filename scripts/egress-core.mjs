// Egress test shared by the GitHub Actions runner (Node 22) and the Cloudflare Worker (Workers runtime).
// Zero dependencies. Only public, unauthenticated, read-only endpoints. Each probe: 1 request, 6 s timeout.
// It answers one question: "does this provider's network get a usable answer from each venue / RPC?"
import { VENUES, collectPrices, collectable } from './venues.mjs';
const UA = 'StableRadar-egress-test/0.1 (+https://stableradar.com)';
const T = 6000;

// Venue probes come from venues.mjs (same calls the collectors make, so the test measures the real thing).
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

// Runs all venue calls (collectPrices) and all RPC probes. Per venue: ok only if EVERY call of that venue returned the expected pairs.
export async function runEgress(provider, extra = {}, concurrency = 6, notCollected) {
  const t0 = Date.now();
  const ids = collectable(VENUES.map((v) => v.id), notCollected);   // venues without consent are not probed either
  const [prices, rpcs] = await Promise.all([
    collectPrices(ids, { concurrency, notCollected }),
    (async () => { const out = new Array(RPCS.length); let i = 0; await Promise.all(Array.from({ length: 2 }, async () => { while (i < RPCS.length) { const k = i++; out[k] = { kind: 'rpc', id: RPCS[k].id, ...(await probeRpc(RPCS[k])) }; } })); return out; })(),
  ]);
  const venues = ids.map((id) => {
    const ds = prices.detail.filter((d) => d.venue === id);
    const bad = ds.find((d) => !d.ok);
    return { kind: 'venue', id, ok: !bad, status: bad ? bad.status : 200, ms: Math.max(...ds.map((d) => d.ms)), calls: ds.length, calls_ok: ds.filter((d) => d.ok).length, ...(bad ? { err: bad.err } : {}) };
  });
  const results = [...venues, ...rpcs];
  return {
    schema: 'stableradar-egress-2', provider, utc: new Date().toISOString(), ...extra, elapsed_ms: Date.now() - t0,
    subrequests: prices.calls + RPCS.length * 2,   // each RPC probe = eth_blockNumber + eth_getLogs
    summary: { venues_ok: venues.filter((x) => x.ok).length, venues_total: venues.length, rpc_ok: rpcs.filter((x) => x.ok).length, rpc_total: rpcs.length },
    results,
  };
}
