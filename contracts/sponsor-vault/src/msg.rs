use cosmwasm_schema::{cw_serde, QueryResponses};
use cosmwasm_std::Uint128;

use crate::state::{Config, Grant, Period, Stats};

pub const DEFAULT_ALLOWED: &str = "/cosmwasm.wasm.v1.MsgExecuteContract";

#[cw_serde]
pub struct InstantiateMsg {
    pub app_name: String,
    /// Defaults to the sender.
    pub admin: Option<String>,
    /// Defaults to "umec".
    pub denom: Option<String>,
    pub per_human: Uint128,
    /// Defaults to 7 days.
    pub grant_secs: Option<u64>,
    /// Defaults to contract calls only.
    pub allowed_messages: Option<Vec<String>>,
    /// Defaults to 1 (basic verification). Must be 1..=5.
    pub min_kyc_level: Option<u8>,
    /// Who may call `Sponsor` besides the admin and the user themselves. Defaults to none.
    pub relayers: Option<Vec<String>>,
    /// Optional per-period cap inside each grant (native PeriodicAllowance). Defaults to none.
    pub period: Option<Period>,
}

#[cw_serde]
pub enum ExecuteMsg {
    /// Sponsor `user`. If `user` is the sub-account bound to an ME ID, set `main` to that ME ID's
    /// main account; the contract checks the binding on chain.
    Sponsor { user: String, main: Option<String> },
    /// Anyone: close a grant that has expired (releases its budget), or revoke one whose ME ID is
    /// no longer active or no longer linked to the grantee.
    Prune { user: String },
    /// Admin: revoke a grant.
    Revoke { user: String },
    /// Anyone: add MEC to the vault (attach funds).
    Fund {},
    /// Admin.
    Withdraw { amount: Uint128, to: Option<String> },
    /// Admin.
    UpdateConfig {
        app_name: Option<String>,
        admin: Option<String>,
        per_human: Option<Uint128>,
        grant_secs: Option<u64>,
        allowed_messages: Option<Vec<String>>,
        min_kyc_level: Option<u8>,
        paused: Option<bool>,
        relayers: Option<Vec<String>>,
        /// Set a per-period cap for future grants.
        period: Option<Period>,
        /// Remove the per-period cap for future grants.
        clear_period: Option<bool>,
    },
}

#[cw_serde]
#[derive(QueryResponses)]
pub enum QueryMsg {
    #[returns(Config)]
    Config {},
    #[returns(Stats)]
    Stats {},
    #[returns(Option<Grant>)]
    Grant { user: String },
    /// Dry run of `Sponsor`: would it succeed, and if not, why. Free to call from any app.
    #[returns(CheckResponse)]
    Check { user: String, main: Option<String> },
}

#[cw_serde]
pub struct CheckResponse {
    pub eligible: bool,
    /// Machine-readable: ok | paused | no_me_id | not_linked | inactive | kyc_too_low | already_sponsored |
    /// revoked | vault_empty | unavailable
    pub code: String,
    pub reason: String,
    /// Masked, e.g. "261216•••••30".
    pub me_id: Option<String>,
    pub kyc_level: Option<u8>,
    pub via_sub_account: bool,
    pub per_human: Uint128,
    pub denom: String,
    /// The per-period cap a new grant would carry, if any.
    pub period: Option<Period>,
}
