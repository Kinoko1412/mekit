// Hits the public ME testnet. Run with: npm run test:live
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lookupMeId, getBalanceUmec, TESTNET } from '../src/index.ts'

const REST = TESTNET.rest

async function firstDidWithSubAccount() {
  const r = await fetch(`${REST}/metaearth/kyc/DIDs?pagination.limit=200`).then((x) => x.json())
  const info = r.infos.find((i: any) => i.sub_account)
  assert.ok(info, 'testnet has at least one ME ID with a bound sub-account')
  return info
}

test('live: main account resolves', async () => {
  const info = await firstDidWithSubAccount()
  const res = await lookupMeId(info.address)
  assert.equal(res.hasMeId, true)
  assert.equal(res.role, 'main')
})

test('live: sub-account resolves to the same ME ID (raw endpoint says "DID not found")', async () => {
  const info = await firstDidWithSubAccount()
  const raw = await fetch(`${REST}/metaearth/did/did?address=${info.sub_account}`).then((x) => x.json())
  assert.match(raw.message ?? '', /DID not found/)
  const res = await lookupMeId(info.sub_account)
  assert.equal(res.hasMeId, true)
  assert.equal(res.role, 'sub-account')
  assert.equal(res.did, info.did)
})

test('live: EVM chain id is 400', async () => {
  const r = await fetch(TESTNET.evmRpc!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }) }).then((x) => x.json())
  assert.equal(parseInt(r.result, 16), 400)
})

test('live: balance query works', async () => {
  const info = await firstDidWithSubAccount()
  const b = await getBalanceUmec(info.address)
  assert.equal(typeof b, 'bigint')
})
