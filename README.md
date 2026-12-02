# stableradar-data

Public data and collector workflows for [StableRadar](https://stableradar.com) (independent stablecoin trust radar).

> **Status: Phase 0 (egress tests).** Nothing in this repository is a live feed yet. The files in `egress/` only record which public venues and public blockchain RPC endpoints answer from GitHub's runners.

## What this data is

- **Temporary secondary-market price deviation.** Where this repository later publishes prices, it records what public exchange order books and on-chain pools showed at a given minute. It does **not** describe reserves, redemption rights, solvency or the issuer's intentions, and a price deviation on a secondary market is not evidence of any of those.
- **All timestamps are UTC** (ISO 8601 with `Z`, file names `YYYYMMDDTHHMMSSZ`). No local time zones are used anywhere.
- **StableRadar thresholds 50 / 100 / 300 bps are StableRadar's own display bands** for how far a market price is from its reference. They are not regulatory thresholds, not a rating, and not tied to any law or issuer commitment.
- **No investment advice.** The data is informational only. Nothing here is a recommendation to buy, sell or hold any asset. It may be delayed, incomplete or wrong; sources are third-party public APIs, each under its own terms.

## Collectors and venue split (14 venues, 3 coins: USDT, USDC, USD1)

Two independent collectors read the same public market-data endpoints (no API keys) with the same code (`scripts/venues.mjs`). Each attempts only the venues that answered from its own network in the egress tests (2 Dec 2026, UTC); the other provider's venues are re-probed every 30 minutes (Cloudflare) or by the full egress test every 5 minutes (GitHub).

| Venue | Pairs | GitHub runner | Cloudflare Worker | Note |
| --- | --- | --- | --- | --- |
| Binance (`data-api.binance.vision`) | USDC/USDT, USD1/USDT | collects | skipped | HTTP 403 from every Cloudflare data centre sampled; `api.binance.com` returns 451 (GitHub) / 403 (Cloudflare) |
| Bybit | USDC/USDT, USD1/USDT | skipped | collects | CloudFront geo-block (403) from GitHub runners; from Cloudflare it works from some data centres and 403 from others |
| OKX | USDC/USDT, USD1/USDT | collects | skipped | Cloudflare gets HTTP 429 on most runs (shared IPs) |
| Bitget | USDC/USDT, USD1/USDT | collects | skipped | HTTP 403 from Cloudflare |
| Coinbase Exchange | USDT/USD, USD1/USD | collects | collects | occasional 429 from Cloudflare |
| Kraken | USDT/USD, USDC/USD, USD1/USD | collects | collects | |
| Gate | USDC/USDT, USD1/USDT | collects | collects | |
| KuCoin | USDC/USDT, USD1/USDT | collects | collects | announced replacement endpoint `/api/ua/v1/market/ticker` (technical note) |
| MEXC | USDC/USDT, USD1/USDT | collects | collects | |
| HTX | USDC/USDT | collects | collects | no USD1 market listed on 2 Dec 2026 |
| Bitstamp | USDT/USD, USDC/USD | collects | collects | |
| Bitfinex | USDT/USD, USDC/USD | collects | collects | symbols `tUSTUSD` (USDT), `tUDCUSD` (USDC) |
| Crypto.com Exchange | USDT/USD, USD1/USD | collects | collects | |
| Upbit | USDT/KRW, USDC/KRW, USD1/KRW | collects | collects | quotes are KRW: a KRW/USD reference is needed before any comparison |

"collects" in the GitHub column is the venue assignment for the GitHub collector; today the GitHub workflow runs the egress test (all venues, every 5 minutes) and the Cloudflare Worker is the only collector writing prices to D1. The GitHub price collector (posting to the Worker) is the next phase.

`node scripts/test-assign.mjs` checks that every collector covers every USD or USDT-quoted pair with at least 3 venues.

**DEX reads (cheap, every 2nd minute, Cloudflare):** one batched `eth_call` request per chain through the public RPC fail-over lists: Curve USD1 pool balances (USD1 share), Uniswap v3 USD1/USDT and USD1/USDC prices on Ethereum, PancakeSwap v3 USD1/USDT and USD1/USDC prices on BNB Chain.

**Storage (Cloudflare D1, free plan):** one row per minute per collector in `obs(minute, collector, ok, doc)` with a compact JSON blob of all venues (~1.2 KB), `INSERT OR REPLACE` (idempotent), 7-day retention. About 2,900 row writes per day against the 100,000/day free limit. Schema in `cloudflare/schema.sql`.

**Health hooks:** both collectors send an optional dead-man's-switch ping to the URL in the `HC_PING_URL` secret (Healthchecks.io style; `/fail` appended on failure) and do nothing when it is unset.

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
| KuCoin | https://www.kucoin.com/docs-new/rest/spot-trading/market-data/get-ticker | https://www.kucoin.com/legal/terms-of-use |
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
| `scripts/dex.mjs` | Curve / Uniswap v3 / Pancake v3 reads |
| `scripts/egress-core.mjs` | Egress test (every venue call plus 7 RPC endpoints), shared with the Cloudflare Worker |
| `scripts/egress.mjs` | Runs the probes on a GitHub Actions runner, writes `egress/github-<UTC>.json` |
| `.github/workflows/egress.yml` | Workflow: manual run, plus a 5-minute schedule (timing test) |
| `egress/` | Results (JSON, one file per manual run; `github-latest.json` is overwritten hourly by the schedule) |
| `cloudflare/` | Cloudflare Worker version of the same test (not deployed from here) |

## Reading an egress file

Each entry in `results[]` has `kind` (`venue` or `rpc`), `id`, `ok`, HTTP `status`, latency `ms`, and an `err` string when it failed. `ok` is true only when the response had the expected shape; an RPC that returns an empty log list where logs must exist counts as a failure (`silent empty`).

## Licence

No licence has been granted for this repository's contents yet; all rights are reserved until the owner publishes one.

## Operating rules

- Free tiers only (public-repository GitHub Actions, Cloudflare Workers Free, D1 Free). No paid add-ons.
- No secrets in this repository. The workflow uses only the built-in `GITHUB_TOKEN`.
- Commits are authored `StableRadar <stableradar@gmail.com>`.
- GitHub disables scheduled workflows in public repositories after 60 days without repository activity; the hourly result commit keeps this repository active.

Maintained by StableRadar. Contact: stableradar@gmail.com.
