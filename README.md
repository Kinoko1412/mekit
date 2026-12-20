# MEkit Sponsor

![MEkit Sponsor live page](docs/img/site.jpg)

Live page: https://kinoko1412.github.io/mekit/

**Your users' first transactions, paid for by your app — once per verified human.**

*For ME Network app developers.* Repo: https://github.com/Kinoko1412/mekit · Judges: start with [JUDGES.md](JUDGES.md) (5-minute check) · demo video [MEkit-Sponsor-demo.mp4 (3:16)](https://github.com/Kinoko1412/mekit/releases/download/v1.0-harbor/MEkit-Sponsor-demo.mp4) · deck [`deck/MEkit-Sponsor-deck.pdf`](deck/MEkit-Sponsor-deck.pdf) · live page: https://kinoko1412.github.io/mekit/ (no wallet needed; or run locally: `cd apps/site && node build.mjs && npx serve dist`).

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
- **Optional per-period cap.** `period: { secs, limit }` wraps the grant in the native `PeriodicAllowance`, so a script or a stolen key can spend at most `limit` per period instead of the whole per-person budget at once. The chain enforces it, not the app.
- **Any app, one transaction.** The Sponsor Registry contract opens a vault for any app in one `CreateVault` call (the caller owns it) and answers "which vaults would sponsor this wallet?" with one query.

> Status: working on ME testnet (`mechain_400-1`). See [JUDGES.md](JUDGES.md) for a 5-minute check and [docs/VERIFIED.md](docs/VERIFIED.md) for every on-chain transaction. The Sponsor Registry (`me1wwtnj3383z8ea8yjjfrjenmakuklew9xyfg0d2yv485u0a8d720qxgqrzg`) and the per-period cap are unit-tested and ran on testnet: three demo vaults (all opened by our own test key, standing in for three apps) were opened through it, and a capped vault paid for two transactions and the chain refused the third the same day.

## What's in the repo

| Path | What it is |
|---|---|
| [`contracts/sponsor-vault`](contracts/sponsor-vault) | The CosmWasm contract (Rust). 16 unit tests with a mocked ME ID query. Reviewed adversarially; fixes are in v3/v4 (see [docs/VERIFIED.md](docs/VERIFIED.md)). |
| [`contracts/sponsor-registry`](contracts/sponsor-registry) | Opens a vault for any app in one transaction, lists vaults, and answers `sponsors_for { user }`. 6 unit tests. |
| [`contracts/guestbook`](contracts/guestbook) | A tiny demo app: a new user's first, sponsored transaction is signing it. |
| [`evidence`](evidence) | Every on-chain claim, and `verify.mjs`, which re-checks them all against the public chain. |
| [`packages/sponsor`](packages/sponsor) | JS SDK (`checkEligibility`, `requestSponsor`, `sponsoredClient`; for the registry `createVault`, `sponsorsFor`, `listVaults`, `vaultFromEvents`) and a tiny relayer service. 13 tests. |
| [`apps/site`](apps/site) | Live demo page: vault balance, people sponsored, check any wallet, on-chain evidence. No wallet needed. |
| [`packages/me-kit`](packages/me-kit) | Zero-dependency helpers used by the above: `me1`/`0x` address conversion, ME ID lookup with sub-account fallback, explorer links. |

## How an app uses it

**1. Deploy a vault and fund it** (once; or open one through the registry, see [below](#open-your-own-vault-registry)):

```bash
cd packages/sponsor && npm install
node scripts/deploy.mjs ../../contracts/sponsor-vault/artifacts/sponsor_vault.wasm 1   # 1 MEC deposit
```

Instantiate options: `app_name`, `per_human` (umec), `grant_secs` (default 7 days), `allowed_messages` (default: contract calls only; cannot be empty), `min_kyc_level` (1–5, default 1), `relayers` (addresses allowed to request grants besides the admin and the user), `period` (optional per-period cap, below).

**Per-period cap (optional).** Without it, a user can spend the whole `per_human` budget in one burst. With it, each grant is a native `PeriodicAllowance` inside the usual `AllowedMsgAllowance`: at most `limit` umec of fees per `secs`, the total still capped by `per_human` and the expiry.

```json
{ "app_name": "My app", "per_human": "200000", "grant_secs": 604800,
  "period": { "secs": 86400, "limit": "25000" } }
```

That is 0.002 MEC per person for a week, at most 0.00025 MEC of it per day (about two transactions at the 0.0001 MEC minimum fee). `secs` must be between 60 and `grant_secs`; `limit` must be above 0 and at most `per_human`. The admin can change or remove the cap for future grants with `update_config { period }` / `update_config { clear_period: true }`; grants already issued keep the cap they were given.

**Install the SDK** (not on npm yet): `git clone https://github.com/Kinoko1412/mekit && npm install ./mekit/packages/sponsor`.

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

## Open your own vault (Registry)

Instead of uploading and instantiating the vault yourself, call the Sponsor Registry (`me1wwtnj3383z8ea8yjjfrjenmakuklew9xyfg0d2yv485u0a8d720qxgqrzg` on testnet, vault code `224`). One `CreateVault` transaction instantiates a vault from the registry's vault code; the caller becomes both the vault's admin and its wasm admin (the only one who can migrate it), and the MEC attached becomes its first deposit.

Why one vault per app, not one shared vault: `x/feegrant` allows only one allowance per (granter, grantee) pair. If apps shared a vault, the grant one app gave a user would block every other app from sponsoring that user.

```js
import { createVault, sponsorsFor, listVaults } from '@mekit/sponsor'

// client: a SigningCosmWasmClient for `sender`, who becomes the vault's admin
const { vault, txHash } = await createVault({
  client, sender, registry,
  config: { app_name: 'My app', per_human: '200000', grant_secs: 604800,
            relayers: [relayerAddress], period: { secs: 86400, limit: '25000' } },
  funds: [{ denom: 'umec', amount: '100000000' }],   // 1 MEC first deposit
})

// Which listed vaults would pay for this wallet right now? (read-only, over REST)
const offers = await sponsorsFor({ registry, user })  // [{ vault, app_name, check }]

const { total, vaults } = await listVaults({ registry, limit: 30 })
```

`config` is the vault's instantiate message (above); its `admin` is ignored. `createVault` reads the new address from the transaction events (`vaultFromEvents(events, registry)` does the same for a transaction you broadcast yourself). `sponsorsFor` asks each listed vault's own `check` query and returns only the eligible ones, one page (default 10, at most 30) per call; page on with `startAfter`.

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

Sponsor Registry:

| Execute | Who | What |
|---|---|---|
| `create_vault { vault, label? }` | anyone | Instantiate a vault (the caller is its admin and wasm admin; attached MEC is the first deposit) and list it. |
| `delist { vault }` | the vault's creator or the registry owner | Remove the listing. The vault itself keeps working. |
| `set_vault_code { code_id }`, `set_owner { owner }` | registry owner | Point new vaults at a newer vault code; hand over the registry. |

| Query | Returns |
|---|---|
| `vaults { start_after?, limit? }`, `vaults_by_creator { creator }` | Listed vaults: address, creator, app name, code id, creation time. |
| `sponsors_for { user, main?, start_after?, limit? }` | The vaults in this page whose `check` says eligible, with each check; a vault that fails to answer is skipped. |

## Honest limits

- Testnet ME IDs come from the faucet without real KYC. The contract reads them with the same chain query it would use on mainnet, where the ME ID is a real KYC result.

- The user's wallet must let the app set `fee.granter`. CosmJS-based wallets and signers can. Whether the ME Pass mini-app bridge (`sendAuthSign`, which documents a `feePayer` field) can use a vault grant is **not verified yet**.
- ME ID is checked through the Stargate query ME Hub whitelists for contracts (`/metaearth.did.Query/Did`). Sub-accounts are resolved by passing the main account, which the contract then checks against the chain, because the sub-account lookup is not on the whitelist.
- One grant per human **per vault**. Two different apps can each sponsor the same person once. That is intended: each app pays for its own users.
- The admin is trusted for operations: it can pause the vault, change settings for future grants and withdraw unreserved funds. The vault's own `withdraw` cannot touch money reserved for active grants. That guarantee holds only while the code stays the same: whoever holds the vault's **wasm admin** can migrate it to new code. Our testnet vaults still have a wasm admin (our test key); an app that wants the guarantee to be absolute clears it with `MsgClearAdmin` after `CreateVault`.
- A grant reserves the full per-person budget until it expires or is pruned, even if the user spends only part of it. That is conservative by design.
- "One per human" is only as strong as ME ID itself: whether one person can hold two ME IDs, and what each KYC level requires, is up to ME Network. The vault lets each app choose its minimum KYC level.
- The registry lists any vault opened through it; a listing is not an endorsement of the app. `sponsors_for` checks one page of vaults per call, so a wallet's full answer can take several calls once many vaults are listed.
- A per-period cap limits how fast a grant can be spent, not who gets one: the one-per-human rule is unchanged.
- Testnet only so far.

## Build and test

```bash
# contract (Rust 1.81 for wasmvm 1.4 compatibility; Windows users: set CARGO_TARGET_DIR to an ASCII path)
cd contracts/sponsor-vault
cargo test
RUSTFLAGS="-C link-arg=-s" cargo +1.81.0 build --release --lib --target wasm32-unknown-unknown
npx wasm-opt -Oz --signext-lowering target/wasm32-unknown-unknown/release/sponsor_vault.wasm -o artifacts/sponsor_vault.wasm

# registry (same toolchain; depends on ../sponsor-vault)
cd contracts/sponsor-registry && cargo test

# SDK
cd packages/sponsor && npm install && npm test
```

## License

MIT
