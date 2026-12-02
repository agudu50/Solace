'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ExternalLink, ShieldCheck } from 'lucide-react';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

interface PublicAuditReport {
  contractName: string;
  contractHash: string;
  auditType: string;
  auditedAt: string;
  riskScore: number;
  isSecure: boolean;
  summary: string;
  findings: Array<{
    title: string;
    severity: string;
    suggestion: string;
  }>;
}

interface PublishedAuditResponse {
  report: PublicAuditReport;
  verification: {
    verified: boolean;
    digest: string;
    transactionHash: string | null;
    contractId: string;
    explorerUrl: string;
    publishedAt: string;
  };
  /** IPFS copy; `cid` is derived from the on-chain fingerprint. */
  ipfs?: {
    cid: string;
    pinned: boolean;
    status: string;
    url: string;
    providerCid: string | null;
  };
}

const severityStyles: Record<string, string> = {
  CRITICAL: 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400',
  HIGH: 'border-orange-500/30 bg-orange-500/10 text-orange-600 dark:text-orange-400',
  MEDIUM: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  LOW: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
};

export default function PublicAuditReportPage() {
  const params = useParams();
  const digest = typeof params.digest === 'string' ? params.digest : '';
  const [data, setData] = useState<PublishedAuditResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!/^[a-f0-9]{64}$/.test(digest)) {
      setError('This report link is not valid.');
      setLoading(false);
      return;
    }

    let active = true;
    fetch(`${API_BASE_URL}/api/public/audits/${digest}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(result.error || 'Could not load this report.');
        }
        return result as PublishedAuditResponse;
      })
      .then((result) => {
        if (active) setData(result);
      })
      .catch((requestError: Error) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [digest]);

  return (
    <main className="min-h-screen bg-[#f2f2f0] px-4 py-8 text-slate-800 dark:bg-[#0b0b0b] dark:text-slate-100 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl">
        <Link href="/reports" className="mb-6 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
          <ArrowLeft className="h-4 w-4" />
          Reports
        </Link>

        {loading ? (
          <section className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-white/10 dark:bg-[#141414]">
            Checking the report fingerprint on Stellar…
          </section>
        ) : error ? (
          <section role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            {error}
          </section>
        ) : data ? (
          <article className="space-y-5">
            <header className="rounded-xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#141414] sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-3 py-1 text-xs text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="h-4 w-4" />
                  Verified on Stellar
                </span>
                <span className="text-xs text-slate-500">{data.report.auditType.replaceAll('_', ' ')}</span>
              </div>
              <h1 className="mt-5 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                {data.report.contractName} audit
              </h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{data.report.summary}</p>

              <dl className="mt-6 grid gap-4 border-t border-slate-200 pt-5 text-sm dark:border-white/10 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-slate-500">Risk score</dt>
                  <dd className="mt-1 font-medium">{data.report.riskScore}/100</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Audit result</dt>
                  <dd className="mt-1 font-medium">{data.report.isSecure ? 'Marked secure by this audit' : 'Review suggested fixes before deployment'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Audit date</dt>
                  <dd className="mt-1 font-medium">{new Date(data.report.auditedAt).toLocaleString()}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Contract SHA-256</dt>
                  <dd className="mt-1 break-all font-mono text-xs">{data.report.contractHash}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Report fingerprint</dt>
                  <dd className="mt-1 break-all font-mono text-xs">{data.verification.digest}</dd>
                </div>
              </dl>
            </header>

            <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#141414] sm:p-8">
              <h2 className="text-lg font-medium text-slate-900 dark:text-white">
                Findings and suggested fixes ({data.report.findings.length})
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                These are AI-generated suggestions. Review them before making changes.
              </p>
              {data.report.findings.length ? (
                <ul className="mt-5 space-y-3">
                  {data.report.findings.map((finding, index) => (
                    <li key={`${finding.title}-${index}`} className="rounded-lg border border-slate-200 p-4 dark:border-white/10">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-medium text-slate-900 dark:text-white">{finding.title}</h3>
                        <span className={`rounded border px-2 py-0.5 font-mono text-[10px] ${severityStyles[finding.severity] || severityStyles.LOW}`}>
                          {finding.severity}
                        </span>
                      </div>
                      {finding.suggestion && (
                        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                          <span className="font-medium text-slate-800 dark:text-slate-200">Suggested fix: </span>
                          {finding.suggestion}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-sm text-slate-500">No findings were included in this report.</p>
              )}
            </section>

            {data.ipfs && (
              <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#141414] sm:p-8">
                <h2 className="text-lg font-medium text-slate-900 dark:text-white">Independent copy on IPFS</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {data.ipfs.pinned
                    ? 'This exact report is stored on IPFS, so anyone can read it without relying on Solace.'
                    : 'This report has not been copied to IPFS yet. Its IPFS address is already fixed by the fingerprint on Stellar.'}
                </p>
                <dl className="mt-4 space-y-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">IPFS address (CID)</dt>
                    <dd className="mt-1 break-all font-mono text-xs">{data.ipfs.cid}</dd>
                  </div>
                </dl>
                {data.ipfs.pinned && (
                  <a
                    href={data.ipfs.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.04]"
                  >
                    Open on IPFS <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <details className="mt-4 text-xs text-slate-500">
                  <summary className="cursor-pointer font-medium text-slate-700 dark:text-slate-300">How to verify this report yourself</summary>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 leading-relaxed">
                    <li>Read the Stellar record: the Solace contract stores this report&apos;s fingerprint (SHA-256) in <code className="font-mono">contract_hash</code>.</li>
                    <li>The IPFS address above is that same SHA-256, encoded as a CIDv1 (raw). Download the file from any IPFS gateway.</li>
                    <li>Compute the SHA-256 of the downloaded bytes. It must equal the fingerprint on Stellar; any change to the report would break the match.</li>
                  </ol>
                </details>
              </section>
            )}

            <footer className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 text-xs text-slate-500 dark:border-white/10 dark:bg-[#141414]">
              <span>Source code and attack walkthroughs are not published.</span>
              {data.verification.explorerUrl && (
                <a
                  href={data.verification.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-slate-700 hover:text-accent dark:text-slate-300"
                >
                  View Stellar record <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </footer>
          </article>
        ) : null}
      </div>
    </main>
  );
}
