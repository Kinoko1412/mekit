#[cfg(not(feature = "library"))]
use cosmwasm_std::entry_point;
use cosmwasm_std::{
    to_json_binary, Addr, BankMsg, Binary, Coin, CosmosMsg, Deps, DepsMut, Env, MessageInfo, Response, StdResult, Uint128,
};

use crate::error::ContractError;
use crate::meid::{self, MeId};
use crate::msg::{CheckResponse, ExecuteMsg, InstantiateMsg, QueryMsg, DEFAULT_ALLOWED};
use crate::proto;
use crate::state::{Config, Grant, Stats, BY_ADDR, BY_DID, CONFIG, STATS};

const DEFAULT_GRANT_SECS: u64 = 7 * 24 * 3600;

pub fn mask_did(did: &str) -> String {
    let n = did.chars().count();
    if n <= 8 {
        return "•".repeat(n);
    }
    let head: String = did.chars().take(6).collect();
    let tail: String = did.chars().skip(n - 2).collect();
    format!("{head}{}{tail}", "•".repeat(n - 8))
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
    if cfg.per_human.is_zero() {
        return Err(ContractError::InvalidConfig("per_human must be > 0".into()));
    }
    if cfg.grant_secs < 60 || cfg.grant_secs > 365 * 24 * 3600 {
        return Err(ContractError::InvalidConfig("grant_secs must be between 60 s and 365 days".into()));
    }
    if cfg.min_kyc_level > 5 {
        return Err(ContractError::InvalidConfig("min_kyc_level must be 0..=5".into()));
    }
    if cfg.app_name.is_empty() || cfg.app_name.len() > 64 {
        return Err(ContractError::InvalidConfig("app_name must be 1..=64 bytes".into()));
    }
    Ok(())
}

/// Resolve `user` to an ME ID, following the sub-account binding when `main` is given.
/// Returns the ME ID, the main account it was checked against, and whether `user` is the sub-account.
fn resolve(deps: Deps, user: &Addr, main: Option<&str>) -> Result<(MeId, Addr, bool), ContractError> {
    match main {
        None => {
            let id = meid::lookup(deps, user.as_str()).ok_or(ContractError::NoMeId)?;
            if id.address != user.as_str() {
                return Err(ContractError::NotLinked { user: user.to_string() });
            }
            Ok((id, user.clone(), false))
        }
        Some(m) => {
            let main_addr = deps.api.addr_validate(m)?;
            let id = meid::lookup(deps, main_addr.as_str()).ok_or(ContractError::NoMeId)?;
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

/// Every check `Sponsor` makes, in order. Shared by `Sponsor` and the free `Check` query.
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
    // One grant per human, ever, in this vault. A revoked or pruned grant is not re-issued.
    if let Some(g) = BY_DID.may_load(deps.storage, &id.did)? {
        return Err(if g.revoked { ContractError::Revoked } else { ContractError::AlreadySponsored });
    }
    let bal = deps.querier.query_balance(&env.contract.address, &cfg.denom)?;
    if bal.amount < cfg.per_human {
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
        ExecuteMsg::Withdraw { amount, to } => withdraw(deps, info, amount, to),
        ExecuteMsg::UpdateConfig { app_name, admin, per_human, grant_secs, allowed_messages, min_kyc_level, paused } => {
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
    let (id, main_addr, via_sub) = eligibility(deps.as_ref(), &env, &cfg, &user, main.as_deref())?;

    let now = env.block.time.seconds();
    let expires_at = now + cfg.grant_secs;
    let allowance = proto::sponsor_allowance_any(&cfg.denom, &cfg.per_human.to_string(), expires_at, &cfg.allowed_messages);
    let grant_msg: CosmosMsg = CosmosMsg::Stargate {
        type_url: proto::MSG_GRANT_ALLOWANCE.to_string(),
        value: proto::msg_grant_allowance(env.contract.address.as_str(), user.as_str(), &allowance),
    };

    // A grantee that was sponsored before under another ME ID is not allowed to switch: one wallet, one ME ID.
    if let Some(prev) = BY_ADDR.may_load(deps.storage, &user)? {
        if prev != id.did {
            return Err(ContractError::NotLinked { user: user.to_string() });
        }
    }

    BY_DID.save(deps.storage, &id.did, &Grant {
        did: id.did.clone(),
        main: main_addr,
        grantee: user.clone(),
        granted_at: now,
        expires_at,
        amount: cfg.per_human,
        revoked: false,
    })?;
    BY_ADDR.save(deps.storage, &user, &id.did)?;
    STATS.update(deps.storage, |mut s| -> StdResult<_> {
        s.humans += 1;
        if via_sub { s.via_sub_account += 1; }
        s.granted_total += cfg.per_human;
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
        .add_attribute("requested_by", info.sender))
}

fn revoke_msg(env_contract: &Addr, grantee: &Addr) -> CosmosMsg {
    CosmosMsg::Stargate {
        type_url: proto::MSG_REVOKE_ALLOWANCE.to_string(),
        value: proto::msg_revoke_allowance(env_contract.as_str(), grantee.as_str()),
    }
}

fn load_grant(deps: Deps, user: &Addr) -> Result<Grant, ContractError> {
    let did = BY_ADDR.may_load(deps.storage, user)?.ok_or(ContractError::NoGrant { user: user.to_string() })?;
    let g = BY_DID.load(deps.storage, &did)?;
    if g.revoked || g.grantee != *user {
        return Err(ContractError::NoGrant { user: user.to_string() });
    }
    Ok(g)
}

fn prune(deps: DepsMut, env: Env, user: String) -> Result<Response, ContractError> {
    let user = deps.api.addr_validate(&user)?;
    let mut g = load_grant(deps.as_ref(), &user)?;
    // Re-check the ME ID behind the grant right now.
    let still_ok = match meid::lookup(deps.as_ref(), g.main.as_str()) {
        Some(id) => id.active && id.did == g.did && (id.address == user.as_str() || id.sub_account == user.as_str()),
        None => false,
    };
    if still_ok {
        return Err(ContractError::StillValid);
    }
    g.revoked = true;
    BY_DID.save(deps.storage, &g.did.clone(), &g)?;
    STATS.update(deps.storage, |mut s| -> StdResult<_> { s.pruned += 1; Ok(s) })?;
    Ok(Response::new()
        .add_message(revoke_msg(&env.contract.address, &user))
        .add_attribute("action", "prune")
        .add_attribute("grantee", user.to_string())
        .add_attribute("me_id", mask_did(&g.did)))
}

fn revoke(deps: DepsMut, env: Env, info: MessageInfo, user: String) -> Result<Response, ContractError> {
    let cfg = CONFIG.load(deps.storage)?;
    if info.sender != cfg.admin {
        return Err(ContractError::Unauthorized);
    }
    let user = deps.api.addr_validate(&user)?;
    let mut g = load_grant(deps.as_ref(), &user)?;
    g.revoked = true;
    BY_DID.save(deps.storage, &g.did.clone(), &g)?;
    Ok(Response::new()
        .add_message(revoke_msg(&env.contract.address, &user))
        .add_attribute("action", "revoke")
        .add_attribute("grantee", user)
        .add_attribute("me_id", mask_did(&g.did)))
}

fn withdraw(deps: DepsMut, info: MessageInfo, amount: Uint128, to: Option<String>) -> Result<Response, ContractError> {
    let cfg = CONFIG.load(deps.storage)?;
    if info.sender != cfg.admin {
        return Err(ContractError::Unauthorized);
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
                _ => "error",
            };
            base(code, e.to_string(), id, via_sub, false)
        }
    })
}
