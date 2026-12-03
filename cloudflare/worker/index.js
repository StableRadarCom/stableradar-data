// Cloudflare Worker `sr-egress` (Workers Free): per-minute price + DEX collector, GitHub ingest, egress tester.
//   scheduled (cron "* * * * *"): collect(): venue prices (venues assigned to this provider), DEX reads every 2nd minute,
//     data-centre code every run; ONE compact D1 row per minute (table obs, key (minute,'cfw'), INSERT OR REPLACE => idempotent).
//   POST /ingest         : HMAC-signed row from the GitHub collector (one packed row per run, collector 'gha').
//   GET /api/live        : public read: latest per-venue prices + deviation bps (blocked venues filtered server-side).
//   GET /api/live/history?coin=USD1&hours=6 : public read: downsampled history (<= 24 h).
//   GET /egress          : full egress test of every venue + RPC from the Worker's current data centre (needs x-egress-key).
//   GET /latest?n=&c=    : newest n minute rows, optionally filtered by collector (needs x-egress-key).
// Free-plan limits (https://developers.cloudflare.com/workers/platform/limits/): 10 ms CPU, 50 subrequests per invocation
// (fetch AND D1 calls count), 6 simultaneous outgoing connections. Subrequests used per run are stored in the row (field n).
import { ASSIGN, COLLECTED, collectPrices, collectable, notCollectedSet } from '../../scripts/venues.mjs';
import { collectDex } from '../../scripts/dex.mjs';
import { runEgress } from '../../scripts/egress-core.mjs';
import { sign, timingSafeEqual } from '../../scripts/hmac.mjs';
import { COINS, blockedSet, buildLive, buildHistory, histPlan, histSql } from '../../scripts/live.mjs';

const RETENTION_MIN = 7 * 24 * 60;       // keep 7 days of minute rows
const INGEST_WINDOW = 12;                // reject /ingest minutes more than 12 minutes away from now
async function colo(f) { // data-centre code only (e.g. "AMS"); the IP line of the trace is discarded
  try { const t = await (await f('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(3000) })).text(); return (/^colo=(\w+)$/m.exec(t) || [])[1] || null; } catch { return null; }
}

export async function collect(env, when) {
  let n = 0; const f = (...a) => { n++; return fetch(...a); };
  const minute = Math.floor(when / 60000), mm = new Date(when).getUTCMinutes();
  const skipped = COLLECTED.filter((id) => !ASSIGN.cfw.includes(id));
  const NC = env.COLLECT_BLOCKED_VENUES;                             // consent flag: those venues are never requested (default coinbase,okx,kraken)
  const venues = collectable(mm % 30 === 7 ? COLLECTED : ASSIGN.cfw, NC);   // every 30 min re-probe the venues we normally skip (minus the flagged ones)
  const co = await colo(f);   // first, before the parallel burst: Workers allow only 6 simultaneous outgoing connections, a queued trace would hit its 3 s timeout
  const [pr, dx] = await Promise.all([
    collectPrices(venues, { fetchFn: f, notCollected: NC }),
    mm % 2 === 0 ? collectDex({ fetchFn: f }) : null,
  ]);
  const okVenues = Object.keys(pr.px).length;
  const doc = { v: 1, c: 'cfw', t: Math.floor(when / 1000), px: pr.px, st: pr.st };
  if (co) doc.colo = co;
  if (dx) { doc.dex = dx.dex; doc.dst = dx.st; }
  const ping = !!env.HC_PING_URL;
  doc.n = n + 1 + (ping ? 1 : 0);                                    // fetch subrequests + the D1 batch + optional health ping
  const ok = (okVenues >= 3 ? 1 : 0) | (dx && Object.keys(dx.dex).length ? 2 : 0);
  const stmts = [env.DB.prepare('INSERT OR REPLACE INTO obs (minute, collector, ok, doc) VALUES (?1, ?2, ?3, ?4)').bind(minute, 'cfw', ok, JSON.stringify(doc))];
  if (mm === 11) stmts.push(env.DB.prepare('DELETE FROM obs WHERE minute < ?1').bind(minute - RETENTION_MIN));
  await env.DB.batch(stmts);
  return { ok, okVenues, doc, skipped: skipped.length };
}

async function ingest(req, env) {
  if (req.method !== 'POST') return new Response('not found', { status: 404 });
  if (!env.INGEST_HMAC_KEY) return new Response('forbidden', { status: 403 });
  const body = await req.text();
  if (body.length > 120000) return new Response('forbidden', { status: 403 });
  const minute = +req.headers.get('x-minute');
  if (!Number.isInteger(minute) || Math.abs(minute - Math.floor(Date.now() / 60000)) > INGEST_WINDOW) {
    return new Response('forbidden', { status: 403 });
  }
  const expect = await sign(env.INGEST_HMAC_KEY, minute, body);
  const got = req.headers.get('x-signature') || '';
  if (!timingSafeEqual(expect, got)) return new Response('forbidden', { status: 403 });
  let p;
  try { p = JSON.parse(body); } catch { return new Response('forbidden', { status: 403 }); }
  if (p.collector !== 'gha' || !p.doc || typeof p.doc !== 'object' || p.doc.c !== 'gha') return new Response('forbidden', { status: 403 });
  // Consent guard on the write side too: even a stale or modified collector cannot store flagged venues.
  for (const id of notCollectedSet(env.COLLECT_BLOCKED_VENUES)) for (const k of ['px', 'st', 'hl', 'hst']) if (p.doc[k]) delete p.doc[k][id];
  const ok = Number.isInteger(p.ok) ? p.ok : 0;
  // One packed row per GitHub run. collector is forced to 'gha' so this path cannot overwrite cfw rows.
  await env.DB.prepare('INSERT OR REPLACE INTO obs (minute, collector, ok, doc) VALUES (?1, ?2, ?3, ?4)').bind(minute, 'gha', ok, JSON.stringify(p.doc)).run();
  return new Response('ok', { headers: { 'cache-control': 'no-store' } });
}

// ---- public read API (/api/live, /api/live/history) --------------------------------------------------------------
const memo = new Map();                                   // per-isolate micro cache: keeps D1 reads low under bursts
const memoGet = (k) => { const m = memo.get(k); return m && m.exp > Date.now() ? m.body : null; };
const memoSet = (k, body, ttlMs) => { if (memo.size > 40) memo.clear(); memo.set(k, { exp: Date.now() + ttlMs, body }); };
function corsFor(req, env) {
  const o = req.headers.get('origin'); if (!o) return {};
  const team = (env.CORS_PREVIEW_TEAM || '').replace(/[^a-z0-9-]/gi, '');
  const ok = o === 'https://stableradar.com' || o === 'https://www.stableradar.com' ||
    (team && new RegExp(`^https://stableradar(-git-[a-z0-9-]+|-[a-z0-9]{6,12})?-${team}\\.vercel\\.app$`, 'i').test(o));   // previews of project stableradar only
  return ok ? { 'access-control-allow-origin': o, vary: 'Origin' } : { vary: 'Origin' };
}
async function apiLive(req, env, u) {
  const h = { 'content-type': 'application/json; charset=utf-8', ...corsFor(req, env) };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...h, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400' } });
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('{"error":"method"}', { status: 405, headers: h });
  const blocked = blockedSet(env.DISPLAY_BLOCKED_VENUES), bkey = [...blocked].sort().join(',');
  if (u.pathname === '/api/live') {
    let body = memoGet('live|' + bkey);
    if (!body) {
      const since = Math.floor(Date.now() / 60000) - 35, q = 'SELECT minute, collector, doc FROM obs WHERE collector = ?1 AND minute >= ?2 ORDER BY minute DESC LIMIT 1';
      const [a, b] = await env.DB.batch([env.DB.prepare(q).bind('cfw', since), env.DB.prepare(q).bind('gha', since)]);   // one D1 subrequest, ~2 rows read each
      const rows = [...a.results, ...b.results].map((r) => ({ collector: r.collector, minute: r.minute, doc: JSON.parse(r.doc) }));
      body = JSON.stringify(buildLive(rows, { blocked })); memoSet('live|' + bkey, body, 20000);
    }
    return new Response(req.method === 'HEAD' ? null : body, { headers: { ...h, 'cache-control': 'public, max-age=30, s-maxage=45' } });
  }
  // /api/live/history
  const coin = (u.searchParams.get('coin') || '').toUpperCase(), h0 = Math.floor(+u.searchParams.get('hours') || 6), hours = h0 <= 1 ? 1 : h0 <= 6 ? 6 : 24;   // 3 cache keys per coin only (1 / 6 / 24 h)
  if (!COINS.includes(coin)) return new Response(JSON.stringify({ error: 'coin must be one of ' + COINS.join(',') }), { status: 400, headers: h });
  const k = `hist|${coin}|${hours}|${bkey}`; let body = memoGet(k);
  if (!body) {
    const plan = histPlan(coin, hours, blocked), minute = Math.floor(Date.now() / 60000) - hours * 60;
    const { results } = await env.DB.prepare(histSql(plan)).bind(minute, plan.step).all();
    body = JSON.stringify(buildHistory(coin, hours, results, plan)); memoSet(k, body, 120000);
  }
  return new Response(req.method === 'HEAD' ? null : body, { headers: { ...h, 'cache-control': 'public, max-age=60, s-maxage=300' } });
}

export default {
  async scheduled(event, env, ctx) {
    const r = await collect(env, event.scheduledTime);
    // Optional dead-man's-switch ping (Healthchecks.io style): success only when >= 3 venues answered; /fail otherwise.
    if (env.HC_PING_URL) ctx.waitUntil(fetch(env.HC_PING_URL + (r.okVenues >= 3 ? '' : '/fail'), { signal: AbortSignal.timeout(3000) }).catch(() => {}));
  },
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === '/api/live' || u.pathname === '/api/live/history') return apiLive(req, env, u);
    if (u.pathname === '/ingest') return ingest(req, env);           // HMAC, not the egress key
    if (!env.EGRESS_KEY || req.headers.get('x-egress-key') !== env.EGRESS_KEY) return new Response('not found', { status: 404 });
    const hdr = { 'cache-control': 'no-store' };
    if (u.pathname === '/egress') {
      const f = (...a) => fetch(...a);
      const [doc, c] = await Promise.all([runEgress('cloudflare-workers', { trigger: 'http', colo_request: req.cf?.colo || null }, 6, env.COLLECT_BLOCKED_VENUES), colo(f)]);
      doc.colo = c; doc.subrequests += 1; return Response.json(doc, { headers: hdr });
    }
    if (u.pathname === '/latest') {
      const k = Math.min(Math.max(+u.searchParams.get('n') || 3, 1), 30);
      const c = u.searchParams.get('c');
      const q = (c === 'gha' || c === 'cfw')
        ? env.DB.prepare('SELECT minute, collector, ok, doc FROM obs WHERE collector = ?1 ORDER BY minute DESC LIMIT ?2').bind(c, k)
        : env.DB.prepare('SELECT minute, collector, ok, doc FROM obs ORDER BY minute DESC LIMIT ?1').bind(k);
      const { results } = await q.all();
      return Response.json(results.map((r) => ({ ...r, doc: JSON.parse(r.doc) })), { headers: hdr });
    }
    return new Response('not found', { status: 404 });
  },
};
