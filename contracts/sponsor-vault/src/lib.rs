//! # Sponsor Vault
//!
//! An app deposits MEC into this contract. Anyone (the app's backend, a friend, the user's own
//! second wallet) can then ask it to sponsor a wallet. The contract itself:
//!
//! 1. looks up the wallet's ME ID on chain (`/metaearth.did.Query/Did`), following the one
//!    sub-account binding ME allows per ME ID;
//! 2. requires the ME ID to be active and at least `min_kyc_level`;
//! 3. refuses if that ME ID (not that wallet) was already sponsored by this vault;
//! 4. issues a native `x/feegrant` allowance from the vault to the wallet: capped, expiring, and
//!    limited to the message types the app chose.
//!
//! The wallet then sends its first transactions with `fee_granter = <vault>` and pays nothing.
//! No server holds the deposit, and "one verified human, one grant" is enforced by the chain.
//! If the ME ID is later deactivated, anyone can call `Prune` to cut the grant off.

pub mod contract;
pub mod error;
pub mod meid;
pub mod msg;
pub mod proto;
pub mod state;

#[cfg(test)]
mod tests;
