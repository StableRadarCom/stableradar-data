# Cloudflare egress test (Phase 0)

**Deployed** as Worker `sr-egress` (Workers Free) at `https://sr-egress.stableradar.workers.dev`, cron every 5 minutes, D1 database `sr-live` (schema in `schema.sql`, applied). `GET /egress` and `GET /egress/latest` need the `x-egress-key` header; the key is a Worker secret and is not stored in this repository.

Same probe set as the GitHub runner (`../scripts/egress-core.mjs`), run from Cloudflare's network.

## Deploy (owner-held token)
1. Owner creates an API token (see the list below) and gives it through a secure secret request; it is used only as `CLOUDFLARE_API_TOKEN` in the environment of the deploy command and never written to a file or printed.
2. `npx wrangler d1 create sr-live` (free plan, no card), paste the id into `wrangler.toml`, then `npx wrangler d1 execute sr-live --remote --file schema.sql`. (Done.)
3. `npx wrangler secret put EGRESS_KEY` (random 32+ chars; protects `GET /egress`).
4. `npx wrangler deploy`.
5. Results: `curl -H "x-egress-key: …" https://sr-egress.<subdomain>.workers.dev/egress` and, after 5 minutes of cron, `/egress/latest`.

## Minimal token permissions
Create at https://dash.cloudflare.com/profile/api-tokens → Create Custom Token. Scope all account permissions to **Default account** only; no zone permissions, no User/Global key.
- Account · **Workers Scripts** · Edit
- Account · **D1** · Edit
- Account · **Account Settings** · Read
- User · **User Details** · Read and User · **Memberships** · Read (wrangler calls these to find the account; skip them by keeping `account_id` in `wrangler.toml`, which is already set)
