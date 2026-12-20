use cosmwasm_std::StdError;
use thiserror::Error;

#[derive(Error, Debug, PartialEq)]
pub enum ContractError {
    #[error("{0}")]
    Std(#[from] StdError),

    #[error("only the registry owner can do this")]
    Unauthorized,

    #[error("only the vault's creator or the registry owner can delist it")]
    NotVaultOwner,

    #[error("vault {0} is not listed here")]
    UnknownVault(String),

    #[error("the instantiate reply carried no contract address")]
    NoAddress,

    #[error("{0}")]
    Invalid(String),
}
