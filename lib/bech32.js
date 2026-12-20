// Minimal bech32 (BIP-173) encode/decode, no dependencies.
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
function polymod(values) {
    let chk = 1;
    for (const v of values) {
        const top = chk >>> 25;
        chk = ((chk & 0x1ffffff) << 5) ^ v;
        for (let i = 0; i < 5; i++)
            if ((top >>> i) & 1)
                chk ^= GEN[i];
    }
    return chk >>> 0;
}
function hrpExpand(hrp) {
    const out = [];
    for (let i = 0; i < hrp.length; i++)
        out.push(hrp.charCodeAt(i) >>> 5);
    out.push(0);
    for (let i = 0; i < hrp.length; i++)
        out.push(hrp.charCodeAt(i) & 31);
    return out;
}
function convertBits(data, from, to, pad) {
    let acc = 0;
    let bits = 0;
    const out = [];
    const maxv = (1 << to) - 1;
    for (let i = 0; i < data.length; i++) {
        const value = data[i];
        if (value < 0 || value >> from !== 0)
            throw new Error('invalid data for bit conversion');
        acc = (acc << from) | value;
        bits += from;
        while (bits >= to) {
            bits -= to;
            out.push((acc >> bits) & maxv);
        }
    }
    if (pad) {
        if (bits > 0)
            out.push((acc << (to - bits)) & maxv);
    }
    else if (bits >= from || ((acc << (to - bits)) & maxv)) {
        throw new Error('invalid padding');
    }
    return out;
}
export function bech32Encode(hrp, bytes) {
    const data = convertBits(bytes, 8, 5, true);
    const values = hrpExpand(hrp).concat(data, [0, 0, 0, 0, 0, 0]);
    const mod = polymod(values) ^ 1;
    const checksum = [];
    for (let i = 0; i < 6; i++)
        checksum.push((mod >>> (5 * (5 - i))) & 31);
    return hrp + '1' + data.concat(checksum).map((d) => CHARSET[d]).join('');
}
export function bech32Decode(str) {
    if (str.length > 90)
        throw new Error('bech32 string too long');
    if (str !== str.toLowerCase() && str !== str.toUpperCase())
        throw new Error('mixed-case bech32');
    const s = str.toLowerCase();
    const pos = s.lastIndexOf('1');
    if (pos < 1 || pos + 7 > s.length)
        throw new Error('invalid bech32 separator position');
    const hrp = s.slice(0, pos);
    const data = [];
    for (const c of s.slice(pos + 1)) {
        const d = CHARSET.indexOf(c);
        if (d === -1)
            throw new Error(`invalid bech32 character "${c}"`);
        data.push(d);
    }
    if (polymod(hrpExpand(hrp).concat(data)) !== 1)
        throw new Error('bech32 checksum mismatch');
    return { hrp, bytes: Uint8Array.from(convertBits(data.slice(0, -6), 5, 8, false)) };
}
