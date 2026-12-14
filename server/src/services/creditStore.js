import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { query, transaction, usePostgres, readTable, writeTable } from '../db/db.js';

/**
 * Emits `change` with { userAddress, balance, reason, delta, actor } whenever a
 * wallet's credits move (purchase, audit, admin adjustment). The SSE stream in
 * auditController forwards these to the user's open browser tabs in real time.
 */
export const creditEvents = new EventEmitter();
creditEvents.setMaxListeners(0); // one listener per open SSE connection

function emitChange(userAddress, reason, delta, record, actor = null) {
  creditEvents.emit('change', { userAddress, balance: toBalance(record), reason, delta, actor, at: new Date().toISOString() });
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'credits.json');

// Standardized 3-tier prepaid audit package definitions
export const AUDIT_PACKAGES = {
  1: {
    id: 1,
    name: 'Starter',
    priceXLM: 30,
    priceStroops: '300000000',
    credits: 3,
    pricePerAuditXLM: 10,
    badge: 'Popular',
    description: '3 full contract audits. Credits never expire.',
    features: [
      '3 full contract audits',
      'Credits never expire',
      'Audit records saved to Stellar',
      'AI-suggested code fixes',
      'Works with developer tools and automated builds',
    ],
  },
  2: {
    id: 2,
    name: 'Growth',
    priceXLM: 60,
    priceStroops: '600000000',
    credits: 6,
    pricePerAuditXLM: 10,
    badge: 'Best Value',
    description: '6 full audits for teams that review contracts regularly.',
    features: [
      '6 full contract audits',
      'Credits never expire',
      'Priority reviews using multiple AI models',
      'Checks contract access and data storage time limits',
      'Public results you can verify on Stellar Expert',
    ],
  },
  3: {
    id: 3,
    name: 'Professional',
    priceXLM: 90,
    priceStroops: '900000000',
    credits: 9,
    pricePerAuditXLM: 10,
    badge: 'For teams',
    description: '9 full audits for live apps, exchanges, and community projects.',
    features: [
      '9 full contract audits',
      'Credits never expire',
      'Checks for a wide range of security problems',
      'Signed audit records saved to Stellar',
      'Extra checks for contracts already in use',
    ],
  },
};

/**
 * Where balances live:
 *  - with DATABASE_URL: table `credit_accounts`, so every server instance sees the
 *    same balance and it survives redeploys;
 *  - otherwise: data/credits.json.
 * The `credit_balances` table that the admin console reads is kept in step.
 */
function readFileStore() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      return { users: parsed?.users || {}, processedTxHashes: parsed?.processedTxHashes || {} };
    }
  } catch (err) {
    // Never carry on with an empty store: saving it would wipe every balance.
    throw new Error(`Could not read the credit store: ${err.message}`);
  }
  return { users: {}, processedTxHashes: {} };
}

function writeFileStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function emptyRecord(userAddress) {
  return {
    userAddress,
    availableCredits: 0,
    totalPurchased: 0,
    totalConsumed: 0,
    lastPurchaseTimestamp: null,
    purchases: [],
    consumptions: [],
    adjustments: [],
    failedPurchases: [],
  };
}

const toBalance = (record) => ({
  userAddress: record.userAddress,
  availableCredits: record.availableCredits,
  totalPurchased: record.totalPurchased,
  totalConsumed: record.totalConsumed,
  lastPurchaseTimestamp: record.lastPurchaseTimestamp,
  isLowBalance: record.availableCredits <= 1,
});

const MIRROR_SQL = `INSERT INTO credit_balances (wallet_address, credit_balance, total_purchased, total_consumed, updated_at)
  VALUES ($1, $2, $3, $4, NOW())
  ON CONFLICT (wallet_address)
  DO UPDATE SET credit_balance = $2, total_purchased = $3, total_consumed = $4, updated_at = NOW()`;
const mirrorValues = (r) => [r.userAddress, r.availableCredits, r.totalPurchased, r.totalConsumed];

let dbReady = null;

/** Create the tables once and bring over balances still held in the local file. */
function prepareDb() {
  dbReady ||= (async () => {
    await query('CREATE TABLE IF NOT EXISTS credit_accounts (wallet_address VARCHAR(64) PRIMARY KEY, record JSONB NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS credit_tx_hashes (tx_hash VARCHAR(128) PRIMARY KEY, wallet_address VARCHAR(64) NOT NULL)');
    const file = readFileStore();
    for (const [address, saved] of Object.entries(file.users)) {
      const record = { ...emptyRecord(address), ...saved, userAddress: address };
      // Existing database rows win: the file is only the starting point.
      const res = await query(
        'INSERT INTO credit_accounts (wallet_address, record) VALUES ($1, $2::jsonb) ON CONFLICT DO NOTHING RETURNING wallet_address',
        [address, JSON.stringify(record)]
      );
      if (res.rows.length) await query(MIRROR_SQL, mirrorValues(record));
    }
    for (const [hash, info] of Object.entries(file.processedTxHashes)) {
      await query('INSERT INTO credit_tx_hashes (tx_hash, wallet_address) VALUES ($1, $2) ON CONFLICT DO NOTHING', [hash, info.userAddress]);
    }
  })().catch((err) => {
    dbReady = null; // try again on the next call
    throw err;
  });
  return dbReady;
}

async function readRecord(address) {
  if (usePostgres) {
    await prepareDb();
    const res = await query('SELECT record FROM credit_accounts WHERE wallet_address = $1', [address]);
    return res.rows[0]?.record || emptyRecord(address);
  }
  return { ...emptyRecord(address), ...readFileStore().users[address] };
}

/**
 * Change one account atomically. `fn(record, claimTx)` mutates the record;
 * `claimTx(hash)` returns false if that payment transaction was already used.
 */
async function updateRecord(address, fn) {
  if (usePostgres) {
    await prepareDb();
    return transaction(async (run) => {
      await run('INSERT INTO credit_accounts (wallet_address, record) VALUES ($1, $2::jsonb) ON CONFLICT DO NOTHING', [
        address,
        JSON.stringify(emptyRecord(address)),
      ]);
      // The row lock stops two audits from spending the same credit.
      const res = await run('SELECT record FROM credit_accounts WHERE wallet_address = $1 FOR UPDATE', [address]);
      const record = { ...emptyRecord(address), ...res.rows[0].record };
      const claimTx = async (hash) =>
        (await run('INSERT INTO credit_tx_hashes (tx_hash, wallet_address) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING tx_hash', [hash, address]))
          .rows.length > 0;
      const result = await fn(record, claimTx);
      await run('UPDATE credit_accounts SET record = $2::jsonb WHERE wallet_address = $1', [address, JSON.stringify(record)]);
      await run(MIRROR_SQL, mirrorValues(record));
      return result;
    });
  }

  // File mode: everything here is synchronous apart from fn, which does not wait on anything.
  const store = readFileStore();
  const record = { ...emptyRecord(address), ...store.users[address] };
  const claimed = [];
  const result = fn(record, (hash) => {
    if (store.processedTxHashes[hash]) return false;
    claimed.push(hash);
    return true;
  });
  const save = (value) => {
    for (const hash of claimed) store.processedTxHashes[hash] = { userAddress: address, timestamp: new Date().toISOString() };
    store.users[address] = record;
    writeFileStore(store);

    const balances = readTable('credit_balances').filter((b) => b.wallet_address !== address);
    balances.push({
      wallet_address: address,
      credit_balance: record.availableCredits,
      total_purchased: record.totalPurchased,
      total_consumed: record.totalConsumed,
      updated_at: new Date().toISOString(),
    });
    writeTable('credit_balances', balances);
    return value;
  };
  return result instanceof Promise ? result.then(save) : save(result);
}

export function getPackages() {
  return Object.values(AUDIT_PACKAGES);
}

export function getPackageById(packageId) {
  const id = Number(packageId);
  return AUDIT_PACKAGES[id] || null;
}

export async function getUserBalance(userAddress) {
  if (!userAddress) {
    return { userAddress: '', availableCredits: 0, totalPurchased: 0, totalConsumed: 0, lastPurchaseTimestamp: null, isLowBalance: true };
  }
  return toBalance(await readRecord(userAddress.trim()));
}

/** Whether this account already spent a credit on this exact code (re-audits are free). */
export async function hasPaidForContract(userAddress, contractHash) {
  if (!userAddress) return false;
  const record = await readRecord(userAddress.trim());
  return record.consumptions.some((c) => c.contractHash === contractHash);
}

export async function recordPackagePurchase({ userAddress, packageId, txHash, explorerUrl, amountXLM }) {
  if (!userAddress || !packageId || !txHash) {
    throw new Error('userAddress, packageId, and txHash are required to grant credits.');
  }

  const normalized = userAddress.trim();
  const pkg = getPackageById(packageId);
  if (!pkg) {
    throw new Error(`Invalid package ID: ${packageId}. Must be 1 (Starter), 2 (Growth), or 3 (Professional).`);
  }

  const creditsToAdd = pkg.credits;

  const outcome = await updateRecord(normalized, async (record, claimTx) => {
    // Idempotency: a replayed transaction must not grant credits twice.
    if (!(await claimTx(txHash))) {
      console.log(`[*] [CreditStore] Transaction ${txHash.slice(0, 16)}... already processed. Returning existing balance.`);
      return { record, purchaseItem: null };
    }

    // Add credits onto existing balance (accumulative, non-expiring)
    record.availableCredits += creditsToAdd;
    record.totalPurchased += creditsToAdd;
    record.lastPurchaseTimestamp = new Date().toISOString();

  const purchaseItem = {
    id: `purch_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    packageId: pkg.id,
    packageName: pkg.name,
    creditsGranted: creditsToAdd,
    priceXLM: amountXLM || pkg.priceXLM,
    txHash,
    explorerUrl: explorerUrl || `https://stellar.expert/explorer/testnet/tx/${txHash}`,
    timestamp: new Date().toISOString(),
    status: 'CONFIRMED',
  };

  record.purchases.unshift(purchaseItem);
    return { record, purchaseItem };
  });

  const { record, purchaseItem } = outcome;
  if (!purchaseItem) return toBalance(record);
  emitChange(normalized, 'PURCHASE', creditsToAdd, record);

  console.log(
    `[✓] [CreditStore] Granted ${creditsToAdd} credits to ${normalized.slice(0, 8)}... via ${pkg.name} package. Available: ${record.availableCredits}`
  );

  return {
    ...toBalance(record),
    latestPurchase: purchaseItem,
  };
}

export async function consumeCreditForContract({ userAddress, contractHash }) {
  if (!userAddress) {
    throw new Error('userAddress is required to consume audit credit.');
  }

  const normalized = userAddress.trim();
  const { result, record } = await updateRecord(normalized, (record) => ({ record, result: spendCredit(record, normalized, contractHash) }));

  if (result.deducted) {
    emitChange(normalized, 'AUDIT', -1, record);
    console.log(
      `[✓] [CreditStore] Consumed 1 credit for contract ${contractHash.slice(0, 12)}... by ${normalized.slice(0, 8)}... Remaining: ${record.availableCredits}`
    );
  }
  return { ...result, balance: toBalance(record) };
}

function spendCredit(record, normalized, contractHash) {
  // Idempotency: if credit was already consumed for this specific contract hash by this user, do not double-debit
  const existingAudit = record.consumptions.find((c) => c.contractHash === contractHash);
  if (existingAudit) {
    console.log(
      `[*] [CreditStore] Contract ${contractHash.slice(0, 12)}... already credited for ${normalized.slice(0, 8)}... (Zero-fee re-audit)`
    );
    return {
      success: true,
      deducted: false,
      alreadyConsumed: true,
      remainingCredits: record.availableCredits,
      consumptionRecord: existingAudit,
    };
  }

  if (record.availableCredits <= 0) {
    throw new Error(
      'Insufficient audit credits. Please purchase an audit bundle package (Starter: 30 XLM, Growth: 60 XLM, or Professional: 90 XLM).'
    );
  }

  // Deduct exactly 1 credit
  record.availableCredits -= 1;
  record.totalConsumed += 1;

  const consumptionItem = {
    id: `audit_credit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    contractHash,
    timestamp: new Date().toISOString(),
    remainingCredits: record.availableCredits,
  };

  record.consumptions.unshift(consumptionItem);

  return {
    success: true,
    deducted: true,
    alreadyConsumed: false,
    remainingCredits: record.availableCredits,
    consumptionRecord: consumptionItem,
  };
}

/**
 * Admin credit adjustment (grant or deduct). Balance never drops below zero.
 * Returns the new balance and the recorded adjustment entry.
 */
export async function adjustCredits({ userAddress, delta, reason, actor }) {
  if (!userAddress) throw new Error('userAddress is required.');
  const amount = parseInt(delta, 10);
  if (!Number.isInteger(amount) || amount === 0) throw new Error('Adjustment must be a non-zero integer.');

  const normalized = userAddress.trim();
  const { record, entry, applied } = await updateRecord(normalized, (record) => {
    const before = record.availableCredits;
    record.availableCredits = Math.max(0, before + amount);
    const applied = record.availableCredits - before;
    if (applied > 0) record.totalPurchased += applied;

    const entry = {
      id: `adj_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      credits: applied,
      requested: amount,
      reason: reason || '',
      actor: actor || null,
      timestamp: new Date().toISOString(),
    };
    record.adjustments.unshift(entry);
    return { record, entry, applied };
  });
  emitChange(normalized, 'ADMIN_ADJUSTMENT', applied, record, actor);

  return { ...toBalance(record), adjustment: entry };
}

/**
 * Record a purchase that did not complete, so the user can see it in their
 * history and report it. status: FAILED (error) or CANCELLED (user declined).
 * stage: BUILD | SIGN | SUBMIT | UNKNOWN. No credits change.
 */
export async function recordPurchaseAttempt({ userAddress, packageId, status, stage, error, txHash }) {
  if (!userAddress) return null;
  const normalized = userAddress.trim();
  const pkg = getPackageById(packageId);
  const entry = {
    id: `fail_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    packageId: pkg?.id ?? (Number(packageId) || null),
    packageName: pkg?.name || 'Credit',
    credits: pkg?.credits ?? 0,
    priceXLM: pkg?.priceXLM ?? null,
    status: status === 'CANCELLED' ? 'CANCELLED' : 'FAILED',
    stage: ['BUILD', 'SIGN', 'SUBMIT'].includes(stage) ? stage : 'UNKNOWN',
    error: String(error || '').slice(0, 500),
    txHash: txHash || null,
    timestamp: new Date().toISOString(),
  };
  const record = await updateRecord(normalized, (record) => {
    record.failedPurchases.unshift(entry);
    record.failedPurchases = record.failedPurchases.slice(0, 50);
    return record;
  });
  emitChange(normalized, 'PURCHASE_FAILED', 0, record);
  return entry;
}

export async function getUserHistory(userAddress) {
  const record = userAddress ? await readRecord(userAddress.trim()) : null;
  if (!record) {
    return {
      purchases: [],
      consumptions: [],
    };
  }
  return {
    purchases: record.purchases,
    consumptions: record.consumptions,
    adjustments: record.adjustments || [],
    failedPurchases: record.failedPurchases || [],
  };
}

export default {
  AUDIT_PACKAGES,
  getPackages,
  getPackageById,
  getUserBalance,
  hasPaidForContract,
  recordPackagePurchase,
  consumeCreditForContract,
  adjustCredits,
  recordPurchaseAttempt,
  getUserHistory,
  creditEvents,
};
