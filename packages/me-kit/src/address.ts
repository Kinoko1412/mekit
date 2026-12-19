import { bech32Decode, bech32Encode } from './bech32.ts'

const HEX40 = /^0x[0-9a-fA-F]{40}$/

export type AddressKind = 'me' | 'evm' | 'invalid'

export function addressKind(addr: string): AddressKind {
  const a = addr.trim()
  if (HEX40.test(a)) return 'evm'
  try {
    const { hrp, bytes } = bech32Decode(a)
    return hrp === 'me' && bytes.length === 20 ? 'me' : 'invalid'
  } catch {
    return 'invalid'
  }
}

/** 0x… → me1… (same 20 bytes, different encoding). */
export function evmToMe(evm: string): string {
  const a = evm.trim()
  if (!HEX40.test(a)) throw new Error('not a 0x address (expected 0x + 40 hex chars)')
  const bytes = new Uint8Array(20)
  for (let i = 0; i < 20; i++) bytes[i] = parseInt(a.slice(2 + i * 2, 4 + i * 2), 16)
  return bech32Encode('me', bytes)
}

/** me1… → 0x… (same 20 bytes, different encoding; lower-case, no EIP-55 checksum). */
export function meToEvm(me: string): string {
  const { hrp, bytes } = bech32Decode(me.trim())
  if (hrp !== 'me') throw new Error(`expected prefix "me", got "${hrp}"`)
  if (bytes.length !== 20) throw new Error('expected a 20-byte account address')
  return '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Accepts either form and returns both. */
export function bothForms(addr: string): { me: string; evm: string } {
  const k = addressKind(addr)
  if (k === 'me') return { me: addr.trim(), evm: meToEvm(addr) }
  if (k === 'evm') return { me: evmToMe(addr), evm: addr.trim().toLowerCase() }
  throw new Error('not a Meta Earth address (expected me1… or 0x…)')
}

// IMPORTANT (why this is not enough on its own):
// One mnemonic produces TWO different accounts on Meta Earth: a Cosmos-derived main account (me1…)
// and an ETH-derived account (0x…). Converting 0x → me1 gives the ETH account's own me1 form,
// NOT the main account that holds the ME ID. The ETH account only "has" an ME ID after it is bound
// as a sub-account (MsgCreateSubAccount). Use lookupMeId(), which checks both paths.
