use cosmwasm_schema::{cw_serde, QueryResponses};
use sponsor_vault::msg::{CheckResponse, InstantiateMsg as VaultInit};

use crate::state::{Config, VaultEntry};

#[cw_serde]
pub struct InstantiateMsg {
    pub vault_code_id: u64,
    /// Defaults to the sender.
    pub owner: Option<String>,
}

#[cw_serde]
pub enum ExecuteMsg {
    /// Open a vault for your app. `vault.admin` is ignored: the caller becomes the admin.
    /// Attached funds become the vault's first deposit.
    CreateVault { vault: VaultInit, label: Option<String> },
    /// The vault's creator or the registry owner: remove a listing (the vault itself keeps working).
    Delist { vault: String },
    /// Owner: point new vaults at a newer vault code.
    SetVaultCode { code_id: u64 },
    /// Owner.
    SetOwner { owner: String },
}

#[cw_serde]
#[derive(QueryResponses)]
pub enum QueryMsg {
    #[returns(Config)]
    Config {},
    #[returns(VaultsResponse)]
    Vaults { start_after: Option<String>, limit: Option<u32> },
    #[returns(VaultsResponse)]
    VaultsByCreator { creator: String },
    /// Ask every listed vault (a page of them) whether it would sponsor `user` right now.
    #[returns(SponsorsResponse)]
    SponsorsFor { user: String, main: Option<String>, start_after: Option<String>, limit: Option<u32> },
}

#[cw_serde]
pub struct VaultsResponse {
    pub total: u64,
    pub vaults: Vec<VaultEntry>,
}

#[cw_serde]
pub struct SponsorOffer {
    pub vault: String,
    pub app_name: String,
    pub check: CheckResponse,
}

#[cw_serde]
pub struct SponsorsResponse {
    /// Vaults that would sponsor the wallet now.
    pub eligible: Vec<SponsorOffer>,
    /// Vaults asked in this page (eligible or not); page on with the last one.
    pub asked: u32,
    pub last: Option<String>,
}
