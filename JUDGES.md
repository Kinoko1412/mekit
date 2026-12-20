# For judges: check this project in 5 minutes

Repo: https://github.com/Kinoko1412/mekit · Live demo: https://kinoko1412.github.io/mekit/ · Demo video (3:16): https://github.com/Kinoko1412/mekit/releases/download/v1.0-harbor/MEkit-Sponsor-demo.mp4 · Deck: [deck/MEkit-Sponsor-deck.pdf](deck/MEkit-Sponsor-deck.pdf)

**One sentence:** an app deposits MEC into a contract; the contract checks a new user's ME ID on chain and gives them a native fee grant, **one per verified human**, so their first transactions cost them nothing and bots can't farm the budget.

## 1. See it live (no wallet, 1 minute)

Open the demo page, https://kinoko1412.github.io/mekit/ (or locally: `cd apps/site && node build.mjs && npx serve dist`; it reads the live chain, no wallet needed) and:

- watch the **live vault panel**: balance, people sponsored, budget per person, all read from the chain every few seconds;
- press **"Try a verified ME ID"**: the contract's own `check` query answers *eligible*, with the masked ME ID and KYC level;
- press **"Already sponsored (our demo user)"**: the wallet that made the demo's first sponsored transaction is refused a second grant;
- press **"Wallet with no ME ID"**: it answers *no ME ID*, in plain words, with what the app should tell the user;
- scroll to **Claim your gas** (new in v5): paste an `me1…` address, or connect Meta Earth Wallet if you have it, and press **Check**. Our hosted relayer (a Cloudflare Worker at `relay.菇.tw` whose key holds 0 MEC) asks vault A's contract; if you are eligible, **Claim** has the relayer send `Sponsor` for you and the page then shows your grant **read live from the chain**. If you hold a verified ME ID, you can claim your own grant here. The demo button shows an already-claimed human and its live grant; the other shows a wallet with no ME ID being refused. (The relayer's real claim is evidence row `v5-web-relayer`.) Honest limit: your first fee-free transaction needs a wallet that can set a fee granter; whether Meta Earth Wallet can is unverified, and the SDK does it today;
- scroll to **Registry** (new in v5): the three demo vaults opened through the registry (all by our own test key, standing in for three apps), each with its per-person budget and daily cap, and a box that asks the registry which vaults would pay for any wallet;
- scroll to **Guestbook**: the first sponsored signature, from a wallet with 0 spendable MEC (its only MEC is 1 MEC staked when its testnet ME ID was issued, which cannot pay fees); the chain records the fee as spent from the vault.

**Do it yourself, from a brand-new wallet (optional):** `cd packages/sponsor && npm install && node scripts/try-it.mjs`. It makes a fresh testnet key and asks vault A about it (the answer will be *no ME ID*). Get a testnet ME ID for the printed address, then run it again: our hosted relayer gets you a grant, and your first transaction (a guestbook signature) is paid by the vault while your MEC balance stays 0. Steps 2–3 run the same SDK calls as evidence rows `v5-web-relayer` and `v4-first-tx`; we have not run them end to end from a judge's fresh wallet, because that needs a new ME ID.

## 2. Re-check every on-chain claim (1 minute)

```bash
node evidence/verify.mjs
```

No keys, no install. It fetches each transaction listed in [`evidence/testnet.json`](evidence/testnet.json) from the public ME testnet REST endpoint. Then it checks whether each one succeeded or was refused, the refusal reason, and the events. For example, the contract issued `set_feegrant` with itself as granter. The same check runs in CI. The table with explorer links is in [docs/VERIFIED.md](docs/VERIFIED.md).

What the record shows:

| Claim | Where to look |
|---|---|
| A CosmWasm contract on ME can issue and revoke native fee grants itself | `v1-sponsor` (`set_feegrant`, granter = contract), `v1-revoke` (`revoke_feegrant`) |
| The ME ID check runs inside the contract, sub-accounts included | `v1-sponsor` events `via_sub_account=true`, `kyc_level=2` (both checked by verify.mjs; v1 shares this lookup code with v4, and v4's sponsor path is proven by `v4-sponsor`) |
| Wallets without a verified human are refused on chain | `v4-refuse-no-me-id`, `v4-refuse-not-linked` |
| It fails closed: a lookup it can't interpret is refused, not let through | `v3-refuse-no-me-id`: honestly, v3 *misread* "no ME ID" as "lookup failed"; it still refused. Our verify script caught the wrong reason; v4 fixed it (`v4-refuse-no-me-id`). See [docs/REVIEW.md](docs/REVIEW.md) |
| A brand-new user's first transaction is paid by the vault | `v4-first-tx`: fee granter = vault, user balance stays 0 |
| The same human cannot claim twice | `v4-refuse-again`: same human, second request, refused on chain |

### New: Sponsor Registry and per-period cap (v5)

> Status: unit-tested (vault 16 tests, registry 6, SDK 13) **and run on ME testnet on 2026-12-20**. Every transaction below is a row in `evidence/testnet.json`, so `node evidence/verify.mjs` (and CI) re-checks it on chain. Scripts: `packages/sponsor/scripts/registry-story.mjs` and `capped-retry.mjs`; addresses in `packages/sponsor/deployment.registry.testnet.json`.

Vault code `224` (upload `EEC322BF782AF5F29611B958442F5DD770654F766C4B09E8FA5107FFB3E772F6`), registry code `225` (upload `01B3B2F78421C71877F1AC961D4198CE5E055BCD82BB37F6523F9DA2B26E61FC`), registry `me1wwtnj3383z8ea8yjjfrjenmakuklew9xyfg0d2yv485u0a8d720qxgqrzg` (instantiate `4C3E5CE6B64B05DBE79147DFA09EEE01D274AA02E5E0713775AA2F9B17994504`).

| Claim | Where to look |
|---|---|
| Any app opens its own vault in one transaction, and owns it | three demo vaults, all opened by our test key: `v5-open-vault-a` (`6E80D0593E0934E31AB239DABDF2C8723171B52A09A7A1E7044184523177E85A` → `me1kme5lzadka7esf3x6td3p3hqr6dh45efl534h7je6g9d3thslens2cxm30`), `v5-open-vault-b` (`1191B1FEA9ED0D0917D84781B64295ABFC842AAC74AC90693D304288C1674FB8` → `me1tfsuph62pxqr2q8pl8snh5hyfm8nqp0qcsltwzx6r4fewa43wdaqnlherk`), `v5-open-vault-c` (`C6C1F33B4B00C8FAE63CBC349FE96BA5DAC8E25C9EE01519B12311B9DEBE9D47` → `me1luqzw53l2rarrfjzqy9ufmdm5f5wzdzk4zwe62zgymf45h5p7xfsf75qmn`): event `vault_listed` |
| The registry tells a wallet which vaults would pay for it | the `sponsors_for` query below, on `me1wwtnj3383z8ea8yjjfrjenmakuklew9xyfg0d2yv485u0a8d720qxgqrzg` |
| A capped grant is a native `PeriodicAllowance` | `v5-sponsor-capped-c` (`A1379C04B725DA2E45F1CB654E8476CE301A337CAD1F42DD79B57A0D588754F5`): `set_feegrant`, granter = `me1luqzw53l2rarrfjzqy9ufmdm5f5wzdzk4zwe62zgymf45h5p7xfsf75qmn`; the allowance query below shows `AllowedMsgAllowance` → `PeriodicAllowance` |
| Under the daily cap, the user still pays nothing | `v5-capped-tx1`, `v5-capped-tx2` (`50D0CF95033C85FE84468EA492B0A553583C6C7898C58C973D3F5F83384E4B5F`, `F3E949EDA7D2EDC9A9FD09AA989AB5E192EAD82404C3119950388530F68E0AC0`): fee granter = `me1luqzw53l2rarrfjzqy9ufmdm5f5wzdzk4zwe62zgymf45h5p7xfsf75qmn` |

The cap's other half: a third transaction the same day **was refused by the chain** at broadcast, with `period limit: fee limit exceeded` (recorded in `deployment.registry.testnet.json` as `thirdRefused`). It is not an evidence row because a transaction refused at broadcast never gets a hash. Right after the two free transactions the allowance showed `period_can_spend` = 5000 umec (25,000 minus two 10,000 fees); it refills when the day resets.

One honest note: a first attempt on vault B drew the fees from the capped allowance correctly, but both guestbook transactions ran out of gas at a fixed 200k limit, so they are not counted; the run was repeated on vault C with simulated gas.

No keys, no install (Node 18+):

```bash
# which listed vaults would still sponsor this wallet. Today it answers {"eligible":[],"asked":3}: our demo user has already claimed from A, B and C (A via the web relayer, row v5-web-relayer), and one grant per human per vault is the point. Put any other me1 address in `user` to see the answer for that wallet; swap sponsors_for for {"vaults":{}} to list all three vaults
node -e "fetch('https://beta-hub-1317.explorer-testnet.me/cosmwasm/wasm/v1/contract/me1wwtnj3383z8ea8yjjfrjenmakuklew9xyfg0d2yv485u0a8d720qxgqrzg/smart/'+encodeURIComponent(btoa(JSON.stringify({sponsors_for:{user:'me1e20f9ssru0jqfkyjpv2qhfzqkmadds8wd7ddeg'}})))).then(r=>r.json()).then(j=>console.log(JSON.stringify(j.data,null,1)))"

# the capped grant as the chain stores it
curl -s https://beta-hub-1317.explorer-testnet.me/cosmos/feegrant/v1beta1/allowance/me1luqzw53l2rarrfjzqy9ufmdm5f5wzdzk4zwe62zgymf45h5p7xfsf75qmn/me1e20f9ssru0jqfkyjpv2qhfzqkmadds8wd7ddeg
```

## 3. Read the rules (3 minutes)

All of the rules are in one function, `eligibility()` in [`contracts/sponsor-vault/src/contract.rs`](contracts/sponsor-vault/src/contract.rs):

0. the caller is the app's relayer, the admin, or the user themselves;
1. vault not paused;
2. the wallet is an ME ID main account, or the bound sub-account of the main account the caller names (checked against the chain, not trusted);
3. ME ID active, KYC level ≥ the vault's minimum;
4. this ME ID has never had a grant from this vault (expired or revoked grants never come back), and the wallet isn't already tied to a different ME ID;
5. the vault's balance covers every active grant **plus** this one, so it never promises more than it holds.

The `check` query runs the same function, so apps can show users the exact reason before spending anything.

Tests: `cargo test` in the contract folder (16 tests: native grant encoding decoded field by field, one-human-one-grant across wallets, refusals, budget never over-promised, strangers can't request grants, expiry releases budget, failed lookups never read as "no ME ID", prune, admin limits, config validation, the per-period cap encoded as a native `PeriodicAllowance` and its validation), `cargo test` in `contracts/sponsor-registry` (6 tests: any app opens a vault it owns, vault address read from data or events, listing by creator and delisting, owner-only settings, `sponsors_for` returns only vaults that would pay, bad labels refused), and `npm test` in `packages/sponsor` (13 SDK tests, including `createVault`, `sponsorsFor`, `listVaults`, `vaultFromEvents`).

Optional per-period cap: with `period: { secs, limit }` the vault wraps each grant in a native `PeriodicAllowance` (inside the usual `AllowedMsgAllowance`), so a script or a stolen key can spend at most `limit` per period; the chain enforces it. The registry's `create_vault` sets the caller as the vault's admin and wasm admin, whatever the message says ([`contracts/sponsor-registry/src/contract.rs`](contracts/sponsor-registry/src/contract.rs)).

## Track fit (Developer tooling)

- **A reusable building block**, not one app: any ME dapp can deploy a vault, set its own budget, expiry and allowed messages, and integrate with three SDK calls.
- **Self-serve: one transaction to start.** Through the Sponsor Registry an app opens its own vault with one `createVault` call; it owns the vault (admin and wasm admin), and its deposit goes in with the same transaction. Each app gets its own vault because `x/feegrant` allows one allowance per (granter, grantee) pair: a shared vault would let one app's grant block every other app.
- **Discovery for wallets and apps.** `sponsorsFor({ registry, user })` asks every listed vault's own `check` and returns the ones that would pay for this wallet now.
- **Safer budgets with native plumbing.** The optional per-period cap is a standard `PeriodicAllowance`, so a leaked key or a script can't burn a person's whole budget at once.
- **Uses what only ME has**: on-chain ME ID (DID + KYC level + sub-account binding) as the sybil filter, read through the Stargate query ME Hub whitelists for contracts.
- **Uses standard Cosmos plumbing**: `x/feegrant` allowances work with any CosmJS signer by setting `fee.granter`. No custom wallet is needed.

## Honest limits

- **Testnet ME IDs are not real KYC.** On ME testnet, ME IDs come from the faucet without a real identity check. The contract reads them through the same chain query it would use on mainnet, where the ME ID behind it is a real KYC result. "Verified human" in this repo means "holds an active testnet ME ID at the required KYC level".
- **Demo grants expire.** Grants last 7 days: the demo user's grants from the v4 vault and vault A expire on 2026-12-26 and 2026-12-27 (UTC). After that, the live page shows "no live allowance" for that wallet, which is the expiry rule working; every transaction in `evidence/testnet.json` stays verifiable forever.

- Whether the ME Pass mini-app bridge (`sendAuthSign`) can spend a vault grant is not verified yet.
- One grant per human **per vault**: each app pays for its own users by design.
- Testnet only.
