import { test } from 'node:test'
import assert from 'node:assert/strict'
import { minFee, sponsoredFee, requestSponsor, findMainAccount, getAllowance, execMsg, TESTNET, createVault, sponsorsFor, listVaults, vaultFromEvents } from '../src/index.js'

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

// ---- Sponsor Registry ----

const decodeQuery = (url) => JSON.parse(Buffer.from(decodeURIComponent(url.split('/smart/')[1]), 'base64').toString('utf8'))

test('createVault sends CreateVault with funds, >=1.5x gas headroom, and returns the listed vault', async () => {
  let sent
  const client = {
    simulate: async () => 500_000,
    signAndBroadcast: async (sender, msgs, fee) => {
      sent = { sender, msgs, fee }
      return {
        code: 0,
        transactionHash: 'HASH1',
        events: [
          { type: 'instantiate', attributes: [{ key: '_contract_address', value: 'me1newvault' }, { key: 'code_id', value: '7' }] },
          { type: 'wasm', attributes: [{ key: '_contract_address', value: 'me1registry' }, { key: 'action', value: 'create_vault' }] },
          { type: 'wasm', attributes: [{ key: '_contract_address', value: 'me1registry' }, { key: 'action', value: 'vault_listed' }, { key: 'vault', value: 'me1newvault' }] },
        ],
      }
    },
  }
  const config = { app_name: 'Demo', per_human: '50000', period: { secs: 86400, limit: '10000' } }
  const funds = [{ denom: 'umec', amount: '5000000' }]
  const out = await createVault({ client, sender: 'me1me', registry: 'me1registry', config, label: 'demo', funds })
  assert.deepEqual(out, { vault: 'me1newvault', txHash: 'HASH1' })
  assert.equal(sent.sender, 'me1me')
  assert.equal(sent.msgs[0].value.contract, 'me1registry')
  assert.deepEqual(sent.msgs[0].value.funds, funds)
  assert.deepEqual(JSON.parse(new TextDecoder().decode(sent.msgs[0].value.msg)), { create_vault: { vault: config, label: 'demo' } })
  assert.ok(Number(sent.fee.gas) >= 750_000)
})

test('createVault throws on a failed tx and on a refused simulation', async () => {
  const failed = { simulate: async () => 1, signAndBroadcast: async () => ({ code: 5, rawLog: 'out of gas', transactionHash: 'H', events: [] }) }
  await assert.rejects(createVault({ client: failed, sender: 's', registry: 'r', config: {} }), /code 5/)
  const refused = { simulate: async () => { throw new Error('execute wasm contract failed: per_human must be > 0') }, signAndBroadcast: async () => assert.fail('must not broadcast') }
  await assert.rejects(createVault({ client: refused, sender: 's', registry: 'r', config: {} }), /per_human/)
})

test('vaultFromEvents falls back to the instantiate event, skipping the registry', () => {
  const ev = [
    { type: 'instantiate', attributes: [{ key: '_contract_address', value: 'me1registry' }] },
    { type: 'instantiate', attributes: [{ key: '_contract_address', value: 'me1v2' }] },
  ]
  assert.equal(vaultFromEvents(ev, 'me1registry'), 'me1v2')
  assert.equal(vaultFromEvents([], 'me1registry'), null)
})

test('sponsorsFor runs a REST smart query and returns the eligible offers', async () => {
  let url
  const offer = { vault: 'me1v', app_name: 'Demo', check: { eligible: true } }
  const fetchImpl = async (u) => { url = u; return res(200, { data: { eligible: [offer], asked: 3, last: 'me1v' } }) }
  const out = await sponsorsFor({ registry: 'me1reg', user: 'me1u', rest: 'http://rest/', limit: 10, fetchImpl })
  assert.deepEqual(out, [offer])
  assert.ok(url.startsWith('http://rest/cosmwasm/wasm/v1/contract/me1reg/smart/'))
  assert.deepEqual(decodeQuery(url), { sponsors_for: { user: 'me1u', main: null, start_after: null, limit: 10 } })
})

test('sponsorsFor surfaces query errors', async () => {
  const fetchImpl = async () => res(500, { message: 'Generic error: bad address' })
  await assert.rejects(sponsorsFor({ registry: 'r', user: 'u', fetchImpl }), /bad address/)
})

test('listVaults pages through the registry', async () => {
  let url
  const page = { total: 1, vaults: [{ address: 'me1v', creator: 'me1c', app_name: 'Demo', code_id: 7, created_at: 1 }] }
  const out = await listVaults({ registry: 'me1reg', startAfter: 'me1a', limit: 5, fetchImpl: async (u) => { url = u; return res(200, { data: page }) } })
  assert.deepEqual(out, page)
  assert.deepEqual(decodeQuery(url), { vaults: { start_after: 'me1a', limit: 5 } })
})
