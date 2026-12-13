#![no_std]
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN,
    ContractExecutable, Env, IntoVal, String, Val,
};

// ============================================================================
// Errors
// ============================================================================

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotConfigured = 1,
    Unauthorized = 2,
    InvalidPackage = 3,
    InsufficientCredits = 4,
    AlreadyPaid = 5,
    NegativeFee = 6,
    InvalidRiskScore = 7,
    InvalidAuditType = 8,
    NotFound = 9,
    NoPendingAdmin = 10,
    Overflow = 11,
}

// ============================================================================
// Events
// ============================================================================

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct FeePaidEvent {
    pub user: Address,
    pub contract_hash: String,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct CreditsPurchasedEvent {
    pub user: Address,
    pub package_id: u32,
    pub amount: i128,
    pub credits_granted: u32,
    pub total_available: u32,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct CreditConsumedEvent {
    pub user: Address,
    pub contract_hash: String,
    pub remaining_credits: u32,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct AuditRecordedEvent {
    pub auditor: Address,
    pub contract_hash: String,
    pub risk_score: u32,
    pub is_secure: bool,
    pub audit_type: String,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct AdminProposedEvent {
    pub current_admin: Address,
    pub proposed_admin: Address,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct AdminTransferredEvent {
    pub previous_admin: Address,
    pub new_admin: Address,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct AuditorUpdatedEvent {
    pub previous_auditor: Address,
    pub new_auditor: Address,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct TreasuryUpdatedEvent {
    pub previous_treasury: Address,
    pub new_treasury: Address,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct FeeTokenUpdatedEvent {
    pub previous_token: Address,
    pub new_token: Address,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct AuditFeeUpdatedEvent {
    pub previous_fee: i128,
    pub new_fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct ContractUpgradedEvent {
    pub new_wasm_hash: BytesN<32>,
}

// ============================================================================
// Data Types
// ============================================================================

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct AuditReport {
    pub contract_hash: String,
    pub risk_score: u32,
    pub is_secure: bool,
    pub audit_type: String, // "PRE_DEPLOYMENT" or "POST_DEPLOYMENT"
    pub auditor: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct FeePayment {
    pub user: Address,
    pub contract_hash: String,
    pub amount: i128,
    pub timestamp: u64,
}

/// User credit balance ledger record.
/// Credits do not expire; new purchases accumulate onto existing available credits.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct UserCreditBalance {
    pub available_credits: u32,
    pub total_purchased: u32,
    pub total_consumed: u32,
    pub last_purchase_timestamp: u64,
}

/// On-chain receipt for a purchased package bundle.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct CreditPurchaseRecord {
    pub user: Address,
    pub package_id: u32,
    pub amount_stroops: i128,
    pub credits_granted: u32,
    pub timestamp: u64,
}

/// On-chain receipt linking an audited contract hash to the credit a user consumed.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct CreditConsumptionRecord {
    pub user: Address,
    pub contract_hash: String,
    pub timestamp: u64,
}

// ============================================================================
// Storage DataKeys
// ============================================================================

#[contracttype]
pub enum DataKey {
    Audit(String),                // contract_hash -> AuditReport
    FeePaid(Address, String),     // (user, contract_hash) -> FeePayment (fee or credit)
    Admin,                        // Contract admin
    PendingAdmin,                 // Admin proposed by the current admin, awaiting acceptance
    Auditor,                      // The only address allowed to record audit reports
    Treasury,                     // Address receiving the audit & package fees
    FeeToken,                     // Token address (e.g. Native XLM SAC)
    AuditFee,                     // Legacy per-audit fee amount in stroops (i128)
    TotalFeesCollected,           // Total fees collected in stroops (i128)
    TotalAuditsPaid,              // Legacy count of paid audits (u32)
    UserCredits(Address),         // user -> UserCreditBalance
    CreditPurchase(Address, u32), // (user, purchase_index) -> CreditPurchaseRecord
    CreditPurchaseCount(Address), // Number of purchases made by user (u32)
    CreditAudit(Address, String), // (user, contract_hash) -> CreditConsumptionRecord
    TotalCreditsGranted,          // Global count of all credits purchased (u32)
    TotalCreditsConsumed,         // Global count of all credits redeemed (u32)
}

// ============================================================================
// Constants
// ============================================================================

// Package 1 (Starter):      30 XLM -> 3 audits (10 XLM/audit)
// Package 2 (Growth):       60 XLM -> 6 audits (10 XLM/audit)
// Package 3 (Professional): 90 XLM -> 9 audits (10 XLM/audit)
// Prices are in stroops (10,000,000 stroops = 1 XLM).
const STARTER_PRICE_STROOPS: i128 = 300_000_000;
const STARTER_CREDITS: u32 = 3;

const GROWTH_PRICE_STROOPS: i128 = 600_000_000;
const GROWTH_CREDITS: u32 = 6;

const PRO_PRICE_STROOPS: i128 = 900_000_000;
const PRO_CREDITS: u32 = 9;

const MAX_RISK_SCORE: u32 = 100;

// Storage TTLs (1 ledger ~ 5 s, so 17,280 ledgers ~ 1 day). Entries are extended
// whenever they are written or used, so balances and reports are not archived.
const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_THRESHOLD: u32 = INSTANCE_BUMP - DAY_IN_LEDGERS;
const PERSISTENT_BUMP: u32 = 120 * DAY_IN_LEDGERS;
const PERSISTENT_THRESHOLD: u32 = PERSISTENT_BUMP - 30 * DAY_IN_LEDGERS;

// ============================================================================
// Internal helpers
// ============================================================================

fn bump_instance(env: &Env) {
    let extend_to = INSTANCE_BUMP.min(env.storage().max_ttl());
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_THRESHOLD.min(extend_to), extend_to);
}

fn bump_persistent(env: &Env, key: &DataKey) {
    let extend_to = PERSISTENT_BUMP.min(env.storage().max_ttl());
    env.storage()
        .persistent()
        .extend_ttl(key, PERSISTENT_THRESHOLD.min(extend_to), extend_to);
}

/// Write a persistent entry and extend its TTL.
fn put<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &V) {
    env.storage().persistent().set(key, value);
    bump_persistent(env, key);
}

fn instance_get<V: soroban_sdk::TryFromVal<Env, Val>>(env: &Env, key: &DataKey) -> Result<V, Error> {
    env.storage().instance().get(key).ok_or(Error::NotConfigured)
}

/// Checks that `admin` is the stored admin and that it authorized this call.
fn require_admin(env: &Env, admin: &Address) -> Result<(), Error> {
    let current: Address = instance_get(env, &DataKey::Admin)?;
    if *admin != current {
        return Err(Error::Unauthorized);
    }
    admin.require_auth();
    Ok(())
}

fn package(package_id: u32) -> Result<(i128, u32), Error> {
    match package_id {
        1 => Ok((STARTER_PRICE_STROOPS, STARTER_CREDITS)),
        2 => Ok((GROWTH_PRICE_STROOPS, GROWTH_CREDITS)),
        3 => Ok((PRO_PRICE_STROOPS, PRO_CREDITS)),
        _ => Err(Error::InvalidPackage),
    }
}

fn empty_balance() -> UserCreditBalance {
    UserCreditBalance {
        available_credits: 0,
        total_purchased: 0,
        total_consumed: 0,
        last_purchase_timestamp: 0,
    }
}

fn add_i128(a: i128, b: i128) -> Result<i128, Error> {
    a.checked_add(b).ok_or(Error::Overflow)
}

fn add_u32(a: u32, b: u32) -> Result<u32, Error> {
    a.checked_add(b).ok_or(Error::Overflow)
}

fn charge(env: &Env, from: &Address, amount: i128) -> Result<(), Error> {
    let treasury: Address = instance_get(env, &DataKey::Treasury)?;
    let fee_token: Address = instance_get(env, &DataKey::FeeToken)?;
    token::Client::new(env, &fee_token).transfer(from, &treasury, &amount);
    Ok(())
}

fn add_fees_collected(env: &Env, amount: i128) -> Result<(), Error> {
    let total: i128 = env
        .storage()
        .instance()
        .get(&DataKey::TotalFeesCollected)
        .unwrap_or(0);
    env.storage()
        .instance()
        .set(&DataKey::TotalFeesCollected, &add_i128(total, amount)?);
    Ok(())
}

fn add_counter(env: &Env, key: &DataKey, amount: u32) -> Result<(), Error> {
    let total: u32 = env.storage().instance().get(key).unwrap_or(0);
    env.storage().instance().set(key, &add_u32(total, amount)?);
    Ok(())
}

// ============================================================================
// Contract Implementation
// ============================================================================

#[contract]
pub struct SolaceContract;

#[contractimpl]
impl SolaceContract {
    /// Runs once, atomically with deployment, so the setup cannot be front-run.
    ///
    /// `auditor` is the only address allowed to call `record_audit`.
    pub fn __constructor(
        env: Env,
        admin: Address,
        treasury: Address,
        fee_token: Address,
        auditor: Address,
        audit_fee: i128,
    ) -> Result<(), Error> {
        if audit_fee < 0 {
            return Err(Error::NegativeFee);
        }

        let storage = env.storage().instance();
        storage.set(&DataKey::Admin, &admin);
        storage.set(&DataKey::Auditor, &auditor);
        storage.set(&DataKey::Treasury, &treasury);
        storage.set(&DataKey::FeeToken, &fee_token);
        storage.set(&DataKey::AuditFee, &audit_fee);
        storage.set(&DataKey::TotalFeesCollected, &0i128);
        storage.set(&DataKey::TotalAuditsPaid, &0u32);
        storage.set(&DataKey::TotalCreditsGranted, &0u32);
        storage.set(&DataKey::TotalCreditsConsumed, &0u32);
        bump_instance(&env);
        Ok(())
    }

    // ========================================================================
    // Credit-Based Packages (30, 60, 90 XLM)
    // ========================================================================

    /// Package price (in stroops) and included audit credits.
    /// package_id: 1 (Starter - 30 XLM / 3 audits), 2 (Growth - 60 XLM / 6 audits), 3 (Professional - 90 XLM / 9 audits).
    pub fn get_package_info(_env: Env, package_id: u32) -> Result<(i128, u32), Error> {
        package(package_id)
    }

    /// Purchase a prepaid audit credit bundle. Credits never expire and add onto
    /// any unused credits the user already holds.
    pub fn purchase_credits(env: Env, user: Address, package_id: u32) -> Result<u32, Error> {
        user.require_auth();
        let (price_stroops, credits_granted) = package(package_id)?;

        charge(&env, &user, price_stroops)?;

        let now = env.ledger().timestamp();
        let user_key = DataKey::UserCredits(user.clone());
        let mut balance: UserCreditBalance = env
            .storage()
            .persistent()
            .get(&user_key)
            .unwrap_or_else(empty_balance);
        balance.available_credits = add_u32(balance.available_credits, credits_granted)?;
        balance.total_purchased = add_u32(balance.total_purchased, credits_granted)?;
        balance.last_purchase_timestamp = now;
        put(&env, &user_key, &balance);

        // Purchase history
        let count_key = DataKey::CreditPurchaseCount(user.clone());
        let purchase_index: u32 = env.storage().persistent().get(&count_key).unwrap_or(0);
        let record = CreditPurchaseRecord {
            user: user.clone(),
            package_id,
            amount_stroops: price_stroops,
            credits_granted,
            timestamp: now,
        };
        put(&env, &DataKey::CreditPurchase(user.clone(), purchase_index), &record);
        put(&env, &count_key, &add_u32(purchase_index, 1)?);

        add_fees_collected(&env, price_stroops)?;
        add_counter(&env, &DataKey::TotalCreditsGranted, credits_granted)?;
        bump_instance(&env);

        CreditsPurchasedEvent {
            user,
            package_id,
            amount: price_stroops,
            credits_granted,
            total_available: balance.available_credits,
        }
        .publish(&env);

        Ok(balance.available_credits)
    }

    /// Spend 1 credit to pay for auditing `contract_hash`.
    ///
    /// Idempotent per user: if this user has already paid for this hash (with a
    /// credit or the legacy fee), nothing is deducted again. Another user's
    /// payment for the same hash does not count.
    pub fn consume_credit(env: Env, user: Address, contract_hash: String) -> Result<u32, Error> {
        user.require_auth();

        let user_key = DataKey::UserCredits(user.clone());
        let mut balance: UserCreditBalance = env
            .storage()
            .persistent()
            .get(&user_key)
            .unwrap_or_else(empty_balance);

        let paid_key = DataKey::FeePaid(user.clone(), contract_hash.clone());
        if env.storage().persistent().has(&paid_key) {
            bump_persistent(&env, &paid_key);
            return Ok(balance.available_credits);
        }

        if balance.available_credits == 0 {
            return Err(Error::InsufficientCredits);
        }
        balance.available_credits -= 1;
        balance.total_consumed = add_u32(balance.total_consumed, 1)?;
        put(&env, &user_key, &balance);

        let now = env.ledger().timestamp();
        let record = CreditConsumptionRecord {
            user: user.clone(),
            contract_hash: contract_hash.clone(),
            timestamp: now,
        };
        put(&env, &DataKey::CreditAudit(user.clone(), contract_hash.clone()), &record);

        // Payment marker shared with the legacy fee path (amount 0 = paid by credit).
        let payment = FeePayment {
            user: user.clone(),
            contract_hash: contract_hash.clone(),
            amount: 0,
            timestamp: now,
        };
        put(&env, &paid_key, &payment);

        add_counter(&env, &DataKey::TotalCreditsConsumed, 1)?;
        bump_instance(&env);

        CreditConsumedEvent {
            user,
            contract_hash,
            remaining_credits: balance.available_credits,
        }
        .publish(&env);

        Ok(balance.available_credits)
    }

    /// The credit balance for a wallet.
    pub fn get_user_credits(env: Env, user: Address) -> UserCreditBalance {
        env.storage()
            .persistent()
            .get(&DataKey::UserCredits(user))
            .unwrap_or_else(empty_balance)
    }

    /// Whether a user has at least one credit available.
    pub fn has_credits(env: Env, user: Address) -> bool {
        Self::get_user_credits(env, user).available_credits > 0
    }

    pub fn get_user_purchase_count(env: Env, user: Address) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::CreditPurchaseCount(user))
            .unwrap_or(0)
    }

    pub fn get_user_purchase(env: Env, user: Address, index: u32) -> Result<CreditPurchaseRecord, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::CreditPurchase(user, index))
            .ok_or(Error::NotFound)
    }

    /// The credit a user spent on a contract hash, if any.
    pub fn get_credit_consumption(env: Env, user: Address, contract_hash: String) -> Result<CreditConsumptionRecord, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::CreditAudit(user, contract_hash))
            .ok_or(Error::NotFound)
    }

    /// Global stats: (total_fees_collected, total_credits_granted, total_credits_consumed).
    pub fn get_credit_stats(env: Env) -> (i128, u32, u32) {
        let s = env.storage().instance();
        (
            s.get(&DataKey::TotalFeesCollected).unwrap_or(0i128),
            s.get(&DataKey::TotalCreditsGranted).unwrap_or(0u32),
            s.get(&DataKey::TotalCreditsConsumed).unwrap_or(0u32),
        )
    }

    // ========================================================================
    // Per-Audit Fee (legacy)
    // ========================================================================

    /// Pay the per-audit fee for `contract_hash`. Fails if this user already paid
    /// for this hash (by fee or credit). Other users' payments do not block it.
    pub fn pay_audit_fee(env: Env, user: Address, contract_hash: String) -> Result<i128, Error> {
        user.require_auth();

        let paid_key = DataKey::FeePaid(user.clone(), contract_hash.clone());
        if env.storage().persistent().has(&paid_key) {
            return Err(Error::AlreadyPaid);
        }

        let fee_amount: i128 = instance_get(&env, &DataKey::AuditFee)?;
        if fee_amount > 0 {
            charge(&env, &user, fee_amount)?;
        }

        let payment = FeePayment {
            user: user.clone(),
            contract_hash: contract_hash.clone(),
            amount: fee_amount,
            timestamp: env.ledger().timestamp(),
        };
        put(&env, &paid_key, &payment);

        add_fees_collected(&env, fee_amount)?;
        add_counter(&env, &DataKey::TotalAuditsPaid, 1)?;
        bump_instance(&env);

        FeePaidEvent {
            user,
            contract_hash,
            amount: fee_amount,
        }
        .publish(&env);

        Ok(fee_amount)
    }

    /// Whether `user` has paid (by fee or credit) for auditing `contract_hash`.
    pub fn is_fee_paid(env: Env, user: Address, contract_hash: String) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::FeePaid(user, contract_hash))
    }

    pub fn get_fee_payment(env: Env, user: Address, contract_hash: String) -> Result<FeePayment, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::FeePaid(user, contract_hash))
            .ok_or(Error::NotFound)
    }

    pub fn get_audit_fee(env: Env) -> Result<i128, Error> {
        instance_get(&env, &DataKey::AuditFee)
    }

    pub fn get_treasury(env: Env) -> Result<Address, Error> {
        instance_get(&env, &DataKey::Treasury)
    }

    pub fn get_fee_token(env: Env) -> Result<Address, Error> {
        instance_get(&env, &DataKey::FeeToken)
    }

    pub fn get_admin(env: Env) -> Result<Address, Error> {
        instance_get(&env, &DataKey::Admin)
    }

    pub fn get_auditor(env: Env) -> Result<Address, Error> {
        instance_get(&env, &DataKey::Auditor)
    }

    /// Global legacy stats: (total_fees_collected, total_audits_paid).
    pub fn get_fee_stats(env: Env) -> (i128, u32) {
        let s = env.storage().instance();
        (
            s.get(&DataKey::TotalFeesCollected).unwrap_or(0i128),
            s.get(&DataKey::TotalAuditsPaid).unwrap_or(0u32),
        )
    }

    // ========================================================================
    // Administration
    // ========================================================================

    pub fn set_audit_fee(env: Env, admin: Address, new_fee: i128) -> Result<(), Error> {
        require_admin(&env, &admin)?;
        if new_fee < 0 {
            return Err(Error::NegativeFee);
        }
        let previous_fee: i128 = instance_get(&env, &DataKey::AuditFee)?;
        env.storage().instance().set(&DataKey::AuditFee, &new_fee);
        bump_instance(&env);
        AuditFeeUpdatedEvent { previous_fee, new_fee }.publish(&env);
        Ok(())
    }

    pub fn set_treasury(env: Env, admin: Address, new_treasury: Address) -> Result<(), Error> {
        require_admin(&env, &admin)?;
        let previous_treasury: Address = instance_get(&env, &DataKey::Treasury)?;
        env.storage().instance().set(&DataKey::Treasury, &new_treasury);
        bump_instance(&env);
        TreasuryUpdatedEvent { previous_treasury, new_treasury }.publish(&env);
        Ok(())
    }

    /// Change the payment token. Package prices are fixed amounts of this token,
    /// so this is a trusted admin action; it is announced with an event.
    pub fn set_fee_token(env: Env, admin: Address, new_fee_token: Address) -> Result<(), Error> {
        require_admin(&env, &admin)?;
        let previous_token: Address = instance_get(&env, &DataKey::FeeToken)?;
        env.storage().instance().set(&DataKey::FeeToken, &new_fee_token);
        bump_instance(&env);
        FeeTokenUpdatedEvent { previous_token, new_token: new_fee_token }.publish(&env);
        Ok(())
    }

    /// Replace the address allowed to record audit reports (e.g. after a key rotation).
    pub fn set_auditor(env: Env, admin: Address, new_auditor: Address) -> Result<(), Error> {
        require_admin(&env, &admin)?;
        let previous_auditor: Address = instance_get(&env, &DataKey::Auditor)?;
        env.storage().instance().set(&DataKey::Auditor, &new_auditor);
        bump_instance(&env);
        AuditorUpdatedEvent { previous_auditor, new_auditor }.publish(&env);
        Ok(())
    }

    /// Step 1 of an admin transfer: the current admin proposes a new admin.
    pub fn propose_admin(env: Env, admin: Address, new_admin: Address) -> Result<(), Error> {
        require_admin(&env, &admin)?;
        env.storage().instance().set(&DataKey::PendingAdmin, &new_admin);
        bump_instance(&env);
        AdminProposedEvent { current_admin: admin, proposed_admin: new_admin }.publish(&env);
        Ok(())
    }

    /// Step 2: the proposed admin accepts, proving it controls the new key.
    pub fn accept_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let pending: Address = env
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(Error::NoPendingAdmin)?;
        if pending != new_admin {
            return Err(Error::Unauthorized);
        }
        new_admin.require_auth();

        let previous_admin: Address = instance_get(&env, &DataKey::Admin)?;
        env.storage().instance().set(&DataKey::Admin, &new_admin);
        env.storage().instance().remove(&DataKey::PendingAdmin);
        bump_instance(&env);
        AdminTransferredEvent { previous_admin, new_admin }.publish(&env);
        Ok(())
    }

    /// Replace the contract code (admin only), so future fixes don't need a redeploy.
    pub fn upgrade(env: Env, admin: Address, new_wasm_hash: BytesN<32>) -> Result<(), Error> {
        require_admin(&env, &admin)?;
        env.deployer()
            .update_current_contract(ContractExecutable::Wasm(new_wasm_hash.clone()));
        ContractUpgradedEvent { new_wasm_hash }.publish(&env);
        Ok(())
    }

    /// Extend the contract instance's TTL. Anyone may call this to keep it live.
    pub fn extend_ttl(env: Env) {
        bump_instance(&env);
    }

    // ========================================================================
    // Audit Reports
    // ========================================================================

    /// Record an audit report on-chain. Only the configured auditor may call this.
    pub fn record_audit(
        env: Env,
        auditor: Address,
        contract_hash: String,
        risk_score: u32,
        is_secure: bool,
        audit_type: String,
    ) -> Result<(), Error> {
        let expected: Address = instance_get(&env, &DataKey::Auditor)?;
        if auditor != expected {
            return Err(Error::Unauthorized);
        }
        auditor.require_auth();

        if risk_score > MAX_RISK_SCORE {
            return Err(Error::InvalidRiskScore);
        }
        if audit_type != String::from_str(&env, "PRE_DEPLOYMENT")
            && audit_type != String::from_str(&env, "POST_DEPLOYMENT")
        {
            return Err(Error::InvalidAuditType);
        }

        let report = AuditReport {
            contract_hash: contract_hash.clone(),
            risk_score,
            is_secure,
            audit_type: audit_type.clone(),
            auditor: auditor.clone(),
        };
        put(&env, &DataKey::Audit(contract_hash.clone()), &report);
        bump_instance(&env);

        AuditRecordedEvent {
            auditor,
            contract_hash,
            risk_score,
            is_secure,
            audit_type,
        }
        .publish(&env);
        Ok(())
    }

    /// An audit report by its contract hash.
    pub fn get_audit(env: Env, contract_hash: String) -> Result<AuditReport, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Audit(contract_hash))
            .ok_or(Error::NotFound)
    }
}

// ============================================================================
// Unit Tests
// ============================================================================

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{
        testutils::{storage::Persistent as _, Address as _},
        token, Env, String,
    };

    struct Setup<'a> {
        env: Env,
        client: SolaceContractClient<'a>,
        contract_id: Address,
        admin: Address,
        auditor: Address,
        treasury: Address,
        user: Address,
        token: token::Client<'a>,
        token_admin: token::StellarAssetClient<'a>,
    }

    fn setup<'a>() -> Setup<'a> {
        let env = Env::default();
        env.mock_all_auths();

        let admin = Address::generate(&env);
        let auditor = Address::generate(&env);
        let treasury = Address::generate(&env);
        let user = Address::generate(&env);

        let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let token = token::Client::new(&env, &sac.address());
        let token_admin = token::StellarAssetClient::new(&env, &sac.address());

        let fee: i128 = 10_000_000; // 1 XLM
        let contract_id = env.register(
            SolaceContract,
            (admin.clone(), treasury.clone(), sac.address(), auditor.clone(), fee),
        );
        let client = SolaceContractClient::new(&env, &contract_id);

        Setup { env, client, contract_id, admin, auditor, treasury, user, token, token_admin }
    }

    fn hash(env: &Env, s: &str) -> String {
        String::from_str(env, s)
    }

    #[test]
    fn test_constructor_config() {
        let s = setup();
        assert_eq!(s.client.get_admin(), s.admin);
        assert_eq!(s.client.get_auditor(), s.auditor);
        assert_eq!(s.client.get_treasury(), s.treasury);
        assert_eq!(s.client.get_audit_fee(), 10_000_000);
    }

    #[test]
    #[should_panic]
    fn test_constructor_rejects_negative_fee() {
        let env = Env::default();
        let a = Address::generate(&env);
        env.register(SolaceContract, (a.clone(), a.clone(), a.clone(), a, -1i128));
    }

    #[test]
    fn test_package_info_queries() {
        let s = setup();
        assert_eq!(s.client.get_package_info(&1), (300_000_000, 3));
        assert_eq!(s.client.get_package_info(&2), (600_000_000, 6));
        assert_eq!(s.client.get_package_info(&3), (900_000_000, 9));
        assert_eq!(s.client.try_get_package_info(&4), Err(Ok(Error::InvalidPackage)));
    }

    #[test]
    fn test_credit_purchase_and_accumulation() {
        let s = setup();
        s.token_admin.mint(&s.user, &2_000_000_000);

        assert!(!s.client.has_credits(&s.user));
        assert_eq!(s.client.purchase_credits(&s.user, &1), 3);
        assert_eq!(s.token.balance(&s.treasury), 300_000_000);
        assert_eq!(s.token.balance(&s.user), 1_700_000_000);

        assert_eq!(s.client.purchase_credits(&s.user, &2), 9);
        let bal = s.client.get_user_credits(&s.user);
        assert_eq!((bal.available_credits, bal.total_purchased, bal.total_consumed), (9, 9, 0));

        assert_eq!(s.client.get_user_purchase_count(&s.user), 2);
        let rec2 = s.client.get_user_purchase(&s.user, &1);
        assert_eq!((rec2.package_id, rec2.credits_granted, rec2.amount_stroops), (2, 6, 600_000_000));
        assert_eq!(s.client.try_get_user_purchase(&s.user, &2), Err(Ok(Error::NotFound)));
        assert_eq!(s.token.balance(&s.treasury), 900_000_000);
    }

    #[test]
    fn test_invalid_package_id() {
        let s = setup();
        s.token_admin.mint(&s.user, &500_000_000);
        assert_eq!(s.client.try_purchase_credits(&s.user, &999), Err(Ok(Error::InvalidPackage)));
        assert_eq!(s.token.balance(&s.user), 500_000_000);
    }

    #[test]
    fn test_credit_consumption_lifecycle() {
        let s = setup();
        s.token_admin.mint(&s.user, &500_000_000);
        s.client.purchase_credits(&s.user, &1);

        let (h1, h2, h3) = (hash(&s.env, "h1"), hash(&s.env, "h2"), hash(&s.env, "h3"));
        assert_eq!(s.client.consume_credit(&s.user, &h1), 2);
        assert_eq!(s.client.consume_credit(&s.user, &h2), 1);
        // Same user, same hash: not charged again
        assert_eq!(s.client.consume_credit(&s.user, &h2), 1);
        assert_eq!(s.client.consume_credit(&s.user, &h3), 0);
        assert!(!s.client.has_credits(&s.user));

        assert!(s.client.is_fee_paid(&s.user, &h1));
        assert_eq!(s.client.get_credit_consumption(&s.user, &h1).user, s.user);
        assert_eq!(s.client.get_credit_stats(), (300_000_000, 3, 3));
    }

    #[test]
    fn test_cannot_consume_with_zero_credits() {
        let s = setup();
        let h = hash(&s.env, "unfunded");
        assert_eq!(s.client.try_consume_credit(&s.user, &h), Err(Ok(Error::InsufficientCredits)));
    }

    #[test]
    fn test_no_free_ride_on_another_users_payment() {
        let s = setup();
        s.token_admin.mint(&s.user, &500_000_000);
        s.client.purchase_credits(&s.user, &1);
        let h = hash(&s.env, "shared_hash");
        s.client.consume_credit(&s.user, &h);

        // A second user with no credits cannot use the first user's payment
        let other = Address::generate(&s.env);
        assert_eq!(s.client.try_consume_credit(&other, &h), Err(Ok(Error::InsufficientCredits)));
        assert!(!s.client.is_fee_paid(&other, &h));

        // ...and with credits, they pay for their own audit of the same hash
        s.token_admin.mint(&other, &500_000_000);
        s.client.purchase_credits(&other, &1);
        assert_eq!(s.client.consume_credit(&other, &h), 2);
    }

    #[test]
    fn test_fee_and_credit_paths_are_consistent() {
        let s = setup();
        s.token_admin.mint(&s.user, &500_000_000);
        s.client.purchase_credits(&s.user, &1);
        let h = hash(&s.env, "contract_a");

        // Paid by fee first: consuming a credit for it is a no-op
        assert_eq!(s.client.pay_audit_fee(&s.user, &h), 10_000_000);
        assert_eq!(s.client.consume_credit(&s.user, &h), 3);

        // Paid by credit first: the fee path refuses to charge again
        let h2 = hash(&s.env, "contract_b");
        s.client.consume_credit(&s.user, &h2);
        assert_eq!(s.client.try_pay_audit_fee(&s.user, &h2), Err(Ok(Error::AlreadyPaid)));

        // Another user's payment never blocks this user's fee payment
        let other = Address::generate(&s.env);
        s.token_admin.mint(&other, &100_000_000);
        assert_eq!(s.client.pay_audit_fee(&other, &h), 10_000_000);
        assert_eq!(s.client.get_fee_payment(&other, &h).amount, 10_000_000);
        assert_eq!(s.client.get_fee_stats().1, 2);
    }

    #[test]
    fn test_only_auditor_can_record_audit() {
        let s = setup();
        let h = hash(&s.env, "scam_contract");
        let pre = hash(&s.env, "PRE_DEPLOYMENT");

        let attacker = Address::generate(&s.env);
        assert_eq!(
            s.client.try_record_audit(&attacker, &h, &0, &true, &pre),
            Err(Ok(Error::Unauthorized))
        );
        assert_eq!(s.client.try_get_audit(&h), Err(Ok(Error::NotFound)));

        s.client.record_audit(&s.auditor, &h, &85, &false, &pre);
        let report = s.client.get_audit(&h);
        assert_eq!((report.risk_score, report.is_secure), (85, false));

        // The attacker cannot overwrite the real report either
        assert!(s.client.try_record_audit(&attacker, &h, &0, &true, &pre).is_err());
        assert_eq!(s.client.get_audit(&h).risk_score, 85);
    }

    #[test]
    fn test_record_audit_validates_input() {
        let s = setup();
        let h = hash(&s.env, "c");
        let pre = hash(&s.env, "PRE_DEPLOYMENT");
        assert_eq!(
            s.client.try_record_audit(&s.auditor, &h, &101, &true, &pre),
            Err(Ok(Error::InvalidRiskScore))
        );
        assert_eq!(
            s.client.try_record_audit(&s.auditor, &h, &10, &true, &hash(&s.env, "WHATEVER")),
            Err(Ok(Error::InvalidAuditType))
        );
        s.client.record_audit(&s.auditor, &h, &10, &true, &hash(&s.env, "POST_DEPLOYMENT"));
    }

    #[test]
    fn test_admin_functions_require_admin() {
        let s = setup();
        let stranger = Address::generate(&s.env);
        assert_eq!(s.client.try_set_treasury(&stranger, &stranger), Err(Ok(Error::Unauthorized)));
        assert_eq!(s.client.try_set_fee_token(&stranger, &stranger), Err(Ok(Error::Unauthorized)));
        assert_eq!(s.client.try_set_audit_fee(&stranger, &1), Err(Ok(Error::Unauthorized)));
        assert_eq!(s.client.try_set_auditor(&stranger, &stranger), Err(Ok(Error::Unauthorized)));
        assert_eq!(s.client.try_propose_admin(&stranger, &stranger), Err(Ok(Error::Unauthorized)));
        assert_eq!(s.client.try_set_audit_fee(&s.admin, &-5), Err(Ok(Error::NegativeFee)));

        s.client.set_audit_fee(&s.admin, &20_000_000);
        assert_eq!(s.client.get_audit_fee(), 20_000_000);
    }

    #[test]
    fn test_auditor_rotation() {
        let s = setup();
        let new_auditor = Address::generate(&s.env);
        let h = hash(&s.env, "c");
        let pre = hash(&s.env, "PRE_DEPLOYMENT");

        s.client.set_auditor(&s.admin, &new_auditor);
        assert_eq!(s.client.try_record_audit(&s.auditor, &h, &10, &true, &pre), Err(Ok(Error::Unauthorized)));
        s.client.record_audit(&new_auditor, &h, &10, &true, &pre);
    }

    #[test]
    fn test_two_step_admin_transfer() {
        let s = setup();
        let new_admin = Address::generate(&s.env);
        let stranger = Address::generate(&s.env);

        assert_eq!(s.client.try_accept_admin(&new_admin), Err(Ok(Error::NoPendingAdmin)));
        s.client.propose_admin(&s.admin, &new_admin);
        assert_eq!(s.client.try_accept_admin(&stranger), Err(Ok(Error::Unauthorized)));
        // Not transferred until accepted
        assert_eq!(s.client.get_admin(), s.admin);

        s.client.accept_admin(&new_admin);
        assert_eq!(s.client.get_admin(), new_admin);
        assert_eq!(s.client.try_set_treasury(&s.admin, &stranger), Err(Ok(Error::Unauthorized)));
        s.client.set_treasury(&new_admin, &stranger);
        assert_eq!(s.client.get_treasury(), stranger);
    }

    #[test]
    fn test_storage_ttl_is_extended() {
        let s = setup();
        s.token_admin.mint(&s.user, &500_000_000);
        s.client.purchase_credits(&s.user, &1);
        let h = hash(&s.env, "c");
        s.client.record_audit(&s.auditor, &h, &10, &true, &hash(&s.env, "PRE_DEPLOYMENT"));

        let expected = PERSISTENT_BUMP.min(s.env.storage().max_ttl());
        s.env.as_contract(&s.contract_id, || {
            assert_eq!(s.env.storage().persistent().get_ttl(&DataKey::UserCredits(s.user.clone())), expected);
            assert_eq!(s.env.storage().persistent().get_ttl(&DataKey::Audit(h.clone())), expected);
        });
    }
}
