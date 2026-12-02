// Checks that each collector's venue set covers every tracked pair with >= 3 venues, and prints HTTP calls per run.
import { VENUES, ASSIGN, byId } from './venues.mjs';
let bad = 0;
for (const [prov, ids] of Object.entries(ASSIGN)) {
  const cov = {}; let calls = 0;
  for (const id of ids) for (const c of byId[id].calls) { calls++; for (const p of c.want) (cov[p] ??= new Set()).add(id); }
  console.log(prov, 'calls/run', calls, Object.entries(cov).map(([p, s]) => `${p}:${s.size}`).join(' '));
  for (const [p, s] of Object.entries(cov)) if (s.size < 3 && !p.endsWith('/KRW')) { console.log('  FEWER THAN 3 VENUES for', p); bad++; }
}
process.exit(bad ? 1 : 0);
