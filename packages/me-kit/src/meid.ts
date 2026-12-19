import { addressKind, evmToMe } from './address.ts'
import { getNetwork, type MeNetwork, type NetworkName } from './networks.ts'

export interface MeIdResult {
  hasMeId: boolean
  /** How the address relates to the ME ID: the main account, or a bound (ETH) sub-account. */
  role?: 'main' | 'sub-account'
  /** The address that was looked up, in me1… form. */
  queried: string
  active?: boolean
  status?: string
  /** 0–5; ME's "Advanced verification" is level 2. */
  kycLevel?: number
  region?: string
  mainAddress?: string
  subAccount?: string
  /** The ME ID number. Personal data — show it masked (see maskDid). */
  did?: string
  /**
   * Issue date read from the ME ID number (YYMMDD prefix). Heuristic: matched every recent ME ID we
   * checked on testnet, but it is not documented. Undefined when the prefix is not a plausible date.
   */
  issuedOn?: string
}

type Fetch = typeof fetch
export interface LookupOptions {
  network?: NetworkName | MeNetwork
  /** Override REST base (e.g. a CORS relay). Defaults to the network's REST URL. */
  rest?: string
  fetch?: Fetch
}

const KYC_LEVELS: Record<string, number> = {
  KYC_LEVEL_NONE: 0, KYC_LEVEL_ONE: 1, KYC_LEVEL_TWO: 2, KYC_LEVEL_THREE: 3, KYC_LEVEL_FOUR: 4, KYC_LEVEL_FIVE: 5,
}

export function issuedOnFromDid(did: string | undefined): string | undefined {
  if (!did || !/^\d{13}$/.test(did)) return undefined
  const yy = +did.slice(0, 2), mm = +did.slice(2, 4), dd = +did.slice(4, 6)
  if (yy < 23 || yy > 40 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return undefined
  return `20${did.slice(0, 2)}-${did.slice(2, 4)}-${did.slice(4, 6)}`
}

/** "2612160190602" → "261216•••••02" */
export function maskDid(did: string | undefined): string {
  if (!did) return ''
  return did.length <= 8 ? '•'.repeat(did.length) : did.slice(0, 6) + '•'.repeat(did.length - 8) + did.slice(-2)
}

function normalize(info: any, queried: string, role: 'main' | 'sub-account'): MeIdResult {
  const status: string | undefined = info?.status
  const lvl = info?.kycLevel ?? info?.kyc_level
  return {
    hasMeId: true,
    role,
    queried,
    status,
    active: status === 'DID_STATUS_ACTIVE',
    kycLevel: typeof lvl === 'number' ? lvl : KYC_LEVELS[lvl as string],
    region: info?.regionId ?? info?.region_id ?? undefined,
    mainAddress: info?.address,
    subAccount: info?.sub_account || info?.subAccount || undefined,
    did: info?.did,
    issuedOn: issuedOnFromDid(info?.did),
  }
}

const NOT_FOUND = /DID not found|not found|does not exist/i

async function getJson(f: Fetch, url: string): Promise<{ ok: boolean; body: any }> {
  const res = await f(url, { headers: { accept: 'application/json' } })
  const body = await res.json().catch(() => null)
  return { ok: res.ok, body }
}

/**
 * Who is behind this address? Accepts me1… or 0x….
 * Checks the main-account index first, then the sub-account index — querying a bound sub-account
 * through /metaearth/did/did returns "DID not found", which is the most common integration bug.
 */
export async function lookupMeId(address: string, opts: LookupOptions = {}): Promise<MeIdResult> {
  const kind = addressKind(address)
  if (kind === 'invalid') throw new Error('not a Meta Earth address (expected me1… or 0x…)')
  const me = kind === 'evm' ? evmToMe(address) : address.trim()
  const base = (opts.rest ?? getNetwork(opts.network).rest).replace(/\/+$/, '')
  const f = opts.fetch ?? fetch

  const main = await getJson(f, `${base}/metaearth/did/did?address=${encodeURIComponent(me)}`)
  if (main.ok && main.body?.info) return normalize(main.body.info, me, 'main')
  if (!main.ok && !NOT_FOUND.test(main.body?.message ?? '')) {
    throw new Error(`ME ID lookup failed: ${main.body?.message ?? 'HTTP error'}`)
  }

  const sub = await getJson(f, `${base}/metaearth/kyc/QuerySubAccountDidResponse?sub_account=${encodeURIComponent(me)}`)
  if (sub.ok && sub.body?.info) return normalize(sub.body.info, me, 'sub-account')
  if (!sub.ok && !NOT_FOUND.test(sub.body?.message ?? '')) {
    throw new Error(`ME ID sub-account lookup failed: ${sub.body?.message ?? 'HTTP error'}`)
  }
  return { hasMeId: false, queried: me }
}

/** MEC balance in umec (bigint). */
export async function getBalanceUmec(address: string, opts: LookupOptions = {}): Promise<bigint> {
  const me = addressKind(address) === 'evm' ? evmToMe(address) : address.trim()
  const base = (opts.rest ?? getNetwork(opts.network).rest).replace(/\/+$/, '')
  const { ok, body } = await getJson(opts.fetch ?? fetch, `${base}/cosmos/bank/v1beta1/balances/${me}`)
  if (!ok) throw new Error(`balance query failed: ${body?.message ?? 'HTTP error'}`)
  const c = (body?.balances ?? []).find((b: any) => b.denom === 'umec')
  return BigInt(c?.amount ?? 0)
}
