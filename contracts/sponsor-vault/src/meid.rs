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

use crate::proto::{fields, put_str};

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

pub fn lookup(deps: Deps, address: &str) -> Option<MeId> {
    let req: QueryRequest<cosmwasm_std::Empty> = QueryRequest::Stargate {
        path: DID_QUERY_PATH.to_string(),
        data: encode_query(address),
    };
    let bin = to_json_vec(&req).ok()?;
    match deps.querier.raw_query(&bin) {
        SystemResult::Ok(ContractResult::Ok(raw)) => parse(raw.as_slice()),
        _ => None,
    }
}

pub fn parse(raw: &[u8]) -> Option<MeId> {
    parse_json(raw).or_else(|| parse_proto(raw))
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

fn parse_proto(raw: &[u8]) -> Option<MeId> {
    let info = fields(raw)?.into_iter().find(|(f, w, _, _)| *f == 1 && *w == 2)?.2;
    let mut id = MeId { did: String::new(), address: String::new(), active: false, kyc_level: 0, sub_account: String::new() };
    for (f, w, s, v) in fields(info)? {
        match (f, w) {
            (1, 2) => id.did = String::from_utf8(s.to_vec()).ok()?,
            (2, 2) => id.address = String::from_utf8(s.to_vec()).ok()?,
            (4, 0) => id.active = v == 1,
            (6, 0) => id.kyc_level = if v <= 5 { v as u8 } else { 0 },
            (7, 2) => id.sub_account = String::from_utf8(s.to_vec()).ok()?,
            _ => {}
        }
    }
    if id.did.is_empty() { None } else { Some(id) }
}
