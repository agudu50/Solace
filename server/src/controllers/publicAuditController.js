import sorobanService from '../services/sorobanService.js';
import { verifyPublicReportDigest } from '../services/auditReportPublishing.js';
import { query } from '../db/db.js';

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
    const record = result.rows[0];
    if (!record) {
      return res.status(404).json({ success: false, error: 'Published audit report not found.' });
    }

    const canonicalReport = record.canonical_report_json;
    if (!verifyPublicReportDigest(canonicalReport, digest)) {
      return res.status(409).json({ success: false, error: 'The saved report failed its integrity check.' });
    }

    const anchor = await sorobanService.getOnChainAudit(digest);
    if (!anchor.found) {
      return res.status(404).json({ success: false, error: 'This report has not been confirmed on Stellar.' });
    }

    const chainData = anchor.data || {};
    const chainDigest = chainData.contract_hash || chainData.contractHash;
    const chainRisk = chainData.risk_score ?? chainData.riskScore;
    const chainSecure = chainData.is_secure ?? chainData.isSecure;
    const chainType = chainData.audit_type || chainData.auditType;
    const report = JSON.parse(canonicalReport);
    if (
      chainDigest !== digest ||
      Number(chainRisk) !== report.riskScore ||
      chainSecure !== report.isSecure ||
      chainType !== report.auditType
    ) {
      return res.status(409).json({ success: false, error: 'The saved report does not match its Stellar record.' });
    }

    return res.status(200).json({
      success: true,
      report,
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
