import crypto from 'node:crypto';
import { analyzeContractWithAI, CANDIDATE_MODELS } from '../services/aiAuditor.js';
import { validateSmartContractCode } from '../services/multiModelAuditor.js';
import sorobanService from '../services/sorobanService.js';
import { buildPublicAuditReport } from '../services/auditReportPublishing.js';
import creditStore, {
  getPackages,
  getUserBalance,
  getUserHistory,
  consumeCreditForContract,
  hasPaidForContract,
  creditEvents,
  recordPurchaseAttempt,
} from '../services/creditStore.js';
import { notificationEvents } from '../services/notificationService.js';
import { cidFromDigest, gatewayUrl } from '../services/ipfsService.js';

export async function auditContract(req, res, next) {
  try {
    const code = req.body.codeSnippet || req.body.code || req.body.contractCode;
    const isPostDeployment = req.body.isPostDeployment || false;

    if (!code || typeof code !== 'string' || code.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Contract code snippet is required as a non-empty string in "codeSnippet", "contractCode", or "code".',
      });
    }

    const preflight = validateSmartContractCode(code);
    if (!preflight.isSmartContract) {
      return res.status(400).json({
        success: false,
        notSmartContract: true,
        error: preflight.reason,
      });
    }

    const calculatedHash = crypto.createHash('sha256').update(code).digest('hex');
    const contractHash = calculatedHash;
    const auditType = isPostDeployment ? 'POST_DEPLOYMENT' : 'PRE_DEPLOYMENT';

    // Credits are only ever spent from the signed-in account, never one named in the request.
    const userWallet = req.user ? req.user.address || req.user.id : null;

    if (!userWallet) {
      return res.status(401).json({
        success: false,
        needsAuth: true,
        error: 'Sign in with your wallet or account to run a smart contract analysis.',
      });
    }

    // Pre-check before invoking the AI engines (nothing is deducted yet).
    // Re-auditing code this account already paid for is free, even with no credits left.
    if (!(await hasPaidForContract(userWallet, contractHash))) {
      const balance = await getUserBalance(userWallet);
      if (balance.availableCredits < 1) {
        return res.status(402).json({
          success: false,
          needsCredits: true,
          error:
            'Insufficient audit credits. Please purchase a prepaid credit bundle (Starter: 30 XLM for 3 audits, Growth: 60 XLM for 6 audits, or Professional: 90 XLM for 9 audits).',
          packages: getPackages(),
        });
      }
    }

    console.log(`[*] [Audit] Incoming ${auditType} audit request (Hash: ${contractHash.slice(0, 12)}...)`);

    const report = await analyzeContractWithAI(code, Boolean(isPostDeployment));

    if (report && report.isSmartContract === false) {
      return res.status(400).json({
        success: false,
        notSmartContract: true,
        error: report.rejectionReason || 'The submitted input does not appear to be valid smart contract code.',
      });
    }

    // Deduct 1 audit credit only after live AI confirms valid smart contract analysis
    let creditReceipt;
    try {
      creditReceipt = await consumeCreditForContract({ userAddress: userWallet, contractHash });
    } catch (cErr) {
      return res.status(402).json({ success: false, needsCredits: true, error: cErr.message, packages: getPackages() });
    }

    // Persist the completed report so it can later be published by its owner.
    let auditId = null;
    try {
      const { readTable, writeTable, usePostgres, query } = await import('../db/db.js');
      const jobId = `job_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      if (usePostgres) {
        await query(
          `INSERT INTO ai_analysis_jobs (id, user_id, wallet_address, contract_name, contract_hash, credits_reserved, credits_deducted, status, risk_score, model_used, findings_count, audit_type, report_json, completed_at)
           VALUES ($1, $2, $3, $4, $5, 10, 10, 'COMPLETED', $6, $7, $8, $9, $10::jsonb, NOW())`,
          [
            jobId,
            req.user?.id || null,
            req.user.address || null,
            req.body.contractName || 'Soroban Contract',
            contractHash,
            report.riskScore,
            report.modelUsed || 'Gemini Flash AST',
            report.vulnerabilities?.length || 0,
            auditType,
            JSON.stringify(report),
          ]
        );
      } else {
        const jobs = readTable('ai_analysis_jobs');
        jobs.unshift({
          id: jobId,
          user_id: req.user?.id || null,
          wallet_address: req.user.address || null,
          contract_name: req.body.contractName || 'Soroban Contract',
          contract_hash: contractHash,
          credits_reserved: 10,
          credits_deducted: 10,
          status: 'COMPLETED',
          risk_score: report.riskScore,
          model_used: report.modelUsed || 'Gemini Flash AST',
          findings_count: report.vulnerabilities?.length || 0,
          audit_type: auditType,
          report_json: report,
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        });
        writeTable('ai_analysis_jobs', jobs);
      }
      auditId = jobId;
    } catch (persistError) {
      console.error(`[!] [Audit] Could not save report for publishing: ${persistError.message}`);
    }

    console.log(
      `[✓] [Audit] Analysis completed via ${report.modelUsed || 'Solace AI Engine'} | Risk: ${report.riskScore}/100 | Vulnerabilities: ${report.vulnerabilities?.length || 0}`
    );

    const contractInfo = sorobanService.getContractInfo();

    const feeReceipt = {
      success: true,
      status: 'CREDIT_DEDUCTED',
      currency: 'XLM',
      payer: userWallet,
      contractHash,
      contractId: contractInfo.contractId,
      remainingCredits: creditReceipt.remainingCredits,
      creditConsumed: creditReceipt.deducted,
      timestamp: new Date().toISOString(),
    };

    // Soroban invocation payload for record_audit
    const onChainPayload = {
      functionName: 'record_audit',
      contractId: contractInfo.contractId,
      parameters: {
        auditor: contractInfo.auditorAddress,
        contract_hash: contractHash,
        risk_score: report.riskScore,
        is_secure: report.isSecure,
        audit_type: auditType,
      },
      cliCommand: `stellar contract invoke --id ${contractInfo.contractId} --source ${contractInfo.auditorAddress || '<AUDITOR_IDENTITY>'} --network testnet -- record_audit --auditor ${contractInfo.auditorAddress || '<AUDITOR_ADDRESS>'} --contract_hash "${contractHash}" --risk_score ${report.riskScore} --is_secure ${report.isSecure} --audit_type "${auditType}"`,
    };

    return res.status(200).json({
      success: true,
      data: report,
      auditId,
      contractHash,
      auditType,
      report,
      contractInfo,
      onChainPayload,
      feeReceipt,
      creditBalance: creditReceipt.balance,
      creditConsumed: creditReceipt.deducted,
    });
  } catch (error) {
    console.error(`[!] [Audit] Request failed: ${error.message}`);
    next(error);
  }
}

/**
 * Load an audit the caller owns, with the public report derived from the
 * server's own saved result (never from client input).
 * Returns { error: [status, message] } or { job, publicReport, canonicalReport, reportDigest, riskScore }.
 */
async function loadPublishableAudit(req) {
  const { auditId } = req.params;
  if (!/^job_[a-zA-Z0-9_]{1,60}$/.test(auditId || '')) return { error: [400, 'Invalid audit ID.'] };
  const { query } = await import('../db/db.js');
  const job = (await query('SELECT * FROM ai_analysis_jobs WHERE id = $1 LIMIT 1', [auditId])).rows[0];
  if (!job) return { error: [404, 'This audit is not available to publish.'] };
  const isOwner = job.user_id === req.user.id || Boolean(req.user.address && job.wallet_address === req.user.address);
  if (!isOwner) return { error: [403, 'You can only publish your own audits.'] };
  const report = typeof job.report_json === 'string' ? JSON.parse(job.report_json) : job.report_json;
  if (!report || !Array.isArray(report.vulnerabilities)) return { error: [409, 'This audit does not have a saved report to publish.'] };
  return { auditId, job, ...buildPublicAuditReport(auditId, job, report) };
}

async function findPublication(auditId) {
  const { query } = await import('../db/db.js');
  return (await query('SELECT * FROM published_audit_reports WHERE audit_id = $1 LIMIT 1', [auditId])).rows[0] || null;
}

/** Pin the report to IPFS and remember the outcome. Never throws. */
async function pinPublication(record) {
  try {
    const { pinReport } = await import('../services/ipfsService.js');
    const pin = await pinReport({
      canonicalReport: record.canonical_report_json,
      digest: record.report_digest,
      name: `solace-report-${record.report_digest.slice(0, 12)}`,
      transactionHash: record.transaction_hash,
    });
    const { query, usePostgres, readTable, writeTable } = await import('../db/db.js');
    if (usePostgres) {
      await query('UPDATE published_audit_reports SET ipfs_status = $2, ipfs_provider_cid = $3, ipfs_html_cid = $4 WHERE audit_id = $1', [
        record.audit_id,
        pin.status.slice(0, 160),
        pin.providerCid || null,
        pin.htmlCid || null,
      ]);
    } else {
      const rows = readTable('published_audit_reports');
      const row = rows.find((r) => r.audit_id === record.audit_id);
      if (row) {
        row.ipfs_status = pin.status;
        row.ipfs_provider_cid = pin.providerCid || null;
        row.ipfs_html_cid = pin.htmlCid || null;
        writeTable('published_audit_reports', rows);
      }
    }
    return pin;
  } catch (err) {
    console.warn(`[IPFS] Pinning failed: ${err.message}`);
    return null;
  }
}

async function savePublication(record) {
  const { readTable, writeTable, usePostgres, query } = await import('../db/db.js');
  if (usePostgres) {
    await query(
      `INSERT INTO published_audit_reports (audit_id, report_digest, canonical_report_json, transaction_hash, contract_id, explorer_url)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [record.audit_id, record.report_digest, record.canonical_report_json, record.transaction_hash, record.contract_id, record.explorer_url]
    );
  } else {
    const records = readTable('published_audit_reports');
    if (!records.some((item) => item.audit_id === record.audit_id)) {
      records.unshift(record);
      writeTable('published_audit_reports', records);
    }
  }
  // Best effort: keep an IPFS copy whose address is derivable from the on-chain fingerprint.
  await pinPublication(record);
  return (await findPublication(record.audit_id)) || record;
}

const publicationResponse = (saved) => ({
  success: true,
  published: true,
  digest: saved.report_digest,
  transactionHash: saved.transaction_hash,
  contractId: saved.contract_id,
  explorerUrl: saved.explorer_url,
});

/**
 * The signed-in user's published reports.
 * GET /api/audit/published/mine
 */
export async function listMyPublications(req, res) {
  try {
    const { query, usePostgres, readTable } = await import('../db/db.js');
    let rows = [];
    if (usePostgres) {
      rows = (
        await query(
          `SELECT p.audit_id, p.report_digest, p.transaction_hash, p.explorer_url, p.created_at, p.ipfs_status, p.ipfs_provider_cid, p.ipfs_html_cid,
                  j.contract_name, j.contract_hash, j.risk_score, j.audit_type
           FROM published_audit_reports p
           JOIN ai_analysis_jobs j ON j.id = p.audit_id
           WHERE j.user_id = $1 OR ($2::text IS NOT NULL AND j.wallet_address = $2)
           ORDER BY p.created_at DESC LIMIT 100`,
          [req.user.id, req.user.address || null]
        )
      ).rows;
    } else {
      const jobs = readTable('ai_analysis_jobs');
      rows = readTable('published_audit_reports')
        .map((p) => ({ p, j: jobs.find((x) => x.id === p.audit_id) }))
        .filter(({ j }) => j && (j.user_id === req.user.id || (req.user.address && j.wallet_address === req.user.address)))
        .map(({ p, j }) => ({ ...p, contract_name: j.contract_name, contract_hash: j.contract_hash, risk_score: j.risk_score, audit_type: j.audit_type }));
    }
    res.json({
      success: true,
      publications: rows.map((r) => ({
        auditId: r.audit_id,
        digest: r.report_digest,
        transactionHash: r.transaction_hash || '',
        explorerUrl: r.explorer_url,
        publishedAt: r.created_at,
        contractName: r.contract_name,
        contractHash: r.contract_hash,
        riskScore: r.risk_score,
        auditType: r.audit_type,
        ipfsPinned: String(r.ipfs_status || '').startsWith('pinned'),
        ipfsUrl: gatewayUrl(r.ipfs_provider_cid || cidFromDigest(r.report_digest)),
        ipfsReadableUrl: r.ipfs_html_cid ? gatewayUrl(r.ipfs_html_cid) : null,
      })),
    });
  } catch (error) {
    console.error(`[!] [Publish] List failed: ${error.message}`);
    res.status(500).json({ success: false, error: 'Could not load your published reports.' });
  }
}

/**
 * Step 1 of publishing: build the record_audit transaction with the user's wallet
 * as the fee payer. Solace co-signs only the auditor authorization.
 * POST /api/audit/:auditId/publish/prepare
 * -> { xdr, networkPassphrase, feeXLM, feeStroops, resourceFeeStroops, digest }  or  { published: true, ... }
 */
export async function preparePublishAudit(req, res) {
  try {
    const a = await loadPublishableAudit(req);
    if (a.error) return res.status(a.error[0]).json({ success: false, error: a.error[1] });
    if (!req.user.address) return res.status(400).json({ success: false, error: 'Connect a Stellar wallet to publish. Its account pays the network fee.' });

    const existing = await findPublication(a.auditId);
    if (existing) return res.status(200).json(publicationResponse(existing));

    // Already on chain (e.g. a previous attempt confirmed after a timeout): just record it, no new fee.
    const onChain = await sorobanService.getOnChainAudit(a.reportDigest);
    if (onChain.found) {
      const info = sorobanService.getContractInfo();
      const saved = await savePublication({
        audit_id: a.auditId,
        report_digest: a.reportDigest,
        canonical_report_json: a.canonicalReport,
        transaction_hash: '',
        contract_id: info.contractId,
        explorer_url: info.explorerUrl || `https://stellar.expert/explorer/testnet/contract/${info.contractId}`,
      });
      return res.status(200).json(publicationResponse(saved));
    }

    const built = await sorobanService.buildUserPaidAuditRecordTx({
      userAddress: req.user.address,
      reportHash: a.reportDigest,
      riskScore: a.riskScore,
      isSecure: a.publicReport.isSecure,
      auditType: a.publicReport.auditType,
    });
    return res.status(200).json({
      success: true,
      published: false,
      digest: a.reportDigest,
      xdr: built.xdr,
      networkPassphrase: built.networkPassphrase,
      feeXLM: built.feeXLM,
      feeStroops: built.feeStroops,
      resourceFeeStroops: built.resourceFeeStroops,
      validUntilLedger: built.validUntilLedger,
    });
  } catch (error) {
    console.error(`[!] [Publish] Prepare failed: ${error.message}`);
    return res.status(502).json({ success: false, error: error.message || 'Could not prepare the publish transaction.' });
  }
}

/**
 * Step 2: verify the wallet-signed transaction is exactly the one we prepared,
 * submit it, confirm the on-chain record and save the publication.
 * POST /api/audit/:auditId/publish/submit  { signedXdr }
 */
export async function submitPublishAudit(req, res) {
  try {
    const a = await loadPublishableAudit(req);
    if (a.error) return res.status(a.error[0]).json({ success: false, error: a.error[1] });
    const existing = await findPublication(a.auditId);
    if (existing) return res.status(200).json(publicationResponse(existing));

    const signedXdr = req.body?.signedXdr;
    if (!signedXdr || typeof signedXdr !== 'string') return res.status(400).json({ success: false, error: 'signedXdr is required.' });

    const result = await sorobanService.submitUserPaidAuditRecordTx({
      signedXdr,
      userAddress: req.user.address,
      reportHash: a.reportDigest,
      riskScore: a.riskScore,
      isSecure: a.publicReport.isSecure,
      auditType: a.publicReport.auditType,
    });
    if (result.pending) {
      return res.status(202).json({
        success: false,
        pending: true,
        transactionHash: result.transactionHash,
        error: 'Submitted to Stellar but not confirmed yet. Check again in a moment.',
      });
    }

    const d = result.auditData || {};
    const ok =
      (d.contract_hash || d.contractHash) === a.reportDigest &&
      Number(d.risk_score ?? d.riskScore) === a.riskScore &&
      (d.is_secure ?? d.isSecure) === a.publicReport.isSecure &&
      (d.audit_type || d.auditType) === a.publicReport.auditType;
    if (!ok) return res.status(409).json({ success: false, error: 'The Stellar record did not match this report.' });

    const saved = await savePublication({
      audit_id: a.auditId,
      report_digest: a.reportDigest,
      canonical_report_json: a.canonicalReport,
      transaction_hash: result.transactionHash,
      contract_id: result.contractId,
      explorer_url: result.explorerUrl,
    });
    return res.status(201).json({ ...publicationResponse(saved), feeChargedStroops: result.feeChargedStroops });
  } catch (error) {
    console.error(`[!] [Publish] Submit failed: ${error.message}`);
    return res.status(400).json({ success: false, error: error.message || 'Could not publish this audit right now.' });
  }
}

export async function healthCheck(req, res) {
  const { usePostgres } = await import('../db/db.js');
  res.status(200).json({
    success: true,
    service: 'Solace AI Security Audit Server',
    status: 'healthy',
    // 'local-files' on a host with an ephemeral disk (e.g. Render free) means data is lost on restart.
    storage: usePostgres ? 'postgres' : 'local-files',
    storageWarning: usePostgres ? undefined : 'No database connected: data is kept in local files and is lost when this server restarts. Set DATABASE_URL.',
    engine: 'Solace Dual Flash AST Multi-Model Engine',
    candidateModels: CANDIDATE_MODELS,
    // Which AI engines are configured (model names and whether a key is present; never key values).
    engines: (() => {
      const has = (k) => Boolean(process.env[k] && process.env[k].trim().length > 10);
      const list = (v, d) => (v || d).split(',').map((m) => m.trim()).filter(Boolean);
      return {
        gemini: { keySet: has('GEMINI_API_KEY'), models: CANDIDATE_MODELS },
        openrouter: {
          keySet: has('OPENROUTER_API_KEY'),
          models: list(process.env.OPENROUTER_MODEL, 'nvidia/nemotron-3.5-super-vl:free'),
        },
        openaiSlot: { directKeySet: has('OPENAI_API_KEY'), viaOpenRouter: process.env.OPENROUTER_OPENAI_MODEL || 'openai/gpt-4o' },
        anthropicSlot: { directKeySet: has('ANTHROPIC_API_KEY'), viaOpenRouter: process.env.OPENROUTER_ANTHROPIC_MODEL || 'anthropic/claude-sonnet-4.5' },
      };
    })(),
    contract: sorobanService.getContractInfo(),
    timestamp: new Date().toISOString(),
  });
}

export function getContractMetadata(req, res) {
  try {
    const network = req.query.network || 'testnet';
    const info = sorobanService.getContractInfo(network);
    res.status(200).json({
      success: true,
      data: info,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function getOnChainAuditRecord(req, res) {
  try {
    const { hash } = req.params;
    if (!hash) {
      return res.status(400).json({ success: false, error: 'Contract hash is required in URL path.' });
    }
    const result = await sorobanService.getOnChainAudit(hash);
    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function recordAuditOnChain(req, res) {
  try {
    const { contractHash, riskScore, isSecure, auditType } = req.body;
    if (!contractHash || riskScore === undefined || isSecure === undefined) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameters: contractHash, riskScore, and isSecure are required.',
      });
    }

    const result = await sorobanService.recordOnChainAudit({
      contractHash,
      riskScore,
      isSecure,
      auditType: auditType || 'PRE_DEPLOYMENT',
    });

    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function getContractTelemetryHandler(req, res) {
  try {
    const { contractId } = req.params;
    const network = req.query.network || 'testnet';
    if (!contractId) {
      return res.status(400).json({ success: false, error: 'Contract ID is required in URL.' });
    }

    const telemetry = await sorobanService.getContractTelemetry(contractId.trim(), network);
    res.status(200).json(telemetry);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function getAuditFeeHandler(req, res) {
  try {
    const network = req.query.network || 'testnet';
    const feeInfo = await sorobanService.getAuditFeeInfo(network);
    res.status(200).json(feeInfo);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function payAuditFeeHandler(req, res) {
  try {
    const { userAddress, contractHash } = req.body;
    if (!userAddress || !contractHash) {
      return res.status(400).json({
        success: false,
        error: 'userAddress and contractHash are required to charge the audit fee.',
      });
    }

    const receipt = await sorobanService.processAuditFeePayment({
      userAddress,
      contractHash,
    });
    res.status(200).json(receipt);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function checkAuditFeeStatusHandler(req, res) {
  try {
    const { hash } = req.params;
    if (!hash) {
      return res.status(400).json({ success: false, error: 'Contract hash is required in URL.' });
    }

    const userAddress = req.query.user;
    if (!userAddress) {
      return res.status(400).json({ success: false, error: 'User wallet address is required (?user=G...).' });
    }
    const status = await sorobanService.isAuditFeePaid(hash, userAddress);
    res.status(200).json(status);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function buildFeeTxHandler(req, res) {
  try {
    const { userAddress, contractHash, network } = req.body;
    if (!userAddress) {
      return res.status(400).json({ success: false, error: 'userAddress is required.' });
    }
    const txData = await sorobanService.buildAuditFeeTransaction({
      userAddress,
      contractHash: contractHash || '00000000000000000000000000000000',
      network: network || 'testnet',
    });
    res.status(200).json(txData);
  } catch (err) {
    console.error(`[-] [AuditController] Failed to build fee tx: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function submitFeeTxHandler(req, res) {
  try {
    const { signedXdr, userAddress, contractHash, network } = req.body;
    if (!signedXdr) {
      return res.status(400).json({ success: false, error: 'signedXdr is required.' });
    }
    const receipt = await sorobanService.submitSignedAuditFeeTransaction({
      signedXdr,
      userAddress,
      contractHash,
      network: network || 'testnet',
    });
    res.status(200).json(receipt);
  } catch (err) {
    console.error(`[-] [AuditController] Failed to submit fee tx: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
}

// ============================================================================
// Credit-Based Subscription Handlers (30, 60, 90 XLM)
// ============================================================================

export function getPackagesHandler(req, res) {
  try {
    const packages = getPackages();
    res.status(200).json({
      success: true,
      packages,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function getUserCreditsHandler(req, res) {
  try {
    const { address } = req.params;
    if (!address) {
      return res.status(400).json({ success: false, error: 'User wallet address is required in URL.' });
    }
    const balance = await getUserBalance(address);
    res.status(200).json({
      success: true,
      data: balance,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function getUserCreditHistoryHandler(req, res) {
  try {
    const { address } = req.params;
    if (!address) {
      return res.status(400).json({ success: false, error: 'User wallet address is required in URL.' });
    }
    const history = await getUserHistory(address);
    const balance = await getUserBalance(address);
    res.status(200).json({
      success: true,
      balance,
      purchases: history.purchases,
      consumptions: history.consumptions,
      adjustments: history.adjustments,
      failedPurchases: history.failedPurchases,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

/**
 * Live credit balance stream (Server-Sent Events).
 * GET /api/credits/stream/:address
 *
 * Sends the current balance immediately, then a `balance` event every time the
 * wallet's credits change: purchase, audit, or an admin grant/deduction.
 * Exposes exactly what GET /credits/balance/:address already returns.
 */
/**
 * Client-reported purchase failure (before the tx reached the server: build or
 * signing stage). Authenticated, and always recorded against the caller's own
 * wallet, so nobody can add entries to someone else's history.
 * POST /api/credits/purchase-attempt
 */
export async function purchaseAttemptHandler(req, res) {
  try {
    const address = req.user?.address;
    if (!address) return res.status(400).json({ success: false, error: 'A wallet session is required.' });
    const { packageId, status, stage, error } = req.body || {};
    const entry = await recordPurchaseAttempt({ userAddress: address, packageId, status, stage, error });
    res.status(201).json({ success: true, entry });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function creditStreamHandler(req, res) {
  const address = (req.params.address || '').trim();
  if (!/^G[A-Z2-7]{55}$/.test(address)) {
    return res.status(400).json({ success: false, error: 'Valid Stellar wallet address required.' });
  }

  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();

  const send = (event, data) => res.write(`event: ${event}
data: ${JSON.stringify(data)}

`);
  // A failed snapshot is not fatal: the client also fetches the balance directly.
  getUserBalance(address)
    .then((balance) => send('balance', { balance, reason: 'SNAPSHOT', delta: 0 }))
    .catch((err) => console.error(`[!] [Credits] Balance snapshot failed: ${err.message}`));

  const onChange = (evt) => {
    if (evt.userAddress === address) send('balance', evt);
  };
  creditEvents.on('change', onChange);

  // Content-free ping: the browser fetches the actual notifications with its session.
  const onNotify = (evt) => {
    if (evt.walletAddress === address) send('notify', { at: new Date().toISOString() });
  };
  notificationEvents.on('new', onNotify);

  // Comment ping keeps proxies and the browser from closing an idle stream.
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    creditEvents.off('change', onChange);
    notificationEvents.off('new', onNotify);
  });
}

/** Only the account's own wallet may pay for its credits. Returns an error message, or null. */
function payerError(req, userAddress) {
  if (!req.user.address) return 'Add your wallet to your account before buying credits.';
  if (userAddress !== req.user.address) return 'Credits can only be bought with the wallet on your account. Switch Freighter to that wallet.';
  return null;
}

export async function buildPackagePurchaseTxHandler(req, res) {
  try {
    const { userAddress, packageId, network } = req.body;
    if (!userAddress || !packageId) {
      return res.status(400).json({
        success: false,
        error: 'userAddress and packageId (1, 2, or 3) are required to build purchase transaction.',
      });
    }

    const denied = payerError(req, userAddress);
    if (denied) return res.status(403).json({ success: false, error: denied });

    const txData = await sorobanService.buildPackagePurchaseTransaction({
      userAddress,
      packageId: Number(packageId),
      network: network || 'testnet',
    });
    res.status(200).json(txData);
  } catch (err) {
    console.error(`[-] [AuditController] Failed to build package purchase tx: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function submitPackagePurchaseTxHandler(req, res) {
  try {
    const { signedXdr, userAddress, packageId, network } = req.body;
    if (!signedXdr || !userAddress || !packageId) {
      return res.status(400).json({
        success: false,
        error: 'signedXdr, userAddress, and packageId are required.',
      });
    }

    const denied = payerError(req, userAddress);
    if (denied) return res.status(403).json({ success: false, error: denied });

    const receipt = await sorobanService.submitSignedPackagePurchaseTransaction({
      signedXdr,
      userAddress,
      packageId: Number(packageId),
      network: network || 'testnet',
    });
    res.status(200).json(receipt);
  } catch (err) {
    console.error(`[-] [AuditController] Failed to submit package purchase tx: ${err.message}`);
    // Keep a record so the user sees the failed purchase in their history and can report it.
    try {
      await recordPurchaseAttempt({
        userAddress: req.user.address,
        packageId: req.body?.packageId,
        status: 'FAILED',
        stage: 'SUBMIT',
        error: err.message,
      });
    } catch (_) {}
    res.status(500).json({ success: false, error: err.message });
  }
}

export async function consumeCreditHandler(req, res) {
  try {
    const { contractHash } = req.body;
    if (!contractHash) {
      return res.status(400).json({ success: false, error: 'contractHash is required to consume credit.' });
    }

    const result = await consumeCreditForContract({
      userAddress: req.user.address || req.user.id,
      contractHash,
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
}



