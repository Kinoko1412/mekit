use cosmwasm_std::StdError;
use thiserror::Error;

#[derive(Error, Debug, PartialEq)]
pub enum ContractError {
    #[error("{0}")]
    Std(#[from] StdError),

    #[error("only the vault admin can do this")]
    Unauthorized,

    #[error("the vault is paused")]
    Paused,

    #[error("no ME ID: this wallet is not an ME ID main account (if it is a linked sub-account, pass `main`)")]
    NoMeId,

    #[error("not linked: {user} is not the main account or the bound sub-account of that ME ID")]
    NotLinked { user: String },

    #[error("ME ID is not active")]
    Inactive,

    #[error("KYC level {have} is below this vault's minimum {need}")]
    KycTooLow { have: u8, need: u8 },

    #[error("this ME ID was already sponsored by this vault (one verified human, one grant)")]
    AlreadySponsored,

    #[error("this ME ID's grant from this vault was revoked; it cannot claim again")]
    Revoked,

    #[error("the vault does not hold enough {denom} for another grant")]
    VaultEmpty { denom: String },

    #[error("no grant found for {user}")]
    NoGrant { user: String },

    #[error("the ME ID behind this grant is still active and linked; nothing to prune")]
    StillValid,

    #[error("only the admin, an approved relayer, or the user themselves can request a sponsorship")]
    NotRelayer,

    #[error("ME ID lookup failed (chain query error or unexpected response); nothing was changed")]
    MeIdUnavailable,

    #[error("withdraw would leave less than the {committed} still promised to active grants")]
    Committed { committed: String },

    #[error("invalid config: {0}")]
    InvalidConfig(String),
}
