// Smoke test: can a CosmWasm contract on ME issue and revoke a native x/feegrant allowance?
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { TESTNET, explorerTx, autoFee, execMsg, getAllowance } from '../src/index.js'
const [user, main] = process.argv.slice(2)
const dep = JSON.parse(fs.readFileSync(new URL('../deployment.testnet.json', import.meta.url), 'utf8'))
const key = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', 'testnet-granter.json'), 'utf8'))
const w = await DirectSecp256k1HdWallet.fromMnemonic(key.mnemonic, { prefix: 'me' })
const [{ address }] = await w.getAccounts()
const c = await SigningCosmWasmClient.connectWithSigner(TESTNET.rpc, w, { gasPrice: GasPrice.fromString(TESTNET.gasPrice) })
const run = async (label, msg) => {
  try {
    const r = await c.execute(address, dep.vault, msg, await autoFee(c, address, [execMsg(address, dep.vault, msg)], `mekit ${label}`), `mekit ${label}`)
    console.log(label, 'OK', explorerTx(r.transactionHash)); return r
  } catch (e) { console.log(label, 'FAIL', e.message.slice(0, 400)) }
}
await run('sponsor', { sponsor: { user, main: main || null } })
console.log('allowance', JSON.stringify(await getAllowance({ vault: dep.vault, user })))
await run('sponsor-again', { sponsor: { user, main: main || null } })
await run('revoke', { revoke: { user } })
console.log('allowance after revoke', JSON.stringify(await getAllowance({ vault: dep.vault, user })))
