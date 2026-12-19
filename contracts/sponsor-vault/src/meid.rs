//! ME ID lookup from inside the contract.
//!
//! ME Hub whitelists `/metaearth.did.Query/Did` for CosmWasm Stargate queries. The request is
//! `QueryDidRequest { string address = 1; }`; the response is `QueryDidResponse { DidInfo info = 1; }`.
//! wasmd may hand back proto-JSON or raw protobuf, so both are accepted.
//!
//! A wallet can be linked to an ME ID in two ways: it IS the ME ID's main account, or it is the one
//! sub-account bound to it (`DidInfo.sub_account`). The DID query only answers for main accounts, so
//! for a sub-account the caller also names the main account and the contract checks the binding.

use cosmwasm_schema::cw_serde;
use cosmwasm_std::{from_json, to_json_vec, Binary, ContractResult, Deps, QueryRequest, SystemResult};
use serde::Deserialize;

use crate::proto::put_str;

pub const DID_QUERY_PATH: &str = "/metaearth.did.Query/Did";

#[cw_serde]
pub struct MeId {
    pub did: String,
    pub address: String,
    pub active: bool,
    pub kyc_level: u8,
    pub sub_account: String,
}

pub fn encode_query(address: &str) -> Binary {
    let mut o = vec![];
    put_str(&mut o, 1, address);
    Binary::from(o)
}

/// `Ok(None)` only when the chain clearly says this address has no ME ID ("DID not found").
/// Any other failure is `Err(())`, so callers never mistake a broken query for "no ME ID".
pub fn lookup(deps: Deps, address: &str) -> Result<Option<MeId>, ()> {
    let req: QueryRequest<cosmwasm_std::Empty> = QueryRequest::Stargate {
        path: DID_QUERY_PATH.to_string(),
        data: encode_query(address),
    };
    let bin = to_json_vec(&req).map_err(|_| ())?;
    match deps.querier.raw_query(&bin) {
        SystemResult::Ok(ContractResult::Ok(raw)) => parse(raw.as_slice()).map(Some).ok_or(()),
        SystemResult::Ok(ContractResult::Err(msg)) if is_not_found(&msg) => Ok(None),
        _ => Err(()),
    }
}

/// wasmd redacts module errors passed to contracts down to "codespace: X, code: N" (for
/// determinism). ME's "DID not found" is codespace `did`, code 111 (REST shows
/// "codespace did code 111: DID not found"). Any other error is not evidence of absence.
pub fn is_not_found(msg: &str) -> bool {
    let m = msg.to_ascii_lowercase();
    let code_111 = m
        .find("codespace: did, code: 111")
        .map(|i| !m[i + "codespace: did, code: 111".len()..].starts_with(|c: char| c.is_ascii_digit()))
        .unwrap_or(false);
    code_111 || m.contains("did not found")
}

/// ME Hub returns proto-JSON for this query (verified on testnet). A raw-protobuf fallback was
/// removed on review: guessed field numbers could only add risk.
pub fn parse(raw: &[u8]) -> Option<MeId> {
    parse_json(raw)
}

#[derive(Deserialize)]
struct JsonResp {
    info: JsonInfo,
}

#[derive(Deserialize)]
struct JsonInfo {
    #[serde(default)]
    did: String,
    #[serde(default)]
    address: String,
    #[serde(default)]
    status: Option<String>,
    #[serde(default, rename = "kycLevel", alias = "kyc_level")]
    kyc_level: Option<String>,
    #[serde(default, alias = "subAccount")]
    sub_account: String,
}

fn parse_json(raw: &[u8]) -> Option<MeId> {
    let r: JsonResp = from_json(raw).ok()?;
    if r.info.did.is_empty() {
        return None;
    }
    Some(MeId {
        did: r.info.did,
        address: r.info.address,
        active: matches!(r.info.status.as_deref().unwrap_or("").trim(), "DID_STATUS_ACTIVE" | "1"),
        kyc_level: level(r.info.kyc_level.as_deref().unwrap_or("")),
        sub_account: r.info.sub_account,
    })
}

fn level(s: &str) -> u8 {
    match s.trim() {
        "KYC_LEVEL_ONE" | "1" => 1,
        "KYC_LEVEL_TWO" | "2" => 2,
        "KYC_LEVEL_THREE" | "3" => 3,
        "KYC_LEVEL_FOUR" | "4" => 4,
        "KYC_LEVEL_FIVE" | "5" => 5,
        _ => 0,
    }
}

