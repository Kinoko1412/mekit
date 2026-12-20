# On-chain record (ME testnet `mechain_400-1`)

Every claim in this project that something happened on chain is listed here. Re-check all of them with no wallet and no keys:

```bash
node evidence/verify.mjs
```

The script fetches each transaction from the public REST endpoint (`https://beta-hub-1317.explorer-testnet.me`) and checks success or refusal, the refusal reason, and the events (for example `set_feegrant` with the vault as granter), and for the first sponsored transaction that the fee was spent from the vault and nothing from the user. Rows are in block order.

Live vault: [`me168vnjxxpa0q4e2fqfxwj6rlah7jrrpmrwmgsjp99rljurr9w3dvqu0r5mr`](https://www.explorer-testnet.me/en-US/accountDetails/me168vnjxxpa0q4e2fqfxwj6rlah7jrrpmrwmgsjp99rljurr9w3dvqu0r5mr)

| What | Tx | Height | Result |
|---|---|---|---|
| Upload Sponsor Vault v1 (code 206) | [`0E85237223…`](https://www.explorer-testnet.me/en-US/transactions/0E85237223CF416881E71E1F17CCB9922DD4817823B74338A1881BC3F64CC857) | 5934147 | success |
| Create vault v1 | [`87948C9878…`](https://www.explorer-testnet.me/en-US/transactions/87948C9878FC71215F72EF54303B8923E402E75D45D97CFAEE65FCCE6BCD43AA) | 5934152 | success |
| Deposit 1 MEC into vault v1 | [`03C3A332D2…`](https://www.explorer-testnet.me/en-US/transactions/03C3A332D2E3C3058A1EC3F18779A30E5DCB1078188C96023DEE180C5126644F) | 5934153 | success |
| Contract checks ME ID (sub-account, via main) and issues a native fee grant from itself | [`CA0B49BE20…`](https://www.explorer-testnet.me/en-US/transactions/CA0B49BE206521A3A23339CE9003A9869100AEA9430886B4628550D59ADE8690) | 5934169 | success |
| Admin revoke: the contract issues MsgRevokeAllowance | [`AD98EFCE15…`](https://www.explorer-testnet.me/en-US/transactions/AD98EFCE15AC62FBB0C390BC7C056DE864094B1A7BD42ECAAD778EC3D868A59E) | 5934170 | success |
| Upload Sponsor Vault v2 (code 207: revoked grants never re-issue) | [`6BE525C2D3…`](https://www.explorer-testnet.me/en-US/transactions/6BE525C2D37671D25A264144F6CC8FB717E21A1DF99A0855B2900FC8701E6190) | 5934187 | success |
| Create vault v2 | [`AB8B48BFEB…`](https://www.explorer-testnet.me/en-US/transactions/AB8B48BFEB30E152352B65B13203399AF31D02AFF2A39C5D57405A303BFDCA51) | 5934188 | success |
| Retire v1, withdraw its deposit | [`79853F8681…`](https://www.explorer-testnet.me/en-US/transactions/79853F8681C67028A6EA0E5F8719EBBE703C83A0364BCDDF593703FF2AECAC2E) | 5934193 | success |
| Deposit 1.9 MEC into vault v2 | [`C7E772FE81…`](https://www.explorer-testnet.me/en-US/transactions/C7E772FE8165C7EDF9FF97C10B244346ADA3658A214FF20DC17F0A7F506B920D) | 5934194 | success |
| v2: refused on chain, wallet has no ME ID | [`490B2908D0…`](https://www.explorer-testnet.me/en-US/transactions/490B2908D06D261D6CDA974EB6582C7EE6AAF0AB9C0D8E3160EAB031CACAE4DF) | 5934206 | refused: no ME ID: this wallet is not an ME ID main account (if it is a linked sub-account, pass `main`) |
| v2: refused on chain, wallet claims an ME ID it is not linked to | [`12ED1988A0…`](https://www.explorer-testnet.me/en-US/transactions/12ED1988A06BC87C869161300BCC7B9C874F2B6C74C1BF2CC70258C4EDBB9AFF) | 5934207 | refused: not linked: me1e20f9ssru0jqfkyjpv2qhfzqkmadds8wd7ddeg is not the main account or the bound sub-account of that |
| Upload Guestbook, the demo app a new user calls first (code 208) | [`F9B6B9FA36…`](https://www.explorer-testnet.me/en-US/transactions/F9B6B9FA363A13237A8FBC3F2E163EAE26E7F939B5F22BCFC31AC7ED80634E21) | 5934260 | success |
| Create the Guestbook | [`715931DC93…`](https://www.explorer-testnet.me/en-US/transactions/715931DC9391D45468CC5613314676C0F69BB2371B2E5024E1AC52402C05FA32) | 5934261 | success |
| Retire v2 after security review, withdraw its deposit | [`133FD4FE1D…`](https://www.explorer-testnet.me/en-US/transactions/133FD4FE1D5381A82760A43CDF616FD5A9867BFD29E1B9B9C85C466171B153C5) | 5934342 | success |
| Upload Sponsor Vault v3 (code 209: fixes from security review) | [`9CD3197178…`](https://www.explorer-testnet.me/en-US/transactions/9CD3197178FF9691E1D3182A82B1B7E9BD14CC5A60AD6977F5CFB6D5843E18BE) | 5934345 | success |
| Create vault v3 | [`4337ACE60F…`](https://www.explorer-testnet.me/en-US/transactions/4337ACE60F064217F1AE86A12104723B1FBA5F0FD68B736F90BA5CB6F84E0C46) | 5934346 | success |
| Deposit 1.9 MEC into vault v3 | [`DE7A3552A7…`](https://www.explorer-testnet.me/en-US/transactions/DE7A3552A7AD3B3F37D27531EF384CF5BC1E83DB4E0570C47831D72AA847AC25) | 5934347 | success |
| v3: a wallet with no ME ID was refused as "lookup failed" (misread, but refused: fails closed); found by verify.mjs, fixed in v4 | [`A6C5E43341…`](https://www.explorer-testnet.me/en-US/transactions/A6C5E43341A752E643B64054679DBAA68F3D7AC8AB8E12CB54416856994397B9) | 5934351 | refused: ME ID lookup failed (chain query error or unexpected response); nothing was changed |
| v3: refused on chain, wallet claims an ME ID it is not linked to | [`474A70A42A…`](https://www.explorer-testnet.me/en-US/transactions/474A70A42ACD27B9729C22ECACC10FB49CD941A8FD0525C510A073BB583611DD) | 5934352 | refused: not linked: me1e20f9ssru0jqfkyjpv2qhfzqkmadds8wd7ddeg is not the main account or the bound sub-account of that |
| Retire v3, withdraw its deposit | [`D1FA5078F1…`](https://www.explorer-testnet.me/en-US/transactions/D1FA5078F1C9497379382F62CD5F09554A6BB71A69A42AB1139BA3329E74D45C) | 5934369 | success |
| Upload Sponsor Vault v4 (code 210: reads wasmd's redacted DID-not-found error) | [`3953288B2A…`](https://www.explorer-testnet.me/en-US/transactions/3953288B2AE895777B4DDE5B4CE38A3A32664338FD34B54B1D9182BD60C9A5BF) | 5934370 | success |
| Create vault v4 (live) | [`6B45C27758…`](https://www.explorer-testnet.me/en-US/transactions/6B45C27758B2028CF260E8031CC2B002497A25028E070D9F103F07ACAB1DBB7F) | 5934371 | success |
| Deposit 1.9 MEC into vault v4 | [`C43C147481…`](https://www.explorer-testnet.me/en-US/transactions/C43C1474815C26C21ADAF8D99F8E690842D910F9A2ECC4699501960B9C53B955) | 5934372 | success |
| Refused on chain: wallet has no ME ID | [`CF6DA8A3E6…`](https://www.explorer-testnet.me/en-US/transactions/CF6DA8A3E6BC6BA2ADF276D98880A97D6CE3F6EED238676378BEEB269598343E) | 5934373 | refused: no ME ID: this wallet is not an ME ID main account (if it is a linked sub-account, pass `main`) |
| Refused on chain: wallet claims an ME ID it is not linked to | [`C853E3FEFD…`](https://www.explorer-testnet.me/en-US/transactions/C853E3FEFD4FF1E7A272E2CD5F1614F9A0F51C061E05E39362A7AB70A3359479) | 5934374 | refused: not linked: me1e20f9ssru0jqfkyjpv2qhfzqkmadds8wd7ddeg is not the main account or the bound sub-account of that |
| Vault checks the user's ME ID on chain and issues a fee grant | [`57A3025CAD…`](https://www.explorer-testnet.me/en-US/transactions/57A3025CAD686C2ADF00DDCE7213BDD7807A22E25D019C29A38D2C8B146143DE) | 5934470 | success |
| New user (0 spendable MEC) signs the guestbook; the vault pays the fee, the user pays nothing | [`72E3C4859B…`](https://www.explorer-testnet.me/en-US/transactions/72E3C4859B7DBF5535E37A6C15DF729CDD2AEA6922F583EC5F25F28DA714FA57) | 5934471 | success |
| Refused on chain: same verified human asks a second time | [`6C34242B92…`](https://www.explorer-testnet.me/en-US/transactions/6C34242B9202F4A7E478E5A756E2AECC86A45D8EF4BEB3C46E155D2AF0D9B9BE) | 5934472 | refused: this ME ID was already sponsored by this vault (one verified human, one grant) |
| Upload Sponsor Vault v5 with per-period cap (code 224) | [`EEC322BF78…`](https://www.explorer-testnet.me/en-US/transactions/EEC322BF782AF5F29611B958442F5DD770654F766C4B09E8FA5107FFB3E772F6) | 5949388 | success |
| Upload Sponsor Registry (code 225) | [`01B3B2F784…`](https://www.explorer-testnet.me/en-US/transactions/01B3B2F78421C71877F1AC961D4198CE5E055BCD82BB37F6523F9DA2B26E61FC) | 5949389 | success |
| Open the Sponsor Registry | [`4C3E5CE6B6…`](https://www.explorer-testnet.me/en-US/transactions/4C3E5CE6B64B05DBE79147DFA09EEE01D274AA02E5E0713775AA2F9B17994504) | 5949392 | success |
| App A opens its own vault through the registry (one tx, 0.03 MEC deposit); the web relayer is on its list | [`6E80D0593E…`](https://www.explorer-testnet.me/en-US/transactions/6E80D0593E0934E31AB239DABDF2C8723171B52A09A7A1E7044184523177E85A) | 5949396 | success |
| The web relayer key holds 0 MEC; its Sponsor calls are paid by an admin fee grant (contract calls only) | [`DB69F895CC…`](https://www.explorer-testnet.me/en-US/transactions/DB69F895CC55E13984430C28AFB95D710FFD77ED4BF1BE87CD02578DFDFA2E7D) | 5949397 | success |
| App B opens a vault with a daily cap: at most 0.00025 MEC of fees per day per human | [`1191B1FEA9…`](https://www.explorer-testnet.me/en-US/transactions/1191B1FEA9ED0D0917D84781B64295ABFC842AAC74AC90693D304288C1674FB8) | 5949398 | success |
| App C opens another capped vault through the registry (third app, one tx) | [`C6C1F33B4B…`](https://www.explorer-testnet.me/en-US/transactions/C6C1F33B4B00C8FAE63CBC349FE96BA5DAC8E25C9EE01519B12311B9DEBE9D47) | 5949420 | success |
| Capped vault C sponsors the verified human: native PeriodicAllowance (0.00025 MEC/day) | [`A1379C04B7…`](https://www.explorer-testnet.me/en-US/transactions/A1379C04B725DA2E45F1CB654E8476CE301A337CAD1F42DD79B57A0D588754F5) | 5949421 | success |
| Free transaction 1 of today under the daily cap (fee paid by vault C) | [`50D0CF9503…`](https://www.explorer-testnet.me/en-US/transactions/50D0CF95033C85FE84468EA492B0A553583C6C7898C58C973D3F5F83384E4B5F) | 5949422 | success |
| Free transaction 2 of today under the daily cap (fee paid by vault C) | [`F3E949EDA7…`](https://www.explorer-testnet.me/en-US/transactions/F3E949EDA7D2EDC9A9FD09AA989AB5E192EAD82404C3119950388530F68E0AC0) | 5949423 | success |
| Hosted relayer (Cloudflare Worker, key holds 0 MEC) sponsors a verified human through vault A; its fee is paid by the admin fee grant | [`56F2BA7863…`](https://www.explorer-testnet.me/en-US/transactions/56F2BA786314AC2335004AA688DCD502A27BA4F8CF91573BCDAE8688A6DE23C0) | 5949480 | success |

_Generated by `node evidence/render.mjs` from `evidence/testnet.json`._
