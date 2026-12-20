import { addressKind, evmToMe } from "./address.js";
import { getNetwork } from "./networks.js";
const KYC_LEVELS = {
    KYC_LEVEL_NONE: 0, KYC_LEVEL_ONE: 1, KYC_LEVEL_TWO: 2, KYC_LEVEL_THREE: 3, KYC_LEVEL_FOUR: 4, KYC_LEVEL_FIVE: 5,
};
export function issuedOnFromDid(did) {
    if (!did || !/^\d{13}$/.test(did))
        return undefined;
    const yy = +did.slice(0, 2), mm = +did.slice(2, 4), dd = +did.slice(4, 6);
    if (yy < 23 || yy > 40 || mm < 1 || mm > 12 || dd < 1 || dd > 31)
        return undefined;
    return `20${did.slice(0, 2)}-${did.slice(2, 4)}-${did.slice(4, 6)}`;
}
/** "2612160190602" → "261216•••••02" */
export function maskDid(did) {
    if (!did)
        return '';
    return did.length <= 8 ? '•'.repeat(did.length) : did.slice(0, 6) + '•'.repeat(did.length - 8) + did.slice(-2);
}
function normalize(info, queried, role) {
    const status = info?.status;
    const lvl = info?.kycLevel ?? info?.kyc_level;
    return {
        hasMeId: true,
        role,
        queried,
        status,
        active: status === 'DID_STATUS_ACTIVE',
        kycLevel: typeof lvl === 'number' ? lvl : KYC_LEVELS[lvl],
        region: info?.regionId ?? info?.region_id ?? undefined,
        mainAddress: info?.address,
        subAccount: info?.sub_account || info?.subAccount || undefined,
        did: info?.did,
        issuedOn: issuedOnFromDid(info?.did),
    };
}
const NOT_FOUND = /DID not found|not found|does not exist/i;
async function getJson(f, url) {
    const res = await f(url, { headers: { accept: 'application/json' } });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, body };
}
/**
 * Who is behind this address? Accepts me1… or 0x….
 * Checks the main-account index first, then the sub-account index — querying a bound sub-account
 * through /metaearth/did/did returns "DID not found", which is the most common integration bug.
 */
export async function lookupMeId(address, opts = {}) {
    const kind = addressKind(address);
    if (kind === 'invalid')
        throw new Error('not a Meta Earth address (expected me1… or 0x…)');
    const me = kind === 'evm' ? evmToMe(address) : address.trim();
    const base = (opts.rest ?? getNetwork(opts.network).rest).replace(/\/+$/, '');
    const f = opts.fetch ?? fetch;
    const main = await getJson(f, `${base}/metaearth/did/did?address=${encodeURIComponent(me)}`);
    if (main.ok && main.body?.info)
        return normalize(main.body.info, me, 'main');
    if (!main.ok && !NOT_FOUND.test(main.body?.message ?? '')) {
        throw new Error(`ME ID lookup failed: ${main.body?.message ?? 'HTTP error'}`);
    }
    const sub = await getJson(f, `${base}/metaearth/kyc/QuerySubAccountDidResponse?sub_account=${encodeURIComponent(me)}`);
    if (sub.ok && sub.body?.info)
        return normalize(sub.body.info, me, 'sub-account');
    if (!sub.ok && !NOT_FOUND.test(sub.body?.message ?? '')) {
        throw new Error(`ME ID sub-account lookup failed: ${sub.body?.message ?? 'HTTP error'}`);
    }
    return { hasMeId: false, queried: me };
}
/** MEC balance in umec (bigint). */
export async function getBalanceUmec(address, opts = {}) {
    const me = addressKind(address) === 'evm' ? evmToMe(address) : address.trim();
    const base = (opts.rest ?? getNetwork(opts.network).rest).replace(/\/+$/, '');
    const { ok, body } = await getJson(opts.fetch ?? fetch, `${base}/cosmos/bank/v1beta1/balances/${me}`);
    if (!ok)
        throw new Error(`balance query failed: ${body?.message ?? 'HTTP error'}`);
    const c = (body?.balances ?? []).find((b) => b.denom === 'umec');
    return BigInt(c?.amount ?? 0);
}
