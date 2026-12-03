// Runs the egress test on a GitHub Actions runner and writes egress/github-<UTC>.json (UTC, no colons: YYYYMMDDTHHMMSSZ).
// usage: node scripts/egress.mjs [outdir=egress] [--latest]   (--latest also writes github-latest.json)
import fs from 'node:fs';
import path from 'node:path';
import { runEgress } from './egress-core.mjs';
const outdir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'egress';
const doc = await runEgress('github-actions', {
  runner: { os: process.env.RUNNER_OS || null, image: process.env.ImageOS || null, event: process.env.GITHUB_EVENT_NAME || null, run_id: process.env.GITHUB_RUN_ID || null, node: process.version },
}, 6, process.env.COLLECT_BLOCKED_VENUES);
fs.mkdirSync(outdir, { recursive: true });
const stamp = doc.utc.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const file = path.join(outdir, `github-${stamp}.json`);
fs.writeFileSync(file, JSON.stringify(doc, null, 1) + '\n');
if (process.argv.includes('--latest')) fs.writeFileSync(path.join(outdir, 'github-latest.json'), JSON.stringify(doc, null, 1) + '\n');
console.log('wrote', file);
console.log(`venues ok ${doc.summary.venues_ok}/${doc.summary.venues_total}, rpc ok ${doc.summary.rpc_ok}/${doc.summary.rpc_total}`);
for (const r of doc.results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.kind.padEnd(5)} ${r.id.padEnd(34)} ${String(r.status).padEnd(4)} ${String(r.ms).padStart(5)} ms ${r.err ? '| ' + r.err : ''}`);
// The test itself must not fail the job because a venue blocks us (that is the answer). Fail only if nothing worked at all (script broken).
if (doc.summary.venues_ok + doc.summary.rpc_ok === 0) process.exitCode = 2;
