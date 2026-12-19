import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addressKind, evmToMe, meToEvm, bothForms, mecToUmec, umecToMec, umecToWei, issuedOnFromDid, maskDid,
  lookupMeId, metamaskChainParams, TESTNET,
} from '../src/index.ts'

// Public testnet account (an ME ID issuer), used only as a known-good encoding pair.
const ME = 'me1ysp96p8g7aagtq05nncptyfkh5kk0zwfl6u9x6'
const EVM = '0x24025d04e8f77a8581f49cf0159136bd2d6789c9'

test('me1 <-> 0x round trip', () => {
  assert.equal(meToEvm(ME), EVM)
  assert.equal(evmToMe(EVM), ME)
  assert.equal(evmToMe(EVM.toUpperCase().replace('0X', '0x')), ME)
  assert.deepEqual(bothForms(EVM), { me: ME, evm: EVM })
})

test('addressKind rejects bad input', () => {
  assert.equal(addressKind(ME), 'me')
  assert.equal(addressKind(EVM), 'evm')
  assert.equal(addressKind(ME.slice(0, -1) + 'q'), 'invalid') // checksum
  assert.equal(addressKind('cosmos1ysp96p8g7aagtq05nncptyfkh5kk0zwfl6u9x6'), 'invalid')
  assert.equal(addressKind('0x1234'), 'invalid')
})

test('MEC uses 8 decimals', () => {
  assert.equal(mecToUmec('1'), 100_000_000n)
  assert.equal(mecToUmec('0.00000001'), 1n)
  assert.equal(umecToMec(10002500000n), '100.025')
  assert.equal(umecToWei(10002500000n), 100025000000000000000n)
  assert.throws(() => mecToUmec('0.000000001'))
})

test('issue date from ME ID number', () => {
  assert.equal(issuedOnFromDid('2612169118330'), '2026-12-16')
  assert.equal(issuedOnFromDid('1788228745701'), undefined) // old test data, not a date
  assert.equal(maskDid('2612169118330'), '261216•••••30')
})

test('MetaMask params', () => {
  assert.equal(metamaskChainParams().chainId, '0x190')
  assert.equal(TESTNET.evmChainId, 400)
})

function fakeFetch(routes: Record<string, [number, unknown]>): typeof fetch {
  return (async (url: string) => {
    const hit = Object.entries(routes).find(([k]) => url.includes(k))
    const [status, body] = hit ? hit[1] : [404, { message: 'no route' }]
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof fetch
}

test('lookupMeId falls back to the sub-account index', async () => {
  const f = fakeFetch({
    '/metaearth/did/did': [500, { code: 2, message: 'codespace did code 111: DID not found' }],
    '/metaearth/kyc/QuerySubAccountDidResponse': [200, { info: { did: '2612169118330', address: ME, status: 'DID_STATUS_ACTIVE', kycLevel: 'KYC_LEVEL_TWO', regionId: 'me_earth', sub_account: 'me1sub' } }],
  })
  const r = await lookupMeId(EVM, { fetch: f })
  assert.equal(r.hasMeId, true)
  assert.equal(r.role, 'sub-account')
  assert.equal(r.kycLevel, 2)
  assert.equal(r.mainAddress, ME)
  assert.equal(r.issuedOn, '2026-12-16')
})

test('lookupMeId: no ME ID', async () => {
  const nf = [500, { code: 2, message: 'codespace did code 111: DID not found' }] as [number, unknown]
  const r = await lookupMeId(ME, { fetch: fakeFetch({ '/metaearth/did/did': nf, QuerySubAccount: nf }) })
  assert.deepEqual(r, { hasMeId: false, queried: ME })
})

test('lookupMeId surfaces real errors', async () => {
  await assert.rejects(lookupMeId(ME, { fetch: fakeFetch({ '/metaearth/did/did': [503, { message: 'upstream down' }] }) }), /upstream down/)
})
