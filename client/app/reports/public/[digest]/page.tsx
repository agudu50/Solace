'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Fingerprint,
  Globe2,
  Link2,
  Loader2,
  Printer,
  Share2,
  ShieldCheck,
  Wrench,
} from 'lucide-react';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const EASE = [0.22, 1, 0.36, 1] as const;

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
    /** Human-readable HTML copy on IPFS, when pinned. */
    readableUrl?: string | null;
  };
}

type Sev = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
const SEVERITIES: Sev[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

const SEV: Record<Sev, { label: string; text: string; soft: string; dot: string }> = {
  CRITICAL: { label: 'Critical', text: 'text-red-600 dark:text-red-400', soft: 'bg-red-500/10', dot: 'bg-red-500' },
  HIGH: { label: 'High', text: 'text-orange-600 dark:text-orange-400', soft: 'bg-orange-500/10', dot: 'bg-orange-500' },
  MEDIUM: { label: 'Medium', text: 'text-amber-600 dark:text-amber-300', soft: 'bg-amber-400/15', dot: 'bg-amber-400' },
  LOW: { label: 'Low', text: 'text-emerald-600 dark:text-emerald-400', soft: 'bg-emerald-500/10', dot: 'bg-emerald-500' },
};

/** Risk verdicts; higher score = riskier. Same ranges as the rest of the app. */
const VERDICTS = [
  { max: 30, label: 'Secure', stroke: '#10b981', text: 'text-emerald-400', note: 'No issue blocks deployment.' },
  { max: 50, label: 'Moderate risk', stroke: '#fbbf24', text: 'text-amber-300', note: 'Fix the listed issues before going live.' },
  { max: 70, label: 'High risk', stroke: '#f97316', text: 'text-orange-400', note: 'Significant issues; do not deploy as is.' },
  { max: 100, label: 'Critical risk', stroke: '#ef4444', text: 'text-red-400', note: 'Funds or control are at direct risk. Do not deploy.' },
];
const verdictFor = (score: number) => VERDICTS.find((v) => score <= v.max) || VERDICTS[3];

const sevOf = (s: string): Sev => {
  const k = String(s).toUpperCase() as Sev;
  return SEVERITIES.includes(k) ? k : 'LOW';
};
const short = (v: string, a = 10, b = 8) => (v && v.length > a + b + 1 ? `${v.slice(0, a)}…${v.slice(-b)}` : v);

/** Circular risk dial for the dark hero band. */
function RiskDial({ score }: { score: number }) {
  const v = verdictFor(score);
  const r = 54;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  return (
    <div className="relative w-[150px] h-[150px] shrink-0" role="img" aria-label={`Risk score ${score} out of 100, ${v.label}`}>
      <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90">
        <circle cx="64" cy="64" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
        <motion.circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke={v.stroke}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - pct) }}
          transition={{ duration: 1.2, ease: EASE, delay: 0.2 }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="text-[44px] leading-none font-semibold tabular-nums tracking-tight">{score}</p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-white/50">of 100 risk</p>
        </div>
      </div>
    </div>
  );
}

function CopyChip({ copied, onCopy, label }: { copied: boolean; onCopy: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onCopy}
      aria-label={`${copied ? 'Copied' : 'Copy'} ${label}`}
      className="inline-flex items-center gap-1 h-7 px-2 rounded-full border border-slate-200 dark:border-white/10 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition cursor-pointer print:hidden"
    >
      {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

/** Numbered section heading in a document style. */
function SectionHead({ n, title, sub }: { n: string; title: string; sub?: string }) {
  return (
    <header className="flex items-baseline gap-4 pb-4 mb-6 border-b border-slate-200 dark:border-white/10">
      <span className="font-mono text-xs text-slate-400">{n}</span>
      <div>
        <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h2>
        {sub && <p className="mt-1 text-sm text-slate-500">{sub}</p>}
      </div>
    </header>
  );
}

export default function PublicAuditReportPage() {
  const params = useParams();
  const digest = typeof params.digest === 'string' ? params.digest : '';
  const [data, setData] = useState<PublishedAuditResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState('');
  const [copyError, setCopyError] = useState('');
  const [check, setCheck] = useState<{ state: 'idle' | 'running' | 'match' | 'mismatch' | 'failed'; hash?: string }>({ state: 'idle' });

  /** Downloads the IPFS copy, hashes it in the browser and compares it with the Stellar fingerprint. */
  const runCheck = async (url: string, expected: string) => {
    setCheck({ state: 'running' });
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const bytes = await res.arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      setCheck({ state: hash === expected ? 'match' : 'mismatch', hash });
    } catch {
      setCheck({ state: 'failed' });
    }
  };

  const copyValue = async (label: string, value: string) => {
    setCopied('');
    setCopyError('');
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied((c) => (c === label ? '' : c)), 1600);
    } catch {
      setCopyError(`Could not copy the ${label}. Select and copy the value manually.`);
    }
  };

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

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafaf8] dark:bg-[#0a0a0a]">
        <div className="bg-slate-950 h-[300px] animate-pulse" />
        <div className="max-w-5xl mx-auto px-4 sm:px-6 -mt-10 space-y-4 animate-pulse" aria-busy="true" aria-label="Verifying report">
          <div className="h-20 rounded-2xl bg-white dark:bg-[#141414] border border-slate-200 dark:border-white/10" />
          <div className="h-4 w-64 rounded bg-slate-200 dark:bg-white/10" />
          <p className="text-xs text-slate-500">Checking this report against its Stellar fingerprint…</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#fafaf8] dark:bg-[#0a0a0a] grid place-items-center px-4">
        <div role="alert" className="max-w-md w-full text-center">
          <span className="mx-auto grid place-items-center w-14 h-14 rounded-full bg-red-500/10 text-red-600 dark:text-red-400">
            <AlertTriangle className="w-6 h-6" />
          </span>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">This report could not be verified</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{error || 'Could not load this report.'}</p>
          <p className="mt-1 text-xs text-slate-500">Check the link, or browse the reports index to find another report.</p>
          <Link href="/reports" className="mt-6 inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-accent text-slate-950 text-sm font-semibold">
            <ArrowLeft className="w-4 h-4" /> Browse reports
          </Link>
        </div>
      </div>
    );
  }

  const { report, verification, ipfs } = data;
  const verdict = verdictFor(report.riskScore);
  const counts: Record<Sev, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  report.findings.forEach((f) => (counts[sevOf(f.severity)] += 1));
  const audited = new Date(report.auditedAt);
  const published = verification.publishedAt ? new Date(verification.publishedAt) : null;
  const fmt = (d: Date) => d.toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const typeLabel = report.auditType === 'POST_DEPLOYMENT' ? 'Post-deployment' : 'Pre-deployment';

  const proof = [
    {
      key: 'fingerprint',
      icon: Fingerprint,
      title: 'Report fingerprint',
      body: 'A SHA-256 hash of this exact report. Changing any character produces a different fingerprint.',
      value: verification.digest,
      copyLabel: 'report fingerprint',
      link: null as { href: string; text: string } | null,
      done: true,
    },
    {
      key: 'stellar',
      icon: Link2,
      title: 'Anchored on Stellar',
      body: `Recorded by the Solace contract ${short(verification.contractId, 6, 6)} on Stellar Testnet${
        published ? ` on ${published.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''
      }.`,
      value: verification.transactionHash || '',
      copyLabel: 'transaction hash',
      link: verification.explorerUrl ? { href: verification.explorerUrl, text: 'View transaction' } : null,
      done: true,
    },
    ...(ipfs
      ? [
          {
            key: 'ipfs',
            icon: Globe2,
            title: ipfs.pinned ? 'Independent copy on IPFS' : 'IPFS copy pending',
            body: ipfs.pinned
              ? 'A copy of this report is stored on IPFS, so anyone can read it even if Solace goes offline. The raw data file is the one whose fingerprint is on Stellar.'
              : 'Not pinned yet. Its IPFS address is already fixed by the fingerprint above.',
            value: ipfs.cid,
            copyLabel: 'IPFS CID',
            link: ipfs.pinned ? { href: ipfs.readableUrl || ipfs.url, text: ipfs.readableUrl ? 'Read the IPFS copy' : 'View raw data file' } : null,
            done: ipfs.pinned,
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-[#fafaf8] dark:bg-[#0a0a0a] text-slate-800 dark:text-slate-100 pb-24 md:pb-16 print:bg-white">
      {/* Hero: dark certificate band */}
      <section className="relative overflow-hidden bg-slate-950 text-white print:bg-white print:text-slate-900">
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.07] print:hidden"
          style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)', backgroundSize: '22px 22px' }}
        />
        <div aria-hidden className="absolute -top-32 -right-24 w-[420px] h-[420px] rounded-full bg-accent/10 blur-3xl print:hidden" />

        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-20 sm:pb-24">
          <div className="flex items-center justify-between gap-3 print:hidden">
            <Link href="/reports" className="inline-flex items-center gap-1.5 text-xs text-white/60 hover:text-white transition">
              <ArrowLeft className="w-3.5 h-3.5" /> All reports
            </Link>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copyValue('report link', window.location.href)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-white/15 text-xs text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                {copied === 'report link' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
                {copied === 'report link' ? 'Link copied' : 'Share'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-white/15 text-xs text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print / PDF
              </button>
            </div>
          </div>

          <div className="mt-10 sm:mt-14 flex flex-col-reverse md:flex-row md:items-center md:justify-between gap-10">
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="min-w-0 max-w-2xl">
              <p className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-accent">
                <FileText className="w-3.5 h-3.5" /> Solace security audit
              </p>
              <h1 className="mt-3 text-3xl sm:text-5xl font-semibold tracking-tight leading-[1.05] break-words">{report.contractName}</h1>
              {report.summary && <p className="mt-4 text-sm sm:text-base leading-relaxed text-white/70 print:text-slate-600">{report.summary}</p>}
              <div className="mt-6 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-emerald-400/15 text-emerald-300 text-xs font-medium print:text-emerald-700">
                  <BadgeCheck className="w-3.5 h-3.5" /> Verified on Stellar
                </span>
                <span className="inline-flex items-center h-7 px-3 rounded-full border border-white/15 text-xs text-white/70 print:text-slate-600">{typeLabel}</span>
                <span className="inline-flex items-center h-7 px-3 rounded-full border border-white/15 text-xs text-white/70 print:text-slate-600">{fmt(audited)}</span>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, ease: EASE, delay: 0.1 }}
              className="flex items-center gap-5"
            >
              <RiskDial score={report.riskScore} />
              <div>
                <p className={`text-lg font-semibold ${verdict.text}`}>{verdict.label}</p>
                <p className="mt-1 max-w-[180px] text-xs leading-relaxed text-white/60 print:text-slate-600">{verdict.note}</p>
                <p className="mt-3 text-[11px] text-white/40">Lower is safer · secure ≤ 30</p>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Severity ledger overlapping the hero */}
      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 -mt-12">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE, delay: 0.2 }}
          className="grid grid-cols-2 sm:grid-cols-5 rounded-2xl bg-white dark:bg-[#141414] border border-slate-200 dark:border-white/10 shadow-[0_20px_50px_-25px_rgba(15,23,42,0.35)] overflow-hidden"
        >
          <div className="col-span-2 sm:col-span-1 p-4 sm:p-5 border-b sm:border-b-0 sm:border-r border-slate-200 dark:border-white/10">
            <p className="text-[11px] uppercase tracking-wider text-slate-500">Findings</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">{report.findings.length}</p>
          </div>
          {SEVERITIES.map((s, i) => (
            <div
              key={s}
              className={`p-4 sm:p-5 border-slate-200 dark:border-white/10 ${i % 2 === 0 ? 'border-r' : ''} ${i < 2 ? 'border-b sm:border-b-0' : ''} ${
                i < 3 ? 'sm:border-r' : 'sm:border-r-0'
              }`}
            >
              <p className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500">
                <span className={`w-1.5 h-1.5 rounded-full ${SEV[s].dot}`} /> {SEV[s].label}
              </p>
              <p className={`mt-1 text-3xl font-semibold tabular-nums ${counts[s] ? SEV[s].text : 'text-slate-300 dark:text-white/20'}`}>{counts[s]}</p>
            </div>
          ))}
        </motion.div>
      </div>

      {/* Document body: findings and proof side by side on large screens */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-12 space-y-14">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-12 lg:gap-14 items-start">
          {/* 01 Findings */}
          <section id="findings" className="scroll-mt-24 min-w-0">
            <SectionHead
              n="01"
              title="Findings & suggested fixes"
              sub={`${report.findings.length} issue${report.findings.length === 1 ? '' : 's'}, ordered as reported.`}
            />

            <p className="mb-8 flex items-start gap-2 text-xs leading-relaxed text-amber-800 dark:text-amber-200/90">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              AI-generated suggestions, not audited patches. Confirm the root cause, test any change, and run a new audit before deploying.
            </p>

            {report.findings.length ? (
              <ol className="divide-y divide-slate-200 dark:divide-white/10">
                {report.findings.map((finding, index) => {
                  const s = SEV[sevOf(finding.severity)];
                  return (
                    <motion.li
                      key={`${finding.title}-${index}`}
                      initial={{ opacity: 0, y: 8 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, margin: '-40px' }}
                      transition={{ duration: 0.45, ease: EASE }}
                      className="py-7 first:pt-0 grid grid-cols-[auto_1fr] gap-x-5 sm:gap-x-7"
                    >
                      <span className={`font-mono text-3xl sm:text-4xl font-semibold leading-none tabular-nums ${s.text}`}>
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <span className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${s.soft} ${s.text}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} /> {s.label}
                        </span>
                        <h3 className="mt-2.5 text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-white break-words">{finding.title}</h3>
                        {finding.suggestion && (
                          <div className="mt-4 rounded-xl border border-dashed border-slate-300 dark:border-white/15 p-4">
                            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                              <Wrench className="w-3.5 h-3.5" /> Recommended fix
                            </p>
                            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 dark:text-slate-300">{finding.suggestion}</p>
                          </div>
                        )}
                      </div>
                    </motion.li>
                  );
                })}
              </ol>
            ) : (
              <p className="py-10 text-center text-sm text-emerald-700 dark:text-emerald-400">No findings were included in this report.</p>
            )}
          </section>

          {/* 02 Proof of record */}
          <section id="proof" className="scroll-mt-24 min-w-0">
            <SectionHead
              n="02"
              title="Proof of record"
              sub="Stellar proves this report has not been changed since it was published; IPFS keeps a copy online that does not depend on Solace."
            />

            <ol className="relative">
              {proof.map((step, i) => {
                const Icon = step.icon;
                const last = i === proof.length - 1;
                return (
                  <li key={step.key} className="relative grid grid-cols-[auto_1fr] gap-x-5 pb-10 last:pb-0">
                    {!last && <span aria-hidden className="absolute left-[19px] top-11 bottom-1 w-px bg-slate-200 dark:bg-white/10" />}
                    <span
                      className={`relative z-10 grid place-items-center w-10 h-10 rounded-full ${
                        step.done ? 'bg-accent text-slate-950' : 'bg-slate-100 dark:bg-white/[0.06] text-slate-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 pt-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-base font-semibold text-slate-900 dark:text-white">{step.title}</h3>
                        {step.value && (
                          <CopyChip label={step.copyLabel} copied={copied === step.copyLabel} onCopy={() => copyValue(step.copyLabel, step.value)} />
                        )}
                      </div>
                      <p className="mt-1 text-sm text-slate-500">{step.body}</p>
                      {step.value ? (
                        <p className="mt-3 break-all font-mono text-[12px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-100/70 dark:bg-white/[0.04] rounded-lg px-3 py-2">
                          {step.value}
                        </p>
                      ) : (
                        <p className="mt-3 text-xs text-slate-400">Transaction hash unavailable.</p>
                      )}
                      {step.link && (
                        <a
                          href={step.link.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-slate-900 dark:text-white underline decoration-accent decoration-2 underline-offset-4 hover:decoration-slate-900 dark:hover:decoration-white transition print:hidden"
                        >
                          {step.link.text} <ArrowUpRight className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {step.key === 'ipfs' && ipfs?.pinned && ipfs.readableUrl && (
                        <a
                          href={ipfs.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 ml-5 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white transition print:hidden"
                        >
                          Raw data file <ArrowUpRight className="w-3 h-3" />
                        </a>
                      )}
                      {step.key === 'ipfs' && ipfs?.pinned && (
                        <div className="mt-4 rounded-xl bg-slate-100/70 dark:bg-white/[0.04] p-4 print:hidden">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="text-sm text-slate-600 dark:text-slate-300">
                              Check that the IPFS copy matches the Stellar record, right in your browser.
                            </p>
                            <button
                              type="button"
                              onClick={() => runCheck(ipfs.url, verification.digest)}
                              disabled={check.state === 'running'}
                              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-accent text-slate-950 text-xs font-semibold hover:brightness-95 disabled:opacity-60 transition cursor-pointer"
                            >
                              {check.state === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                              {check.state === 'running' ? 'Checking…' : check.state === 'idle' ? 'Check authenticity' : 'Check again'}
                            </button>
                          </div>
                          {check.state === 'match' && (
                            <p role="status" className="mt-3 flex items-start gap-2 text-sm text-emerald-700 dark:text-emerald-400">
                              <BadgeCheck className="w-4 h-4 mt-0.5 shrink-0" />
                              Authentic. The IPFS copy is identical to the report recorded on Stellar, so it has not been changed since publishing.
                            </p>
                          )}
                          {check.state === 'mismatch' && (
                            <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
                              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                              Does not match. The file at this address differs from the Stellar record; do not trust it.
                            </p>
                          )}
                          {check.state === 'failed' && (
                            <p role="status" className="mt-3 flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                              Could not reach the IPFS gateway right now. Try again in a moment.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="mt-8 grid gap-y-1 text-xs">
              <div className="flex justify-between gap-3 py-2 border-b border-slate-200 dark:border-white/10">
                <span className="text-slate-500">Contract SHA-256</span>
                <span className="inline-flex items-center gap-2 font-mono text-slate-700 dark:text-slate-300" title={report.contractHash}>
                  {short(report.contractHash, 8, 6)}
                  <button
                    type="button"
                    onClick={() => copyValue('contract hash', report.contractHash)}
                    aria-label="Copy contract hash"
                    className="text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer print:hidden"
                  >
                    {copied === 'contract hash' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </span>
              </div>
              <div className="flex justify-between gap-3 py-2 border-b border-slate-200 dark:border-white/10">
                <span className="text-slate-500">Solace contract</span>
                <span className="font-mono text-slate-700 dark:text-slate-300" title={verification.contractId}>
                  {short(verification.contractId, 8, 6)}
                </span>
              </div>
            </div>
            {copyError && (
              <p role="status" className="mt-3 text-xs text-red-600 dark:text-red-400">
                {copyError}
              </p>
            )}
          </section>
        </div>

          {/* 03 Verify */}
          <section id="verify" className="scroll-mt-24">
            <details
              className="group rounded-2xl bg-slate-950 text-white p-6 sm:p-8 print:bg-white print:text-slate-900 print:border print:border-slate-200"
              open
            >
              <summary className="flex items-center justify-between gap-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <span>
                  <span className="font-mono text-xs text-white/40">03</span>
                  <span className="ml-4 text-xl font-semibold tracking-tight">Verify it yourself</span>
                </span>
                <ChevronDown className="w-5 h-5 text-white/50 transition-transform group-open:rotate-180 print:hidden" />
              </summary>
              <ol className="mt-6 grid sm:grid-cols-3 gap-6">
                {[
                  ['Open the Stellar record', 'Confirm the transaction stores this report fingerprint.'],
                  ['Download from IPFS', 'Fetch the report by its CID from any IPFS gateway.'],
                  ['Hash it with SHA-256', 'The result must exactly match the fingerprint on Stellar.'],
                ].map(([title, body], i) => (
                  <li key={title}>
                    <span className="grid place-items-center w-8 h-8 rounded-full bg-accent text-slate-950 text-sm font-semibold">{i + 1}</span>
                    <p className="mt-3 text-sm font-semibold">{title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-white/60 print:text-slate-600">{body}</p>
                  </li>
                ))}
              </ol>
            </details>
          </section>

          <p className="pt-2 text-[11px] leading-relaxed text-slate-500">
            Source code and attack walkthroughs are not published. AI-generated fixes are suggestions only; validate any change independently.
          </p>
      </div>
    </div>
  );
}
