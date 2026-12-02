# stableradar-data

Public data and collector workflows for [StableRadar](https://stableradar.com) (independent stablecoin trust radar).

> **Status: Phase 0 (egress tests).** Nothing in this repository is a live feed yet. The files in `egress/` only record which public venues and public blockchain RPC endpoints answer from GitHub's runners.

## What this data is

- **Temporary secondary-market price deviation.** Where this repository later publishes prices, it records what public exchange order books and on-chain pools showed at a given minute. It does **not** describe reserves, redemption rights, solvency or the issuer's intentions, and a price deviation on a secondary market is not evidence of any of those.
- **All timestamps are UTC** (ISO 8601 with `Z`, file names `YYYYMMDDTHHMMSSZ`). No local time zones are used anywhere.
- **StableRadar thresholds 50 / 100 / 300 bps are StableRadar's own display bands** for how far a market price is from its reference. They are not regulatory thresholds, not a rating, and not tied to any law or issuer commitment.
- **No investment advice.** The data is informational only. Nothing here is a recommendation to buy, sell or hold any asset. It may be delayed, incomplete or wrong; sources are third-party public APIs, each under its own terms.

## Layout

| Path | Purpose |
| --- | --- |
| `scripts/egress-core.mjs` | Zero-dependency probe set (9 exchange endpoints, 7 RPC endpoints), shared with the Cloudflare Worker test |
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
