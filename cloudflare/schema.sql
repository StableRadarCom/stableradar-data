-- Cloudflare D1 (free plan: 5 GB, 100k rows written/day, 5M rows read/day). Idempotent by construction.
-- One row per (minute, collector) holds ALL coins' observations as compact JSON, Cloudflare writes one row per minute; GitHub writes one packed row per 5-minute run (~1,728 rows/day of inserts, a few percent of the free write quota).
CREATE TABLE IF NOT EXISTS obs (
  minute    INTEGER NOT NULL,          -- floor(unix_seconds / 60), UTC minute bucket
  collector TEXT    NOT NULL,          -- 'cfw' | 'gha'
  ok        INTEGER NOT NULL,          -- bitmask of input groups that succeeded this minute (price, dex, flows, depth, lend, fx)
  doc       TEXT    NOT NULL,          -- JSON: { "usd1": { "px": {...}, "dex": {...}, ... }, ... } (normalised observations, no index)
  PRIMARY KEY (minute, collector)      -- INSERT OR REPLACE => re-running a minute never duplicates
) WITHOUT ROWID;
-- On-chain events: INSERT OR IGNORE keyed by their chain identity; two collectors scanning the same blocks insert identical rows once.
CREATE TABLE IF NOT EXISTS evt (
  chain TEXT NOT NULL, tx TEXT NOT NULL, li INTEGER NOT NULL,   -- chain, tx hash, log index
  coin TEXT NOT NULL, kind TEXT NOT NULL,                       -- 'mint' | 'burn' | 'xfer_cex' | 'freeze' ...
  t INTEGER NOT NULL, amt REAL, src TEXT, dst TEXT,
  PRIMARY KEY (chain, tx, li)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS evt_coin_t ON evt (coin, t);
-- Scan cursors per chain: last block fully processed. Collectors re-scan the last 12 blocks (reorg safety); evt de-duplicates.
CREATE TABLE IF NOT EXISTS cursor (chain TEXT PRIMARY KEY, block INTEGER NOT NULL, t INTEGER NOT NULL);
-- Collector heartbeat: one row per collector, overwritten each run (used by /health and the staleness check).
CREATE TABLE IF NOT EXISTS beat (collector TEXT PRIMARY KEY, minute INTEGER NOT NULL, ok INTEGER NOT NULL, ms INTEGER);
-- Retention job (daily): keep minute rows 7 days, then keep 1 row per 5 minutes; drop evt older than 90 days.
