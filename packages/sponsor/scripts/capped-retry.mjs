// Re-run of the per-period cap demo with simulated gas (first run's guestbook txs ran out of gas at 200k).
// Opens a third capped vault through the existing registry, sponsors the demo user, two free txs, third refused.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { TESTNET, explorerTx, execMsg, minFee, autoFee, sponsoredClient, sponsoredFee, findMainAccount, getAllowance } from '../src/index.js'
const depF = new URL('../deployment.registry.testnet.json', import.meta.url); const dep = JSON.parse(fs.readFileSync(depF, 'utf8'))
const gb = JSON.parse(fs.readFileSync(new URL('../deployment.testnet.json', import.meta.url), 'utf8')).guestbook.address
const load = async (f) => DirectSecp256k1HdWallet.fromMnemonic(JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', f), 'utf8')).mnemonic, { prefix: 'me' })
const adminW = await load('testnet-granter.json'), userW = await load('testnet-demo-user.json')
const [{ address: admin }] = await adminW.getAccounts(), [{ address: user }] = await userW.getAccounts()
const c = await SigningCosmWasmClient.connectWithSigner(TESTNET.rpc, adminW, { gasPrice: GasPrice.fromString(TESTNET.gasPrice) })
const log = (...a) => console.log(...a); const ev = []
const funds = [{ denom: 'umec', amount: '1000000' }]
const cm = { create_vault: { vault: { app_name: 'MEkit demo app C (daily cap)', per_human: '200000', grant_secs: 604800, relayers: [admin], period: { secs: 86400, limit: '25000' } } } }
const g = await c.simulate(admin, [execMsg(admin, dep.registry, cm, funds)], 'mekit create vault')
const r = await c.execute(admin, dep.registry, cm, minFee(Math.ceil(g * 1.6)), 'mekit create vault', funds)
const vaultC = r.events.filter((e) => e.type === 'wasm').flatMap((e) => e.attributes).find((a) => a.key === 'vault')?.value
log('vault C', vaultC, explorerTx(r.transactionHash))
ev.push({ id: 'v5-open-vault-c', title: 'App C opens another capped vault through the registry (third app, one tx)', tx: r.transactionHash, expect: 'success', events: [['wasm', 'action', 'vault_listed']] })
const main = await findMainAccount(user).catch(() => null)
const sMsg = { sponsor: { user, main } }
const s = await c.execute(admin, vaultC, sMsg, await autoFee(c, admin, [execMsg(admin, vaultC, sMsg)], 'mekit sponsor'), 'mekit sponsor')
log('sponsored', explorerTx(s.transactionHash))
ev.push({ id: 'v5-sponsor-capped-c', title: 'Capped vault C sponsors the verified human: native PeriodicAllowance (0.00025 MEC/day)', tx: s.transactionHash, expect: 'success', events: [['set_feegrant', 'granter', vaultC]] })
const app = await sponsoredClient(userW, vaultC)
const m = (i) => [execMsg(user, gb, { sign: { message: `daily cap demo, tx ${i} of today` } })]
for (const i of [1, 2]) {
  const gas = Math.ceil((await app.client.simulate(user, m(i), 'mekit capped')) * 1.4)
  const t = await app.client.signAndBroadcast(user, m(i), sponsoredFee(vaultC, gas), 'mekit capped')
  log(`tx${i}`, t.code, 'gas', gas, 'fee', sponsoredFee(vaultC, gas).amount[0].amount, explorerTx(t.transactionHash))
  if (t.code !== 0) throw new Error('tx failed ' + t.rawLog)
  ev.push({ id: `v5-capped-tx${i}`, title: `Free transaction ${i} of today under the daily cap (fee paid by vault C)`, tx: t.transactionHash, expect: 'success', feeGranter: vaultC })
}
let refused = ''
try { const gas = Math.ceil((await app.client.simulate(user, m(3), 'mekit capped')) * 1.4); const t = await app.client.signAndBroadcast(user, m(3), sponsoredFee(vaultC, gas), 'mekit capped'); log('tx3 UNEXPECTED', t.code) }
catch (e) { refused = e.message.replace(/\s+/g, ' ').slice(0, 260); log('tx3 refused:', refused) }
const after = (await getAllowance({ vault: vaultC, user }))?.allowance?.allowance
log('period_can_spend', JSON.stringify(after?.period_can_spend), 'reset', after?.period_reset)
Object.assign(dep, { vaultC, thirdRefused: refused, periodAfterTwo: after?.period_can_spend, firstCapRunNote: 'vault B run: fees were drawn from the periodic allowance but both guestbook txs ran out of gas at a fixed 200k; superseded by vault C with simulated gas' })
dep.txs.openVaultC = r.transactionHash; dep.txs.sponsorC = s.transactionHash
fs.writeFileSync(depF, JSON.stringify(dep, null, 2))
const f = new URL('../../../evidence/testnet.json', import.meta.url); const all = JSON.parse(fs.readFileSync(f, 'utf8'))
all.rows = [...all.rows.filter((x) => !ev.some((e) => e.id === x.id) && x.id !== 'v5-sponsor-capped'), ...ev]
fs.writeFileSync(f, JSON.stringify(all, null, 2)); log('evidence updated')
