#!/bin/bash
# Long-running GitHub collector: ingest every INTERVAL seconds until LIMIT_SEC, then the workflow re-dispatches.
# Never prints secrets. A failed ingest does not stop the loop (the next cycle retries; the health check gets /fail).
set -u
INTERVAL="${INTERVAL:-300}"
LIMIT_SEC="${LIMIT_SEC:-20700}"   # 5 h 45 m, leaves room under the 6 h job cap for the re-dispatch step
mkdir -p data
ok=0; fail=0; iter=0
start=$SECONDS
while :; do
  iter=$((iter + 1))
  t0=$SECONDS
  if node scripts/collect-gha.mjs --out data/latest.json --ingest | tee -a collect.log; then
    ok=$((ok + 1))
    if [ -n "${HC_PING_URL:-}" ]; then curl -fsS -m 10 --retry 3 -o /dev/null "$HC_PING_URL" || true; fi
  else
    fail=$((fail + 1))
    echo "collect iteration $iter failed" >&2
    if [ -n "${HC_PING_URL:-}" ]; then curl -fsS -m 10 --retry 3 -o /dev/null "$HC_PING_URL/fail" || true; fi
  fi
  # One data/latest.json commit per UTC hour (keeps the public-repo schedule from being auto-disabled). Does not touch egress/.
  hour=$(date -u +%H)
  if [ -f data/latest.json ] && [ "$(date -u +%M)" -lt 6 ] && [ "${DID_HOUR:-}" != "$hour" ]; then
    DID_HOUR=$hour
    git config user.name "StableRadar"
    git config user.email "stableradar@gmail.com"
    git add data/latest.json
    if ! git diff --cached --quiet; then
      git commit -m "collect: $(date -u +%Y-%m-%dT%H:%MZ) (loop)" || true
      git push || (git pull --rebase && git push) || true
    fi
  fi
  [ $((SECONDS - start)) -ge "$LIMIT_SEC" ] && break
  used=$((SECONDS - t0))
  wait=$((INTERVAL - used))
  [ "$wait" -gt 0 ] && sleep "$wait"
done
echo "loop done ok=$ok fail=$fail iterations=$iter elapsed=$((SECONDS - start))s"
[ "$ok" -gt 0 ]
