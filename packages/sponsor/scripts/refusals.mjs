// Put refusals on chain as evidence: broadcast Sponsor calls the vault must reject.
// The fee is fixed (no simulation) so the failed tx is recorded in a block and visible in the explorer.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { TESTNET, explorerTx, execMsg, minFee } from '../src/index.js'
const dep = JSON.parse(fs.readFileSync(new URL('../deployment.testnet.json', import.meta.url), 'utf8'))
const key = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', 'testnet-granter.json'), 'utf8'))
const w = await DirectSecp256k1HdWallet.fromMnemonic(key.mnemonic, { prefix: 'me' })
const [{ address }] = await w.getAccounts()
const c = await SigningCosmWasmClient.connectWithSigner(TESTNET.rpc, w, { gasPrice: GasPrice.fromString(TESTNET.gasPrice) })
const cases = JSON.parse(process.argv[2])
const out = []
for (const { label, msg } of cases) {
  const r = await c.signAndBroadcast(address, [execMsg(address, dep.vault, msg)], minFee(400000), `mekit ${label}`)
  const reason = (r.rawLog || '').replace(/^.*?message index: 0: /, '').replace(/: execute wasm contract failed.*$/, '')
  console.log(label, 'code', r.code, explorerTx(r.transactionHash), reason)
  out.push({ label, code: r.code, tx: r.transactionHash, reason })
}
fs.writeFileSync(new URL('../refusals.out.json', import.meta.url), JSON.stringify(out, null, 2))
