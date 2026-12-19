import { test } from 'node:test'
import assert from 'node:assert/strict'
import { minFee, sponsoredFee, requestSponsor, findMainAccount, getAllowance, execMsg, TESTNET } from '../src/index.js'

const res = (status, body) => ({ ok: status < 300, status, json: async () => body })

test('fees never go below ME Hub minimum of 10,000 umec', () => {
  assert.equal(minFee(100_000).amount[0].amount, '10000')        // 0.02 * 100k = 2,000 -> floored
  assert.equal(minFee(1_000_000).amount[0].amount, '20000')      // above the floor, untouched
})

test('sponsoredFee names the vault as fee granter', () => {
  const f = sponsoredFee('me1vault', 300_000)
  assert.equal(f.granter, 'me1vault')
  assert.equal(f.amount[0].denom, 'umec')
})

test('requestSponsor surfaces the vault reason and code on refusal', async () => {
  const fetchImpl = async () => res(403, { eligible: false, code: 'already_sponsored', reason: 'this ME ID was already sponsored' })
  await assert.rejects(requestSponsor({ relayerUrl: 'http://x/', user: 'me1a', fetchImpl }), (e) => e.code === 'already_sponsored' && /already sponsored/.test(e.message))
})

test('requestSponsor posts user and main', async () => {
  let seen
  const fetchImpl = async (url, init) => { seen = { url, body: JSON.parse(init.body) }; return res(200, { txhash: 'ABC' }) }
  const out = await requestSponsor({ relayerUrl: 'http://x/', user: 'me1sub', main: 'me1main', fetchImpl })
  assert.equal(out.txhash, 'ABC')
  assert.equal(seen.url, 'http://x/sponsor')
  assert.deepEqual(seen.body, { user: 'me1sub', main: 'me1main' })
})

test('findMainAccount: main accounts return null, sub-accounts return their main', async () => {
  const main = async (u) => (u.includes('/did/did') ? res(200, { info: { did: '1' } }) : res(404, {}))
  assert.equal(await findMainAccount('me1main', { fetchImpl: main }), null)
  const sub = async (u) => (u.includes('/did/did') ? res(500, {}) : res(200, { info: { address: 'me1main', sub_account: 'me1sub' } }))
  assert.equal(await findMainAccount('me1sub', { fetchImpl: sub }), 'me1main')
})

test('getAllowance returns null when there is no grant', async () => {
  assert.equal(await getAllowance({ vault: 'v', user: 'u', fetchImpl: async () => res(404, {}) }), null)
  const a = await getAllowance({ vault: 'v', user: 'u', fetchImpl: async () => res(200, { allowance: { granter: 'v' } }) })
  assert.equal(a.granter, 'v')
})

test('execMsg encodes the contract message as JSON bytes', () => {
  const m = execMsg('me1s', 'me1c', { sponsor: { user: 'me1u' } })
  assert.equal(m.typeUrl, '/cosmwasm.wasm.v1.MsgExecuteContract')
  assert.deepEqual(JSON.parse(new TextDecoder().decode(m.value.msg)), { sponsor: { user: 'me1u' } })
  assert.equal(TESTNET.chainId, 'mechain_400-1')
})
