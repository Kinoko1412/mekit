// MEC amounts. Cosmos side: 1 MEC = 10^8 umec. EVM side: 1 MEC = 10^18 wei-units.
// (Verified: an account with 10,002,500,000 umec shows 100.025 × 10^18 via eth_getBalance.)
export const UMEC_PER_MEC = 100_000_000n
export const WEI_PER_UMEC = 10_000_000_000n

export function mecToUmec(mec: string | number): bigint {
  const s = String(mec).trim()
  if (!/^\d+(\.\d{0,8})?$/.test(s)) throw new Error('MEC amount must be a non-negative number with at most 8 decimals')
  const [i, f = ''] = s.split('.')
  return BigInt(i) * UMEC_PER_MEC + BigInt((f + '00000000').slice(0, 8))
}

export function umecToMec(umec: bigint | string | number): string {
  const v = BigInt(umec)
  const neg = v < 0n
  const a = neg ? -v : v
  const i = a / UMEC_PER_MEC
  const f = (a % UMEC_PER_MEC).toString().padStart(8, '0').replace(/0+$/, '')
  return (neg ? '-' : '') + i.toString() + (f ? '.' + f : '')
}

export const umecToWei = (umec: bigint | string) => BigInt(umec) * WEI_PER_UMEC
export const weiToUmec = (wei: bigint | string) => BigInt(wei) / WEI_PER_UMEC
