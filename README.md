# MEkit Sponsor

**Your users' first transactions, paid for by your app — once per verified human.**

*For ME Network app developers.* Repo: https://github.com/Kinoko1412/mekit · Judges: start with [JUDGES.md](JUDGES.md) (5-minute check) · demo video `video/MEkit-Sponsor-demo.mp4` · deck [`deck/MEkit-Sponsor-deck.pdf`](deck/MEkit-Sponsor-deck.pdf) · live page: https://kinoko1412.github.io/mekit/ (no wallet needed; or run locally: `cd apps/site && node build.mjs && npx serve dist`).

A new ME Network user who has just installed a wallet holds 0 MEC, so they cannot do anything in your app until they get MEC somewhere: on mainnet that means an exchange account and a transfer, on testnet a faucet behind an email code and a slider check. Many will not come back after that detour.

Paying those first fees for them is cheap. What is hard is doing it without bots creating a thousand wallets and draining your budget. ME Network already knows which wallets belong to a verified human (ME ID), so MEkit Sponsor uses that:

```
new wallet (0 MEC) ──► Sponsor Vault contract ──► checks ME ID on chain ──► native fee grant from the vault
                                                                              │
user's first contract calls, fee_granter = vault ◄────────────────────────────┘   user pays 0
```

Terms: a **fee grant** is Cosmos' built-in way for one account to pay another account's fees (`x/feegrant`); the user's wallet just names the payer in `fee.granter`. The **relayer** is a ~100-line service the app runs that asks the vault for a grant on a user's behalf (it pays only the 0.0001 MEC call fee, never the deposit). The one prerequisite for a user is an ME ID, which ME Network issues (on testnet our demo wallet got one while holding 0 spendable MEC).

- **One grant per human, not per wallet.** The vault keys grants by ME ID. A second wallet of the same person, including the one sub-account ME allows per ME ID, is refused.
- **The rules live in the contract.** ME ID status, KYC level, per-person budget, expiry and which messages may be paid for are all enforced on chain. The vault never promises more than it holds: it counts every active grant before issuing a new one. No server holds the deposit, and only the app's approved relayer (or the user themselves) can request a grant.
- **Native, not custom.** The grant is a standard Cosmos `x/feegrant` allowance issued by the contract itself (`CosmosMsg::Stargate` → `MsgGrantAllowance`). Any CosmJS wallet flow can use it by setting `fee.granter`.
- **Self-cleaning.** Anyone can call `Prune`: an expired grant releases its reserved budget, and a grant whose ME ID was deactivated or unlinked is revoked. A lookup the contract cannot read is refused, never treated as "no ME ID".

> Status: working on ME testnet (`mechain_400-1`). See [JUDGES.md](JUDGES.md) for a 5-minute check and [docs/VERIFIED.md](docs/VERIFIED.md) for every on-chain transaction.

## What's in the repo

| Path | What it is |
|---|---|
| [`contracts/sponsor-vault`](contracts/sponsor-vault) | The CosmWasm contract (Rust). 14 unit tests with a mocked ME ID query. Reviewed adversarially; fixes are in v3/v4 (see [docs/VERIFIED.md](docs/VERIFIED.md)). |
| [`contracts/guestbook`](contracts/guestbook) | A tiny demo app: a new user's first, sponsored transaction is signing it. |
| [`evidence`](evidence) | Every on-chain claim, and `verify.mjs`, which re-checks them all against the public chain. |
| [`packages/sponsor`](packages/sponsor) | JS SDK (`checkEligibility`, `requestSponsor`, `sponsoredClient`) and a tiny relayer service. |
| [`apps/site`](apps/site) | Live demo page: vault balance, people sponsored, check any wallet, on-chain evidence. No wallet needed. |
| [`packages/me-kit`](packages/me-kit) | Zero-dependency helpers used by the above: `me1`/`0x` address conversion, ME ID lookup with sub-account fallback, explorer links. |

## How an app uses it

**1. Deploy a vault and fund it** (once):

```bash
cd packages/sponsor && npm install
node scripts/deploy.mjs ../../contracts/sponsor-vault/artifacts/sponsor_vault.wasm 1   # 1 MEC deposit
```

Instantiate options: `app_name`, `per_human` (umec), `grant_secs` (default 7 days), `allowed_messages` (default: contract calls only; cannot be empty), `min_kyc_level` (1–5, default 1), `relayers` (addresses allowed to request grants besides the admin and the user).

**Install the SDK** (not on npm yet): `npm install ./path/to/mekit/packages/sponsor`, or from git with `npm install "github:Kinoko1412/mekit#path:packages/sponsor"`.

**2. Run the relayer** (pays the 10,000 umec = 0.0001 MEC minimum fee per `Sponsor` call; it never touches the deposit):

```bash
RELAYER_MNEMONIC="..." VAULT=me1... node src/relayer.js
```

**3. In your app:**

```js
import { checkEligibility, requestSponsor, sponsoredClient } from '@mekit/sponsor'

const check = await checkEligibility({ vault, user })        // free; tells you why not, in words
if (check.eligible) await requestSponsor({ relayerUrl, user }) // vault issues the fee grant

const app = await sponsoredClient(signer, vault)             // every execute() is paid by the vault
await app.execute(myContract, { mint: {} })
```

`check.code` is one of `ok`, `no_me_id`, `not_linked`, `inactive`, `kyc_too_low`, `already_sponsored`, `revoked`, `vault_empty`, `paused`, so the app can show the right next step (e.g. "verify your ME ID in ME Pass first").

## Contract interface

| Execute | Who | What |
|---|---|---|
| `sponsor { user, main? }` | admin, relayers, or `user` | Check ME ID (pass `main` when `user` is the sub-account) and issue the grant. |
| `prune { user }` | anyone | Close an expired grant (frees its budget) or revoke one whose ME ID is no longer active or linked. |
| `fund {}` | anyone | Add MEC. |
| `revoke { user }`, `withdraw { amount, to? }`, `update_config { … }` | admin | Operations. `withdraw` cannot touch budget reserved for active grants. |

| Query | Returns |
|---|---|
| `check { user, main? }` | `eligible`, `code`, `reason`, masked ME ID, KYC level: a dry run of `sponsor`. |
| `grant { user }`, `stats {}`, `config {}` | Grant record (`active` / `expired` / `revoked`), totals incl. `committed`, settings. |

## Honest limits

- The user's wallet must let the app set `fee.granter`. CosmJS-based wallets and signers can. Whether the ME Pass mini-app bridge (`sendAuthSign`, which documents a `feePayer` field) can use a vault grant is **not verified yet**.
- ME ID is checked through the Stargate query ME Hub whitelists for contracts (`/metaearth.did.Query/Did`). Sub-accounts are resolved by passing the main account, which the contract then checks against the chain, because the sub-account lookup is not on the whitelist.
- One grant per human **per vault**. Two different apps can each sponsor the same person once. That is intended: each app pays for its own users.
- The admin is trusted for operations: it can pause the vault, change settings for future grants and withdraw unreserved funds. It cannot take money reserved for active grants.
- A grant reserves the full per-person budget until it expires or is pruned, even if the user spends only part of it. That is conservative by design.
- "One per human" is only as strong as ME ID itself: whether one person can hold two ME IDs, and what each KYC level requires, is up to ME Network. The vault lets each app choose its minimum KYC level.
- Testnet only so far.

## Build and test

```bash
# contract (Rust 1.81 for wasmvm 1.4 compatibility; Windows users: set CARGO_TARGET_DIR to an ASCII path)
cd contracts/sponsor-vault
cargo test
RUSTFLAGS="-C link-arg=-s" cargo +1.81.0 build --release --lib --target wasm32-unknown-unknown
npx wasm-opt -Oz --signext-lowering target/wasm32-unknown-unknown/release/sponsor_vault.wasm -o artifacts/sponsor_vault.wasm

# SDK
cd packages/sponsor && npm install && npm test
```

## License

MIT
