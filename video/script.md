# Demo video script (target 3:40, hard limit 5:00)

Voice: calm, friendly, not salesy. Every on-screen claim is a real screen or a real transaction.

| # | Time | Screen | Narration |
|---|---|---|---|
| 0 | | Hook: four real results from the testnet run, then the title | A brand-new user, zero spendable MEC. Their first transaction fails. Our vault checks their ME ID on chain and grants them gas. Now it goes through, and the vault pays. The same person asks again: refused. This is MEkit Sponsor. |
| 1 | | Title card → a phone with a fresh wallet, balance "0 MEC", a greyed-out "Sign" button | Every app on ME Network meets new users the same way. A fresh wallet. Zero MEC. And not a single button they can press. |
| 2 | | Faucet steps as quick cards: email, code, slider check, wait. Then a counter of bot wallets multiplying | They need MEC first: an email, a code, a puzzle, and a wait. Apps would gladly pay those fees. But pay per wallet, and a script makes a thousand wallets and drains you. |
| 3 | | Diagram: wallet → Sponsor Vault → ME ID check → fee grant | ME Network already knows which wallets belong to a verified human. MEkit Sponsor uses that. Your app funds a vault contract. The contract checks the user's ME ID on chain and gives them a fee grant: one per human, not per wallet. |
| 4 | | Demo site: the live vault panel, then the demo user's check: already sponsored, with the live grant | Anyone can check the live vault, read from the chain right now. Our demo user from that run: already sponsored, and there is their live grant. |
| 4b | | Site: the integrate tabs (check, sponsor, send fee-free) | The integration code on the page is the real SDK: check, sponsor, then send fee-free. |
| 4c | | Site: Claim your gas: demo user already claimed (live grant), a wallet with no ME ID refused | Users can also claim right on the web. Our hosted relayer holds zero MEC; the vault checks the ME ID. A wallet with no ME ID is refused, with a reason the app can show. |
| 5 | | Replay of the real `story.mjs` run, then the explorer: tx summary and the user's ME HUB balance | Here is that run, for real, on ME testnet. A fresh testnet ME ID, zero spendable MEC, so the first transaction fails. The app's relayer asks the vault. The vault checks the ME ID on chain and issues a native fee grant. The user signs the guestbook, and the explorer records the vault as the fee payer. Their spendable balance is still zero. Ask again for the same person: refused, on chain. |
| 6 | | Code: `eligibility()` rules, then the 3-call SDK snippet | All the rules live in one contract function: an active ME ID, sub-accounts included, a minimum KYC level, one grant per human, and a budget. No server holds the money. If an ME ID is switched off, anyone can prune its grant. For developers, it's three calls: check, request, and send with the vault as fee granter. |
| R | | Registry: three app cards fly in, each stamped "vault opened"; a typed `sponsors_for` query lights up its answer | One vault serves one app. The Sponsor Registry lets any app open its own vault in a single call, and three apps did, on testnet. Ask the registry who would pay for a user, and it answers live. |
| C | | Daily cap: vault C, tx 1 ✓, tx 2 ✓, tx 3 ✕ "period limit: fee limit exceeded"; the day's allowance bar 25,000 → 15,000 → 5,000 umec | A vault can also cap each person per day. App C allowed two free transactions. Both went through, paid by the vault. The third was refused by the chain itself. |
| 6b | | Built, attacked, fixed: review findings → fixes; the bug the chain caught | We attacked our own design. A separate reviewer broke version two and found six real issues, like a vault that could promise more than it held. All fixed, each pinned by a test. The chain caught one more: wasmd hides error text from contracts, so our verify script failed. We fixed it, and kept the record. |
| 7 | | `node evidence/verify.mjs` output, all ok | And you don't have to trust us. One command re-checks every transaction we claim, against the public chain, with no keys. |
| 8b | | Honest limits and what comes next | Not proven yet: Meta Earth Wallet support for fee grants, the ME Pass bridge, and mainnet. Next: top-ups for returning users. |
| 8 | | End card: name, repo, "one verified human, one first step" | MEkit Sponsor. Your users' first steps, paid. Once per human. |

Order in the film: 0, 1, 2, 3, 5, 4, 4b, 4c, 6, R, C, 6b, 7, 8b, 8 (the real run comes before the site tour).
