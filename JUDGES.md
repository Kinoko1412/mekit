# For judges: check this project in 5 minutes

Repo: https://github.com/Kinoko1412/mekit · Live demo: https://kinoko1412.github.io/mekit/

**One sentence:** an app deposits MEC into a contract; the contract checks a new user's ME ID on chain and gives them a native fee grant, **one per verified human**, so their first transactions cost them nothing and bots can't farm the budget.

## 1. See it live (no wallet, 1 minute)

Open the demo page, https://kinoko1412.github.io/mekit/ (or locally: `cd apps/site && node build.mjs && npx serve dist`; it reads the live chain, no wallet needed) and:

- watch the **live vault panel**: balance, people sponsored, budget per person, all read from the chain every few seconds;
- press **"Try a verified ME ID"**: the contract's own `check` query answers *eligible*, with the masked ME ID and KYC level;
- press **"Already sponsored (our demo user)"**: the wallet that made the demo's first sponsored transaction is refused a second grant;
- press **"Wallet with no ME ID"**: it answers *no ME ID*, in plain words, with what the app should tell the user;
- scroll to **Guestbook**: the first sponsored signature, from a wallet with 0 spendable MEC (its only MEC is 1 MEC staked when its testnet ME ID was issued, which cannot pay fees); the chain records the fee as spent from the vault.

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

## 3. Read the rules (3 minutes)

All of the rules are in one function, `eligibility()` in [`contracts/sponsor-vault/src/contract.rs`](contracts/sponsor-vault/src/contract.rs):

0. the caller is the app's relayer, the admin, or the user themselves;
1. vault not paused;
2. the wallet is an ME ID main account, or the bound sub-account of the main account the caller names (checked against the chain, not trusted);
3. ME ID active, KYC level ≥ the vault's minimum;
4. this ME ID has never had a grant from this vault (expired or revoked grants never come back), and the wallet isn't already tied to a different ME ID;
5. the vault's balance covers every active grant **plus** this one, so it never promises more than it holds.

The `check` query runs the same function, so apps can show users the exact reason before spending anything.

Tests: `cargo test` in the contract folder (14 tests: native grant encoding decoded field by field, one-human-one-grant across wallets, refusals, budget never over-promised, strangers can't request grants, expiry releases budget, failed lookups never read as "no ME ID", prune, admin limits, config validation), and `npm test` in `packages/sponsor` (7 SDK tests).

## Track fit (Developer tooling)

- **A reusable building block**, not one app: any ME dapp can deploy a vault, set its own budget, expiry and allowed messages, and integrate with three SDK calls.
- **Uses what only ME has**: on-chain ME ID (DID + KYC level + sub-account binding) as the sybil filter, read through the Stargate query ME Hub whitelists for contracts.
- **Uses standard Cosmos plumbing**: `x/feegrant` allowances work with any CosmJS signer by setting `fee.granter`. No custom wallet is needed.

## Honest limits

- Whether the ME Pass mini-app bridge (`sendAuthSign`) can spend a vault grant is not verified yet.
- One grant per human **per vault**: each app pays for its own users by design.
- Testnet only.
