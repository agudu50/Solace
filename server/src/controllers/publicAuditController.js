import sorobanService from '../services/sorobanService.js';
import { findPublicAuditReportByDigest, verifyPublicReportDigest } from '../services/auditReportPublishing.js';
import { query, usePostgres, readTable, writeTable } from '../db/db.js';
import { cidFromDigest, gatewayUrl, isIpfsConfigured, pinReport } from '../services/ipfsService.js';

async function recoverPublishedAudit(digest, anchor, chainData) {
  const chainRisk = chainData.risk_score ?? chainData.riskScore;
  const chainType = chainData.audit_type || chainData.auditType;
  const candidates = await query(
    'SELECT * FROM ai_analysis_jobs WHERE status = $1 AND risk_score = $2 AND audit_type = $3',
    ['COMPLETED', Number(chainRisk), chainType]
  );
  const recovered = findPublicAuditReportByDigest(candidates.rows, digest);
  if (!recovered) return null;

  const contractInfo = sorobanService.getContractInfo();
  const contractId = anchor.contractId || contractInfo.contractId;
  const explorerUrl = contractInfo.explorerUrl || `https://stellar.expert/explorer/testnet/contract/${contractId}`;
  const createdAt = recovered.job.completed_at || recovered.job.created_at || new Date().toISOString();
  const record = {
    audit_id: recovered.job.id,
    report_digest: digest,
    canonical_report_json: recovered.canonicalReport,
    transaction_hash: '',
    contract_id: contractId,
    explorer_url: explorerUrl,
    created_at: createdAt,
    ipfs_status: null,
    ipfs_provider_cid: null,
    ipfs_html_cid: null,
  };

  if (usePostgres) {
    await query(
      `INSERT INTO published_audit_reports
         (audit_id, report_digest, canonical_report_json, transaction_hash, contract_id, explorer_url, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT DO NOTHING`,
      [
        record.audit_id,
        record.report_digest,
        record.canonical_report_json,
        record.transaction_hash,
        record.contract_id,
        record.explorer_url,
        record.created_at,
      ]
    );
  } else {
    const records = readTable('published_audit_reports');
    if (!records.some((item) => item.audit_id === record.audit_id || item.report_digest === digest)) {
      records.unshift(record);
      writeTable('published_audit_reports', records);
    }
  }
  return record;
}

export async function getPublishedAudit(req, res) {
  const { digest } = req.params;
  if (!/^[a-f0-9]{64}$/.test(digest || '')) {
    return res.status(400).json({ success: false, error: 'Invalid report digest.' });
  }

  try {
    const result = await query(
      'SELECT * FROM published_audit_reports WHERE report_digest = $1 LIMIT 1',
      [digest]
    );
    const anchor = await sorobanService.getOnChainAudit(digest);
    if (!anchor.found) {
      return res.status(404).json({ success: false, error: 'This report has not been confirmed on Stellar.' });
    }

    const chainData = anchor.data || {};
    const chainDigest = chainData.contract_hash || chainData.contractHash;
    const chainRisk = chainData.risk_score ?? chainData.riskScore;
    const chainSecure = chainData.is_secure ?? chainData.isSecure;
    const chainType = chainData.audit_type || chainData.auditType;
    let record = result.rows[0];
    if (!record) {
      if (chainDigest !== digest) {
        return res.status(409).json({ success: false, error: 'The Stellar record does not match this report link.' });
      }
      record = await recoverPublishedAudit(digest, anchor, chainData);
      if (!record) {
        return res.status(404).json({ success: false, error: 'Published audit report not found.' });
      }
    }

    const canonicalReport = record.canonical_report_json;
    if (!verifyPublicReportDigest(canonicalReport, digest)) {
      return res.status(409).json({ success: false, error: 'The saved report failed its integrity check.' });
    }

    const report = JSON.parse(canonicalReport);
    if (
      chainDigest !== digest ||
      Number(chainRisk) !== report.riskScore ||
      chainSecure !== report.isSecure ||
      chainType !== report.auditType
    ) {
      return res.status(409).json({ success: false, error: 'The saved report does not match its Stellar record.' });
    }

    // IPFS copy: the CID is derived from the on-chain fingerprint. If an earlier pin failed
    // (or IPFS was configured later), try again now so the copy becomes available.
    let ipfsStatus = record.ipfs_status || null;
    let providerCid = record.ipfs_provider_cid || null;
    let htmlCid = record.ipfs_html_cid || null;
    const dataPinned = (ipfsStatus || '').startsWith('pinned');
    // Pin anything missing: the data copy if an earlier pin failed, and the readable copy
    // for reports published before it existed.
    if (isIpfsConfigured() && (!dataPinned || !htmlCid)) {
      const pin = await pinReport({
        canonicalReport,
        digest,
        name: `solace-report-${digest.slice(0, 12)}`,
        transactionHash: record.transaction_hash,
        skipData: dataPinned,
      });
      if (!dataPinned) {
        ipfsStatus = pin.status;
        providerCid = pin.providerCid || null;
      }
      htmlCid = pin.htmlCid || htmlCid;
      await query(
        'UPDATE published_audit_reports SET ipfs_status = $2, ipfs_provider_cid = $3, ipfs_html_cid = $4 WHERE report_digest = $1',
        [digest, String(ipfsStatus || '').slice(0, 160), providerCid, htmlCid]
      ).catch(() => {});
      if (!usePostgres) {
        const rows = readTable('published_audit_reports');
        const row = rows.find((r) => r.report_digest === digest);
        if (row) {
          Object.assign(row, { ipfs_status: ipfsStatus, ipfs_provider_cid: providerCid, ipfs_html_cid: htmlCid });
          writeTable('published_audit_reports', rows);
        }
      }
    }
    const cid = cidFromDigest(digest);

    return res.status(200).json({
      success: true,
      report,
      ipfs: {
        cid,
        pinned: (ipfsStatus || '').startsWith('pinned'),
        status: ipfsStatus || 'not pinned',
        url: gatewayUrl(providerCid || cid),
        providerCid,
        readableUrl: htmlCid ? gatewayUrl(htmlCid) : null,
      },
      verification: {
        verified: true,
        digest,
        transactionHash: record.transaction_hash || null,
        contractId: record.contract_id,
        explorerUrl: record.transaction_hash
          ? `https://stellar.expert/explorer/testnet/tx/${record.transaction_hash}`
          : record.explorer_url,
        publishedAt: record.created_at,
      },
    });
  } catch (error) {
    console.error(`[!] [PublicAudit] Could not verify report: ${error.message}`);
    return res.status(503).json({
      success: false,
      error: 'Could not verify this report on Stellar right now. Please try again later.',
    });
  }
}
