// @mekit/sponsor — one verified human, one gas grant, on ME Network.
//
// App side:   checkEligibility() -> requestSponsor() -> sponsoredFee() on every tx the user sends.
// Server side: see relayer.js (it only calls the vault; it never holds the deposit).

import { SigningCosmWasmClient, CosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice, calculateFee } from '@cosmjs/stargate'

export const TESTNET = {
  chainId: 'mechain_400-1',
  rpc: 'https://beta-hub-26657.explorer-testnet.me',
  rest: 'https://beta-hub-1317.explorer-testnet.me',
  explorer: 'https://www.explorer-testnet.me',
  denom: 'umec',
  gasPrice: '0.02umec',
  // ME Hub charges at least 10,000 umec per transaction.
  minFee: 10_000,
}

export const explorerTx = (hash, net = TESTNET) => `${net.explorer}/en-US/transactions/${hash}`
export const explorerAccount = (addr, net = TESTNET) => `${net.explorer}/en-US/accountDetails/${addr}`

/** Free, read-only: would the vault sponsor this wallet, and if not, why? */
export async function checkEligibility({ vault, user, main, client, net = TESTNET }) {
  const c = client || (await CosmWasmClient.connect(net.rpc))
  return c.queryContractSmart(vault, { check: { user, main: main || null } })
}

/** The grant this vault gave `user`, or null. */
export async function getGrant({ vault, user, client, net = TESTNET }) {
  const c = client || (await CosmWasmClient.connect(net.rpc))
  return c.queryContractSmart(vault, { grant: { user } })
}

/** The live x/feegrant allowance on chain (what the chain will actually pay from). */
export async function getAllowance({ vault, user, net = TESTNET, fetchImpl = fetch }) {
  const r = await fetchImpl(`${net.rest}/cosmos/feegrant/v1beta1/allowance/${vault}/${user}`)
  if (r.status === 404 || r.status === 500) return null
  const j = await r.json()
  return j.allowance || null
}

/**
 * For a wallet that is the sub-account of an ME ID, find the main account (off-chain helper).
 * The vault re-checks the binding on chain, so a wrong answer here can only make the call fail.
 */
export async function findMainAccount(user, { net = TESTNET, fetchImpl = fetch } = {}) {
  const direct = await fetchImpl(`${net.rest}/metaearth/did/did?address=${user}`)
  if (direct.ok) return null // user is itself a main account
  const r = await fetchImpl(`${net.rest}/metaearth/kyc/QuerySubAccountDidResponse?sub_account=${user}`)
  if (!r.ok) return null
  const j = await r.json()
  const info = j.info || j.did_info || j
  return info.address || info.main_account || null
}

/** Ask a relayer to call Sponsor for `user`. Returns { txhash, grant } or throws with the vault's reason. */
export async function requestSponsor({ relayerUrl, user, main, fetchImpl = fetch }) {
  const r = await fetchImpl(`${relayerUrl.replace(/\/$/, '')}/sponsor`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user, main: main || null }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e = new Error(j.reason || j.error || `relayer HTTP ${r.status}`)
    e.code = j.code
    throw e
  }
  return j
}

/** Fee for `gas` at the chain's gas price, never below ME Hub's 10,000 umec floor. */
export function minFee(gas, net = TESTNET) {
  const fee = calculateFee(Math.ceil(gas), GasPrice.fromString(net.gasPrice))
  return { amount: [{ denom: net.denom, amount: String(Math.max(Number(fee.amount[0].amount), net.minFee)) }], gas: fee.gas }
}

/** Simulate a list of messages and return a floored fee with 40% headroom. */
export async function autoFee(client, sender, msgs, memo = '', net = TESTNET) {
  const gas = await client.simulate(sender, msgs, memo)
  return minFee(Math.ceil(gas * 1.4), net)
}

/** A fee object that makes the vault pay. Pass it as the `fee` of any signAndBroadcast / execute. */
export function sponsoredFee(vault, gas, net = TESTNET) {
  return { ...minFee(gas, net), granter: vault }
}

/** Connect a signer and get a client whose execute() is paid by the vault. */
export async function sponsoredClient(signer, vault, net = TESTNET) {
  const client = await SigningCosmWasmClient.connectWithSigner(net.rpc, signer, { gasPrice: GasPrice.fromString(net.gasPrice) })
  const [{ address }] = await signer.getAccounts()
  return {
    client,
    address,
    /** Execute a contract with fees paid by the vault. Gas is simulated first, with 40% headroom. */
    async execute(contract, msg, memo = '', funds = []) {
      const execMsg = {
        typeUrl: '/cosmwasm.wasm.v1.MsgExecuteContract',
        value: { sender: address, contract, msg: new TextEncoder().encode(JSON.stringify(msg)), funds },
      }
      let gas = 250_000
      try { gas = Math.ceil((await client.simulate(address, [execMsg], memo)) * 1.4) } catch { /* simulation needs fee funds on some nodes; fall back */ }
      return client.signAndBroadcast(address, [execMsg], sponsoredFee(vault, gas, net), memo)
    },
  }
}

/** A MsgExecuteContract EncodeObject, for simulate / signAndBroadcast. */
export function execMsg(sender, contract, msg, funds = []) {
  return { typeUrl: '/cosmwasm.wasm.v1.MsgExecuteContract', value: { sender, contract, msg: new TextEncoder().encode(JSON.stringify(msg)), funds } }
}
