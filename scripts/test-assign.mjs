// Coverage report per collector with the consent flag applied (venues without consent are not requested).
// Fails only when a USD/USDT-quoted pair has no venue at all; prints a warning below 3 venues.
import { ASSIGN, byId, collectable } from './venues.mjs';
let bad = 0;
for (const [prov, ids0] of Object.entries(ASSIGN)) {
  const ids = collectable(ids0, process.env.COLLECT_BLOCKED_VENUES);
  const cov = {}; let calls = 0;
  for (const id of ids) for (const c of byId[id].calls) { calls++; for (const p of c.want) (cov[p] ??= new Set()).add(id); }
  console.log(prov, 'calls/run', calls, Object.entries(cov).map(([p, s]) => `${p}:${s.size}`).join(' '));
  for (const [p, s] of Object.entries(cov)) if (s.size < 3 && !p.endsWith('/KRW')) console.log('  note: fewer than 3 venues for', p, '(' + [...s].join(',') + ')');
  for (const p of ['USDT/USD', 'USDC/USDT', 'USD1/USDT']) if (!cov[p]) { console.log('  MISSING pair', p); bad++; }
}
process.exit(bad ? 1 : 0);
