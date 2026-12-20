// MEkit Sponsor relayer on Cloudflare Workers (port of packages/sponsor/src/relayer.js).
//
// A brand-new user has 0 MEC, so they cannot pay for the vault's Sponsor call themselves; this
// Worker signs that one call for them. It is NOT a wallet: the deposit lives in the vault contract,
// and this hot key holds 0 MEC — its own gas is paid through a fee grant from FEE_GRANTER (the admin).
// All the rules (ME ID active, KYC level, one grant per human) are enforced by the contract.
//
// Endpoints
//   GET  /health                -> { ok, relayer, vault }
//   GET  /check?user=&main=     -> the contract's Check (free, read-only)
//   POST /sponsor {user, main?} -> Check first (refuse for free) -> simulate x1.4 -> execute Sponsor
//
// HTTP only (RPC over https, REST over https); no websockets.

import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'

// Copied from packages/sponsor/src/index.js (TESTNET, findMainAccount, explorerTx). Copied rather
// than imported so the bundle resolves a single copy of @cosmjs from this package.
export const TESTNET = {
  chainId: 'mechain_400-1',
  rpc: 'https://beta-hub-26657.explorer-testnet.me',
  rest: 'https://beta-hub-1317.explorer-testnet.me',
  explorer: 'https://www.explorer-testnet.me',
  denom: 'umec',
  gasPrice: '0.02umec',
  minFee: 10_000, // ME Hub charges at least 10,000 umec per transaction
}
const net = TESTNET

// The testnet's nginx returns 403 to requests with no User-Agent, and Workers' fetch() sends none.
// So every RPC (via cosmjs HttpEndpoint headers) and REST call carries an explicit one.
const HEADERS = { 'user-agent': 'mekit-relay/0.1 (+https://github.com/Kinoko1412/mekit)' }
const get = (url) => fetch(url, { headers: HEADERS })
const explorerTx = (hash) => `${net.explorer}/en-US/transactions/${hash}`

/** Sub-account -> main account of its ME ID (off-chain helper; the vault re-checks on chain). */
export async function findMainAccount(user) {
  const direct = await get(`${net.rest}/metaearth/did/did?address=${user}`)
  if (direct.ok) return null // user is itself a main account
  const r = await get(`${net.rest}/metaearth/kyc/QuerySubAccountDidResponse?sub_account=${user}`)
  if (!r.ok) return null
  const j = await r.json()
  const info = j.info || j.did_info || j
  return info.address || info.main_account || null
}

const ADDR = /^me1[0-9a-z]{38,}$/

// ---------------------------------------------------------------------------
// Soft rate limit, in isolate memory only.
//
// Deliberately NOT KV (a KV write per request would burn the free-tier write quota) and NOT a
// Durable Object. Each Workers isolate has its own Map, so this only slows down a single noisy
// client hitting the same isolate; it is not a security boundary.
// The real gate is the contract: one grant per human (ME ID), and Check is run first as a free
// dry run, so an ineligible request is refused before any gas is spent.
const recent = new Map() // key -> [timestamps]
function limited(key, max, windowMs = 60_000) {
  const now = Date.now()
  const hits = (recent.get(key) || []).filter((t) => now - t < windowMs)
  if (hits.length >= max) { recent.set(key, hits); return true }
  hits.push(now)
  recent.set(key, hits)
  if (recent.size > 5000) { // keep memory bounded
    for (const [k, v] of recent) if (!v.length || now - v[v.length - 1] >= windowMs) recent.delete(k)
  }
  return false
}

// ---------------------------------------------------------------------------
// One signing client per isolate (rebuilt if the mnemonic changes or connecting failed).
let cached = null // { mnemonic, promise }
function relayer(env) {
  if (!env.RELAYER_MNEMONIC) throw Object.assign(new Error('RELAYER_MNEMONIC is not set'), { status: 500, code: 'not_configured' })
  if (!cached || cached.mnemonic !== env.RELAYER_MNEMONIC) {
    const promise = (async () => {
      const wallet = await DirectSecp256k1HdWallet.fromMnemonic(env.RELAYER_MNEMONIC, { prefix: 'me' })
      const [{ address }] = await wallet.getAccounts()
      const client = await SigningCosmWasmClient.connectWithSigner({ url: net.rpc, headers: HEADERS }, wallet, { gasPrice: GasPrice.fromString(net.gasPrice) })
      return { address, client }
    })()
    promise.catch(() => { if (cached?.promise === promise) cached = null })
    cached = { mnemonic: env.RELAYER_MNEMONIC, promise }
  }
  return cached.promise
}

function vaultOf(env) {
  if (!ADDR.test(env.VAULT || '')) throw Object.assign(new Error('VAULT is not set'), { status: 500, code: 'not_configured' })
  return env.VAULT
}

async function check(env, user, main) {
  if (!ADDR.test(user || '')) return { status: 400, body: { code: 'bad_address', reason: 'user must be an me1… address' } }
  if (main && !ADDR.test(main)) return { status: 400, body: { code: 'bad_address', reason: 'main must be an me1… address' } }
  const vault = vaultOf(env)
  const mainAcct = main || (await findMainAccount(user).catch(() => null))
  const { client } = await relayer(env)
  const result = await client.queryContractSmart(vault, { check: { user, main: mainAcct } })
  return { status: 200, body: result, mainAcct, vault }
}

async function sponsor(env, { user, main } = {}) {
  const c = await check(env, user, main)
  if (c.status !== 200) return c
  // Free dry run first: never spend gas on a call the contract would refuse.
  if (!c.body.eligible) return { status: 403, body: c.body }

  const { address, client } = await relayer(env)
  const msg = { sponsor: { user, main: c.mainAcct } }
  const execMsg = {
    typeUrl: '/cosmwasm.wasm.v1.MsgExecuteContract',
    value: { sender: address, contract: c.vault, msg: new TextEncoder().encode(JSON.stringify(msg)), funds: [] },
  }
  const gas = Math.ceil((await client.simulate(address, [execMsg], 'mekit sponsor')) * 1.4)
  const fee = { amount: [{ denom: net.denom, amount: String(Math.max(Math.ceil(gas * 0.02), net.minFee)) }], gas: String(gas) }
  if (env.FEE_GRANTER) fee.granter = env.FEE_GRANTER // relayer holds 0 MEC; admin's fee grant pays
  const res = await client.execute(address, c.vault, msg, fee, 'mekit sponsor')
  console.log(`sponsored ${user} (${c.body.me_id}) tx ${res.transactionHash}`)
  return { status: 200, body: { ...c.body, txhash: res.transactionHash, explorer: explorerTx(res.transactionHash), height: res.height } }
}

// ---------------------------------------------------------------------------
function corsHeaders(req, env) {
  const origin = req.headers.get('origin')
  const allow = (env.ALLOW_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)
  const h = { vary: 'origin' }
  if (origin && allow.includes(origin)) {
    h['access-control-allow-origin'] = origin
    h['access-control-allow-methods'] = 'GET, POST, OPTIONS'
    h['access-control-allow-headers'] = 'content-type'
    h['access-control-max-age'] = '86400'
  }
  return h
}

const json = (status, body, headers) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

// Surface the contract's own error text (e.g. "this ME ID was already sponsored").
const chainReason = (e) => String(e?.message || e).replace(/^.*?failed to execute message; message index: 0: /, '')

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    const url = new URL(req.url)
    const ip = req.headers.get('cf-connecting-ip') || 'local'

    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        const { address } = await relayer(env)
        return json(200, { ok: true, relayer: address, vault: env.VAULT }, cors)
      }

      if (req.method === 'GET' && url.pathname === '/check') {
        if (limited(`check:${ip}`, 30)) return json(429, { code: 'rate_limited', reason: 'too many requests, try again in a minute' }, cors)
        const out = await check(env, url.searchParams.get('user'), url.searchParams.get('main') || null)
        return json(out.status, out.body, cors)
      }

      if (req.method === 'POST' && url.pathname === '/sponsor') {
        if (limited(`sponsor:${ip}`, 6)) return json(429, { code: 'rate_limited', reason: 'too many requests, try again in a minute' }, cors)
        const text = await req.text()
        if (text.length > 4096) return json(413, { error: 'too large' }, cors)
        let body
        try { body = JSON.parse(text || '{}') } catch { return json(400, { code: 'bad_json', reason: 'body must be JSON' }, cors) }
        const out = await sponsor(env, body)
        return json(out.status, out.body, cors)
      }

      return json(404, { error: 'not found' }, cors)
    } catch (e) {
      if (e?.status) return json(e.status, { code: e.code, reason: e.message }, cors)
      return json(400, { code: 'chain_error', reason: chainReason(e) }, cors)
    }
  },
}
