# Demo video script (target 3:40, hard limit 5:00)

Voice: calm, friendly, not salesy. Every on-screen claim is a real screen or a real transaction.

| # | Time | Screen | Narration |
|---|---|---|---|
| 1 | 0:00–0:14 | Title card → a phone with a fresh wallet, balance "0 MEC", a greyed-out "Sign" button | Every app on ME Network meets new users the same way. A fresh wallet. Zero MEC. And not a single button they can press. |
| 2 | 0:14–0:38 | Faucet steps as quick cards: email, code, slider check, wait. Then a counter of bot wallets multiplying | To get started, they need MEC first: email, a code, a puzzle, then wait. Apps would gladly pay those first fees themselves. But pay per wallet and a script will make a thousand wallets and drain you. |
| 3 | 0:38–1:02 | Diagram: wallet → Sponsor Vault → ME ID check → fee grant | ME Network already knows which wallets belong to a verified human. MEkit Sponsor uses that. Your app funds a vault contract. The contract checks the user's ME ID on chain and gives them a fee grant: one per human, not per wallet. |
| 4 | 1:02–1:45 | Demo site: live vault panel ticking; "Try a verified ME ID" → green; "Try a wallet with no ME ID" → red with plain reason | Here's the live vault on ME testnet. Balance, people sponsored, budget per person, all read from the chain right now. I paste a verified ME ID's wallet: eligible. I paste a wallet with no ME ID: refused, with a reason the app can show the user. |
| 5 | 1:45–2:40 | Terminal running `story.mjs`, cut to explorer pages | Now a real user. Zero MEC: they can't even sign. The app's relayer asks the vault to sponsor them. The vault checks their ME ID and issues a native fee grant. The user signs the guestbook, and the explorer shows the fee was paid by the vault. Their balance is still zero. Ask again for the same person, from any wallet: refused, on chain. |
| 6 | 2:40–3:10 | Code: `eligibility()` rules, then the 3-call SDK snippet | All the rules live in one contract function: an active ME ID, sub-accounts included, a minimum KYC level, one grant per human, and a budget. No server holds the money. If an ME ID is switched off, anyone can prune its grant. For developers, it's three calls: check, request, and send with the vault as fee granter. |
| 7 | 3:10–3:30 | `node evidence/verify.mjs` output, all ok; CI badge | And you don't have to trust us. One command re-checks every transaction we claim, against the public chain, with no keys. |
| 8 | 3:30–3:40 | End card: name, repo, "one verified human, one first step" | MEkit Sponsor. Your users' first steps, paid. Once per human. |
