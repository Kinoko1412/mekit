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

// ---------------------------------------------------------------------------
// Sponsor Registry: any app opens its own vault in one transaction; anyone can ask
// which listed vaults would sponsor a wallet.

const b64 = (s) => (typeof Buffer !== 'undefined' ? Buffer.from(s, 'utf8').toString('base64') : btoa(String.fromCharCode(...new TextEncoder().encode(s))))

/** Read-only smart query over REST (no RPC client needed). Throws with the contract's error on failure. */
export async function smartQuery({ contract, msg, rest = TESTNET.rest, fetchImpl = fetch }) {
  const url = `${rest.replace(/\/$/, '')}/cosmwasm/wasm/v1/contract/${contract}/smart/${encodeURIComponent(b64(JSON.stringify(msg)))}`
  const r = await fetchImpl(url)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.message || j.error || `query HTTP ${r.status}`)
  return j.data
}

/**
 * The new vault's address from a CreateVault transaction: the registry's `vault_listed` wasm event,
 * falling back to the `instantiate` event's `_contract_address` (excluding the registry itself).
 */
export function vaultFromEvents(events = [], registry) {
  const attrs = (e) => Object.fromEntries((e.attributes || []).map((a) => [a.key, a.value]))
  for (const e of events) {
    if (e.type !== 'wasm' && e.type !== 'wasm-vault_listed') continue
    const a = attrs(e)
    if (a.action === 'vault_listed' && a.vault) return a.vault
  }
  for (const e of events) {
    if (e.type !== 'instantiate') continue
    const addr = attrs(e)._contract_address
    if (addr && addr !== registry) return addr
  }
  return null
}

/**
 * Open a Sponsor Vault for your app through the registry. `config` is the vault's InstantiateMsg
 * (snake_case: app_name, per_human, grant_secs, period: { secs, limit }, ...); its `admin` is
 * ignored, the sender becomes the admin. `funds` (e.g. [{ denom: 'umec', amount: '5000000' }])
 * become the vault's first deposit. Returns { vault, txHash }.
 */
export async function createVault({ client, sender, registry, config, label, funds = [], memo = '', net = TESTNET }) {
  const msg = execMsg(sender, registry, { create_vault: { vault: config, label: label ?? null } }, funds)
  // The vault is instantiated in a submessage, which can cost more than the simulation shows: 60% headroom.
  let gas = 800_000
  try { gas = Math.ceil((await client.simulate(sender, [msg], memo)) * 1.6) } catch (e) {
    // A contract refusal is final; anything else (e.g. node cannot simulate) falls back to a fixed gas.
    if (/execute wasm contract failed/i.test(String(e?.message))) throw e
  }
  const res = await client.signAndBroadcast(sender, [msg], minFee(gas, net), memo)
  if (res.code) throw new Error(`CreateVault failed (code ${res.code}): ${res.rawLog || ''}`)
  const vault = vaultFromEvents(res.events, registry)
  if (!vault) throw new Error(`CreateVault ${res.transactionHash}: no vault address in the events`)
  return { vault, txHash: res.transactionHash }
}

/**
 * Which listed vaults would sponsor `user` right now. Returns the `eligible` offers
 * ([{ vault, app_name, check }]). One page of vaults per call; pass `startAfter` / `limit` to page.
 */
export async function sponsorsFor({ registry, user, main, rest = TESTNET.rest, startAfter, limit, fetchImpl = fetch }) {
  const data = await smartQuery({
    contract: registry, rest, fetchImpl,
    msg: { sponsors_for: { user, main: main || null, start_after: startAfter ?? null, limit: limit ?? null } },
  })
  return data?.eligible || []
}

/** A page of listed vaults: { total, vaults: [{ address, creator, app_name, code_id, created_at }] }. */
export async function listVaults({ registry, rest = TESTNET.rest, startAfter, limit, fetchImpl = fetch }) {
  return smartQuery({ contract: registry, rest, fetchImpl, msg: { vaults: { start_after: startAfter ?? null, limit: limit ?? null } } })
}
