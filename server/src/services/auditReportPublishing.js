import crypto from 'node:crypto';

function publicText(value, limit) {
  return String(value || '')
    .replace(/```[\s\S]*?```/g, '[code omitted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

export function buildPublicAuditReport(auditId, job, report) {
  const riskScore = Math.max(0, Math.min(100, Math.round(Number(report.riskScore) || 0)));
  const findings = report.vulnerabilities.slice(0, 100).map((finding) => ({
    title: publicText(finding.title || finding.name, 200),
    severity: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(finding.severity).toUpperCase())
      ? String(finding.severity).toUpperCase()
      : 'LOW',
    suggestion: publicText(finding.recommendation || finding.remediation, 2000),
  })).filter((finding) => finding.title);
  const auditedAt = job.completed_at || job.created_at
    ? new Date(job.completed_at || job.created_at).toISOString()
    : new Date(0).toISOString();
  const publicReport = {
    version: 1,
    auditId,
    contractName: publicText(job.contract_name, 200) || 'Soroban contract',
    contractHash: String(job.contract_hash),
    auditType: job.audit_type || 'PRE_DEPLOYMENT',
    auditedAt,
    riskScore,
    isSecure: Boolean(report.isSecure),
    summary: `${findings.length} finding${findings.length === 1 ? '' : 's'} recorded. Risk score: ${riskScore}/100. Suggested fixes are AI-generated and should be reviewed before use.`,
    findings,
  };
  const canonicalReport = JSON.stringify(publicReport);
  const reportDigest = crypto.createHash('sha256').update(canonicalReport).digest('hex');
  return { publicReport, canonicalReport, reportDigest, riskScore };
}

export function verifyPublicReportDigest(canonicalReport, expectedDigest) {
  const calculatedDigest = crypto.createHash('sha256').update(canonicalReport).digest('hex');
  return calculatedDigest === expectedDigest;
}

export function findPublicAuditReportByDigest(jobs, expectedDigest) {
  for (const job of jobs) {
    let report = job.report_json;
    if (typeof report === 'string') {
      try {
        report = JSON.parse(report);
      } catch {
        continue;
      }
    }
    if (!report || !Array.isArray(report.vulnerabilities)) continue;

    const built = buildPublicAuditReport(job.id, job, report);
    if (built.reportDigest === expectedDigest) {
      return { job, ...built };
    }
  }
  return null;
}
