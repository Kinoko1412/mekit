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
    /// Besides the admin and the user themselves, only these addresses may call `Sponsor`
    /// (normally the app's relayer). Stops strangers from spending other people's one grant.
    pub relayers: Vec<Addr>,
    /// Optional rate limit inside each grant: at most `limit` per `secs` (x/feegrant PeriodicAllowance).
    /// Stops one human draining their whole grant in a burst, e.g. a script or a stolen key.
    #[serde(default)]
    pub period: Option<Period>,
}

#[cw_serde]
pub struct Period {
    pub secs: u64,
    pub limit: Uint128,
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
    pub status: GrantStatus,
}

#[cw_serde]
pub enum GrantStatus {
    /// Allowance live on chain; its budget is reserved in `Stats.committed`.
    Active,
    /// Expired and closed by `Prune`; budget released. The human still cannot claim again.
    Expired,
    /// Revoked by the admin or pruned because the ME ID was switched off or unlinked.
    Revoked,
}

#[cw_serde]
#[derive(Default)]
pub struct Stats {
    pub humans: u64,
    pub via_sub_account: u64,
    pub pruned: u64,
    pub expired: u64,
    pub revoked: u64,
    pub granted_total: Uint128,
    /// Sum of budgets of grants still Active. The vault never promises more than it holds.
    pub committed: Uint128,
}

pub const CONFIG: Item<Config> = Item::new("config");
pub const STATS: Item<Stats> = Item::new("stats");
/// ME ID -> grant. The key is the ME ID, not the wallet: that is the whole point.
pub const BY_DID: Map<&str, Grant> = Map::new("by_did");
pub const BY_ADDR: Map<&Addr, String> = Map::new("by_addr");
