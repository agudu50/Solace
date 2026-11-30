import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';

/**
 * Emits `change` with { userAddress, balance, reason, delta, actor } whenever a
 * wallet's credits move (purchase, audit, admin adjustment). The SSE stream in
 * auditController forwards these to the user's open browser tabs in real time.
 */
export const creditEvents = new EventEmitter();
creditEvents.setMaxListeners(0); // one listener per open SSE connection

function emitChange(userAddress, reason, delta, actor = null) {
  creditEvents.emit('change', { userAddress, balance: getUserBalance(userAddress), reason, delta, actor, at: new Date().toISOString() });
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
 * In-memory state synchronized with persistent disk storage
 */
let store = {
  users: {}, // address -> { availableCredits, totalPurchased, totalConsumed, lastPurchaseTimestamp, purchases: [], consumptions: [] }
  processedTxHashes: {}, // txHash -> { userAddress, packageId, timestamp }
};

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn(`[!] [CreditStore] Could not create data directory: ${err.message}`);
  }
}

function loadStore() {
  ensureDataDir();
  try {
    if (fs.existsSync(DATA_FILE)) {
      const data = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(data);
      if (parsed && typeof parsed === 'object') {
        store = {
          users: parsed.users || {},
          processedTxHashes: parsed.processedTxHashes || {},
        };
      }
    }
  } catch (err) {
    console.warn(`[!] [CreditStore] Failed to load credits.json: ${err.message}`);
  }
}

function saveStore() {
  ensureDataDir();
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.warn(`[!] [CreditStore] Failed to save credits.json: ${err.message}`);
  }
}

// Initial load on service startup
loadStore();

export function getPackages() {
  return Object.values(AUDIT_PACKAGES);
}

export function getPackageById(packageId) {
  const id = Number(packageId);
  return AUDIT_PACKAGES[id] || null;
}

export function getUserRecord(userAddress) {
  if (!userAddress) return null;
  const normalized = userAddress.trim();
  if (!store.users[normalized]) {
    store.users[normalized] = {
      userAddress: normalized,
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
  if (!store.users[normalized].adjustments) store.users[normalized].adjustments = [];
  if (!store.users[normalized].failedPurchases) store.users[normalized].failedPurchases = [];
  return store.users[normalized];
}

export function getUserBalance(userAddress) {
  const record = getUserRecord(userAddress);
  if (!record) {
    return {
      userAddress: '',
      availableCredits: 0,
      totalPurchased: 0,
      totalConsumed: 0,
      lastPurchaseTimestamp: null,
      isLowBalance: true,
    };
  }

  return {
    userAddress: record.userAddress,
    availableCredits: record.availableCredits,
    totalPurchased: record.totalPurchased,
    totalConsumed: record.totalConsumed,
    lastPurchaseTimestamp: record.lastPurchaseTimestamp,
    isLowBalance: record.availableCredits <= 1,
  };
}

export function recordPackagePurchase({ userAddress, packageId, txHash, explorerUrl, amountXLM }) {
  if (!userAddress || !packageId || !txHash) {
    throw new Error('userAddress, packageId, and txHash are required to grant credits.');
  }

  const normalized = userAddress.trim();
  const pkg = getPackageById(packageId);
  if (!pkg) {
    throw new Error(`Invalid package ID: ${packageId}. Must be 1 (Starter), 2 (Growth), or 3 (Professional).`);
  }

  // Idempotency check: prevent duplicate grants from replayed transactions
  if (store.processedTxHashes[txHash]) {
    console.log(`[*] [CreditStore] Transaction ${txHash.slice(0, 16)}... already processed. Returning existing balance.`);
    return getUserBalance(normalized);
  }

  const record = getUserRecord(normalized);
  const creditsToAdd = pkg.credits;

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
  store.processedTxHashes[txHash] = {
    userAddress: normalized,
    packageId: pkg.id,
    timestamp: new Date().toISOString(),
  };

  saveStore();
  emitChange(normalized, 'PURCHASE', creditsToAdd);

  console.log(
    `[✓] [CreditStore] Granted ${creditsToAdd} credits to ${normalized.slice(0, 8)}... via ${pkg.name} package. Available: ${record.availableCredits}`
  );

  return {
    ...getUserBalance(normalized),
    latestPurchase: purchaseItem,
  };
}

export function consumeCreditForContract({ userAddress, contractHash }) {
  if (!userAddress) {
    throw new Error('userAddress is required to consume audit credit.');
  }

  const normalized = userAddress.trim();
  const record = getUserRecord(normalized);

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
  saveStore();
  emitChange(normalized, 'AUDIT', -1);

  console.log(
    `[✓] [CreditStore] Consumed 1 credit for contract ${contractHash.slice(0, 12)}... by ${normalized.slice(0, 8)}... Remaining: ${record.availableCredits}`
  );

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
export function adjustCredits({ userAddress, delta, reason, actor }) {
  if (!userAddress) throw new Error('userAddress is required.');
  const amount = parseInt(delta, 10);
  if (!Number.isInteger(amount) || amount === 0) throw new Error('Adjustment must be a non-zero integer.');

  const normalized = userAddress.trim();
  const record = getUserRecord(normalized);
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
  saveStore();
  emitChange(normalized, 'ADMIN_ADJUSTMENT', applied, actor);

  return { ...getUserBalance(normalized), adjustment: entry };
}

/**
 * Record a purchase that did not complete, so the user can see it in their
 * history and report it. status: FAILED (error) or CANCELLED (user declined).
 * stage: BUILD | SIGN | SUBMIT | UNKNOWN. No credits change.
 */
export function recordPurchaseAttempt({ userAddress, packageId, status, stage, error, txHash }) {
  if (!userAddress) return null;
  const normalized = userAddress.trim();
  const record = getUserRecord(normalized);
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
  record.failedPurchases.unshift(entry);
  record.failedPurchases = record.failedPurchases.slice(0, 50);
  saveStore();
  emitChange(normalized, 'PURCHASE_FAILED', 0);
  return entry;
}

export function getUserHistory(userAddress) {
  const record = getUserRecord(userAddress);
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
  recordPackagePurchase,
  consumeCreditForContract,
  adjustCredits,
  recordPurchaseAttempt,
  getUserHistory,
  creditEvents,
};
