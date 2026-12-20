# MEkit Sponsor relayer (Cloudflare Worker)

A brand-new user has 0 MEC, so they cannot pay for the vault's `Sponsor` call themselves. This Worker
signs that one call for them. It is the Workers port of [`packages/sponsor/src/relayer.js`](../../packages/sponsor/src/relayer.js).

| Endpoint | What it does |
|---|---|
| `GET /health` | `{ ok, relayer, vault }` — the relayer's address and the vault it serves |
| `GET /check?user=me1…&main=me1…` | The vault's `Check` query only (free, read-only), so a page can show eligibility first |
| `POST /sponsor` `{ "user": "me1…", "main": "me1…"? }` | Address check → find main account → `Check` (refused for free with **403** + the check if not eligible) → simulate ×1.4 → execute `Sponsor` with `fee.granter = FEE_GRANTER` → `{ ...check, txhash, explorer, height }` |

Contract errors are passed through as `{ code: "chain_error", reason }` with the contract's own text
(e.g. "this ME ID was already sponsored").

## Deploy

```sh
cd apps/relayer-worker
npm install

# 1. The relayer's key (a fresh mnemonic, never reused elsewhere). It needs 0 MEC.
npx wrangler secret put RELAYER_MNEMONIC

# 2. Point it at your vault: edit wrangler.toml
#    VAULT = "me1…"            (your Sponsor Vault contract)
#    FEE_GRANTER = "me1…"      (the admin that gives this relayer a fee grant)
#    ALLOW_ORIGINS = "…"       (pages allowed to call it; IDN domains in punycode, e.g. 菇.tw -> xn--hp1a.tw)

# 3. From the FEE_GRANTER account, grant the relayer address (see GET /health) a fee allowance,
#    ideally restricted to /cosmwasm.wasm.v1.MsgExecuteContract.

# 4. Ship it
npx wrangler deploy
curl https://mekit-relay.<your-subdomain>.workers.dev/health
```

Local test: put `RELAYER_MNEMONIC` (a throwaway, unfunded one) and optionally `VAULT` in `.dev.vars`
(git-ignored), then `npx wrangler dev`. `/health`, `/check` and a `/sponsor` for an address with no
ME ID (→ `403 no_me_id`) exercise the whole path without spending anything.

## Security model

- **Hot key with 0 MEC.** The relayer holds no funds. Its gas is paid by the admin's fee grant
  (`fee.granter`), so a leaked key can at most spend what that grant allows — and the admin can
  revoke the grant at any time.
- **It only pays for one contract call.** The only transaction it ever signs is `Sponsor` on the
  configured vault. The deposit stays in the vault contract; the relayer cannot move it.
- **The contract is the gate, not this Worker.** ME ID active, KYC level and one grant per human are
  all enforced on chain. `Check` runs first as a free dry run, so ineligible requests cost nothing.
  The per-IP limit (6 `/sponsor` per minute) lives in isolate memory and is only a soft brake — it
  is deliberately not stored in KV (write quota) and not a security boundary.
- **What a stranger can do.** Calling `/sponsor` for someone else's eligible address only makes that
  person's grant start (and its clock start) earlier. The allowance is issued to *that person's*
  address; nobody else can spend it.

## Workers notes

- Uses `@cosmjs` over HTTP only (no websockets); runs under `nodejs_compat`.
- The ME testnet's nginx answers **403 to requests without a `User-Agent`**, and Workers' `fetch()`
  sends none, so every RPC and REST call sets one explicitly.
- Bundle (`wrangler deploy --dry-run --outdir dist`, `minify = true`): ~1.8 MB / ~350 KiB gzip.
