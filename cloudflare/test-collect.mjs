// Local smoke test for collect(): fake D1, real network. Run: node cloudflare/test-collect.mjs
import { collect } from './worker/index.js';
const rows = [];
const env = { DB: { prepare: (sql) => ({ bind: (...a) => ({ sql, a }) }), batch: async (s) => { rows.push(...s); } } };
const when = Date.UTC(2026, 11, 2, 23, 10, 0); // minute 10 (even => dex runs)
const r = await collect(env, when);
const row = rows[0].a;
console.log('statements', rows.length, '| minute', row[0], '| collector', row[1], '| ok mask', row[2], '| venues with data', r.okVenues);
console.log('doc bytes', row[3].length, '| subrequests n =', r.doc.n);
if (row[1] !== 'cfw' || r.doc.n > 40 || r.okVenues < 3) process.exit(1);
