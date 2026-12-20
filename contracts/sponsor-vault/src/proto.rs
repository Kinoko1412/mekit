//! Minimal protobuf writer/reader for the handful of messages this contract needs.
//! Hand-rolled so the wasm stays small and has no float or codegen dependencies.

use cosmwasm_std::Binary;

pub fn put_varint(out: &mut Vec<u8>, mut v: u64) {
    while v >= 0x80 {
        out.push((v as u8) | 0x80);
        v >>= 7;
    }
    out.push(v as u8);
}

fn key(out: &mut Vec<u8>, field: u64, wire: u64) {
    put_varint(out, (field << 3) | wire);
}

pub fn put_bytes(out: &mut Vec<u8>, field: u64, b: &[u8]) {
    key(out, field, 2);
    put_varint(out, b.len() as u64);
    out.extend_from_slice(b);
}

pub fn put_str(out: &mut Vec<u8>, field: u64, s: &str) {
    put_bytes(out, field, s.as_bytes());
}

pub fn put_u64(out: &mut Vec<u8>, field: u64, v: u64) {
    if v == 0 {
        return; // proto3 default
    }
    key(out, field, 0);
    put_varint(out, v);
}

/// google.protobuf.Any { type_url = 1; value = 2; }
pub fn any(type_url: &str, value: &[u8]) -> Vec<u8> {
    let mut o = Vec::with_capacity(type_url.len() + value.len() + 8);
    put_str(&mut o, 1, type_url);
    put_bytes(&mut o, 2, value);
    o
}

/// cosmos.base.v1beta1.Coin { denom = 1; amount = 2 (string); }
pub fn coin(denom: &str, amount: &str) -> Vec<u8> {
    let mut o = vec![];
    put_str(&mut o, 1, denom);
    put_str(&mut o, 2, amount);
    o
}

/// google.protobuf.Timestamp { seconds = 1; nanos = 2; }
pub fn timestamp(seconds: u64) -> Vec<u8> {
    let mut o = vec![];
    put_u64(&mut o, 1, seconds);
    o
}

pub const BASIC_ALLOWANCE: &str = "/cosmos.feegrant.v1beta1.BasicAllowance";
pub const PERIODIC_ALLOWANCE: &str = "/cosmos.feegrant.v1beta1.PeriodicAllowance";
pub const ALLOWED_MSG_ALLOWANCE: &str = "/cosmos.feegrant.v1beta1.AllowedMsgAllowance";
pub const MSG_GRANT_ALLOWANCE: &str = "/cosmos.feegrant.v1beta1.MsgGrantAllowance";
pub const MSG_REVOKE_ALLOWANCE: &str = "/cosmos.feegrant.v1beta1.MsgRevokeAllowance";

/// BasicAllowance { repeated Coin spend_limit = 1; Timestamp expiration = 2; }
pub fn basic_allowance(denom: &str, amount: &str, expires_at_secs: u64) -> Vec<u8> {
    let mut o = vec![];
    put_bytes(&mut o, 1, &coin(denom, amount));
    put_bytes(&mut o, 2, &timestamp(expires_at_secs));
    o
}

/// google.protobuf.Duration { seconds = 1; nanos = 2; }
pub fn duration(seconds: u64) -> Vec<u8> {
    let mut o = vec![];
    put_u64(&mut o, 1, seconds);
    o
}

/// PeriodicAllowance { BasicAllowance basic = 1; Duration period = 2; repeated Coin period_spend_limit = 3;
/// repeated Coin period_can_spend = 4; Timestamp period_reset = 5; }
/// The first period starts full and ends at `now + period`.
pub fn periodic_allowance(basic: &[u8], denom: &str, period_secs: u64, limit: &str, now_secs: u64) -> Vec<u8> {
    let mut o = vec![];
    put_bytes(&mut o, 1, basic);
    put_bytes(&mut o, 2, &duration(period_secs));
    put_bytes(&mut o, 3, &coin(denom, limit));
    put_bytes(&mut o, 4, &coin(denom, limit));
    put_bytes(&mut o, 5, &timestamp(now_secs + period_secs));
    o
}

/// AllowedMsgAllowance { Any allowance = 1; repeated string allowed_messages = 2; }
pub fn allowed_msg_allowance(inner_any: &[u8], allowed: &[String]) -> Vec<u8> {
    let mut o = vec![];
    put_bytes(&mut o, 1, inner_any);
    for m in allowed {
        put_str(&mut o, 2, m);
    }
    o
}

/// MsgGrantAllowance { granter = 1; grantee = 2; Any allowance = 3; }
pub fn msg_grant_allowance(granter: &str, grantee: &str, allowance_any: &[u8]) -> Binary {
    let mut o = vec![];
    put_str(&mut o, 1, granter);
    put_str(&mut o, 2, grantee);
    put_bytes(&mut o, 3, allowance_any);
    Binary::from(o)
}

/// MsgRevokeAllowance { granter = 1; grantee = 2; }
pub fn msg_revoke_allowance(granter: &str, grantee: &str) -> Binary {
    let mut o = vec![];
    put_str(&mut o, 1, granter);
    put_str(&mut o, 2, grantee);
    Binary::from(o)
}

/// The full allowance this vault hands out, as an Any ready for MsgGrantAllowance.
/// `period` = (seconds, limit): wrap the basic allowance in a PeriodicAllowance.
pub fn sponsor_allowance_any(denom: &str, amount: &str, expires_at_secs: u64, allowed: &[String], period: Option<(u64, &str)>, now_secs: u64) -> Vec<u8> {
    let basic = basic_allowance(denom, amount, expires_at_secs);
    let inner = match period {
        Some((secs, limit)) => any(PERIODIC_ALLOWANCE, &periodic_allowance(&basic, denom, secs, limit, now_secs)),
        None => any(BASIC_ALLOWANCE, &basic),
    };
    if allowed.is_empty() {
        return inner;
    }
    any(ALLOWED_MSG_ALLOWANCE, &allowed_msg_allowance(&inner, allowed))
}

// ---------------- reader ----------------

pub fn get_varint(b: &[u8], i: &mut usize) -> Option<u64> {
    let mut v: u64 = 0;
    let mut shift = 0;
    loop {
        let byte = *b.get(*i)?;
        *i += 1;
        v |= ((byte & 0x7f) as u64) << shift;
        if byte & 0x80 == 0 {
            return Some(v);
        }
        shift += 7;
        if shift > 63 {
            return None;
        }
    }
}

/// (field number, wire type, bytes for length-delimited, value for varint)
pub type Field<'a> = (u64, u64, &'a [u8], u64);

pub fn fields(b: &[u8]) -> Option<Vec<Field<'_>>> {
    let mut i = 0;
    let mut out = vec![];
    while i < b.len() {
        let k = get_varint(b, &mut i)?;
        let (field, wire) = (k >> 3, k & 7);
        match wire {
            0 => {
                let v = get_varint(b, &mut i)?;
                out.push((field, wire, &b[0..0], v));
            }
            2 => {
                let len = get_varint(b, &mut i)? as usize;
                let end = i.checked_add(len)?;
                let s = b.get(i..end)?;
                i = end;
                out.push((field, wire, s, 0));
            }
            _ => return None,
        }
    }
    Some(out)
}
