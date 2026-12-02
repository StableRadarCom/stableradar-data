// Cloudflare Worker (Workers Free): Phase 0 egress test. Same probes as the GitHub runner (scripts/egress-core.mjs).
//   scheduled (cron */5): runs the probes, stores the result in D1 table `egress` if the DB binding exists (INSERT OR REPLACE by minute => idempotent).
//   GET /egress          : runs the probes now and returns JSON. Requires header `x-egress-key` equal to the secret EGRESS_KEY (else 404).
//   GET /egress/latest   : last 12 stored results (same key), from D1.
// Free-plan limits (https://developers.cloudflare.com/workers/platform/limits/): 10 ms CPU, 50 subrequests, 6 simultaneous connections.
// This run makes 16 probe subrequests + 1 trace = 17.
import { runEgress } from '../../scripts/egress-core.mjs';

async function colo() { // Cloudflare data centre code only (e.g. "FRA"); the IP line of the trace is deliberately discarded
  try { const t = await (await fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(3000) })).text(); return (/^colo=(\w+)$/m.exec(t) || [])[1] || null; } catch { return null; }
}
async function run(trigger) {
  const [doc, c] = await Promise.all([runEgress('cloudflare-workers', { trigger }), colo()]);
  doc.colo = c; return doc;
}
export default {
  async scheduled(event, env, ctx) {
    const doc = await run('cron');
    if (env.DB) {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS egress (minute INTEGER PRIMARY KEY, utc TEXT NOT NULL, venues_ok INTEGER, rpc_ok INTEGER, doc TEXT NOT NULL)').run();
      await env.DB.prepare('INSERT OR REPLACE INTO egress (minute, utc, venues_ok, rpc_ok, doc) VALUES (?1, ?2, ?3, ?4, ?5)')
        .bind(Math.floor(event.scheduledTime / 60000), new Date(event.scheduledTime).toISOString(), doc.summary.venues_ok, doc.summary.rpc_ok, JSON.stringify(doc)).run();
      await env.DB.prepare('DELETE FROM egress WHERE minute < ?1').bind(Math.floor(event.scheduledTime / 60000) - 60 * 24 * 7).run(); // keep 7 days
    }
  },
  async fetch(req, env) {
    const u = new URL(req.url);
    if (!u.pathname.startsWith('/egress') || !env.EGRESS_KEY || req.headers.get('x-egress-key') !== env.EGRESS_KEY) return new Response('not found', { status: 404 });
    if (u.pathname === '/egress') return Response.json(await run('http'), { headers: { 'cache-control': 'no-store' } });
    if (u.pathname === '/egress/latest' && env.DB) {
      const { results } = await env.DB.prepare('SELECT utc, venues_ok, rpc_ok, doc FROM egress ORDER BY minute DESC LIMIT 12').all();
      return Response.json(results.map((r) => ({ ...r, doc: JSON.parse(r.doc) })), { headers: { 'cache-control': 'no-store' } });
    }
    return new Response('not found', { status: 404 });
  },
};
