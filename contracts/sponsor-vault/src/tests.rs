use std::cell::RefCell;
use std::collections::HashMap;
use std::marker::PhantomData;
use std::rc::Rc;

use cosmwasm_std::testing::{mock_env, mock_info, MockApi, MockQuerier, MockStorage};
use cosmwasm_std::{
    coins, from_json, Binary, ContractResult, CosmosMsg, Empty, OwnedDeps, Querier, QuerierResult, QueryRequest,
    SystemError, SystemResult, Uint128,
};

use crate::contract::{execute, instantiate, mask_did, query};
use crate::error::ContractError;
use crate::meid::DID_QUERY_PATH;
use crate::msg::{CheckResponse, ExecuteMsg, InstantiateMsg, QueryMsg};
use crate::proto::{self, fields};
use crate::state::{Grant, GrantStatus, Period, Stats};

const VAULT: &str = "cosmos2contract"; // mock_env().contract.address
const ADMIN: &str = "admin";
const ALICE: &str = "alice"; // ME ID main account
const ALICE_SUB: &str = "alice_evm"; // Alice's bound sub-account
const BOB: &str = "bob"; // no ME ID
const CAROL: &str = "carol"; // ME ID, KYC level 0
const DAVE: &str = "dave"; // ME ID inactive
const BROKEN: &str = "broken"; // the DID query errors for this one (not "not found")
const RELAYER: &str = "relayer";

#[derive(Clone)]
struct Id {
    did: &'static str,
    active: bool,
    level: &'static str,
    sub: &'static str,
}

/// MockQuerier plus the one Stargate query ME Hub whitelists for identity.
struct MeQuerier {
    base: MockQuerier,
    ids: Rc<RefCell<HashMap<String, Id>>>,
}

impl Querier for MeQuerier {
    fn raw_query(&self, bin: &[u8]) -> QuerierResult {
        let req: QueryRequest<Empty> = match from_json(bin) {
            Ok(r) => r,
            Err(e) => return SystemResult::Err(SystemError::InvalidRequest { error: e.to_string(), request: Binary::from(bin) }),
        };
        if let QueryRequest::Stargate { path, data } = &req {
            assert_eq!(path, DID_QUERY_PATH);
            let f = fields(data.as_slice()).unwrap();
            let addr = String::from_utf8(f[0].2.to_vec()).unwrap();
            if addr == BROKEN {
                return SystemResult::Ok(ContractResult::Err("rpc error: code = Internal desc = upstream timeout".into()));
            }
            let ids = self.ids.borrow();
            if ids.get(&addr).map(|i| i.did) == Some("ERR") {
                return SystemResult::Ok(ContractResult::Err("rpc error: code = Internal desc = upstream timeout".into()));
            }
            return match ids.get(&addr) {
                // The JSON shape wasmd returns, copied from the live REST endpoint.
                Some(id) => SystemResult::Ok(ContractResult::Ok(Binary::from(
                    format!(
                        r#"{{"info":{{"did":"{}","address":"{}","pubkey":"{{}}","status":"{}","regionId":"twn","kycLevel":"{}","sub_account":"{}"}}}}"#,
                        id.did,
                        addr,
                        if id.active { "DID_STATUS_ACTIVE" } else { "DID_STATUS_INACTIVE" },
                        id.level,
                        id.sub
                    )
                    .into_bytes(),
                ))),
                // Real chain: "codespace did code 111: DID not found"
                None => SystemResult::Ok(ContractResult::Err("codespace: did, code: 111".into())),
            };
        }
        self.base.raw_query(bin)
    }
}

type Deps = OwnedDeps<MockStorage, MockApi, MeQuerier, Empty>;

fn setup(vault_balance: u128) -> (Deps, Rc<RefCell<HashMap<String, Id>>>) {
    let ids = Rc::new(RefCell::new(HashMap::new()));
    ids.borrow_mut().insert(ALICE.into(), Id { did: "2612160000030", active: true, level: "KYC_LEVEL_TWO", sub: ALICE_SUB });
    ids.borrow_mut().insert(CAROL.into(), Id { did: "2612170000041", active: true, level: "KYC_LEVEL_NONE", sub: "" });
    ids.borrow_mut().insert(DAVE.into(), Id { did: "2612180000052", active: false, level: "KYC_LEVEL_ONE", sub: "" });
    let base = MockQuerier::new(&[(VAULT, &coins(vault_balance, "umec"))]);
    let mut deps = OwnedDeps {
        storage: MockStorage::default(),
        api: MockApi::default(),
        querier: MeQuerier { base, ids: ids.clone() },
        custom_query_type: PhantomData,
    };
    instantiate(
        deps.as_mut(),
        mock_env(),
        mock_info(ADMIN, &[]),
        InstantiateMsg {
            app_name: "Demo app".into(),
            admin: None,
            denom: None,
            per_human: Uint128::new(200_000),
            grant_secs: Some(3600),
            allowed_messages: None,
            min_kyc_level: None,
            relayers: Some(vec![RELAYER.into()]),
            period: None,
        },
    )
    .unwrap();
    (deps, ids)
}

fn sponsor(deps: &mut Deps, user: &str, main: Option<&str>) -> Result<cosmwasm_std::Response, ContractError> {
    execute(deps.as_mut(), mock_env(), mock_info(RELAYER, &[]), ExecuteMsg::Sponsor { user: user.into(), main: main.map(Into::into) })
}

fn check(deps: &Deps, user: &str, main: Option<&str>) -> CheckResponse {
    from_json(query(deps.as_ref(), mock_env(), QueryMsg::Check { user: user.into(), main: main.map(Into::into) }).unwrap()).unwrap()
}

fn str_field(b: &[u8], n: u64) -> String {
    let f = fields(b).unwrap();
    String::from_utf8(f.iter().find(|x| x.0 == n).unwrap().2.to_vec()).unwrap()
}
fn bytes_field(b: &[u8], n: u64) -> Vec<u8> {
    fields(b).unwrap().iter().find(|x| x.0 == n).unwrap().2.to_vec()
}

#[test]
fn verified_human_gets_a_native_fee_grant() {
    let (mut deps, _) = setup(1_000_000);
    let res = sponsor(&mut deps, ALICE, None).unwrap();
    assert_eq!(res.messages.len(), 1);
    let CosmosMsg::Stargate { type_url, value } = &res.messages[0].msg else { panic!("expected a Stargate msg") };
    assert_eq!(type_url, proto::MSG_GRANT_ALLOWANCE);

    // Decode MsgGrantAllowance and check every field the chain will see.
    let v = value.as_slice();
    assert_eq!(str_field(v, 1), VAULT, "granter must be the vault itself");
    assert_eq!(str_field(v, 2), ALICE);
    let any = bytes_field(v, 3);
    assert_eq!(str_field(&any, 1), proto::ALLOWED_MSG_ALLOWANCE);
    let allowed = bytes_field(&any, 2);
    assert_eq!(str_field(&allowed, 2), "/cosmwasm.wasm.v1.MsgExecuteContract");
    let inner_any = bytes_field(&allowed, 1);
    assert_eq!(str_field(&inner_any, 1), proto::BASIC_ALLOWANCE);
    let basic = bytes_field(&inner_any, 2);
    let coin = bytes_field(&basic, 1);
    assert_eq!((str_field(&coin, 1), str_field(&coin, 2)), ("umec".to_string(), "200000".to_string()));
    let ts = bytes_field(&basic, 2);
    let secs = fields(&ts).unwrap()[0].3;
    assert_eq!(secs, mock_env().block.time.seconds() + 3600);

    let attr = |k: &str| res.attributes.iter().find(|a| a.key == k).unwrap().value.clone();
    assert_eq!(attr("me_id"), "261216•••••30");
    assert_eq!(attr("via_sub_account"), "false");
}

#[test]
fn one_human_one_grant_even_across_wallets() {
    let (mut deps, _) = setup(1_000_000);
    // Alice's EVM sub-account first, proven against her main account on chain.
    let res = sponsor(&mut deps, ALICE_SUB, Some(ALICE)).unwrap();
    assert!(res.attributes.iter().any(|a| a.key == "via_sub_account" && a.value == "true"));
    // Same human, other wallet: refused.
    assert_eq!(sponsor(&mut deps, ALICE, None).unwrap_err(), ContractError::AlreadySponsored);
    // Same wallet again: refused.
    assert_eq!(sponsor(&mut deps, ALICE_SUB, Some(ALICE)).unwrap_err(), ContractError::AlreadySponsored);
    assert_eq!(check(&deps, ALICE, None).code, "already_sponsored");

    let s: Stats = from_json(query(deps.as_ref(), mock_env(), QueryMsg::Stats {}).unwrap()).unwrap();
    assert_eq!((s.humans, s.via_sub_account), (1, 1));
}

#[test]
fn wallets_without_a_verified_human_are_refused() {
    let (mut deps, _) = setup(1_000_000);
    assert_eq!(sponsor(&mut deps, BOB, None).unwrap_err(), ContractError::NoMeId);
    // A sub-account cannot pass itself off as a main account...
    assert_eq!(sponsor(&mut deps, ALICE_SUB, None).unwrap_err(), ContractError::NoMeId);
    // ...nor claim someone else's ME ID.
    assert!(matches!(sponsor(&mut deps, BOB, Some(ALICE)).unwrap_err(), ContractError::NotLinked { .. }));
    assert_eq!(sponsor(&mut deps, DAVE, None).unwrap_err(), ContractError::Inactive);
    assert_eq!(sponsor(&mut deps, CAROL, None).unwrap_err(), ContractError::KycTooLow { have: 0, need: 1 });
    assert_eq!(check(&deps, BOB, None).code, "no_me_id");
    assert_eq!(check(&deps, CAROL, None).kyc_level, Some(0));
    let ok = check(&deps, ALICE, None);
    assert!(ok.eligible);
    assert_eq!(ok.me_id.as_deref(), Some("261216•••••30"));
}

#[test]
fn empty_vault_refuses_before_granting() {
    let (mut deps, _) = setup(100_000); // less than one grant
    assert_eq!(sponsor(&mut deps, ALICE, None).unwrap_err(), ContractError::VaultEmpty { denom: "umec".into() });
    assert_eq!(check(&deps, ALICE, None).code, "vault_empty");
}

#[test]
fn anyone_can_prune_a_grant_once_the_me_id_is_switched_off() {
    let (mut deps, ids) = setup(1_000_000);
    sponsor(&mut deps, ALICE, None).unwrap();
    let prune = |deps: &mut Deps| execute(deps.as_mut(), mock_env(), mock_info("stranger", &[]), ExecuteMsg::Prune { user: ALICE.into() });
    assert_eq!(prune(&mut deps).unwrap_err(), ContractError::StillValid);

    ids.borrow_mut().get_mut(ALICE).unwrap().active = false; // e.g. MsgUpdateDidStatus by the DAO
    let res = prune(&mut deps).unwrap();
    let CosmosMsg::Stargate { type_url, value } = &res.messages[0].msg else { panic!() };
    assert_eq!(type_url, proto::MSG_REVOKE_ALLOWANCE);
    assert_eq!((str_field(value.as_slice(), 1), str_field(value.as_slice(), 2)), (VAULT.to_string(), ALICE.to_string()));
    let g: Option<Grant> = from_json(query(deps.as_ref(), mock_env(), QueryMsg::Grant { user: ALICE.into() }).unwrap()).unwrap();
    assert_eq!(g.unwrap().status, GrantStatus::Revoked);
    assert!(matches!(prune(&mut deps).unwrap_err(), ContractError::NoGrant { .. }));
    // Even if the ME ID is switched back on, a pruned human does not get a second grant here.
    ids.borrow_mut().get_mut(ALICE).unwrap().active = true;
    assert_eq!(sponsor(&mut deps, ALICE, None).unwrap_err(), ContractError::Revoked);
    assert_eq!(check(&deps, ALICE, None).code, "revoked");
}

#[test]
fn admin_only_controls() {
    let (mut deps, _) = setup(1_000_000);
    let w = ExecuteMsg::Withdraw { amount: Uint128::new(1), to: None };
    assert_eq!(execute(deps.as_mut(), mock_env(), mock_info("mallory", &[]), w.clone()).unwrap_err(), ContractError::Unauthorized);
    assert!(execute(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), w).is_ok());
    let pause = ExecuteMsg::UpdateConfig { app_name: None, admin: None, per_human: None, grant_secs: None, allowed_messages: None, min_kyc_level: None, paused: Some(true), relayers: None, period: None, clear_period: None };
    assert_eq!(execute(deps.as_mut(), mock_env(), mock_info("mallory", &[]), pause.clone()).unwrap_err(), ContractError::Unauthorized);
    execute(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), pause).unwrap();
    assert_eq!(sponsor(&mut deps, ALICE, None).unwrap_err(), ContractError::Paused);
    sponsor_after_unpause(&mut deps);
}

fn sponsor_after_unpause(deps: &mut Deps) {
    let unpause = ExecuteMsg::UpdateConfig { app_name: None, admin: None, per_human: None, grant_secs: None, allowed_messages: None, min_kyc_level: None, paused: Some(false), relayers: None, period: None, clear_period: None };
    execute(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), unpause).unwrap();
    assert!(sponsor(deps, ALICE, None).is_ok());
    let revoke = ExecuteMsg::Revoke { user: ALICE.into() };
    assert_eq!(execute(deps.as_mut(), mock_env(), mock_info("mallory", &[]), revoke.clone()).unwrap_err(), ContractError::Unauthorized);
    execute(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), revoke).unwrap();
    assert_eq!(sponsor(deps, ALICE, None).unwrap_err(), ContractError::Revoked);
}

#[test]
fn rejects_bad_config() {
    let ids = Rc::new(RefCell::new(HashMap::new()));
    let mut deps: Deps = OwnedDeps { storage: MockStorage::default(), api: MockApi::default(), querier: MeQuerier { base: MockQuerier::new(&[]), ids }, custom_query_type: PhantomData };
    let bad = InstantiateMsg { app_name: "x".into(), admin: None, denom: None, per_human: Uint128::zero(), grant_secs: None, allowed_messages: None, min_kyc_level: None, relayers: None, period: None };
    assert!(matches!(instantiate(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), bad.clone()).unwrap_err(), ContractError::InvalidConfig(_)));
    // An empty allow-list would let grantees spend the vault on bank sends: refused.
    let open = InstantiateMsg { per_human: Uint128::new(1), allowed_messages: Some(vec![]), ..bad.clone() };
    assert!(matches!(instantiate(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), open).unwrap_err(), ContractError::InvalidConfig(_)));
    let zero_kyc = InstantiateMsg { per_human: Uint128::new(1), min_kyc_level: Some(0), ..bad };
    assert!(matches!(instantiate(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), zero_kyc).unwrap_err(), ContractError::InvalidConfig(_)));
}

#[test]
fn masks_me_ids() {
    assert_eq!(mask_did("2612160000030"), "261216•••••30");
    assert_eq!(mask_did("1234"), "••••");
}

#[test]
fn never_promises_more_than_it_holds() {
    let (mut deps, ids) = setup(500_000); // room for 2 grants of 200,000, not 3
    ids.borrow_mut().insert("erin".into(), Id { did: "2612190000063", active: true, level: "KYC_LEVEL_ONE", sub: "" });
    ids.borrow_mut().insert("finn".into(), Id { did: "2612200000074", active: true, level: "KYC_LEVEL_ONE", sub: "" });
    sponsor(&mut deps, ALICE, None).unwrap();
    sponsor(&mut deps, "erin", None).unwrap();
    // Balance is still 500,000 (grants are promises), but 400,000 is committed.
    assert_eq!(sponsor(&mut deps, "finn", None).unwrap_err(), ContractError::VaultEmpty { denom: "umec".into() });
    let s: Stats = from_json(query(deps.as_ref(), mock_env(), QueryMsg::Stats {}).unwrap()).unwrap();
    assert_eq!(s.committed, Uint128::new(400_000));
    // The admin cannot withdraw money promised to active grants...
    let w = |a: u128| ExecuteMsg::Withdraw { amount: Uint128::new(a), to: None };
    assert!(matches!(execute(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), w(100_001)).unwrap_err(), ContractError::Committed { .. }));
    assert!(execute(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), w(100_000)).is_ok());
}

#[test]
fn expired_grants_release_their_budget_but_never_reissue() {
    let (mut deps, _) = setup(250_000);
    sponsor(&mut deps, ALICE, None).unwrap();
    let mut later = mock_env();
    later.block.time = later.block.time.plus_seconds(3600);
    let res = execute(deps.as_mut(), later.clone(), mock_info("stranger", &[]), ExecuteMsg::Prune { user: ALICE.into() }).unwrap();
    assert!(res.messages.is_empty(), "expired: no revoke message needed");
    let s: Stats = from_json(query(deps.as_ref(), later, QueryMsg::Stats {}).unwrap()).unwrap();
    assert_eq!((s.committed, s.expired), (Uint128::zero(), 1));
    assert_eq!(sponsor(&mut deps, ALICE, None).unwrap_err(), ContractError::AlreadySponsored);
}

#[test]
fn strangers_cannot_spend_someone_elses_grant() {
    let (mut deps, _) = setup(1_000_000);
    let by = |who: &str, deps: &mut Deps| execute(deps.as_mut(), mock_env(), mock_info(who, &[]), ExecuteMsg::Sponsor { user: ALICE.into(), main: None });
    assert_eq!(by("mallory", &mut deps).unwrap_err(), ContractError::NotRelayer);
    // The user themselves may ask (if they can pay for the call), as may the admin or a relayer.
    assert!(by(ALICE, &mut deps).is_ok());
}

#[test]
fn a_broken_lookup_is_never_read_as_no_me_id() {
    let (mut deps, ids) = setup(1_000_000);
    assert_eq!(sponsor(&mut deps, BROKEN, None).unwrap_err(), ContractError::MeIdUnavailable);
    assert_eq!(check(&deps, BROKEN, None).code, "unavailable");
    // A grant whose main account's lookup starts failing must not be prunable by anyone.
    sponsor(&mut deps, ALICE_SUB, Some(ALICE)).unwrap();
    let real = ids.borrow().get(ALICE).unwrap().clone();
    ids.borrow_mut().insert(ALICE.into(), Id { did: "ERR", ..real });
    let outage = execute(deps.as_mut(), mock_env(), mock_info("stranger", &[]), ExecuteMsg::Prune { user: ALICE_SUB.into() });
    assert_eq!(outage.unwrap_err(), ContractError::MeIdUnavailable);
    ids.borrow_mut().remove(ALICE);
    let gone = execute(deps.as_mut(), mock_env(), mock_info("stranger", &[]), ExecuteMsg::Prune { user: ALICE_SUB.into() });
    // Removed = the chain says "DID not found": that IS clear evidence, so prune proceeds.
    assert!(gone.is_ok());
}

#[test]
fn check_matches_sponsor_for_wallet_switching() {
    let (mut deps, ids) = setup(1_000_000);
    sponsor(&mut deps, ALICE, None).unwrap();
    // Alice's wallet later appears as the main account of a different ME ID (re-registration).
    ids.borrow_mut().insert(ALICE.into(), Id { did: "2699990000099", active: true, level: "KYC_LEVEL_ONE", sub: "" });
    assert_eq!(check(&deps, ALICE, None).code, "not_linked");
    assert!(matches!(sponsor(&mut deps, ALICE, None).unwrap_err(), ContractError::NotLinked { .. }));
}

#[test]
fn not_found_is_recognised_only_from_the_did_module() {
    use crate::meid::is_not_found;
    assert!(is_not_found("codespace: did, code: 111")); // what wasmd hands the contract
    assert!(is_not_found("rpc error: code = Unknown desc = codespace did code 111: DID not found"));
    assert!(!is_not_found("codespace: sdk, code: 22")); // some other "not found" is not evidence
    assert!(!is_not_found("codespace: did, code: 1110"));
    assert!(!is_not_found("upstream timeout"));
}

fn set_period(deps: &mut Deps, period: Option<Period>, clear: Option<bool>) -> Result<cosmwasm_std::Response, ContractError> {
    let m = ExecuteMsg::UpdateConfig { app_name: None, admin: None, per_human: None, grant_secs: None, allowed_messages: None, min_kyc_level: None, paused: None, relayers: None, period, clear_period: clear };
    execute(deps.as_mut(), mock_env(), mock_info(ADMIN, &[]), m)
}

#[test]
fn per_period_cap_wraps_the_grant_in_a_native_periodic_allowance() {
    let (mut deps, _) = setup(1_000_000);
    set_period(&mut deps, Some(Period { secs: 600, limit: Uint128::new(50_000) }), None).unwrap();
    assert_eq!(check(&deps, ALICE, None).period, Some(Period { secs: 600, limit: Uint128::new(50_000) }));
    let res = sponsor(&mut deps, ALICE, None).unwrap();
    let CosmosMsg::Stargate { value, .. } = &res.messages[0].msg else { panic!() };
    let any = bytes_field(value.as_slice(), 3);
    assert_eq!(str_field(&any, 1), proto::ALLOWED_MSG_ALLOWANCE, "message filter stays outermost");
    let allowed = bytes_field(&any, 2);
    let inner_any = bytes_field(&allowed, 1);
    assert_eq!(str_field(&inner_any, 1), proto::PERIODIC_ALLOWANCE);
    let periodic = bytes_field(&inner_any, 2);
    let now = mock_env().block.time.seconds();
    // basic: whole budget, whole grant lifetime
    let basic = bytes_field(&periodic, 1);
    let total = bytes_field(&basic, 1);
    assert_eq!(str_field(&total, 2), "200000");
    assert_eq!(fields(&bytes_field(&basic, 2)).unwrap()[0].3, now + 3600);
    // period length, per-period limit, first period starts full and resets after one period
    assert_eq!(fields(&bytes_field(&periodic, 2)).unwrap()[0].3, 600);
    assert_eq!(str_field(&bytes_field(&periodic, 3), 2), "50000");
    assert_eq!(str_field(&bytes_field(&periodic, 4), 2), "50000");
    assert_eq!(fields(&bytes_field(&periodic, 5)).unwrap()[0].3, now + 600);
    let attr = |k: &str| res.attributes.iter().find(|a| a.key == k).unwrap().value.clone();
    assert_eq!(attr("period"), "50000umec/600s");
}

#[test]
fn per_period_cap_is_validated_and_can_be_cleared() {
    let (mut deps, _) = setup(1_000_000);
    // longer than the grant itself
    assert!(matches!(set_period(&mut deps, Some(Period { secs: 7200, limit: Uint128::new(1) }), None), Err(ContractError::InvalidConfig(_))));
    // shorter than a minute
    assert!(matches!(set_period(&mut deps, Some(Period { secs: 30, limit: Uint128::new(1) }), None), Err(ContractError::InvalidConfig(_))));
    // more per period than the whole grant
    assert!(matches!(set_period(&mut deps, Some(Period { secs: 600, limit: Uint128::new(200_001) }), None), Err(ContractError::InvalidConfig(_))));
    assert!(matches!(set_period(&mut deps, Some(Period { secs: 600, limit: Uint128::zero() }), None), Err(ContractError::InvalidConfig(_))));
    // a stranger cannot set it
    let m = ExecuteMsg::UpdateConfig { app_name: None, admin: None, per_human: None, grant_secs: None, allowed_messages: None, min_kyc_level: None, paused: None, relayers: None, period: Some(Period { secs: 600, limit: Uint128::new(1) }), clear_period: None };
    assert_eq!(execute(deps.as_mut(), mock_env(), mock_info(BOB, &[]), m), Err(ContractError::Unauthorized));
    set_period(&mut deps, Some(Period { secs: 600, limit: Uint128::new(1) }), None).unwrap();
    set_period(&mut deps, None, Some(true)).unwrap();
    assert_eq!(check(&deps, ALICE, None).period, None);
    let res = sponsor(&mut deps, ALICE, None).unwrap();
    let CosmosMsg::Stargate { value, .. } = &res.messages[0].msg else { panic!() };
    let inner_any = bytes_field(&bytes_field(&bytes_field(value.as_slice(), 3), 2), 1);
    assert_eq!(str_field(&inner_any, 1), proto::BASIC_ALLOWANCE);
}
