#[cfg(not(feature = "library"))]
use cosmwasm_std::entry_point;
use cosmwasm_std::{
    to_json_binary, Binary, Deps, DepsMut, Env, MessageInfo, Order, Reply, Response, StdResult, SubMsg, WasmMsg,
};
use cw_storage_plus::Bound;
use sponsor_vault::msg::{CheckResponse, InstantiateMsg as VaultInit, QueryMsg as VaultQuery};
use sponsor_vault::proto::fields;

use crate::error::ContractError;
use crate::msg::{ExecuteMsg, InstantiateMsg, QueryMsg, SponsorOffer, SponsorsResponse, VaultsResponse};
use crate::state::{Config, Pending, VaultEntry, BY_CREATOR, CONFIG, COUNT, PENDING, VAULTS};

pub const CREATE_REPLY: u64 = 1;
const DEFAULT_PAGE: u32 = 10;
const MAX_PAGE: u32 = 30;

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn instantiate(deps: DepsMut, _env: Env, info: MessageInfo, msg: InstantiateMsg) -> Result<Response, ContractError> {
    let owner = match msg.owner {
        Some(o) => deps.api.addr_validate(&o)?,
        None => info.sender,
    };
    CONFIG.save(deps.storage, &Config { owner: owner.clone(), vault_code_id: msg.vault_code_id })?;
    COUNT.save(deps.storage, &0)?;
    Ok(Response::new()
        .add_attribute("action", "instantiate")
        .add_attribute("owner", owner)
        .add_attribute("vault_code_id", msg.vault_code_id.to_string()))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn execute(deps: DepsMut, env: Env, info: MessageInfo, msg: ExecuteMsg) -> Result<Response, ContractError> {
    match msg {
        ExecuteMsg::CreateVault { vault, label } => create_vault(deps, env, info, vault, label),
        ExecuteMsg::Delist { vault } => {
            let cfg = CONFIG.load(deps.storage)?;
            let addr = deps.api.addr_validate(&vault)?;
            let entry = VAULTS.may_load(deps.storage, &addr)?.ok_or_else(|| ContractError::UnknownVault(vault.clone()))?;
            if info.sender != entry.creator && info.sender != cfg.owner {
                return Err(ContractError::NotVaultOwner);
            }
            VAULTS.remove(deps.storage, &addr);
            BY_CREATOR.remove(deps.storage, (&entry.creator, &addr));
            COUNT.update(deps.storage, |n| -> StdResult<_> { Ok(n.saturating_sub(1)) })?;
            Ok(Response::new().add_attribute("action", "delist").add_attribute("vault", addr))
        }
        ExecuteMsg::SetVaultCode { code_id } => {
            let mut cfg = CONFIG.load(deps.storage)?;
            if info.sender != cfg.owner {
                return Err(ContractError::Unauthorized);
            }
            cfg.vault_code_id = code_id;
            CONFIG.save(deps.storage, &cfg)?;
            Ok(Response::new().add_attribute("action", "set_vault_code").add_attribute("code_id", code_id.to_string()))
        }
        ExecuteMsg::SetOwner { owner } => {
            let mut cfg = CONFIG.load(deps.storage)?;
            if info.sender != cfg.owner {
                return Err(ContractError::Unauthorized);
            }
            cfg.owner = deps.api.addr_validate(&owner)?;
            CONFIG.save(deps.storage, &cfg)?;
            Ok(Response::new().add_attribute("action", "set_owner").add_attribute("owner", cfg.owner))
        }
    }
}

fn create_vault(deps: DepsMut, _env: Env, info: MessageInfo, mut vault: VaultInit, label: Option<String>) -> Result<Response, ContractError> {
    let cfg = CONFIG.load(deps.storage)?;
    if PENDING.may_load(deps.storage)?.is_some() {
        return Err(ContractError::Invalid("another vault is being created in this transaction".into()));
    }
    // The caller owns their vault: as its admin, and as the wasm-level admin that may migrate it.
    vault.admin = Some(info.sender.to_string());
    let n = COUNT.load(deps.storage)? + 1;
    let label = label.unwrap_or_else(|| format!("mekit-vault-{n}"));
    if label.is_empty() || label.len() > 128 {
        return Err(ContractError::Invalid("label must be 1..=128 bytes".into()));
    }
    PENDING.save(deps.storage, &Pending { creator: info.sender.clone(), app_name: vault.app_name.clone(), code_id: cfg.vault_code_id })?;
    let inst = WasmMsg::Instantiate {
        admin: Some(info.sender.to_string()),
        code_id: cfg.vault_code_id,
        msg: to_json_binary(&vault)?,
        funds: info.funds.clone(),
        label,
    };
    Ok(Response::new()
        .add_submessage(SubMsg::reply_on_success(inst, CREATE_REPLY))
        .add_attribute("action", "create_vault")
        .add_attribute("creator", info.sender)
        .add_attribute("app_name", vault.app_name))
}

/// The new vault's address: from the instantiate response data (MsgInstantiateContractResponse
/// field 1), falling back to the `instantiate` event's `_contract_address`.
pub fn new_address(msg: &Reply) -> Option<String> {
    let res = msg.result.clone().into_result().ok()?;
    if let Some(data) = &res.data {
        if let Some(f) = fields(data.as_slice()) {
            if let Some(a) = f.iter().find(|x| x.0 == 1 && x.1 == 2) {
                if let Ok(s) = String::from_utf8(a.2.to_vec()) {
                    if !s.is_empty() {
                        return Some(s);
                    }
                }
            }
        }
    }
    res.events
        .iter()
        .filter(|e| e.ty == "instantiate" || e.ty == "wasm-instantiate")
        .flat_map(|e| e.attributes.iter())
        .find(|a| a.key == "_contract_address")
        .map(|a| a.value.clone())
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn reply(deps: DepsMut, env: Env, msg: Reply) -> Result<Response, ContractError> {
    if msg.id != CREATE_REPLY {
        return Err(ContractError::Invalid(format!("unknown reply {}", msg.id)));
    }
    let p = PENDING.load(deps.storage)?;
    PENDING.remove(deps.storage);
    let addr = deps.api.addr_validate(&new_address(&msg).ok_or(ContractError::NoAddress)?)?;
    VAULTS.save(deps.storage, &addr, &VaultEntry {
        address: addr.clone(),
        creator: p.creator.clone(),
        app_name: p.app_name.clone(),
        code_id: p.code_id,
        created_at: env.block.time.seconds(),
    })?;
    BY_CREATOR.save(deps.storage, (&p.creator, &addr), &())?;
    COUNT.update(deps.storage, |n| -> StdResult<_> { Ok(n + 1) })?;
    Ok(Response::new()
        .add_attribute("action", "vault_listed")
        .add_attribute("vault", addr)
        .add_attribute("creator", p.creator)
        .add_attribute("app_name", p.app_name))
}

fn page(limit: Option<u32>) -> usize {
    limit.unwrap_or(DEFAULT_PAGE).clamp(1, MAX_PAGE) as usize
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn query(deps: Deps, _env: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::Config {} => to_json_binary(&CONFIG.load(deps.storage)?),
        QueryMsg::Vaults { start_after, limit } => {
            let start = start_after.map(|s| deps.api.addr_validate(&s)).transpose()?;
            let vaults = VAULTS
                .range(deps.storage, start.as_ref().map(Bound::exclusive), None, Order::Ascending)
                .take(page(limit))
                .map(|r| r.map(|(_, v)| v))
                .collect::<StdResult<Vec<_>>>()?;
            to_json_binary(&VaultsResponse { total: COUNT.load(deps.storage)?, vaults })
        }
        QueryMsg::VaultsByCreator { creator } => {
            let creator = deps.api.addr_validate(&creator)?;
            let vaults = BY_CREATOR
                .prefix(&creator)
                .keys(deps.storage, None, None, Order::Ascending)
                .take(MAX_PAGE as usize)
                .map(|k| k.and_then(|a| VAULTS.load(deps.storage, &a)))
                .collect::<StdResult<Vec<_>>>()?;
            to_json_binary(&VaultsResponse { total: vaults.len() as u64, vaults })
        }
        QueryMsg::SponsorsFor { user, main, start_after, limit } => to_json_binary(&sponsors_for(deps, user, main, start_after, limit)?),
    }
}

fn sponsors_for(deps: Deps, user: String, main: Option<String>, start_after: Option<String>, limit: Option<u32>) -> StdResult<SponsorsResponse> {
    deps.api.addr_validate(&user)?;
    let start = start_after.map(|s| deps.api.addr_validate(&s)).transpose()?;
    let listed: Vec<VaultEntry> = VAULTS
        .range(deps.storage, start.as_ref().map(Bound::exclusive), None, Order::Ascending)
        .take(page(limit))
        .map(|r| r.map(|(_, v)| v))
        .collect::<StdResult<_>>()?;
    let mut eligible = vec![];
    for v in &listed {
        // A vault that fails to answer (old code, wrong address) is skipped, never fatal.
        let ans: StdResult<CheckResponse> =
            deps.querier.query_wasm_smart(v.address.as_str(), &VaultQuery::Check { user: user.clone(), main: main.clone() });
        if let Ok(check) = ans {
            if check.eligible {
                eligible.push(SponsorOffer { vault: v.address.to_string(), app_name: v.app_name.clone(), check });
            }
        }
    }
    Ok(SponsorsResponse { eligible, asked: listed.len() as u32, last: listed.last().map(|v| v.address.to_string()) })
}

