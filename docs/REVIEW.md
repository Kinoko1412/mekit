# Security review → fixes

Before the live vault (v4) we had the v2 contract reviewed adversarially by a separate reviewer agent that had not written it, briefed only to break it. Six findings were confirmed; each is fixed and pinned by a unit test in [`contracts/sponsor-vault/src/tests.rs`](../contracts/sponsor-vault/src/tests.rs). A seventh bug was caught by the chain itself.

| # | Finding (v2) | Impact | Fix (v3/v4) | Test |
|---|---|---|---|---|
| 1 | The vault checked only its balance against one grant, not against all active grants | It could promise more fee budget than it holds | `committed` counts every active grant; a new grant needs `balance ≥ committed + per_human` | `never_promises_more_than_it_holds` |
| 2 | Anyone could call `Sponsor` for any address | A stranger could trigger, and so burn, someone else's one-per-human grant | Only the admin, a listed relayer, or the user may call it | `strangers_cannot_spend_someone_elses_grant` |
| 3 | Any failed ME ID lookup was read as "no ME ID" | A chain hiccup could let `Prune` revoke a valid grant | Only the DID module's own "not found" counts; anything else is refused (`MeIdUnavailable`) | `a_broken_lookup_is_never_read_as_no_me_id`, `not_found_is_recognised_only_from_the_did_module` |
| 4 | `Prune`/`Revoke` failed when the allowance was already gone (spent or expired) | Expired grants could never release their budget | Expired grants are closed without a message; revoke runs as a sub-message that tolerates "not found" | `expired_grants_release_their_budget_but_never_reissue` |
| 5 | Admin `Withdraw` had no limit | The admin could take funds already promised to users | Withdraw is capped at `balance − committed` | `admin_only_controls` |
| 6 | An empty allowed-message list was accepted | The grant could pay for any message, including transfers | Config validation requires 1–8 message types | `rejects_bad_config` |
| 7 | (caught on chain, v3) wasmd hides module error text from contracts as `codespace: did, code: 111` | v3 refused a wallet with no ME ID as "lookup failed": still refused (fails closed), but the wrong reason | v4 recognises the redacted code; `verify.mjs` checks the reason text | on chain: compare `v3-refuse-no-me-id` with `v4-refuse-no-me-id` in [VERIFIED.md](VERIFIED.md) |

Also fixed: `check` and `sponsor` now share one `eligibility()` function, so the dry run cannot disagree with the real call (`check_matches_sponsor_for_wallet_switching`).

Open questions we could not settle from the outside (they belong to ME ID itself, not the vault): whether one person can hold two ME IDs; whether binding a sub-account needs that wallet's consent; what each KYC level requires.
