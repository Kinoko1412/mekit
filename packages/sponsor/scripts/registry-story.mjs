// Registry + per-period cap, end to end on ME testnet:
//   1. upload the new vault code and the registry; open the registry
//   2. two apps open their own vaults through the registry in one tx each (one with a daily cap)
//   3. SponsorsFor: the registry tells a wallet which vaults would pay for it
//   4. the capped vault sponsors the demo user: the chain stores a PeriodicAllowance
//   5. the user sends two free transactions; a third in the same period is refused by the chain
// Usage: node scripts/registry-story.mjs <vault.wasm> <registry.wasm>   (CODE_VAULT / CODE_REGISTRY / REGISTRY to reuse)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { BasicAllowance, AllowedMsgAllowance } from 'cosmjs-types/cosmos/feegrant/v1beta1/feegrant.js'
import { MsgGrantAllowance } from 'cosmjs-types/cosmos/feegrant/v1beta1/tx.js'
import { TESTNET, explorerTx, execMsg, minFee, autoFee, sponsoredClient, sponsoredFee, findMainAccount, getAllowance } from '../src/index.js'

const [vaultWasm, regWasm] = process.argv.slice(2)
const dep = JSON.parse(fs.readFileSync(new URL('../deployment.testnet.json', import.meta.url), 'utf8'))
const load = async (f) => DirectSecp256k1HdWallet.fromMnemonic(JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', f), 'utf8')).mnemonic, { prefix: 'me' })
const adminW = await load('testnet-granter.json'), userW = await load('testnet-demo-user.json')
const [{ address: admin }] = await adminW.getAccounts(), [{ address: user }] = await userW.getAccounts()
const relayerAddr = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', 'testnet-relayer.json'), 'utf8')).address
const c = await SigningCosmWasmClient.connectWithSigner(TESTNET.rpc, adminW, { gasPrice: GasPrice.fromString(TESTNET.gasPrice) })
const log = (...a) => console.log(...a)
const out = { txs: {} }, ev = []
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const fee15 = async (msgs, memo) => { const g = await c.simulate(admin, msgs, memo); return minFee(Math.ceil(g * 1.6)) }

// 1. code + registry
let codeVault = Number(process.env.CODE_VAULT || 0), codeReg = Number(process.env.CODE_REGISTRY || 0)
if (!codeVault) { const u = await c.upload(admin, fs.readFileSync(vaultWasm), 'auto', 'mekit sponsor-vault v5 upload'); codeVault = u.codeId; out.txs.uploadVault = u.transactionHash; log('vault code', codeVault, 'sha256', sha(vaultWasm), explorerTx(u.transactionHash)); ev.push({ id: 'v5-upload-vault', title: `Upload Sponsor Vault v5 with per-period cap (code ${codeVault})`, tx: u.transactionHash, expect: 'success', event: ['store_code', 'code_id', String(codeVault)] }) }
if (!codeReg) { const u = await c.upload(admin, fs.readFileSync(regWasm), 'auto', 'mekit sponsor-registry upload'); codeReg = u.codeId; out.txs.uploadRegistry = u.transactionHash; log('registry code', codeReg, 'sha256', sha(regWasm), explorerTx(u.transactionHash)); ev.push({ id: 'v5-upload-registry', title: `Upload Sponsor Registry (code ${codeReg})`, tx: u.transactionHash, expect: 'success', event: ['store_code', 'code_id', String(codeReg)] }) }
if (process.env.CODE_VAULT && process.env.UPLOAD_VAULT_TX) ev.push({ id: 'v5-upload-vault', title: `Upload Sponsor Vault v5 with per-period cap (code ${codeVault})`, tx: process.env.UPLOAD_VAULT_TX, expect: 'success', event: ['store_code', 'code_id', String(codeVault)] })
if (process.env.CODE_REGISTRY && process.env.UPLOAD_REG_TX) ev.push({ id: 'v5-upload-registry', title: `Upload Sponsor Registry (code ${codeReg})`, tx: process.env.UPLOAD_REG_TX, expect: 'success', event: ['store_code', 'code_id', String(codeReg)] })
out.txs.uploadVault ||= process.env.UPLOAD_VAULT_TX; out.txs.uploadRegistry ||= process.env.UPLOAD_REG_TX
let registry = process.env.REGISTRY
if (registry && process.env.REGISTRY_TX) { ev.push({ id: 'v5-registry', title: 'Open the Sponsor Registry', tx: process.env.REGISTRY_TX, expect: 'success' }); out.txs.instantiateRegistry = process.env.REGISTRY_TX }
if (!registry) {
  const r = await c.instantiate(admin, codeReg, { vault_code_id: codeVault }, 'mekit-sponsor-registry', minFee(500000), { admin, memo: 'mekit sponsor-registry' })
  registry = r.contractAddress; out.txs.instantiateRegistry = r.transactionHash; log('registry', registry, explorerTx(r.transactionHash))
  ev.push({ id: 'v5-registry', title: 'Open the Sponsor Registry', tx: r.transactionHash, expect: 'success' })
}
Object.assign(out, { codeVault, codeRegistry: codeReg, registry })

// 2. two apps open their own vaults through the registry
const open = async (id, title, vault, mec) => {
  const funds = [{ denom: 'umec', amount: String(Math.round(mec * 1e8)) }]
  const msg = { create_vault: { vault } }
  const r = await c.execute(admin, registry, msg, await fee15([execMsg(admin, registry, msg, funds)], 'mekit create vault'), 'mekit create vault', funds)
  const addr = r.events.filter((e) => e.type === 'wasm').flatMap((e) => e.attributes).find((a) => a.key === 'vault')?.value
  log(id, addr, explorerTx(r.transactionHash))
  ev.push({ id, title, tx: r.transactionHash, expect: 'success', events: [['wasm', 'action', 'vault_listed']] })
  return addr
}
const base = { per_human: '200000', grant_secs: 7 * 24 * 3600, relayers: [admin] }
out.vaultA = await open('v5-open-vault-a', 'App A opens its own vault through the registry (one tx, 0.03 MEC deposit); the web relayer is on its list', { app_name: 'MEkit demo app A', ...base, relayers: [admin, relayerAddr] }, 0.03)
// the web relayer holds 0 MEC: the admin pays its Sponsor calls through a fee grant limited to contract calls
if (!process.env.SKIP_RELAYER_GRANT) {
  const inner = { typeUrl: '/cosmos.feegrant.v1beta1.BasicAllowance', value: BasicAllowance.encode(BasicAllowance.fromPartial({ spendLimit: [{ denom: 'umec', amount: '5000000' }] })).finish() }
  const allowance = { typeUrl: '/cosmos.feegrant.v1beta1.AllowedMsgAllowance', value: AllowedMsgAllowance.encode(AllowedMsgAllowance.fromPartial({ allowance: inner, allowedMessages: ['/cosmwasm.wasm.v1.MsgExecuteContract'] })).finish() }
  const gm = { typeUrl: '/cosmos.feegrant.v1beta1.MsgGrantAllowance', value: MsgGrantAllowance.fromPartial({ granter: admin, grantee: relayerAddr, allowance }) }
  const g = await c.signAndBroadcast(admin, [gm], minFee(300000), 'mekit relayer fee grant')
  log('relayer grant', g.code, explorerTx(g.transactionHash)); out.relayer = relayerAddr; out.txs.relayerGrant = g.transactionHash
  ev.push({ id: 'v5-relayer-grant', title: 'The web relayer key holds 0 MEC; its Sponsor calls are paid by an admin fee grant (contract calls only)', tx: g.transactionHash, expect: 'success' })
}
out.vaultB = await open('v5-open-vault-b', 'App B opens a vault with a daily cap: at most 0.00025 MEC of fees per day per human', { app_name: 'MEkit demo app B (daily cap)', ...base, period: { secs: 86400, limit: '25000' } }, 0.01)

// 3. discovery
const main = await findMainAccount(user).catch(() => null)
const found = await c.queryContractSmart(registry, { sponsors_for: { user, main } })
log('3. sponsors_for:', found.asked, 'asked,', found.eligible.map((e) => e.app_name).join(' | '))
out.sponsorsFor = found.eligible.map((e) => e.vault)

// 4. capped vault sponsors the user
const sMsg = { sponsor: { user, main } }
const s = await c.execute(admin, out.vaultB, sMsg, await autoFee(c, admin, [execMsg(admin, out.vaultB, sMsg)], 'mekit sponsor'), 'mekit sponsor')
const al = await getAllowance({ vault: out.vaultB, user })
const inner = al?.allowance?.allowance
log('4. sponsored', explorerTx(s.transactionHash), 'allowance type', al?.allowance?.['@type'], '->', inner?.['@type'], JSON.stringify(inner?.period_can_spend))
ev.push({ id: 'v5-sponsor-capped', title: 'Capped vault sponsors a verified human: the chain stores a PeriodicAllowance', tx: s.transactionHash, expect: 'success', events: [['set_feegrant', 'granter', out.vaultB]] })

// 5. two free txs, the third in the same day refused by the chain
const app = await sponsoredClient(userW, out.vaultB)
const sign = (m) => app.client.signAndBroadcast(user, [execMsg(user, dep.guestbook.address, { sign: { message: m } })], sponsoredFee(out.vaultB, 200000), 'mekit capped')
for (const i of [1, 2]) {
  const t = await sign(`capped grant, tx ${i} of today`)
  log(`5.${i}`, t.code, explorerTx(t.transactionHash))
  ev.push({ id: `v5-capped-tx${i}`, title: `Free transaction ${i} of today under the daily cap`, tx: t.transactionHash, expect: 'success', feeGranter: out.vaultB })
}
try { const t = await sign('capped grant, tx 3 of today'); log('5.3 unexpected', t.code, t.rawLog) }
catch (e) { out.thirdRefused = e.message.replace(/\s+/g, ' ').slice(0, 220); log('5.3 refused:', out.thirdRefused) }
const after = (await getAllowance({ vault: out.vaultB, user }))?.allowance?.allowance
log('   period_can_spend now', JSON.stringify(after?.period_can_spend), 'reset', after?.period_reset)

fs.writeFileSync(new URL('../deployment.registry.testnet.json', import.meta.url), JSON.stringify({ chainId: 'mechain_400-1', admin, ...out }, null, 2))
const f = new URL('../../../evidence/testnet.json', import.meta.url)
const all = JSON.parse(fs.readFileSync(f, 'utf8'))
all.rows = [...all.rows.filter((x) => !ev.some((e) => e.id === x.id)), ...ev]
fs.writeFileSync(f, JSON.stringify(all, null, 2))
log('written deployment.registry.testnet.json and evidence')
