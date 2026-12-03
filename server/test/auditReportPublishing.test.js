import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildPublicAuditReport,
  findPublicAuditReportByDigest,
  verifyPublicReportDigest,
} from '../src/services/auditReportPublishing.js';

test('public audit report contains only findings and suggested fixes, not source or attack details', () => {
  const job = {
    id: 'job_123',
    contract_name: 'Example contract',
    contract_hash: 'a'.repeat(64),
    audit_type: 'PRE_DEPLOYMENT',
    completed_at: '2026-01-01T00:00:00.000Z',
  };
  const report = {
    riskScore: 82,
    isSecure: false,
    vulnerabilities: [{
      title: 'Missing authorization',
      severity: 'HIGH',
      description: 'Detailed exploit scenario must not be shared.',
      recommendation: 'Require authorization before changing state. ```rust\nsource code\n```',
    }],
    codeSnippet: 'private contract source',
    attackSurface: [{ exploitScenario: 'private attack walkthrough' }],
  };

  const { publicReport, canonicalReport, reportDigest } = buildPublicAuditReport('job_123', job, report);
  assert.deepEqual(Object.keys(publicReport), [
    'version',
    'auditId',
    'contractName',
    'contractHash',
    'auditType',
    'auditedAt',
    'riskScore',
    'isSecure',
    'summary',
    'findings',
  ]);
  assert.deepEqual(publicReport.findings, [{
    title: 'Missing authorization',
    severity: 'HIGH',
    suggestion: 'Require authorization before changing state. [code omitted]',
  }]);
  assert.equal(canonicalReport.includes('private contract source'), false);
  assert.equal(canonicalReport.includes('private attack walkthrough'), false);
  assert.equal(verifyPublicReportDigest(canonicalReport, reportDigest), true);
  assert.equal(verifyPublicReportDigest(canonicalReport, '0'.repeat(64)), false);
});

test('recovers a public report only when its rebuilt digest matches', () => {
  const job = {
    id: 'job_123',
    contract_name: 'Example contract',
    contract_hash: 'a'.repeat(64),
    audit_type: 'PRE_DEPLOYMENT',
    completed_at: '2026-01-01T00:00:00.000Z',
    status: 'COMPLETED',
    risk_score: 82,
    report_json: {
      riskScore: 82,
      isSecure: false,
      vulnerabilities: [{ title: 'Missing authorization', severity: 'HIGH', recommendation: 'Require authorization.' }],
    },
  };
  const { reportDigest } = buildPublicAuditReport(job.id, job, job.report_json);

  const recovered = findPublicAuditReportByDigest([job], reportDigest);
  assert.equal(recovered?.job, job);
  assert.equal(recovered?.canonicalReport.includes('Require authorization.'), true);
  assert.equal(findPublicAuditReportByDigest([job], '0'.repeat(64)), null);
});
