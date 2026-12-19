//! Guestbook: the demo app for MEkit Sponsor. A brand-new user's first on-chain action is signing it,
//! with the fee paid by the app's Sponsor Vault. Deliberately tiny.

use cosmwasm_schema::{cw_serde, QueryResponses};
#[cfg(not(feature = "library"))]
use cosmwasm_std::entry_point;
use cosmwasm_std::{to_json_binary, Binary, Deps, DepsMut, Env, MessageInfo, Order, Response, StdError, StdResult};
use cw_storage_plus::{Item, Map};

#[cw_serde]
pub struct InstantiateMsg {}

#[cw_serde]
pub enum ExecuteMsg {
    Sign { message: String },
}

#[cw_serde]
#[derive(QueryResponses)]
pub enum QueryMsg {
    #[returns(Vec<Entry>)]
    Recent { limit: Option<u32> },
    #[returns(u64)]
    Count {},
}

#[cw_serde]
pub struct Entry {
    pub n: u64,
    pub signer: String,
    pub message: String,
    pub height: u64,
    pub time: u64,
}

const COUNT: Item<u64> = Item::new("count");
const ENTRIES: Map<u64, Entry> = Map::new("entries");

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn instantiate(deps: DepsMut, _env: Env, _info: MessageInfo, _msg: InstantiateMsg) -> StdResult<Response> {
    COUNT.save(deps.storage, &0)?;
    Ok(Response::new().add_attribute("action", "instantiate"))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn execute(deps: DepsMut, env: Env, info: MessageInfo, msg: ExecuteMsg) -> StdResult<Response> {
    let ExecuteMsg::Sign { message } = msg;
    let message = message.trim().to_string();
    if message.is_empty() || message.chars().count() > 80 {
        return Err(StdError::generic_err("message must be 1 to 80 characters"));
    }
    let n = COUNT.load(deps.storage)? + 1;
    COUNT.save(deps.storage, &n)?;
    ENTRIES.save(deps.storage, n, &Entry { n, signer: info.sender.to_string(), message, height: env.block.height, time: env.block.time.seconds() })?;
    Ok(Response::new().add_attribute("action", "sign").add_attribute("n", n.to_string()).add_attribute("signer", info.sender))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn query(deps: Deps, _env: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::Count {} => to_json_binary(&COUNT.load(deps.storage)?),
        QueryMsg::Recent { limit } => {
            let take = limit.unwrap_or(10).min(50) as usize;
            let v: StdResult<Vec<Entry>> = ENTRIES.range(deps.storage, None, None, Order::Descending).take(take).map(|r| r.map(|(_, e)| e)).collect();
            to_json_binary(&v?)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use cosmwasm_std::from_json;
    use cosmwasm_std::testing::{mock_dependencies, mock_env, mock_info};

    #[test]
    fn sign_and_list() {
        let mut d = mock_dependencies();
        instantiate(d.as_mut(), mock_env(), mock_info("a", &[]), InstantiateMsg {}).unwrap();
        execute(d.as_mut(), mock_env(), mock_info("alice", &[]), ExecuteMsg::Sign { message: " gm ME " .into() }).unwrap();
        execute(d.as_mut(), mock_env(), mock_info("bob", &[]), ExecuteMsg::Sign { message: "hi".into() }).unwrap();
        assert!(execute(d.as_mut(), mock_env(), mock_info("bob", &[]), ExecuteMsg::Sign { message: "  ".into() }).is_err());
        let v: Vec<Entry> = from_json(query(d.as_ref(), mock_env(), QueryMsg::Recent { limit: None }).unwrap()).unwrap();
        assert_eq!((v[0].signer.as_str(), v[1].message.as_str()), ("bob", "gm ME"));
    }
}
