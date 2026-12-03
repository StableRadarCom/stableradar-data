// GitHub Actions price collector.
// Gathers tickers for every venue assigned to GitHub (Binance, Bitget, OKX and the others GitHub can reach)
// plus the last ~6 one-minute high/low candles where the venue offers them, and a cheap DEX snapshot.
// Packs everything into one document and, with --ingest, POSTs it to the Worker /ingest endpoint
// signed HMAC-SHA256 over `${minute}.${body}`. Never logs the HMAC key or the signature.
// usage: node scripts/collect-gha.mjs [--out data/latest.json] [--ingest]
import fs from 'node:fs';
import path from 'node:path';
import { ASSIGN, collectPrices, collectable } from './venues.mjs';
import { collectCandles } from './candles.mjs';
import { collectDex } from './dex.mjs';
import { sign } from './hmac.mjs';

const ingest = process.argv.includes('--ingest');
const outIdx = process.argv.indexOf('--out');
const out = outIdx >= 0 ? process.argv[outIdx + 1] : null;

const t0 = Date.now();
const minute = Math.floor(t0 / 60000);
const NC = process.env.COLLECT_BLOCKED_VENUES;   // consent flag: venues listed (default coinbase,okx,kraken) are not requested at all
const venues = collectable(ASSIGN.gha, NC);
const [pr, candles, dx] = await Promise.all([
  collectPrices(venues, { notCollected: NC }),
  collectCandles(venues, { windowMin: 6, now: t0, notCollected: NC }),
  collectDex(),
]);
const okVenues = Object.keys(pr.px).length;
const doc = { v: 1, c: 'gha', t: Math.floor(t0 / 1000), px: pr.px, st: pr.st, hl: candles.hl, hst: candles.st };
if (dx) { doc.dex = dx.dex; doc.dst = dx.st; }
if (process.env.GITHUB_RUN_ID) doc.run = String(process.env.GITHUB_RUN_ID);
if (process.env.GITHUB_EVENT_NAME) doc.event = String(process.env.GITHUB_EVENT_NAME);
doc.n = pr.calls + candles.calls + (dx ? dx.calls : 0);
const ok = (okVenues >= 3 ? 1 : 0) | (dx && Object.keys(dx.dex).length ? 2 : 0);
const payload = { collector: 'gha', ok, doc };
const body = JSON.stringify(payload);

if (out) {
  const dir = path.dirname(out);
  if (dir && dir !== '.') fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ minute, utc: new Date(t0).toISOString(), ...payload }, null, 1) + '\n');
}

const candleVenues = Object.keys(candles.hl).length;
const dexN = dx ? Object.keys(dx.dex).length : 0;
console.log(`GHA collect minute ${minute} utc ${new Date(t0).toISOString()} venues ${okVenues}/${venues.length} candleVenues ${candleVenues} dex ${dexN} calls ${doc.n} elapsed_ms ${Date.now() - t0} bytes ${body.length}`);
for (const id of venues) {
  const s = pr.st[id] || [0, 0, 0, 0];
  const hs = candles.st[id];
  const pairs = pr.px[id] ? Object.keys(pr.px[id]).join(',') : '-';
  const hlN = candles.hl[id] ? Object.values(candles.hl[id]).reduce((n, a) => n + a.length, 0) : 0;
  const mark = s[0] && s[0] === s[1] ? 'OK  ' : 'FAIL';
  console.log(`${mark} ${id.padEnd(12)} ticker ${s[0]}/${s[1]} ${String(s[2]).padStart(4)}ms${s[3] ? ' st=' + s[3] : ''} pairs ${pairs} candles ${hs ? `${hs[0]}/${hs[1]} ${hlN} bars` : 'n/a'}`);
}

if (ingest) {
  const url = process.env.INGEST_URL;
  const key = process.env.INGEST_HMAC_KEY;
  if (!url || !key) { console.error('INGEST_URL or INGEST_HMAC_KEY is not set'); process.exit(2); }
  const sig = await sign(key, minute, body);
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-minute': String(minute),
          'user-agent': 'StableRadar-collector/0.1 (+https://stableradar.com)',
          'x-signature': sig,
        },
        body,
        signal: AbortSignal.timeout(15000),
      });
      const txt = await r.text();
      if (r.ok) { console.log('ingest', r.status, txt.slice(0, 80)); lastErr = null; break; }
      lastErr = `HTTP ${r.status} ${txt.slice(0, 80)}`;
      if (r.status > 0 && r.status < 500) break;
    } catch (e) { lastErr = String(e && e.message || e).slice(0, 120); }
  }
  if (lastErr) { console.error('ingest failed', lastErr); process.exit(3); }
}

if (okVenues < 3) process.exitCode = 4;
