// The consent flag must stop requests to flagged venues in every collector path. Run: node scripts/test-consent.mjs
import { collectPrices, collectable, notCollectedSet, ASSIGN, COLLECTED } from './venues.mjs';
import { collectCandles } from './candles.mjs';
import { runEgress } from './egress-core.mjs';
const BAD = /coinbase|okx\.com|kraken/i;
const seen = [];
const fakeFetch = async (url) => { seen.push(String(url)); return new Response('{}', { status: 500 }); };
for (const raw of [undefined, '', ' , ', 'coinbase,okx,kraken']) {
  const s = notCollectedSet(raw);
  for (const v of ['coinbase', 'okx', 'kraken']) if (!s.has(v)) throw new Error('not fail-closed for ' + JSON.stringify(raw));
}
if (notCollectedSet('none').size !== 0) throw new Error('none must re-enable');
if (collectable(COLLECTED, undefined).some((id) => ['coinbase', 'okx', 'kraken'].includes(id))) throw new Error('collectable');
await collectPrices(COLLECTED, { fetchFn: fakeFetch });                    // asks for ALL venues; guard must drop the three
await collectCandles(COLLECTED, { fetchFn: fakeFetch });
await collectPrices(ASSIGN.gha, { fetchFn: fakeFetch, notCollected: '' });
if (seen.some((u) => BAD.test(u))) throw new Error('flagged venue requested: ' + seen.find((u) => BAD.test(u)));
if (!seen.length) throw new Error('nothing requested');
const before = seen.length;
await collectPrices(['coinbase'], { fetchFn: fakeFetch, notCollected: 'none' });  // explicit re-enable works
if (seen.length === before) throw new Error('re-enable via none did not work');
console.log('ok consent tests,', before, 'requests, none to coinbase/okx/kraken while flagged');
