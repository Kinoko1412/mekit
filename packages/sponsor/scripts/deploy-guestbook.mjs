// Upload + instantiate the Guestbook demo target. node scripts/deploy-guestbook.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { MsgInstantiateContract } from 'cosmjs-types/cosmwasm/wasm/v1/tx.js'
import { TESTNET, explorerTx, autoFee } from '../src/index.js'
const key = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', 'testnet-granter.json'), 'utf8'))
const w = await DirectSecp256k1HdWallet.fromMnemonic(key.mnemonic, { prefix: 'me' })
const [{ address }] = await w.getAccounts()
const c = await SigningCosmWasmClient.connectWithSigner(TESTNET.rpc, w, { gasPrice: GasPrice.fromString(TESTNET.gasPrice) })
const up = await c.upload(address, fs.readFileSync(new URL('../../../contracts/guestbook/artifacts/guestbook.wasm', import.meta.url)), 'auto', 'mekit guestbook upload')
console.log('upload', up.codeId, explorerTx(up.transactionHash))
const any = { typeUrl: '/cosmwasm.wasm.v1.MsgInstantiateContract', value: MsgInstantiateContract.fromPartial({ sender: address, admin: address, codeId: BigInt(up.codeId), label: 'mekit-guestbook', msg: new TextEncoder().encode('{}'), funds: [] }) }
const inst = await c.instantiate(address, up.codeId, {}, 'mekit-guestbook', await autoFee(c, address, [any], 'mekit guestbook instantiate'), { admin: address, memo: 'mekit guestbook instantiate' })
console.log('guestbook', inst.contractAddress, explorerTx(inst.transactionHash))
const dep = JSON.parse(fs.readFileSync(new URL('../deployment.testnet.json', import.meta.url), 'utf8'))
dep.guestbook = { codeId: up.codeId, address: inst.contractAddress, txs: { upload: up.transactionHash, instantiate: inst.transactionHash } }
fs.writeFileSync(new URL('../deployment.testnet.json', import.meta.url), JSON.stringify(dep, null, 2))
