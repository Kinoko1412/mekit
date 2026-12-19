use cosmwasm_schema::cw_serde;
use cosmwasm_std::{Addr, Uint128};
use cw_storage_plus::{Item, Map};

#[cw_serde]
pub struct Config {
    pub admin: Addr,
    /// Shown in apps and the explorer so users know who is paying.
    pub app_name: String,
    pub denom: String,
    /// Fee budget handed to each verified human.
    pub per_human: Uint128,
    /// How long each grant lasts, in seconds.
    pub grant_secs: u64,
    /// Message type URLs the grant may pay for (empty = any). Default: contract calls only.
    pub allowed_messages: Vec<String>,
    pub min_kyc_level: u8,
    pub paused: bool,
}

#[cw_serde]
pub struct Grant {
    pub did: String,
    /// The ME ID main account the binding was checked against.
    pub main: Addr,
    pub grantee: Addr,
    pub granted_at: u64,
    pub expires_at: u64,
    pub amount: Uint128,
    pub revoked: bool,
}

#[cw_serde]
#[derive(Default)]
pub struct Stats {
    pub humans: u64,
    pub via_sub_account: u64,
    pub pruned: u64,
    pub granted_total: Uint128,
}

pub const CONFIG: Item<Config> = Item::new("config");
pub const STATS: Item<Stats> = Item::new("stats");
/// ME ID -> grant. The key is the ME ID, not the wallet: that is the whole point.
pub const BY_DID: Map<&str, Grant> = Map::new("by_did");
pub const BY_ADDR: Map<&Addr, String> = Map::new("by_addr");
