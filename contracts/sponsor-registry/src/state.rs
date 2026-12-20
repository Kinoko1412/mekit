use cosmwasm_schema::cw_serde;
use cosmwasm_std::Addr;
use cw_storage_plus::{Item, Map};

#[cw_serde]
pub struct Config {
    pub owner: Addr,
    /// Code id new vaults are instantiated from.
    pub vault_code_id: u64,
}

#[cw_serde]
pub struct VaultEntry {
    pub address: Addr,
    /// Who opened it; also the vault's admin.
    pub creator: Addr,
    pub app_name: String,
    pub code_id: u64,
    pub created_at: u64,
}

/// What the instantiate reply needs to finish the listing.
#[cw_serde]
pub struct Pending {
    pub creator: Addr,
    pub app_name: String,
    pub code_id: u64,
}

pub const CONFIG: Item<Config> = Item::new("config");
pub const PENDING: Item<Pending> = Item::new("pending");
pub const VAULTS: Map<&Addr, VaultEntry> = Map::new("vaults");
pub const BY_CREATOR: Map<(&Addr, &Addr), ()> = Map::new("by_creator");
pub const COUNT: Item<u64> = Item::new("count");
