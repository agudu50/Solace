import { Router } from 'express';
import {
  auditContract,
  preparePublishAudit,
  listMyPublications,
  submitPublishAudit,
  healthCheck,
  getContractMetadata,
  getOnChainAuditRecord,
  recordAuditOnChain,
  getContractTelemetryHandler,
  getAuditFeeHandler,
  payAuditFeeHandler,
  checkAuditFeeStatusHandler,
  buildFeeTxHandler,
  submitFeeTxHandler,
  getPackagesHandler,
  getUserCreditsHandler,
  getUserCreditHistoryHandler,
  creditStreamHandler,
  purchaseAttemptHandler,
  buildPackagePurchaseTxHandler,
  submitPackagePurchaseTxHandler,
  consumeCreditHandler,
} from '../controllers/auditController.js';
import { getPublishedAudit } from '../controllers/publicAuditController.js';

import { requireAuth, requireAdmin, authenticate } from '../middleware/authMiddleware.js';

const router = Router();

// Health & Core Audit
router.get('/health', healthCheck);
router.post('/audit', authenticate, auditContract);
router.get('/audit/published/mine', requireAuth, listMyPublications);
router.post('/audit/:auditId/publish/prepare', requireAuth, preparePublishAudit);
router.post('/audit/:auditId/publish/submit', requireAuth, submitPublishAudit);
router.get('/public/audits/:digest', getPublishedAudit);

// Prepaid Credit-Based Subscription Packages (30, 60, 90 XLM)
router.get('/credits/packages', getPackagesHandler);
router.get('/credits/balance/:address', getUserCreditsHandler);
router.get('/credits/history/:address', getUserCreditHistoryHandler);
router.get('/credits/stream/:address', creditStreamHandler);
router.post('/credits/purchase-attempt', requireAuth, purchaseAttemptHandler);
router.post('/credits/build-purchase-tx', requireAuth, buildPackagePurchaseTxHandler);
router.post('/credits/submit-purchase-tx', requireAuth, submitPackagePurchaseTxHandler);
router.post('/credits/consume', requireAuth, consumeCreditHandler);

// On-Chain Contract & Backward-Compatible Routes
router.get('/contract/info', getContractMetadata);
router.get('/contract/fee', getAuditFeeHandler);
router.get('/contract/fee-status/:hash', checkAuditFeeStatusHandler);
router.post('/contract/pay-fee', payAuditFeeHandler);
router.post('/contract/build-fee-tx', buildFeeTxHandler);
router.post('/contract/submit-fee-tx', submitFeeTxHandler);
router.get('/contract/audit/:hash', getOnChainAuditRecord);
router.get('/contract/telemetry/:contractId', getContractTelemetryHandler);
// Platform-paid direct record: administrators only (users publish through /audit/:id/publish/*).
router.post('/contract/record', requireAdmin, recordAuditOnChain);

export default router;
