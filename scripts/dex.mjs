// Cheap on-chain DEX reads: ONE batched JSON-RPC request per chain (eth_call only, public endpoints, no keys).
//  Ethereum: Curve USD1/2pool balances (share of USD1 in the pool) + Uniswap v3 USD1/USDT and USD1/USDC slot0 prices.
//  BNB Chain: PancakeSwap v3 USD1/USDT and USD1/USDC slot0 prices.
// Prices are "quote tokens per 1 USD1" from sqrtPriceX96; pool facts were verified on 2 Dec 2026 with token0()/decimals().
const UA = 'StableRadar-collector/0.1 (+https://stableradar.com)';
export const DEX_RPC = {
  ethereum: ['https://gateway.tenderly.co/public/mainnet', 'https://eth.drpc.org', 'https://rpc.mevblocker.io', 'https://ethereum-rpc.publicnode.com'],
  bsc: ['https://rpc-bsc.48.club', 'https://bsc-rpc.publicnode.com'],
};
const CURVE = '0xc09e82f81cb811db0922dd48206fc2e212322caf'; // balances(0)=USD1, balances(1)=2pool LP (both 18 decimals)
const pad = (n) => BigInt(n).toString(16).padStart(64, '0');
// v3 pools: usd1Is0 = token0 is USD1; d0/d1 = decimals of token0/token1.
const V3 = {
  ethereum: [
    { key: 'uni.eth.USD1/USDT', pool: '0x185a1ff695d30a22c19f44c6b41e2d6d1c8c1f11', usd1Is0: true, d0: 18, d1: 6 },
    { key: 'uni.eth.USD1/USDC', pool: '0x1e1dfff79d95725aaafd6b47af4fbc28d859ce28', usd1Is0: true, d0: 18, d1: 6 },
  ],
  bsc: [
    { key: 'pcs.bsc.USD1/USDT', pool: '0x9c4ee895e4f6ce07ada631c508d1306db7502cce', usd1Is0: false, d0: 18, d1: 18 },
    { key: 'pcs.bsc.USD1/USDC', pool: '0xb3f27fe82bd1e5d7458e02b543cf0c6610ffad83', usd1Is0: false, d0: 18, d1: 18 },
  ],
};
const call = (id, to, data) => ({ jsonrpc: '2.0', id, method: 'eth_call', params: [{ to, data }, 'latest'] });
async function batch(urls, calls, fetchFn, timeoutMs) {
  const errs = []; let used = 0;
  for (const u of urls) {
    used++;
    try {
      const r = await fetchFn(u, { method: 'POST', signal: AbortSignal.timeout(timeoutMs), headers: { 'content-type': 'application/json', 'user-agent': UA }, body: JSON.stringify(calls) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(); if (!Array.isArray(j) || j.length !== calls.length || j.some((x) => !x || typeof x.result !== 'string' || x.result.length < 66)) throw new Error('bad batch reply');
      return { res: Object.fromEntries(j.map((x) => [x.id, x.result])), used, host: new URL(u).host };
    } catch (e) { errs.push(new URL(u).host + ': ' + String(e.message).slice(0, 40)); }
  }
  return { res: null, used, err: errs.join(' | ') };
}
export async function collectDex({ fetchFn = fetch, timeoutMs = 5000 } = {}) {
  const out = { dex: {}, st: {}, calls: 0 };
  // Ethereum
  const ec = [call(1, CURVE, '0x4903b0d1' + pad(0)), call(2, CURVE, '0x4903b0d1' + pad(1)), ...V3.ethereum.map((p, i) => call(10 + i, p.pool, '0x3850c7bd'))];
  const e = await batch(DEX_RPC.ethereum, ec, fetchFn, timeoutMs); out.calls += e.used;
  out.st.ethereum = e.res ? [1, e.host] : [0, e.err];
  if (e.res) {
    const b0 = Number(BigInt(e.res[1]) / 10n ** 12n) / 1e6, b1 = Number(BigInt(e.res[2]) / 10n ** 12n) / 1e6;
    out.dex['curve.eth.USD1pool'] = { usd1: Math.round(b0), lp: Math.round(b1), share: +(b0 / (b0 + b1)).toFixed(5) };
    V3.ethereum.forEach((p, i) => { out.dex[p.key] = +v3usd1(p, e.res[10 + i]).toFixed(6); });
  }
  // BNB Chain
  const bc = V3.bsc.map((p, i) => call(10 + i, p.pool, '0x3850c7bd'));
  const b = await batch(DEX_RPC.bsc, bc, fetchFn, timeoutMs); out.calls += b.used;
  out.st.bsc = b.res ? [1, b.host] : [0, b.err];
  if (b.res) V3.bsc.forEach((p, i) => { out.dex[p.key] = +v3usd1(p, b.res[10 + i]).toFixed(6); });
  return out;
}
// USD1 price in the quote token (quote per 1 USD1)
function v3usd1(p, result) {
  const sqrt = BigInt('0x' + result.slice(2, 66));
  // ratio = token1 per token0 in raw units, then scale by decimals: value1/value0 = ratio * 10^(d0-d1)
  const ratio = Number((sqrt * sqrt * 10n ** 24n) / (2n ** 192n)) / 1e24 * 10 ** (p.d0 - p.d1);
  return p.usd1Is0 ? ratio : 1 / ratio;
}
