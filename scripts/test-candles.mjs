// Fixture tests for candle field-order pitfalls. Run: node scripts/test-candles.mjs
import { CANDLES, barsInWindow } from './candles.mjs';

const by = (id, pair) => CANDLES.find((c) => c.id === id && c.pair === pair);
function expect(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) throw new Error(`${name}: got ${g} want ${w}`);
}

const m = (s) => Math.floor(s / 60);

// Binance: [openTime_ms, open, high, low, close, ...]
expect('binance', by('binance', 'USDC/USDT').parse([
  [1_796_254_740_000, '1.00101', '1.00103', '1.00100', '1.00102', '10'],
]), [[m(1_796_254_740), 1.00103, 1.001]]);

// Coinbase: [time_s, low, high, open, close, volume]
expect('coinbase', by('coinbase', 'USDT/USD').parse([
  [1_796_254_740, 0.99876, 0.99879, 0.99877, 0.99878, 100],
]), [[m(1_796_254_740), 0.99879, 0.99876]]);

// KuCoin: [time_s, open, close, high, low, vol, turnover]
expect('kucoin', by('kucoin', 'USDC/USDT').parse({
  code: '200000', data: [['1796254740', '1.0008', '1.0009', '1.0010', '1.0007', '1', '1']],
}), [[m(1796254740), 1.001, 1.0007]]);

// Gate: [time_s, quote_vol, close, high, low, open, base_vol, closed]
expect('gate', by('gate', 'USDC/USDT').parse([
  ['1796254740', '10', '1.00102', '1.00105', '1.00100', '1.00101', '10', 'true'],
]), [[m(1796254740), 1.00105, 1.001]]);

// Bitfinex: [MTS_ms, open, close, high, low, volume]
expect('bitfinex', by('bitfinex', 'USDT/USD').parse([
  [1_796_254_740_000, 1, 1.0001, 1.0002, 0.9999, 10],
]), [[m(1_796_254_740), 1.0002, 0.9999]]);

// OKX newest-first still parses
expect('okx', by('okx', 'USDC/USDT').parse({
  code: '0', data: [['1796254800000', '1.00102', '1.00103', '1.00101', '1.00103', '1', '1', '1', '0']],
}), [[m(1796254800), 1.00103, 1.00101]]);

// Window filter drops bars outside [lo, hi] and sorts
expect('window', barsInWindow([[10, 1, 1], [12, 1, 1], [11, 1, 1], [13, 1, 1]], 11, 12), [[11, 1, 1], [12, 1, 1]]);

// Reject high < low
expect('bad-hl', by('binance', 'USDC/USDT').parse([[1_796_254_740_000, '1', '0.9', '1.1', '1', '1']]), []);

console.log('ok candle fixture tests', CANDLES.length, 'calls defined');
