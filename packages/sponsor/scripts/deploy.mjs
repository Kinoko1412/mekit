// Upload + instantiate + fund the Sponsor Vault on ME testnet.
// Usage: node scripts/deploy.mjs <path-to-wasm> [fundMEC]
// Reads the admin key from ~/.mekit/testnet-granter.json (never committed).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { TESTNET, explorerTx, minFee, autoFee, execMsg } from '../src/index.js'
import { MsgInstantiateContract } from 'cosmjs-types/cosmwasm/wasm/v1/tx.js'

const [wasmPath, fundMec = '1'] = process.argv.slice(2)
const key = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', 'testnet-granter.json'), 'utf8'))
const wallet = await DirectSecp256k1HdWallet.fromMnemonic(key.mnemonic, { prefix: 'me' })
const [{ address }] = await wallet.getAccounts()
const client = await SigningCosmWasmClient.connectWithSigner(TESTNET.rpc, wallet, { gasPrice: GasPrice.fromString(TESTNET.gasPrice) })
const out = { admin: address, txs: {} }

const reuse = process.env.CODE_ID
let up
if (reuse) { up = { codeId: Number(reuse), transactionHash: process.env.UPLOAD_TX || '' } } else {
  up = await client.upload(address, fs.readFileSync(wasmPath), 'auto', 'mekit sponsor-vault upload')
}
out.codeId = up.codeId; out.txs.upload = up.transactionHash
console.log('upload', up.codeId, explorerTx(up.transactionHash))

const initMsg = {
  app_name: 'MEkit Sponsor demo',
  per_human: '200000', // 0.002 MEC = up to 20 basic contract calls at the 10,000 umec minimum fee
  grant_secs: 7 * 24 * 3600,
}
const instAny = { typeUrl: '/cosmwasm.wasm.v1.MsgInstantiateContract', value: MsgInstantiateContract.fromPartial({ sender: address, admin: address, codeId: BigInt(up.codeId), label: 'mekit-sponsor-vault', msg: new TextEncoder().encode(JSON.stringify(initMsg)), funds: [] }) }
const inst = await client.instantiate(address, up.codeId, initMsg, 'mekit-sponsor-vault', await autoFee(client, address, [instAny], 'mekit sponsor-vault instantiate'), { admin: address, memo: 'mekit sponsor-vault instantiate' })
out.vault = inst.contractAddress; out.txs.instantiate = inst.transactionHash
console.log('vault', inst.contractAddress, explorerTx(inst.transactionHash))

const amount = String(Math.round(Number(fundMec) * 1e8))
const funds = [{ denom: 'umec', amount }]
const fund = await client.execute(address, inst.contractAddress, { fund: {} }, await autoFee(client, address, [execMsg(address, inst.contractAddress, { fund: {} }, funds)], 'mekit sponsor-vault fund'), 'mekit sponsor-vault fund', funds)
out.txs.fund = fund.transactionHash
console.log('fund', amount, explorerTx(fund.transactionHash))

// Keep earlier vaults (and the guestbook) on record; the newest vault becomes the live one.
const file = new URL('../deployment.testnet.json', import.meta.url)
const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
const { previous, history = [], guestbook, chainId, ...last } = prev
if (previous) history.push(previous)
if (last.vault) history.push({ codeId: last.codeId, vault: last.vault, txs: last.txs })
const next = { chainId: 'mechain_400-1', ...out, guestbook, history }
fs.writeFileSync(file, JSON.stringify(next, null, 2))
console.log(JSON.stringify(next, null, 2))
