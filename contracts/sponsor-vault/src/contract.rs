#[cfg(not(feature = "library"))]
use cosmwasm_std::entry_point;
use cosmwasm_std::{
    to_json_binary, Addr, BankMsg, Binary, Coin, CosmosMsg, Deps, DepsMut, Env, MessageInfo, Reply, Response, StdResult,
    Storage, SubMsg, Uint128,
};

use crate::error::ContractError;
use crate::meid::{self, MeId};
use crate::msg::{CheckResponse, ExecuteMsg, InstantiateMsg, QueryMsg, DEFAULT_ALLOWED};
use crate::proto;
use crate::state::{Config, Grant, GrantStatus, Stats, BY_ADDR, BY_DID, CONFIG, STATS};

const DEFAULT_GRANT_SECS: u64 = 7 * 24 * 3600;
/// Reply id for revokes whose allowance may already be gone (fully spent or expired on chain).
const REVOKE_TOLERANT: u64 = 1;

pub fn mask_did(did: &str) -> String {
    let n = did.chars().count();
    if n <= 8 {
        return "•".repeat(n);
    }
    let head: String = did.chars().take(6).collect();
    let tail: String = did.chars().skip(n - 2).collect();
    format!("{head}{}{tail}", "•".repeat(n - 8))
}

fn addrs(deps: Deps, v: Vec<String>) -> StdResult<Vec<Addr>> {
    v.iter().map(|a| deps.api.addr_validate(a)).collect()
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn instantiate(deps: DepsMut, _env: Env, info: MessageInfo, msg: InstantiateMsg) -> Result<Response, ContractError> {
    let admin = match msg.admin {
        Some(a) => deps.api.addr_validate(&a)?,
        None => info.sender.clone(),
    };
    let cfg = Config {
        admin,
        app_name: msg.app_name,
        denom: msg.denom.unwrap_or_else(|| "umec".to_string()),
        per_human: msg.per_human,
        grant_secs: msg.grant_secs.unwrap_or(DEFAULT_GRANT_SECS),
        allowed_messages: msg.allowed_messages.unwrap_or_else(|| vec![DEFAULT_ALLOWED.to_string()]),
        min_kyc_level: msg.min_kyc_level.unwrap_or(1),
        paused: false,
        relayers: addrs(deps.as_ref(), msg.relayers.unwrap_or_default())?,
        period: msg.period,
    };
    validate(&cfg)?;
    CONFIG.save(deps.storage, &cfg)?;
    STATS.save(deps.storage, &Stats::default())?;
    Ok(Response::new()
        .add_attribute("action", "instantiate")
        .add_attribute("app_name", cfg.app_name)
        .add_attribute("per_human", cfg.per_human.to_string()))
}

fn validate(cfg: &Config) -> Result<(), ContractError> {
    let bad = |m: &str| Err(ContractError::InvalidConfig(m.into()));
    if cfg.per_human.is_zero() {
        return bad("per_human must be > 0");
    }
    if cfg.grant_secs < 60 || cfg.grant_secs > 365 * 24 * 3600 {
        return bad("grant_secs must be between 60 s and 365 days");
    }
    if cfg.min_kyc_level < 1 || cfg.min_kyc_level > 5 {
        return bad("min_kyc_level must be 1..=5 (an unrecognised KYC level reads as 0, so 0 would let it through)");
    }
    if cfg.app_name.is_empty() || cfg.app_name.len() > 64 {
        return bad("app_name must be 1..=64 bytes");
    }
    // An empty list would let grantees spend the vault on any message, including bank sends.
    if cfg.allowed_messages.is_empty() || cfg.allowed_messages.len() > 8 || cfg.allowed_messages.iter().any(|m| !m.starts_with('/') || m.len() > 128) {
        return bad("allowed_messages must list 1..=8 message type URLs");
    }
    if cfg.relayers.len() > 20 {
        return bad("at most 20 relayers");
    }
    if let Some(p) = &cfg.period {
        if p.secs < 60 || p.secs > cfg.grant_secs {
            return bad("period.secs must be between 60 s and grant_secs");
        }
        if p.limit.is_zero() || p.limit > cfg.per_human {
            return bad("period.limit must be > 0 and at most per_human");
        }
    }
    Ok(())
}

/// Resolve `user` to an ME ID, following the sub-account binding when `main` is given.
/// Returns the ME ID, the main account it was checked against, and whether `user` is the sub-account.
fn resolve(deps: Deps, user: &Addr, main: Option<&str>) -> Result<(MeId, Addr, bool), ContractError> {
    let lookup = |a: &str| match meid::lookup(deps, a) {
        Ok(Some(id)) => Ok(id),
        Ok(None) => Err(ContractError::NoMeId),
        Err(()) => Err(ContractError::MeIdUnavailable),
    };
    match main {
        None => {
            let id = lookup(user.as_str())?;
            if id.address != user.as_str() {
                return Err(ContractError::NotLinked { user: user.to_string() });
            }
            Ok((id, user.clone(), false))
        }
        Some(m) => {
            let main_addr = deps.api.addr_validate(m)?;
            let id = lookup(main_addr.as_str())?;
            if id.address != main_addr.as_str() {
                return Err(ContractError::NotLinked { user: user.to_string() });
            }
            if id.address == user.as_str() {
                return Ok((id, main_addr, false));
            }
            if id.sub_account.is_empty() || id.sub_account != user.as_str() {
                return Err(ContractError::NotLinked { user: user.to_string() });
            }
            Ok((id, main_addr, true))
        }
    }
}

/// Every check `Sponsor` makes, in order. Shared by `Sponsor` and the free `Check` query, so the
/// answer an app shows its user is exactly what the contract will do.
fn eligibility(deps: Deps, env: &Env, cfg: &Config, user: &Addr, main: Option<&str>) -> Result<(MeId, Addr, bool), ContractError> {
    if cfg.paused {
        return Err(ContractError::Paused);
    }
    let (id, main_addr, via_sub) = resolve(deps, user, main)?;
    if !id.active {
        return Err(ContractError::Inactive);
    }
    if id.kyc_level < cfg.min_kyc_level {
        return Err(ContractError::KycTooLow { have: id.kyc_level, need: cfg.min_kyc_level });
    }
    // One grant per human, ever, in this vault. Expired or revoked grants are not re-issued.
    if let Some(g) = BY_DID.may_load(deps.storage, &id.did)? {
        return Err(if g.status == GrantStatus::Revoked { ContractError::Revoked } else { ContractError::AlreadySponsored });
    }
    // One wallet, one ME ID: a wallet already sponsored under another ME ID cannot switch.
    if let Some(prev) = BY_ADDR.may_load(deps.storage, user)? {
        if prev != id.did {
            return Err(ContractError::NotLinked { user: user.to_string() });
        }
    }
    // Never promise more than the vault holds: count every grant still active.
    let committed = STATS.load(deps.storage)?.committed;
    let bal = deps.querier.query_balance(&env.contract.address, &cfg.denom)?.amount;
    if bal < committed.checked_add(cfg.per_human).map_err(cosmwasm_std::StdError::from)? {
        return Err(ContractError::VaultEmpty { denom: cfg.denom.clone() });
    }
    Ok((id, main_addr, via_sub))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn execute(deps: DepsMut, env: Env, info: MessageInfo, msg: ExecuteMsg) -> Result<Response, ContractError> {
    match msg {
        ExecuteMsg::Sponsor { user, main } => sponsor(deps, env, info, user, main),
        ExecuteMsg::Prune { user } => prune(deps, env, user),
        ExecuteMsg::Revoke { user } => revoke(deps, env, info, user),
        ExecuteMsg::Fund {} => Ok(Response::new()
            .add_attribute("action", "fund")
            .add_attribute("from", info.sender)
            .add_attribute("amount", coins_str(&info.funds))),
        ExecuteMsg::Withdraw { amount, to } => withdraw(deps, env, info, amount, to),
        ExecuteMsg::UpdateConfig { app_name, admin, per_human, grant_secs, allowed_messages, min_kyc_level, paused, relayers, period, clear_period } => {
            let mut cfg = CONFIG.load(deps.storage)?;
            if info.sender != cfg.admin {
                return Err(ContractError::Unauthorized);
            }
            if let Some(v) = app_name { cfg.app_name = v; }
            if let Some(v) = admin { cfg.admin = deps.api.addr_validate(&v)?; }
            if let Some(v) = per_human { cfg.per_human = v; }
            if let Some(v) = grant_secs { cfg.grant_secs = v; }
            if let Some(v) = allowed_messages { cfg.allowed_messages = v; }
            if let Some(v) = min_kyc_level { cfg.min_kyc_level = v; }
            if let Some(v) = paused { cfg.paused = v; }
            if let Some(v) = relayers { cfg.relayers = addrs(deps.as_ref(), v)?; }
            if period.is_some() { cfg.period = period; }
            if clear_period == Some(true) { cfg.period = None; }
            validate(&cfg)?;
            CONFIG.save(deps.storage, &cfg)?;
            Ok(Response::new().add_attribute("action", "update_config"))
        }
    }
}

fn coins_str(c: &[Coin]) -> String {
    c.iter().map(|c| format!("{}{}", c.amount, c.denom)).collect::<Vec<_>>().join(",")
}

fn sponsor(deps: DepsMut, env: Env, info: MessageInfo, user: String, main: Option<String>) -> Result<Response, ContractError> {
    let cfg = CONFIG.load(deps.storage)?;
    let user = deps.api.addr_validate(&user)?;
    if info.sender != cfg.admin && info.sender != user && !cfg.relayers.contains(&info.sender) {
        return Err(ContractError::NotRelayer);
    }
    let (id, main_addr, via_sub) = eligibility(deps.as_ref(), &env, &cfg, &user, main.as_deref())?;

    let now = env.block.time.seconds();
    let expires_at = now + cfg.grant_secs;
    let limit = cfg.period.as_ref().map(|p| p.limit.to_string());
    let period = cfg.period.as_ref().zip(limit.as_deref()).map(|(p, l)| (p.secs, l));
    let allowance = proto::sponsor_allowance_any(&cfg.denom, &cfg.per_human.to_string(), expires_at, &cfg.allowed_messages, period, now);
    let grant_msg: CosmosMsg = CosmosMsg::Stargate {
        type_url: proto::MSG_GRANT_ALLOWANCE.to_string(),
        value: proto::msg_grant_allowance(env.contract.address.as_str(), user.as_str(), &allowance),
    };

    BY_DID.save(deps.storage, &id.did, &Grant {
        did: id.did.clone(),
        main: main_addr,
        grantee: user.clone(),
        granted_at: now,
        expires_at,
        amount: cfg.per_human,
        status: GrantStatus::Active,
    })?;
    BY_ADDR.save(deps.storage, &user, &id.did)?;
    STATS.update(deps.storage, |mut s| -> StdResult<_> {
        s.humans += 1;
        if via_sub { s.via_sub_account += 1; }
        s.granted_total += cfg.per_human;
        s.committed += cfg.per_human;
        Ok(s)
    })?;

    Ok(Response::new()
        .add_message(grant_msg)
        .add_attribute("action", "sponsor")
        .add_attribute("app_name", cfg.app_name)
        .add_attribute("grantee", user)
        .add_attribute("me_id", mask_did(&id.did))
        .add_attribute("kyc_level", id.kyc_level.to_string())
        .add_attribute("via_sub_account", via_sub.to_string())
        .add_attribute("budget", format!("{}{}", cfg.per_human, cfg.denom))
        .add_attribute("expires_at", expires_at.to_string())
        .add_attribute("period", cfg.period.as_ref().map(|p| format!("{}{}/{}s", p.limit, cfg.denom, p.secs)).unwrap_or_else(|| "none".into()))
        .add_attribute("requested_by", info.sender))
}

/// Revoke the allowance, tolerating "not found": the chain deletes allowances that are fully
/// spent or expired, and that must not make Prune/Revoke fail and leave the record stuck.
fn revoke_submsg(env: &Env, grantee: &Addr) -> SubMsg {
    SubMsg::reply_on_error(
        CosmosMsg::Stargate {
            type_url: proto::MSG_REVOKE_ALLOWANCE.to_string(),
            value: proto::msg_revoke_allowance(env.contract.address.as_str(), grantee.as_str()),
        },
        REVOKE_TOLERANT,
    )
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn reply(_deps: DepsMut, _env: Env, msg: Reply) -> Result<Response, ContractError> {
    // Only REVOKE_TOLERANT uses replies, and only on error: the allowance was already gone.
    Ok(Response::new().add_attribute("revoke", if msg.id == REVOKE_TOLERANT { "already_gone" } else { "unknown_reply" }))
}

fn load_active(deps: Deps, user: &Addr) -> Result<Grant, ContractError> {
    let did = BY_ADDR.may_load(deps.storage, user)?.ok_or(ContractError::NoGrant { user: user.to_string() })?;
    let g = BY_DID.load(deps.storage, &did)?;
    if g.status != GrantStatus::Active || g.grantee != *user {
        return Err(ContractError::NoGrant { user: user.to_string() });
    }
    Ok(g)
}

fn close(storage: &mut dyn Storage, g: &mut Grant, status: GrantStatus) -> Result<(), ContractError> {
    let amount = g.amount;
    let s = status.clone();
    g.status = status;
    BY_DID.save(storage, &g.did.clone(), g)?;
    STATS.update(storage, |mut st| -> StdResult<_> {
        st.committed = st.committed.saturating_sub(amount);
        match s {
            GrantStatus::Expired => st.expired += 1,
            GrantStatus::Revoked => st.revoked += 1,
            GrantStatus::Active => {}
        }
        Ok(st)
    })?;
    Ok(())
}

fn prune(deps: DepsMut, env: Env, user: String) -> Result<Response, ContractError> {
    let user = deps.api.addr_validate(&user)?;
    let mut g = load_active(deps.as_ref(), &user)?;

    // 1. Expired: the chain no longer honours it; release its budget. No revoke needed.
    if env.block.time.seconds() >= g.expires_at {
        close(deps.storage, &mut g, GrantStatus::Expired)?;
        return Ok(Response::new().add_attribute("action", "prune").add_attribute("result", "expired").add_attribute("grantee", user));
    }

    // 2. Still running: revoke only on clear evidence the human behind it is gone or unlinked.
    let still_ok = match meid::lookup(deps.as_ref(), g.main.as_str()) {
        Ok(Some(id)) => id.active && id.did == g.did && (id.address == user.as_str() || id.sub_account == user.as_str()),
        Ok(None) => false,
        Err(()) => return Err(ContractError::MeIdUnavailable),
    };
    if still_ok {
        return Err(ContractError::StillValid);
    }
    close(deps.storage, &mut g, GrantStatus::Revoked)?;
    STATS.update(deps.storage, |mut st| -> StdResult<_> { st.pruned += 1; Ok(st) })?;
    Ok(Response::new()
        .add_submessage(revoke_submsg(&env, &user))
        .add_attribute("action", "prune")
        .add_attribute("result", "revoked")
        .add_attribute("grantee", user.to_string())
        .add_attribute("me_id", mask_did(&g.did)))
}

fn revoke(deps: DepsMut, env: Env, info: MessageInfo, user: String) -> Result<Response, ContractError> {
    let cfg = CONFIG.load(deps.storage)?;
    if info.sender != cfg.admin {
        return Err(ContractError::Unauthorized);
    }
    let user = deps.api.addr_validate(&user)?;
    let mut g = load_active(deps.as_ref(), &user)?;
    close(deps.storage, &mut g, GrantStatus::Revoked)?;
    Ok(Response::new()
        .add_submessage(revoke_submsg(&env, &user))
        .add_attribute("action", "revoke")
        .add_attribute("grantee", user)
        .add_attribute("me_id", mask_did(&g.did)))
}

fn withdraw(deps: DepsMut, env: Env, info: MessageInfo, amount: Uint128, to: Option<String>) -> Result<Response, ContractError> {
    let cfg = CONFIG.load(deps.storage)?;
    if info.sender != cfg.admin {
        return Err(ContractError::Unauthorized);
    }
    // The admin cannot pull money already promised to active grants.
    let committed = STATS.load(deps.storage)?.committed;
    let bal = deps.querier.query_balance(&env.contract.address, &cfg.denom)?.amount;
    if bal.saturating_sub(committed) < amount {
        return Err(ContractError::Committed { committed: format!("{committed}{}", cfg.denom) });
    }
    let to = match to {
        Some(t) => deps.api.addr_validate(&t)?,
        None => cfg.admin.clone(),
    };
    Ok(Response::new()
        .add_message(BankMsg::Send { to_address: to.to_string(), amount: vec![Coin { denom: cfg.denom, amount }] })
        .add_attribute("action", "withdraw")
        .add_attribute("amount", amount))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn query(deps: Deps, env: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::Config {} => to_json_binary(&CONFIG.load(deps.storage)?),
        QueryMsg::Stats {} => to_json_binary(&STATS.load(deps.storage)?),
        QueryMsg::Grant { user } => {
            let user = deps.api.addr_validate(&user)?;
            let g = match BY_ADDR.may_load(deps.storage, &user)? {
                Some(did) => BY_DID.may_load(deps.storage, &did)?,
                None => None,
            };
            to_json_binary(&g)
        }
        QueryMsg::Check { user, main } => to_json_binary(&check(deps, &env, user, main)?),
    }
}

fn check(deps: Deps, env: &Env, user: String, main: Option<String>) -> StdResult<CheckResponse> {
    let cfg = CONFIG.load(deps.storage)?;
    let user = deps.api.addr_validate(&user)?;
    let base = |code: &str, reason: String, id: Option<&MeId>, via_sub: bool, eligible: bool| CheckResponse {
        eligible,
        code: code.to_string(),
        reason,
        me_id: id.map(|i| mask_did(&i.did)),
        kyc_level: id.map(|i| i.kyc_level),
        via_sub_account: via_sub,
        per_human: cfg.per_human,
        denom: cfg.denom.clone(),
        period: cfg.period.clone(),
    };
    // Resolve once so we can report the ME ID even when a later check fails.
    let resolved = resolve(deps, &user, main.as_deref());
    let (id, via_sub) = match &resolved {
        Ok((id, _, v)) => (Some(id), *v),
        Err(_) => (None, false),
    };
    Ok(match eligibility(deps, env, &cfg, &user, main.as_deref()) {
        Ok(_) => base("ok", "eligible: one grant for this verified human".into(), id, via_sub, true),
        Err(e) => {
            let code = match &e {
                ContractError::Paused => "paused",
                ContractError::NoMeId => "no_me_id",
                ContractError::NotLinked { .. } => "not_linked",
                ContractError::Inactive => "inactive",
                ContractError::KycTooLow { .. } => "kyc_too_low",
                ContractError::AlreadySponsored => "already_sponsored",
                ContractError::Revoked => "revoked",
                ContractError::VaultEmpty { .. } => "vault_empty",
                ContractError::MeIdUnavailable => "unavailable",
                _ => "error",
            };
            base(code, e.to_string(), id, via_sub, false)
        }
    })
}
