//! # Sponsor Registry
//!
//! The counter where any app opens its own Sponsor Vault.
//!
//! * `CreateVault` instantiates a fresh vault from the audited vault code, makes the caller its
//!   admin, forwards any attached MEC as the vault's first deposit, and lists it here.
//! * `SponsorsFor` asks every listed vault the free `Check` question for one wallet and returns the
//!   ones that would sponsor it, so a wallet or app can discover who will pay its first fees.
//!
//! One vault per app is deliberate: x/feegrant allows a single allowance per (granter, grantee)
//! pair, so a shared vault would let one app's grant block every other app's.

pub mod contract;
pub mod error;
pub mod msg;
pub mod state;

#[cfg(test)]
mod tests;
