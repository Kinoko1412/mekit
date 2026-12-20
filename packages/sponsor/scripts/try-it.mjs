// Try the whole path yourself on ME testnet, from a brand-new wallet:
//   new key -> you get a testnet ME ID for it -> our hosted relayer asks vault A for your grant
//   -> your first transaction (a guestbook signature) is paid by the vault: your MEC balance stays 0.
// Run: cd packages/sponsor && npm install && node scripts/try-it.mjs
// The key is saved to ./try-it-key.json (testnet only; delete it when done). Run again to resume.
import fs from 'node:fs'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { TESTNET, explorerTx, checkEligibility, requestSponsor, getAllowance, sponsoredClient, sponsoredFee, execMsg, findMainAccount } from '../src/index.js'

const RELAY = 'https://relay.xn--hp1a.tw'
const VAULT_A = 'me1kme5lzadka7esf3x6td3p3hqr6dh45efl534h7je6g9d3thslens2cxm30'
const GUESTBOOK = JSON.parse(fs.readFileSync(new URL('../deployment.testnet.json', import.meta.url), 'utf8')).guestbook
const KEY = 'try-it-key.json'
const log = (...a) => console.log(...a)

let wallet
if (fs.existsSync(KEY)) wallet = await DirectSecp256k1HdWallet.fromMnemonic(JSON.parse(fs.readFileSync(KEY, 'utf8')).mnemonic, { prefix: 'me' })
else { wallet = await DirectSecp256k1HdWallet.generate(24, { prefix: 'me' }); fs.writeFileSync(KEY, JSON.stringify({ mnemonic: wallet.mnemonic }), { mode: 0o600 }) }
const [{ address: me }] = await wallet.getAccounts()
log(`\nYour new testnet wallet: ${me}`)

// 1. ask the vault (free query): does this wallet have an ME ID?
const main = await findMainAccount(me).catch(() => null)
const check = await checkEligibility({ vault: VAULT_A, user: me, main })
log(`1. vault A says: ${check.code}${check.reason ? ' (' + check.reason + ')' : ''}`)
if (check.code === 'no_me_id' || check.code === 'not_linked') {
  log(`\n   Get a testnet ME ID for this address first (ME's faucet / ME Pass testnet flow: ${TESTNET.faucet || 'https://www.mec.me/en-US/faucet'}),`)
  log('   then run this script again. It reuses the same key.')
  process.exit(0)
}

// 2. our hosted relayer (key holds 0 MEC) sends Sponsor; the contract decides
if (check.eligible) {
  const r = await requestSponsor({ relayerUrl: RELAY, user: me, main })
  log(`2. relayer: grant issued ${r.txhash ? explorerTx(r.txhash) : JSON.stringify(r)}`)
} else log(`2. no new grant (${check.code}); using the one you already have if it is live`)
const al = await getAllowance({ vault: VAULT_A, user: me })
if (!al) { log('   no live grant for this wallet; nothing more to do'); process.exit(0) }
log('   grant read from chain:', JSON.stringify(al.allowance?.allowance?.spend_limit || al.allowance?.allowance?.allowance?.spend_limit || al.allowance))

// 3. your first transaction, fee granter = vault
const app = await sponsoredClient(wallet, VAULT_A)
const msgs = [execMsg(me, GUESTBOOK, { sign: { message: 'my first fee-free tx on ME' } })]
const gas = Math.ceil((await app.client.simulate(me, msgs, 'mekit try-it')) * 1.4)
const t = await app.client.signAndBroadcast(me, msgs, sponsoredFee(VAULT_A, gas), 'mekit try-it')
log(`3. your first transaction: code ${t.code}, fee granter = vault A`)
log(`   ${explorerTx(t.transactionHash)}`)
const bal = await app.client.getBalance(me, 'umec')
log(`   your MEC balance: ${bal.amount} umec (the vault paid the fee)\n`)
