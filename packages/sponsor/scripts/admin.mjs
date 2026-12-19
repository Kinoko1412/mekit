// node scripts/admin.mjs <contract> '<json msg>' [umec-to-attach] [memo]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { TESTNET, explorerTx, autoFee, execMsg } from '../src/index.js'
const [contract, json, umec, memo = 'mekit admin'] = process.argv.slice(2)
const key = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.mekit', process.env.KEY || 'testnet-granter.json'), 'utf8'))
const w = await DirectSecp256k1HdWallet.fromMnemonic(key.mnemonic, { prefix: 'me' })
const [{ address }] = await w.getAccounts()
const c = await SigningCosmWasmClient.connectWithSigner(TESTNET.rpc, w, { gasPrice: GasPrice.fromString(TESTNET.gasPrice) })
const msg = JSON.parse(json); const funds = umec ? [{ denom: 'umec', amount: umec }] : []
const r = await c.execute(address, contract, msg, await autoFee(c, address, [execMsg(address, contract, msg, funds)], memo), memo, funds)
console.log('OK', explorerTx(r.transactionHash))
