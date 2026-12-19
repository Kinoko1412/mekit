// Relayer: a tiny HTTP service that calls the vault's Sponsor on a user's behalf.
//
// Why it exists: a brand-new user has 0 MEC, so they cannot pay for the Sponsor call itself.
// What it is NOT: a wallet. The deposit lives in the vault contract; this key only pays for Sponsor
// calls (10,000 umec = 0.0001 MEC each) and can itself run on a fee grant from the app's admin, so it may hold 0 MEC.
// All the rules (ME ID active, KYC level, one grant per human) are enforced by the contract; a
// compromised relayer can at worst sponsor people who are eligible anyway.
//
// Run:  RELAYER_MNEMONIC="..." VAULT=me1... node src/relayer.js     (PORT defaults to 8787)

import http from 'node:http'
import { DirectSecp256k1HdWallet } from '@cosmjs/proto-signing'
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate'
import { GasPrice } from '@cosmjs/stargate'
import { TESTNET, findMainAccount, explorerTx } from './index.js'

export async function createRelayer({ mnemonic, vault, feeGranter = null, net = TESTNET, log = console.log }) {
  const wallet = await DirectSecp256k1HdWallet.fromMnemonic(mnemonic, { prefix: 'me' })
  const [{ address }] = await wallet.getAccounts()
  const client = await SigningCosmWasmClient.connectWithSigner(net.rpc, wallet, { gasPrice: GasPrice.fromString(net.gasPrice) })
  const recent = new Map() // ip -> [timestamps], a soft rate limit; the contract is the real gate

  async function sponsor({ user, main }, ip = 'local') {
    const now = Date.now()
    const hits = (recent.get(ip) || []).filter((t) => now - t < 60_000)
    if (hits.length >= 6) return { status: 429, body: { code: 'rate_limited', reason: 'too many requests, try again in a minute' } }
    recent.set(ip, [...hits, now])

    if (!/^me1[0-9a-z]{38,}$/.test(user || '')) return { status: 400, body: { code: 'bad_address', reason: 'user must be an me1… address' } }
    const mainAcct = main || (await findMainAccount(user, { net }).catch(() => null))

    // Free dry run first: never spend gas on a call the contract would refuse.
    const check = await client.queryContractSmart(vault, { check: { user, main: mainAcct } })
    if (!check.eligible) return { status: 403, body: check }

    const msg = { sponsor: { user, main: mainAcct } }
    const gas = Math.ceil((await client.simulate(address, [execAny(address, vault, msg)], 'mekit sponsor')) * 1.4)
    const fee = { amount: [{ denom: net.denom, amount: String(Math.max(Math.ceil(gas * 0.02), net.minFee)) }], gas: String(gas) }
    if (feeGranter) fee.granter = feeGranter
    const res = await client.execute(address, vault, msg, fee, 'mekit sponsor')
    log(`sponsored ${user} (${check.me_id}) tx ${res.transactionHash}`)
    return { status: 200, body: { ...check, txhash: res.transactionHash, explorer: explorerTx(res.transactionHash, net), height: res.height } }
  }

  return { address, sponsor, client }
}

function execAny(sender, contract, msg) {
  return {
    typeUrl: '/cosmwasm.wasm.v1.MsgExecuteContract',
    value: { sender, contract, msg: new TextEncoder().encode(JSON.stringify(msg)), funds: [] },
  }
}

export function serve(relayer, { port = 8787, allowOrigin = '*' } = {}) {
  const server = http.createServer(async (req, res) => {
    res.setHeader('access-control-allow-origin', allowOrigin)
    res.setHeader('access-control-allow-headers', 'content-type')
    if (req.method === 'OPTIONS') return res.end()
    if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true, relayer: relayer.address })
    if (req.method !== 'POST' || req.url !== '/sponsor') return json(res, 404, { error: 'not found' })
    let body = ''
    for await (const chunk of req) { body += chunk; if (body.length > 4096) return json(res, 413, { error: 'too large' }) }
    try {
      const out = await relayer.sponsor(JSON.parse(body || '{}'), req.socket.remoteAddress)
      json(res, out.status, out.body)
    } catch (e) {
      // Surface the contract's own error text (e.g. "this ME ID was already sponsored").
      json(res, 400, { code: 'chain_error', reason: String(e.message || e).replace(/^.*?failed to execute message; message index: 0: /, '') })
    }
  })
  return new Promise((r) => server.listen(port, () => r(server)))
}

const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('relayer.js')) {
  const { RELAYER_MNEMONIC, VAULT, FEE_GRANTER, PORT } = process.env
  if (!RELAYER_MNEMONIC || !VAULT) { console.error('set RELAYER_MNEMONIC and VAULT'); process.exit(1) }
  const r = await createRelayer({ mnemonic: RELAYER_MNEMONIC, vault: VAULT, feeGranter: FEE_GRANTER || null })
  await serve(r, { port: Number(PORT || 8787) })
  console.log(`relayer ${r.address} for vault ${VAULT} on :${PORT || 8787}`)
}
