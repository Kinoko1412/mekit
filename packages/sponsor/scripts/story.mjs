// End-to-end demo on ME testnet, the way an app would run it:
//   1. new user with 0 MEC cannot sign anything
//   2. app's relayer asks the vault to sponsor them (vault checks ME ID on chain, issues a fee grant)
//   3. user signs the guestbook; fee_granter = vault; user still has 0 MEC
//   4. asking again for the same human is refused on chain
// Usage: USER_KEY=<file in ~/.mekit> [MAIN=me1...] node scripts/story.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { TESTNET, explorerTx, execMsg, minFee, autoFee, sponsoredClient, findMainAccount, getAllowance } from '../src/index.js'

const dep = JSON.parse(fs.readFileSync(new URL('../deployment.testnet.json', import.meta.url), 'utf8'))
const load = async (f) => DirectSecp256k1HdWallet.fromMnemonic(JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', f), 'utf8')).mnemonic, { prefix: 'me' })
const relayerW = await load('testnet-granter.json'), userW = await load(process.env.USER_KEY || 'testnet-demo-user.json')
const [{ address: relayer }] = await relayerW.getAccounts(), [{ address: user }] = await userW.getAccounts()
const rc = await SigningCosmWasmClient.connectWithSigner(TESTNET.rpc, relayerW, { gasPrice: GasPrice.fromString(TESTNET.gasPrice) })
const bal = async (a) => (await rc.getBalance(a, 'umec')).amount
const log = (...a) => console.log(...a)
const ev = []

log(`user ${user}  balance ${await bal(user)} umec`)

// 1. without a grant
const app = await sponsoredClient(userW, dep.vault)
try {
  await app.client.signAndBroadcast(user, [execMsg(user, dep.guestbook.address, { sign: { message: 'hello' } })], minFee(200000), 'no sponsor')
  log('1. unexpected: unsponsored tx went through')
} catch (e) { log('1. without sponsor:', e.message.replace(/\s+/g, ' ').slice(0, 140)) }

// 2. sponsor
const main = process.env.MAIN || (await findMainAccount(user).catch(() => null))
const check = await rc.queryContractSmart(dep.vault, { check: { user, main } })
log('2. check:', check.code, check.reason)
if (!check.eligible) process.exit(2)
const sMsg = { sponsor: { user, main } }
const s = await rc.execute(relayer, dep.vault, sMsg, await autoFee(rc, relayer, [execMsg(relayer, dep.vault, sMsg)], 'mekit sponsor'), 'mekit sponsor')
log('   sponsored:', explorerTx(s.transactionHash))
ev.push({ id: 'v2-sponsor', title: `Vault checks the user's ME ID on chain and issues a fee grant${main ? ' (via sub-account binding)' : ''}`, tx: s.transactionHash, expect: 'success', events: [['set_feegrant', 'granter', dep.vault]] })
log('   allowance:', JSON.stringify((await getAllowance({ vault: dep.vault, user }))?.allowance?.allowance?.spend_limit))

// 3. first transaction, paid by the vault
const before = await bal(user)
const t = await app.execute(dep.guestbook.address, { sign: { message: 'gm ME, my first tx (fees paid by the app)' } }, 'mekit first sponsored tx')
log(`3. guestbook signed: ${explorerTx(t.transactionHash)}  code ${t.code}  balance ${before} -> ${await bal(user)} umec`)
ev.push({ id: 'v2-first-tx', title: 'New user (0 MEC) signs the guestbook; fee paid by the vault through the grant', tx: t.transactionHash, expect: 'success', feeGranter: dep.vault })

// 4. same human again: refused on chain
const r = await rc.signAndBroadcast(relayer, [execMsg(relayer, dep.vault, sMsg)], minFee(400000), 'mekit sponsor again')
log(`4. second claim: code ${r.code} ${explorerTx(r.transactionHash)}`, (r.rawLog || '').replace(/^.*?message index: 0: /, '').slice(0, 90))
ev.push({ id: 'v2-refuse-again', title: 'Refused on chain: same verified human asks a second time', tx: r.transactionHash, expect: 'refused', log: 'already sponsored' })

const f = new URL('../../../evidence/testnet.json', import.meta.url)
const all = JSON.parse(fs.readFileSync(f, 'utf8'))
all.rows = [...all.rows.filter((x) => !ev.some((e) => e.id === x.id) && x.expect !== 'pending'), ...ev]
fs.writeFileSync(f, JSON.stringify(all, null, 2))
log('evidence updated')
