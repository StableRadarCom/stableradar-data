# stableradar-data

Public data and collector workflows for [StableRadar](https://stableradar.com) (independent stablecoin trust radar).

> **Status: collectors writing to D1.** The Cloudflare Worker collects every minute and the GitHub workflow collects every 5 minutes; both write a packed row to D1. The StableRadar site does not read this feed yet. Files in `egress/` are reachability probes; `data/latest.json` is the latest GitHub collector snapshot.

## What this data is

- **Temporary secondary-market price deviation.** Where this repository later publishes prices, it records what public exchange order books and on-chain pools showed at a given minute. It does **not** describe reserves, redemption rights, solvency or the issuer's intentions, and a price deviation on a secondary market is not evidence of any of those.
- **All timestamps are UTC** (ISO 8601 with `Z`, file names `YYYYMMDDTHHMMSSZ`). No local time zones are used anywhere.
- **StableRadar thresholds 50 / 100 / 300 bps are StableRadar's own display bands** for how far a market price is from its reference. They are not regulatory thresholds, not a rating, and not tied to any law or issuer commitment.
- **No investment advice.** The data is informational only. Nothing here is a recommendation to buy, sell or hold any asset. It may be delayed, incomplete or wrong; sources are third-party public APIs, each under its own terms.

## Collectors and venue split (14 venues defined, 11 collected, 3 coins: USDT, USDC, USD1)

Two independent collectors read the same public market-data endpoints (no API keys) with the same code (`scripts/venues.mjs`). Each attempts only the venues that answered from its own network in the egress tests (2 Dec 2026, UTC); the Cloudflare Worker re-probes the venues it normally skips every 30 minutes, and the GitHub workflow runs the egress test on manual runs and once an hour. Venues under the collection consent flag (below) are skipped everywhere, including re-probes and egress tests.

| Venue | Pairs | GitHub runner | Cloudflare Worker | Note | Site / API |
| --- | --- | --- | --- | --- | --- |
| Binance (`data-api.binance.vision`) | USDC/USDT, USD1/USDT | collects | skipped | HTTP 403 from every Cloudflare data centre sampled; `api.binance.com` returns 451 (GitHub) / 403 (Cloudflare) | shown |
| Bybit | USDC/USDT, USD1/USDT | skipped | collects | CloudFront geo-block (403) from GitHub runners; from Cloudflare it works from some data centres and 403 from others | shown |
| OKX | USDC/USDT, USD1/USDT | not collected (pending consent) | not collected (pending consent) | Cloudflare gets HTTP 429 on most runs (shared IPs); collection stopped 3 Dec 2026; only 2 Dec egress test records remain | not shown, not collected (pending consent) |
| Bitget | USDC/USDT, USD1/USDT | collects | skipped | HTTP 403 from Cloudflare | shown |
| Coinbase Exchange | USDT/USD, USD1/USD | not collected (pending consent) | not collected (pending consent) | occasional 429 from Cloudflare; collection stopped 3 Dec 2026; only 2 Dec egress test records remain | not shown, not collected (pending consent) |
| Kraken | USDT/USD, USDC/USD, USD1/USD | not collected (pending consent) | not collected (pending consent) | (collection stopped 3 Dec 2026; only 2 Dec egress test records remain | not shown, not collected (pending consent) |
| Gate | USDC/USDT, USD1/USDT | collects | collects | | shown |
| KuCoin | USDC/USDT, USD1/USDT | collects | collects | switched to live `/api/ua/v1/market/ticker?tradeType=SPOT` (3 Dec 2026) | shown |
| MEXC | USDC/USDT, USD1/USDT | collects | collects | | shown |
| HTX | USDC/USDT | collects | collects | no USD1 market listed on 2 Dec 2026 | shown |
| Bitstamp | USDT/USD, USDC/USD | collects | collects | | shown |
| Bitfinex | USDT/USD, USDC/USD | collects | collects | symbols `tUSTUSD` (USDT), `tUDCUSD` (USDC) | shown |
| Crypto.com Exchange | USDT/USD, USD1/USD | collects | collects | | shown |
| Upbit | USDT/KRW, USDC/KRW, USD1/KRW | collects | collects | quotes are KRW: a KRW/USD reference is needed before any comparison | collected only (KRW, no FX reference) |

"collects" means that provider's price collector requests the venue every run. The GitHub collector posts one packed row per run (tickers plus the last ~6 one-minute high/low candles where the venue offers them) to the Worker `POST /ingest` endpoint, HMAC-signed with the `INGEST_HMAC_KEY` secret (Worker secret and GitHub Actions secret; never in this repository). The Cloudflare collector writes directly to D1.

`node scripts/test-assign.mjs` checks that every collector covers every USD or USDT-quoted pair with at least 3 venues.

**DEX reads (cheap):** one batched `eth_call` request per chain through the public RPC fail-over lists: Curve USD1 pool balances (USD1 share), Uniswap v3 USD1/USDT and USD1/USDC prices on Ethereum, PancakeSwap v3 USD1/USDT and USD1/USDC prices on BNB Chain. The Cloudflare collector runs this every 2nd minute; the GitHub collector runs it every run.

**Storage (Cloudflare D1, free plan):** table `obs(minute, collector, ok, doc)` with a compact JSON blob, `INSERT OR REPLACE` (idempotent), 7-day retention. Cloudflare writes one row per minute (`collector='cfw'`, ~1.2 KB). GitHub writes one packed row per 5-minute run (`collector='gha'`, tickers + 1m high/low candles). About 1,440 + 288 inserts/day, plus about 1,440 retention deletes/day after day 7, well under the 100,000/day free limit. Schema in `cloudflare/schema.sql`.

**Health hooks:** both collectors send an optional dead-man's-switch ping to the URL in the `HC_PING_URL` secret (Healthchecks.io style; `/fail` appended on failure) and do nothing when it is unset.

## Read API and what the site may show

`GET https://sr-egress.stableradar.workers.dev/api/live` (and `/api/live/history?coin=USD1&hours=6`, hours 1, 6 or 24) is the public read side of D1: newest per-venue bid/ask, mid, deviation `bps = (price / peg - 1) x 10000` with peg = 1, UTC time, source venue and collector (`cfw` or `gha`). Prices quoted in USDT also carry `usd_mid` / `bps_usd`, converted with a USDT/USD reference taken only from displayed venues.

- **Displayed (10):** Binance, Bybit, Bitget, Gate, KuCoin, MEXC, HTX, Bitstamp, Bitfinex, Crypto.com.
- **Collected only, never returned by the API:** Coinbase, OKX, Kraken (withheld until written consent; list = Worker variable `DISPLAY_BLOCKED_VENUES`, filtered server-side, and the built-in default is the same three when the variable is missing) and Upbit (KRW quotes, no FX reference yet).
- Cache-Control 30-45 s (live) / 60-300 s (history); CORS only for `stableradar.com`, `www.stableradar.com` and Vercel previews of project `stableradar`.
- **Collection consent flag:** Coinbase, OKX and Kraken are also **not collected at all** until written consent exists (3 Dec 2026): `COLLECT_BLOCKED_VENUES=coinbase,okx,kraken` (Worker variable and workflow env, fail-closed default) removes them before any request is built: prices, candles, egress probes and the 30-minute re-probe. `/ingest` strips them from posted documents. Their rows were purged from D1 on 3 Dec 2026. The code paths stay: set the flag to `none` (or a shorter list) to re-enable after consent.

## Public API documentation and terms pages (collected for later legal review, not assessed)

| Venue | Public API documentation | Terms / user agreement |
| --- | --- | --- |
| Binance | https://developers.binance.com/docs/binance-spot-api-docs/faqs/market_data_only | https://www.binance.com/en/terms |
| Bybit | https://bybit-exchange.github.io/docs/v5/intro | https://www.bybit.com/en/help-center/article/Terms-of-Service |
| OKX | https://www.okx.com/docs-v5/en/ | https://www.okx.com/help/terms-of-service |
| Bitget | https://www.bitget.com/api-doc/common/intro | https://www.bitget.com/support/articles/360014944032-terms-of-use |
| Coinbase Exchange | https://docs.cdp.coinbase.com/exchange/introduction/welcome | https://www.coinbase.com/legal/market_data |
| Kraken | https://docs.kraken.com/api/ | https://www.kraken.com/legal |
| Gate | https://www.gate.com/docs/developers/apiv4/en/spot/ | https://www.gate.com/legal/user-agreement (also https://www.gate.com/docs/Gate-User-Agreement.html) |
| KuCoin | https://www.kucoin.com/docs-new/rest/ua/get-ticker (previous level-1 book: https://www.kucoin.com/docs-new/rest/spot-trading/market-data/get-ticker) | https://www.kucoin.com/legal/terms-of-use |
| MEXC | https://www.mexc.com/api-docs/spot-v3/introduction | https://www.mexc.com/terms |
| HTX | https://www.htx.com/en-us/opend/newApiPages/ | https://www.htx.com/en-in/support/360000298561/ |
| Bitstamp | https://www.bitstamp.net/api/ | https://www.bitstamp.net/terms-of-use/ |
| Bitfinex | https://docs.bitfinex.com/docs/introduction | https://www.bitfinex.com/legal/exchange/terms/ ; API terms https://www.bitfinex.com/legal/general/api-terms/ ; market data terms https://www.bitfinex.com/legal/general/market-data/ |
| Crypto.com Exchange | https://exchange-docs.crypto.com/exchange/v1/rest-ws/index.html | https://crypto.com/exchange/document/terms-of-use |
| Upbit | https://global-docs.upbit.com/ (rate limits: https://global-docs.upbit.com/reference/rate-limits) | https://upbit.com/terms |

URLs were checked for reachability or taken from search results on 2 Dec 2026; whether each page is the governing document, and whether it applies to automated public-data reads, is for the Lawyer to confirm. Public RPC providers (drpc, Tenderly, MEV Blocker, PublicNode, 48 Club) have their own terms and are not listed here.

## Layout

| Path | Purpose |
| --- | --- |
| `scripts/venues.mjs` | The 14 venues, their endpoints and parsers, the per-provider venue split (`ASSIGN`) |
| `scripts/candles.mjs` | Public 1-minute high/low candle endpoints and parsers, used by the GitHub collector |
| `scripts/collect-gha.mjs` | GitHub collector: tickers + candles + DEX, packed POST to `/ingest` |
| `scripts/live.mjs` | Read API logic: display filter, deviation maths, history downsampling (`test-live.mjs`) |
| `scripts/hmac.mjs` | HMAC-SHA256 over `minute.body` for `/ingest` |
| `scripts/dex.mjs` | Curve / Uniswap v3 / Pancake v3 reads |
| `scripts/egress-core.mjs` | Egress test (every venue call plus 7 RPC endpoints), shared with the Cloudflare Worker |
| `scripts/egress.mjs` | Runs the probes on a GitHub Actions runner, writes `egress/github-<UTC>.json` |
| `.github/workflows/collect.yml` | Self-chaining collect loop (every 5 minutes for just under 6 hours, then re-dispatch). Hourly `data/latest.json` commit. A 5-minute schedule is kept as a backup kick. |
| `data/latest.json` | Latest GitHub collector snapshot (written by the workflow) |
| `egress/` | Reachability results (JSON, one file per manual run; `github-latest.json` is overwritten hourly by the schedule) |
| `cloudflare/` | Cloudflare Worker (cron collector, `/ingest`, `/api/live`, `/egress`, `/latest`) |

## Reading an egress file

Each entry in `results[]` has `kind` (`venue` or `rpc`), `id`, `ok`, HTTP `status`, latency `ms`, and an `err` string when it failed. `ok` is true only when the response had the expected shape; an RPC that returns an empty log list where logs must exist counts as a failure (`silent empty`).

## Licence

No licence has been granted for this repository's contents yet; all rights are reserved until the owner publishes one.

## Operating rules

- Free tiers only (public-repository GitHub Actions, Cloudflare Workers Free, D1 Free). No paid add-ons.
- No secrets in this repository. The HMAC key and optional health-ping URL live only in GitHub Actions secrets and Cloudflare Worker secrets; the workflow also uses the built-in `GITHUB_TOKEN` to commit snapshots.
- Commits are authored `StableRadar <stableradar@gmail.com>`.
- GitHub disables scheduled workflows in public repositories after 60 days without repository activity; the hourly result commit keeps this repository active.

Maintained by StableRadar. Contact: stableradar@gmail.com.
