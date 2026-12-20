use cosmwasm_std::testing::{mock_dependencies, mock_env, mock_info, MockApi, MockQuerier, MockStorage};
use cosmwasm_std::{
    coins, from_json, to_json_binary, Binary, ContractResult, CosmosMsg, Event, OwnedDeps, Reply, SubMsgResponse, SubMsgResult,
    SystemResult, Uint128, WasmMsg, WasmQuery,
};
use sponsor_vault::msg::{CheckResponse, InstantiateMsg as VaultInit, QueryMsg as VaultQuery};

use crate::contract::{execute, instantiate, new_address, query, reply, CREATE_REPLY};
use crate::error::ContractError;
use crate::msg::{ExecuteMsg, InstantiateMsg, QueryMsg, SponsorsResponse, VaultsResponse};

type Deps = OwnedDeps<MockStorage, MockApi, MockQuerier>;

fn vault_init(name: &str) -> VaultInit {
    VaultInit {
        app_name: name.into(),
        admin: Some("someone_else".into()),
        denom: None,
        per_human: Uint128::new(200_000),
        grant_secs: None,
        allowed_messages: None,
        min_kyc_level: None,
        relayers: None,
        period: None,
    }
}

fn setup() -> Deps {
    let mut deps = mock_dependencies();
    instantiate(deps.as_mut(), mock_env(), mock_info("owner", &[]), InstantiateMsg { vault_code_id: 42, owner: None }).unwrap();
    deps
}

/// Simulate the chain finishing the instantiate submessage, the way wasmd reports it.
fn finish(deps: &mut Deps, addr: &str, via_data: bool) {
    let data = if via_data {
        let mut d = vec![0x0a, addr.len() as u8];
        d.extend_from_slice(addr.as_bytes());
        Some(Binary::from(d))
    } else {
        None
    };
    let events = vec![Event::new("instantiate").add_attribute("_contract_address", addr).add_attribute("code_id", "42")];
    reply(deps.as_mut(), mock_env(), Reply { id: CREATE_REPLY, result: SubMsgResult::Ok(SubMsgResponse { events, data }) }).unwrap();
}

fn create(deps: &mut Deps, who: &str, name: &str, funds: u128) -> cosmwasm_std::Response {
    execute(deps.as_mut(), mock_env(), mock_info(who, &coins(funds, "umec")), ExecuteMsg::CreateVault { vault: vault_init(name), label: None }).unwrap()
}

#[test]
fn any_app_opens_its_own_vault_and_owns_it() {
    let mut deps = setup();
    let res = create(&mut deps, "cafe_app", "Cafe", 5_000_000);
    assert_eq!(res.messages.len(), 1);
    assert_eq!(res.messages[0].id, CREATE_REPLY);
    let CosmosMsg::Wasm(WasmMsg::Instantiate { admin, code_id, msg, funds, label }) = &res.messages[0].msg else { panic!() };
    assert_eq!(admin.as_deref(), Some("cafe_app"), "wasm admin is the app, not the registry");
    assert_eq!(*code_id, 42);
    assert_eq!(funds, &coins(5_000_000, "umec"), "deposit is forwarded to the new vault");
    assert_eq!(label, "mekit-vault-1");
    let init: VaultInit = from_json(msg).unwrap();
    assert_eq!(init.admin.as_deref(), Some("cafe_app"), "a caller cannot make someone else the vault admin");

    finish(&mut deps, "vault_cafe", true);
    let list: VaultsResponse = from_json(query(deps.as_ref(), mock_env(), QueryMsg::Vaults { start_after: None, limit: None }).unwrap()).unwrap();
    assert_eq!(list.total, 1);
    assert_eq!(list.vaults[0].address.as_str(), "vault_cafe");
    assert_eq!(list.vaults[0].creator.as_str(), "cafe_app");
    assert_eq!(list.vaults[0].app_name, "Cafe");
}

#[test]
fn address_is_read_from_events_when_data_is_missing() {
    let mut deps = setup();
    create(&mut deps, "a", "A", 0);
    finish(&mut deps, "vault_a", false);
    let r = Reply { id: CREATE_REPLY, result: SubMsgResult::Ok(SubMsgResponse { events: vec![], data: None }) };
    assert_eq!(new_address(&r), None);
}

#[test]
fn listing_by_creator_and_delisting() {
    let mut deps = setup();
    create(&mut deps, "app_a", "A", 0);
    finish(&mut deps, "vault_a", true);
    create(&mut deps, "app_b", "B", 0);
    finish(&mut deps, "vault_b", true);
    create(&mut deps, "app_a", "A2", 0);
    finish(&mut deps, "vault_a2", true);
    let mine: VaultsResponse = from_json(query(deps.as_ref(), mock_env(), QueryMsg::VaultsByCreator { creator: "app_a".into() }).unwrap()).unwrap();
    assert_eq!(mine.vaults.iter().map(|v| v.address.as_str()).collect::<Vec<_>>(), vec!["vault_a", "vault_a2"]);

    // a stranger cannot delist; the creator and the owner can
    let delist = |v: &str| ExecuteMsg::Delist { vault: v.into() };
    assert_eq!(execute(deps.as_mut(), mock_env(), mock_info("app_b", &[]), delist("vault_a")), Err(ContractError::NotVaultOwner));
    execute(deps.as_mut(), mock_env(), mock_info("app_a", &[]), delist("vault_a")).unwrap();
    execute(deps.as_mut(), mock_env(), mock_info("owner", &[]), delist("vault_b")).unwrap();
    let all: VaultsResponse = from_json(query(deps.as_ref(), mock_env(), QueryMsg::Vaults { start_after: None, limit: None }).unwrap()).unwrap();
    assert_eq!(all.total, 1);
    assert!(matches!(execute(deps.as_mut(), mock_env(), mock_info("app_a", &[]), delist("vault_a")), Err(ContractError::UnknownVault(_))));
}

#[test]
fn only_owner_changes_code_and_owner() {
    let mut deps = setup();
    assert_eq!(execute(deps.as_mut(), mock_env(), mock_info("x", &[]), ExecuteMsg::SetVaultCode { code_id: 7 }), Err(ContractError::Unauthorized));
    execute(deps.as_mut(), mock_env(), mock_info("owner", &[]), ExecuteMsg::SetVaultCode { code_id: 7 }).unwrap();
    let res = create(&mut deps, "a", "A", 0);
    let CosmosMsg::Wasm(WasmMsg::Instantiate { code_id, .. }) = &res.messages[0].msg else { panic!() };
    assert_eq!(*code_id, 7);
    assert_eq!(execute(deps.as_mut(), mock_env(), mock_info("x", &[]), ExecuteMsg::SetOwner { owner: "x".into() }), Err(ContractError::Unauthorized));
}

#[test]
fn sponsors_for_returns_only_vaults_that_would_pay() {
    let mut deps = setup();
    for (who, v) in [("a", "vault_yes"), ("b", "vault_no"), ("c", "vault_broken")] {
        create(&mut deps, who, who, 0);
        finish(&mut deps, v, true);
    }
    deps.querier.update_wasm(|q| {
        let WasmQuery::Smart { contract_addr, msg } = q else { panic!() };
        let VaultQuery::Check { user, .. } = from_json(msg).unwrap() else { panic!() };
        assert_eq!(user, "alice");
        let ans = |eligible: bool, code: &str| CheckResponse {
            eligible,
            code: code.into(),
            reason: String::new(),
            me_id: Some("261216•••••30".into()),
            kyc_level: Some(2),
            via_sub_account: false,
            per_human: Uint128::new(200_000),
            denom: "umec".into(),
            period: None,
        };
        match contract_addr.as_str() {
            "vault_yes" => SystemResult::Ok(ContractResult::Ok(to_json_binary(&ans(true, "ok")).unwrap())),
            "vault_no" => SystemResult::Ok(ContractResult::Ok(to_json_binary(&ans(false, "already_sponsored")).unwrap())),
            _ => SystemResult::Ok(ContractResult::Err("unknown variant `check`".into())),
        }
    });
    let r: SponsorsResponse =
        from_json(query(deps.as_ref(), mock_env(), QueryMsg::SponsorsFor { user: "alice".into(), main: None, start_after: None, limit: None }).unwrap()).unwrap();
    assert_eq!(r.asked, 3, "a broken vault is skipped, not fatal");
    assert_eq!(r.eligible.len(), 1);
    assert_eq!(r.eligible[0].vault, "vault_yes");
    assert_eq!(r.eligible[0].app_name, "a");
}

#[test]
fn bad_label_is_refused() {
    let mut deps = setup();
    let e = execute(deps.as_mut(), mock_env(), mock_info("a", &[]), ExecuteMsg::CreateVault { vault: vault_init("A"), label: Some(String::new()) });
    assert!(matches!(e, Err(ContractError::Invalid(_))));
}
