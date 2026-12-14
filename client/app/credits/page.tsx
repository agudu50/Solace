'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Coins,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  X,
  CheckCircle2,
  XCircle,
  MinusCircle,
  MessageSquareWarning,
} from 'lucide-react';
import { fetchUserCreditHistory, type CreditHistory } from '../../utils/solaceService';
import { useWallet } from '../../context/WalletContext';
import PricingModal from '../../components/pricing/PricingModal';
import { openReportIssue } from '../../components/layout/ReportIssueDialog';

/* ------------------------------------------------------------------ */
/* Data                                                                 */
/* ------------------------------------------------------------------ */

type Kind = 'purchase' | 'grant' | 'audit';
type Filter = 'all' | Kind;

interface LedgerRow {
  id: string;
  kind: Kind;
  at: number;
  title: string;
  detail: string;
  credits: number; // signed
  xlm: number | null;
  href?: string;
  external?: boolean;
  ref?: string; // full reference (tx hash / contract hash) for copying
  refLabel?: string;
  balanceAfter: number;
  status: 'SUCCESS' | 'FAILED' | 'CANCELLED';
  /** Extra facts shown in the details panel. */
  info: {
    packageName?: string;
    stage?: string;
    error?: string;
    reason?: string;
    actor?: string | null;
    txHash?: string | null;
    contractHash?: string;
    explorerUrl?: string;
    serverStatus?: string;
  };
}

const KIND_META: Record<Kind, { label: string; plural: string; icon: React.ElementType; tile: string }> = {
  purchase: {
    label: 'Purchase',
    plural: 'Purchases',
    icon: Coins,
    tile: 'bg-accent/20 text-amber-700 dark:text-accent',
  },
  grant: {
    label: 'Admin grant',
    plural: 'Admin grants',
    icon: ShieldCheck,
    tile: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  },
  audit: {
    label: 'Audit',
    plural: 'Audits',
    icon: FileCode,
    tile: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
  },
};

const AUDIT_PRICE_XLM = 10;

function buildRows(h: CreditHistory | null, available: number): LedgerRow[] {
  if (!h) return [];
  const raw: Omit<LedgerRow, 'balanceAfter'>[] = [];
  const STAGE: Record<string, string> = { BUILD: 'preparing the transaction', SIGN: 'signing in your wallet', SUBMIT: 'submitting to Stellar', UNKNOWN: 'processing' };
  for (const p of h.purchases || []) {
    raw.push({
      id: `p-${p.id}`,
      kind: 'purchase',
      at: Date.parse(p.timestamp) || 0,
      title: `${p.packageName || 'Credit'} bundle`,
      detail: `${p.creditsGranted} credits · ${p.priceXLM} XLM`,
      credits: p.creditsGranted ?? 0,
      xlm: typeof p.priceXLM === 'number' ? p.priceXLM : null,
      href: p.explorerUrl || (p.txHash ? `https://stellar.expert/explorer/testnet/tx/${p.txHash}` : undefined),
      external: true,
      ref: p.txHash,
      refLabel: p.txHash ? `${p.txHash.slice(0, 6)}…${p.txHash.slice(-4)}` : undefined,
      status: 'SUCCESS',
      info: { packageName: p.packageName, txHash: p.txHash, explorerUrl: p.explorerUrl, serverStatus: p.status },
    });
  }
  for (const f of h.failedPurchases || []) {
    raw.push({
      id: `f-${f.id}`,
      kind: 'purchase',
      at: Date.parse(f.timestamp) || 0,
      title: `${f.packageName || 'Credit'} bundle`,
      detail: f.status === 'CANCELLED' ? 'Cancelled in wallet · not charged' : `Failed while ${STAGE[f.stage] || 'processing'}`,
      credits: 0,
      xlm: null,
      ref: f.txHash || undefined,
      refLabel: f.txHash ? `${f.txHash.slice(0, 6)}…${f.txHash.slice(-4)}` : undefined,
      status: f.status === 'CANCELLED' ? 'CANCELLED' : 'FAILED',
      info: { packageName: f.packageName, stage: STAGE[f.stage] || f.stage, error: f.error, txHash: f.txHash },
    });
  }
  for (const a of h.adjustments || []) {
    raw.push({
      id: `g-${a.id}`,
      kind: 'grant',
      at: Date.parse(a.timestamp) || 0,
      title: a.credits >= 0 ? 'Credits added by admin' : 'Credits removed by admin',
      detail: a.reason || 'No reason given',
      credits: a.credits,
      xlm: null,
      status: 'SUCCESS',
      info: { reason: a.reason, actor: a.actor },
    });
  }
  for (const c of h.consumptions || []) {
    raw.push({
      id: `c-${c.id}`,
      kind: 'audit',
      at: Date.parse(c.timestamp) || 0,
      title: 'Contract audit',
      detail: 'Multi-model AI analysis',
      credits: -1,
      xlm: null,
      href: c.contractHash ? `/reports?hash=${c.contractHash}` : undefined,
      ref: c.contractHash,
      refLabel: c.contractHash ? `#${c.contractHash.slice(0, 8)}` : undefined,
      status: 'SUCCESS',
      info: { contractHash: c.contractHash },
    });
  }

  // Running balance, oldest first. Anchor to today's real balance so any credits
  // that predate this history (or were trimmed from it) show up as an opening balance.
  const asc = raw.sort((x, y) => x.at - y.at);
  const net = asc.reduce((n, r) => n + r.credits, 0);
  let running = Math.max(0, available - net);
  const withBalance = asc.map((r) => {
    running = Math.max(0, running + r.credits);
    return { ...r, balanceAfter: running };
  });
  return withBalance.reverse();
}

const fullDate = (ms: number) =>
  ms
    ? new Date(ms).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

function relTime(ms: number) {
  if (!ms) return '—';
  const diff = Date.now() - ms;
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const monthKey = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

function downloadCsv(rows: LedgerRow[]) {
  const esc = (v: string | number | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['Date', 'Type', 'Description', 'Detail', 'Credits', 'Balance after', 'XLM', 'Reference'].map(esc).join(','),
    ...rows.map((r) =>
      [new Date(r.at).toISOString(), KIND_META[r.kind].label, r.title, r.detail, r.credits, r.balanceAfter, r.xlm ?? '', r.ref ?? '']
        .map(esc)
        .join(',')
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `solace-credit-history-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------ */
/* Balance chart: step area of the running balance, with hover          */
/* ------------------------------------------------------------------ */

function BalanceChart({ rows, available }: { rows: LedgerRow[]; available: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const pts = useMemo(() => {
    const asc = rows.filter((r) => r.status === 'SUCCESS').sort((a, b) => a.at - b.at);
    if (!asc.length) return [];
    const opening = asc[0].balanceAfter - asc[0].credits;
    const start = asc[0].at - 1;
    return [{ at: start, balance: opening, row: null as LedgerRow | null }, ...asc.map((r) => ({ at: r.at, balance: r.balanceAfter, row: r })), { at: Date.now(), balance: available, row: null }];
  }, [rows, available]);

  if (pts.length < 2) {
    return (
      <div className="h-36 rounded-2xl border border-dashed border-slate-200 dark:border-white/10 grid place-items-center text-xs text-slate-500">
        Your balance over time appears after your first transaction
      </div>
    );
  }

  const t0 = pts[0].at;
  const t1 = Math.max(pts[pts.length - 1].at, t0 + 1);
  const maxB = Math.max(1, ...pts.map((p) => p.balance));
  const yMax = Math.ceil(maxB * 1.15);
  const x = (t: number) => ((t - t0) / (t1 - t0)) * 100;
  const y = (b: number) => 100 - (b / yMax) * 100;

  // Step-after path in a 100×100 box; strokes use non-scaling-stroke so they stay 2px.
  let line = `M ${x(pts[0].at)} ${y(pts[0].balance)}`;
  for (let i = 1; i < pts.length; i++) {
    line += ` H ${x(pts[i].at)} V ${y(pts[i].balance)}`;
  }
  const area = `${line} V 100 H ${x(pts[0].at)} Z`;
  const events = pts.filter((p) => p.row);

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const pct = ((e.clientX - box.left) / box.width) * 100;
    let best = 0;
    let bestD = Infinity;
    events.forEach((p, i) => {
      const d = Math.abs(x(p.at) - pct);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHover(events.length ? best : null);
  };

  const h = hover !== null ? events[hover] : null;
  const ticks = [0, Math.round(yMax / 2), yMax];

  return (
    <div className="relative">
      <div className="flex">
        {/* Y axis labels */}
        <div className="relative w-7 shrink-0 h-40 font-mono text-[10px] text-slate-400">
          {ticks.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2" style={{ top: `${y(t)}%` }}>
              {t}
            </span>
          ))}
        </div>

        <div
          ref={boxRef}
          className="relative flex-1 h-40 cursor-crosshair"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
          role="img"
          aria-label={`Credit balance over time, currently ${available}`}
        >
          {/* Recessive grid */}
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-slate-200/70 dark:border-white/[0.06]" style={{ top: `${y(t)}%` }} />
          ))}

          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full overflow-visible" aria-hidden>
            <defs>
              <linearGradient id="bal-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgb(253 218 36)" stopOpacity="0.38" />
                <stop offset="100%" stopColor="rgb(253 218 36)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={area} fill="url(#bal-fill)" />
            <path d={line} fill="none" className="stroke-[#d4b10c] dark:stroke-[#fdda24]" strokeWidth="2.25" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>

          {/* Event markers (HTML so they stay round at any aspect ratio) */}
          {events.map((p, i) => (
            <span
              key={p.row!.id}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white dark:ring-[#141414] transition-all ${
                hover === i ? 'w-3 h-3' : 'w-2 h-2'
              } ${p.row!.credits > 0 ? 'bg-accent shadow-[inset_0_0_0_1px_rgba(161,122,0,0.55)]' : 'bg-slate-400 dark:bg-slate-500'}`}
              style={{ left: `${x(p.at)}%`, top: `${y(p.balance)}%` }}
            />
          ))}

          {/* Crosshair + tooltip */}
          {h && (
            <>
              <div className="absolute top-0 bottom-0 w-px bg-slate-300 dark:bg-white/20 pointer-events-none" style={{ left: `${x(h.at)}%` }} />
              <div
                className="absolute z-10 -translate-y-full pointer-events-none"
                style={{
                  left: `${x(h.at)}%`,
                  top: `${y(h.balance)}%`,
                  transform: `translate(${x(h.at) > 70 ? '-100%' : x(h.at) < 20 ? '0%' : '-50%'}, calc(-100% - 10px))`,
                }}
              >
                <div className="min-w-[160px] rounded-xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#1a1a1a]/95 backdrop-blur px-3 py-2 shadow-lg">
                  <p className="text-[10px] text-slate-500">{fullDate(h.at)}</p>
                  <p className="mt-0.5 text-xs font-medium text-slate-900 dark:text-white">{h.row!.title}</p>
                  <div className="mt-1.5 flex items-center justify-between gap-4 text-[11px]">
                    <span className={h.row!.credits > 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-600 dark:text-slate-300 font-semibold'}>
                      {h.row!.credits > 0 ? '+' : ''}
                      {h.row!.credits} credits
                    </span>
                    <span className="text-slate-500">
                      Balance <span className="font-semibold text-slate-900 dark:text-white tabular-nums">{h.balance}</span>
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="mt-2 ml-7 flex justify-between font-mono text-[10px] text-slate-400">
        <span>{new Date(t0).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                         */
/* ------------------------------------------------------------------ */

function CopyRef({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch (_) {}
      }}
      title={`Copy ${value}`}
      aria-label={`Copy reference ${value}`}
      className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md font-mono text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition cursor-pointer"
    >
      {label}
      {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 opacity-60" />}
    </button>
  );
}

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#141414] shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}>
      {children}
    </section>
  );
}

function StatusBadge({ status, small = false }: { status: LedgerRow['status']; small?: boolean }) {
  const map = {
    SUCCESS: { label: 'Successful', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 },
    FAILED: { label: 'Failed', cls: 'bg-red-500/10 text-red-600 dark:text-red-400', Icon: XCircle },
    CANCELLED: { label: 'Cancelled', cls: 'bg-slate-500/10 text-slate-600 dark:text-slate-300', Icon: MinusCircle },
  }[status];
  const { Icon } = map;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-medium ${map.cls} ${small ? 'h-5 px-1.5 text-[10px]' : 'h-7 px-2.5 text-xs'}`}>
      <Icon className={small ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      {map.label}
    </span>
  );
}

const longDate = (ms: number) =>
  ms
    ? new Date(ms).toLocaleString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        timeZoneName: 'short',
      })
    : '—';

/**
 * Side panel with everything about one transaction: exact time, outcome, amounts,
 * balance before/after and on-chain references. Failed purchases get a one-click
 * report to the admins, pre-filled with the details they need to investigate.
 */
function TransactionDrawer({ row, wallet, onClose }: { row: LedgerRow | null; wallet: string; onClose: () => void }) {
  useEffect(() => {
    if (!row) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [row, onClose]);

  if (!row) return null;
  const meta = KIND_META[row.kind];
  const Icon = meta.icon;
  const ok = row.status === 'SUCCESS';
  const before = row.balanceAfter - (ok ? row.credits : 0);

  const facts: { k: string; v: React.ReactNode }[] = [
    { k: 'Date & time', v: longDate(row.at) },
    { k: 'Type', v: meta.label },
    { k: 'Status', v: <StatusBadge status={row.status} small /> },
  ];
  if (row.kind === 'purchase') {
    facts.push({ k: 'Bundle', v: row.info.packageName || '—' });
    if (ok) facts.push({ k: 'Amount paid', v: row.xlm !== null ? `${row.xlm} XLM` : '—' });
    if (ok && row.xlm && row.credits) facts.push({ k: 'Price per credit', v: `${Math.round((row.xlm / row.credits) * 100) / 100} XLM` });
    if (!ok && row.info.stage) facts.push({ k: 'Stopped while', v: row.info.stage });
    if (!ok && row.info.error) facts.push({ k: 'Error', v: <span className="break-words [overflow-wrap:anywhere]">{row.info.error}</span> });
    facts.push({ k: 'Network', v: 'Stellar Testnet' });
  }
  if (row.kind === 'grant') {
    facts.push({ k: 'Reason', v: row.info.reason || 'No reason given' });
    if (row.info.actor) facts.push({ k: 'Granted by', v: <span className="font-mono text-xs">{row.info.actor.slice(0, 6)}…{row.info.actor.slice(-6)}</span> });
  }
  facts.push({
    k: 'Balance',
    v: ok ? (
      <span className="tabular-nums">
        {before} → <span className="font-semibold text-slate-900 dark:text-white">{row.balanceAfter}</span> credits
      </span>
    ) : (
      <span>Unchanged</span>
    ),
  });
  facts.push({ k: 'Wallet', v: <CopyRef value={wallet} label={`${wallet.slice(0, 6)}…${wallet.slice(-6)}`} /> });
  if (row.info.txHash) facts.push({ k: 'Transaction', v: <CopyRef value={row.info.txHash} label={`${row.info.txHash.slice(0, 8)}…${row.info.txHash.slice(-6)}`} /> });
  if (row.info.contractHash) facts.push({ k: 'Contract hash', v: <CopyRef value={row.info.contractHash} label={`#${row.info.contractHash.slice(0, 10)}…`} /> });

  const report = () => {
    const lines = [
      `Type: ${meta.label}`,
      `Status: ${row.status}`,
      `Time: ${new Date(row.at).toISOString()}`,
      row.info.packageName ? `Bundle: ${row.info.packageName}` : '',
      row.xlm !== null ? `Amount: ${row.xlm} XLM` : '',
      row.info.stage ? `Stage: ${row.info.stage}` : '',
      row.info.error ? `Error: ${row.info.error}` : '',
      row.info.txHash ? `Tx: ${row.info.txHash}` : '',
      `Wallet: ${wallet}`,
      `Ledger id: ${row.id}`,
    ].filter(Boolean);
    onClose(); // the report dialog sits below this panel in the stacking order
    openReportIssue({
      kind: 'payment',
      title: ok ? `Problem with ${row.title.toLowerCase()} purchase` : `Failed purchase: ${row.title}`,
      description: ok
        ? ''
        : 'My purchase did not complete. If any XLM left my wallet, please check the transaction and credit my account.',
      context: lines.join('\n'),
    });
  };

  return (
    <div className="fixed inset-0 z-[115] flex justify-end" role="dialog" aria-modal="true" aria-labelledby="tx-title">
      <button type="button" aria-label="Close details" onClick={onClose} className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px] cursor-default" />
      <div className="relative h-full w-full sm:max-w-md bg-white dark:bg-[#141414] border-l border-slate-200 dark:border-white/10 shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
        <div className="flex items-start justify-between gap-3 px-6 pt-6">
          <span className={`grid place-items-center w-11 h-11 rounded-2xl ${meta.tile}`}>
            <Icon className="w-5 h-5" />
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid place-items-center w-9 h-9 rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <p className="text-xs text-slate-500">{meta.label}</p>
          <h2 id="tx-title" className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-white">{row.title}</h2>
          <div className="mt-4 flex items-end justify-between gap-3">
            <p className={`text-4xl font-semibold tracking-tight tabular-nums ${!ok ? 'text-slate-400' : row.credits > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-white'}`}>
              {!ok ? '0' : `${row.credits > 0 ? '+' : '−'}${Math.abs(row.credits)}`}
              <span className="ml-1.5 text-sm font-normal text-slate-500">credits</span>
            </p>
            <StatusBadge status={row.status} />
          </div>
          {!ok && (
            <p className="mt-3 rounded-2xl bg-red-50 dark:bg-red-500/10 px-4 py-3 text-[13px] text-red-700 dark:text-red-300 leading-relaxed">
              {row.status === 'CANCELLED'
                ? 'You cancelled this purchase in your wallet. Nothing was charged and no credits were added.'
                : 'This purchase did not complete and no credits were added. If XLM left your wallet, report it below and an admin will check the transaction on Stellar and credit you.'}
            </p>
          )}
        </div>

        <dl className="mt-5 mx-6 flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.06] text-[13px]">
          {facts.map((f) => (
            <div key={f.k} className="py-3 flex items-start justify-between gap-4">
              <dt className="text-slate-500 shrink-0">{f.k}</dt>
              <dd className="text-right text-slate-800 dark:text-slate-200 min-w-0">{f.v}</dd>
            </div>
          ))}
        </dl>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-white/10 space-y-2">
          {row.kind === 'purchase' && row.info.explorerUrl && ok && (
            <a
              href={row.info.explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-11 rounded-xl border border-slate-200 dark:border-white/10 inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition"
            >
              View on Stellar Expert <ExternalLink className="w-4 h-4" />
            </a>
          )}
          {row.kind === 'audit' && row.href && (
            <Link
              href={row.href}
              className="w-full h-11 rounded-xl border border-slate-200 dark:border-white/10 inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition"
            >
              Open audit report <ArrowUpRight className="w-4 h-4" />
            </Link>
          )}
          {row.status === 'FAILED' ? (
            <button
              type="button"
              onClick={report}
              className="w-full h-11 rounded-xl bg-accent hover:bg-accent-hover text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <MessageSquareWarning className="w-4 h-4" /> Report to admin
            </button>
          ) : (
            <button
              type="button"
              onClick={report}
              className="w-full h-10 rounded-xl text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-white/[0.04] inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <MessageSquareWarning className="w-3.5 h-3.5" /> Report a problem with this transaction
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export default function CreditHistoryPage() {
  const router = useRouter();
  const { walletKey, user, sessionLoading } = useWallet();
  const address = walletKey || user?.address || '';
  const [history, setHistory] = useState<CreditHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [showPricing, setShowPricing] = useState(false);
  const [flash, setFlash] = useState(false);
  const [selected, setSelected] = useState<LedgerRow | null>(null);

  useEffect(() => {
    if (!sessionLoading && !walletKey && !user) router.replace('/login?redirect=/credits');
  }, [sessionLoading, walletKey, user, router]);

  const load = useCallback(async () => {
    if (!address) return;
    try {
      setHistory(await fetchUserCreditHistory(address));
    } finally {
      setLoading(false);
    }
  }, [address]);

  useEffect(() => {
    load();
  }, [load]);

  // Live: admin grants, purchases and audits elsewhere refresh this page.
  useEffect(() => {
    const onCredits = () => {
      load();
      setFlash(true);
      setTimeout(() => setFlash(false), 1200);
    };
    window.addEventListener('solace-credits-updated', onCredits);
    return () => window.removeEventListener('solace-credits-updated', onCredits);
  }, [load]);

  const available = history?.balance?.availableCredits ?? user?.availableCredits ?? 0;
  const rows = useMemo(() => buildRows(history, available), [history, available]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      purchase: rows.filter((r) => r.kind === 'purchase').length,
      grant: rows.filter((r) => r.kind === 'grant').length,
      audit: rows.filter((r) => r.kind === 'audit').length,
    }),
    [rows]
  );

  const totals = useMemo(() => {
    const t = { xlm: 0, bought: 0, granted: 0, spent: 0, lastPurchase: 0 };
    for (const r of rows) {
      if (r.status !== 'SUCCESS') continue;
      if (r.kind === 'purchase') {
        t.bought += r.credits;
        t.xlm += r.xlm ?? 0;
        t.lastPurchase = Math.max(t.lastPurchase, r.at);
      } else if (r.kind === 'grant') t.granted += r.credits;
      else t.spent += 1;
    }
    return t;
  }, [rows]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (filter === 'all' || r.kind === filter) &&
        (!q || `${r.title} ${r.detail} ${r.ref ?? ''} ${KIND_META[r.kind].label}`.toLowerCase().includes(q))
    );
  }, [rows, filter, query]);

  const groups = useMemo(() => {
    const map = new Map<string, LedgerRow[]>();
    for (const r of visible) {
      const k = monthKey(r.at);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    }
    return [...map.entries()];
  }, [visible]);

  if (sessionLoading || !address) {
    return <div className="min-h-[60vh] grid place-items-center text-xs text-slate-500">Loading credit history…</div>;
  }

  const totalIn = totals.bought + Math.max(0, totals.granted);
  const flowMax = Math.max(1, totalIn, totals.spent);
  const costPerAudit = totals.bought ? Math.round((totals.xlm / totals.bought) * 10) / 10 : AUDIT_PRICE_XLM;
  const low = available <= 1;

  return (
    <div className="w-full min-h-screen bg-[#f5f5f3] dark:bg-[#0b0b0b] text-slate-800 dark:text-slate-100 pb-24 md:pb-12">
      <main className="w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 space-y-4 sm:space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="min-w-0">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Dashboard
            </Link>
            <h1 className="mt-3 text-[28px] sm:text-[32px] font-semibold tracking-tight text-slate-900 dark:text-white">Credits</h1>
            <p className="mt-1 text-sm text-slate-500 max-w-md">Your balance, where it came from, and every credit you&apos;ve spent.</p>
          </div>
          <div data-tour="credit-actions" className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadCsv(visible)}
              disabled={!visible.length}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141414] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-white/20 transition disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-4 h-4" /> Export
            </button>
            <button
              type="button"
              onClick={() => setShowPricing(true)}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Buy credits
            </button>
          </div>
        </div>

        {/* Hero: balance + chart | flow */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          <Card className="lg:col-span-8 p-5 sm:p-7">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500">Available balance</p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span
                    className={`text-5xl sm:text-6xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white transition-colors ${
                      flash ? 'text-amber-600 dark:text-accent' : ''
                    }`}
                  >
                    {available}
                  </span>
                  <span className="text-sm text-slate-500">{available === 1 ? 'credit' : 'credits'}</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Enough for <span className="font-medium text-slate-800 dark:text-slate-200">{available} audit{available === 1 ? '' : 's'}</span> ·
                  worth ≈ {available * costPerAudit} XLM · never expires
                </p>
              </div>
              {low ? (
                <button
                  type="button"
                  onClick={() => setShowPricing(true)}
                  className="self-start inline-flex items-center gap-2 h-9 px-3 rounded-full bg-accent/20 text-amber-900 dark:text-accent text-xs font-semibold hover:bg-accent/30 transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Running low: top up
                </button>
              ) : (
                <span className="self-start inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[11px] font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Live
                </span>
              )}
            </div>

            <div className="mt-6">
              {loading ? <div className="h-40 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" /> : <BalanceChart rows={rows} available={available} />}
            </div>
          </Card>

          <Card className="lg:col-span-4 p-5 sm:p-6 flex flex-col">
            <p className="text-xs font-medium text-slate-500">Credit flow</p>

            <div className="mt-4 space-y-4">
              {/* In */}
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-300">In</span>
                  <span className="tabular-nums font-semibold text-slate-900 dark:text-white">+{totalIn}</span>
                </div>
                <div className="mt-1.5 flex gap-[2px] h-2.5 rounded-full overflow-hidden bg-slate-100 dark:bg-white/[0.06]">
                  {totals.bought > 0 && <div className="h-full bg-accent shadow-[inset_0_0_0_1px_rgba(161,122,0,0.45)] dark:shadow-none rounded-l-full" style={{ width: `${(totals.bought / flowMax) * 100}%` }} title={`Bought: ${totals.bought}`} />}
                  {totals.granted > 0 && <div className="h-full bg-violet-500 dark:bg-violet-600 rounded-r-full" style={{ width: `${(totals.granted / flowMax) * 100}%` }} title={`Admin grants: ${totals.granted}`} />}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-accent shadow-[inset_0_0_0_1px_rgba(161,122,0,0.55)] dark:shadow-none" /> Bought {totals.bought}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-violet-500 dark:bg-violet-600" /> Admin grants {totals.granted}
                  </span>
                </div>
              </div>

              {/* Out */}
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-300">Out</span>
                  <span className="tabular-nums font-semibold text-slate-900 dark:text-white">−{totals.spent}</span>
                </div>
                <div className="mt-1.5 h-2.5 rounded-full overflow-hidden bg-slate-100 dark:bg-white/[0.06]">
                  {totals.spent > 0 && <div className="h-full bg-slate-500 dark:bg-slate-400 rounded-full" style={{ width: `${(totals.spent / flowMax) * 100}%` }} title={`Audits: ${totals.spent}`} />}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {totals.spent} audit{totals.spent === 1 ? '' : 's'} run
                </p>
              </div>
            </div>

            <dl className="mt-auto pt-5 grid grid-cols-2 gap-3">
              {[
                { k: 'Total paid', v: `${totals.xlm} XLM` },
                { k: 'Cost per audit', v: `${costPerAudit} XLM` },
                { k: 'Last purchase', v: totals.lastPurchase ? relTime(totals.lastPurchase) : '—' },
                { k: 'Transactions', v: rows.length },
              ].map((s) => (
                <div key={s.k} className="rounded-2xl bg-slate-50 dark:bg-white/[0.03] px-3 py-2.5">
                  <dt className="text-[10px] text-slate-500">{s.k}</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-white truncate">{s.v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>

        {/* Ledger */}
        <Card className="overflow-hidden">
          <div className="px-5 sm:px-6 pt-5 pb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between border-b border-slate-200/80 dark:border-white/[0.07]">
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-white">Transactions</h2>
              <p className="text-[11px] text-slate-500">Newest first · balance shown after each change</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
              <div role="tablist" aria-label="Filter transactions" className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] overflow-x-auto scrollbar-none">
                {(['all', 'purchase', 'grant', 'audit'] as Filter[]).map((id) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={filter === id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={`shrink-0 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                      filter === id
                        ? 'bg-white dark:bg-[#232323] text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {id === 'all' ? 'All' : KIND_META[id].plural}
                    <span className="tabular-nums text-[10px] text-slate-400">{counts[id]}</span>
                  </button>
                ))}
              </div>
              <label className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search hash or bundle"
                  aria-label="Search transactions"
                  className="h-9 w-full sm:w-52 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-transparent text-xs placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
              </label>
            </div>
          </div>

          {loading ? (
            <div className="p-5 space-y-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-2xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="py-16 text-center px-6">
              <span className="mx-auto grid place-items-center w-11 h-11 rounded-2xl bg-slate-100 dark:bg-white/[0.05]">
                <Coins className="w-5 h-5 text-slate-400" />
              </span>
              <p className="mt-3 text-sm font-medium text-slate-900 dark:text-white">{rows.length ? 'No matching transactions' : 'No transactions yet'}</p>
              <p className="mt-1 text-xs text-slate-500">
                {rows.length ? 'Try another filter or search term.' : 'Purchases, admin grants and audits will appear here as they happen.'}
              </p>
            </div>
          ) : (
            <div>
              {groups.map(([month, items]) => {
                const net = items.reduce((n, r) => n + r.credits, 0);
                return (
                  <div key={month}>
                    <div className="sticky top-0 z-[1] px-5 sm:px-6 py-2 flex items-center justify-between bg-slate-50/95 dark:bg-[#171717]/95 backdrop-blur text-[11px] border-b border-slate-200/70 dark:border-white/[0.05]">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">{month}</span>
                      <span className="tabular-nums text-slate-500">
                        Net {net > 0 ? '+' : ''}
                        {net} credits
                      </span>
                    </div>
                    <ul className="divide-y divide-slate-100 dark:divide-white/[0.05]">
                      {items.map((r) => {
                        const meta = KIND_META[r.kind];
                        const Icon = meta.icon;
                        const positive = r.credits > 0;
                        return (
                          <li
                            key={r.id}
                            role="button"
                            tabIndex={0}
                            aria-label={`${r.title}, ${r.status.toLowerCase()}. View details`}
                            onClick={() => setSelected(r)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelected(r);
                              }
                            }}
                            className="group px-5 sm:px-6 py-3.5 flex items-center gap-3 sm:gap-4 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] focus-visible:outline-none focus-visible:bg-slate-50 dark:focus-visible:bg-white/[0.04] transition-colors cursor-pointer"
                          >
                            <span className={`grid place-items-center w-10 h-10 rounded-2xl shrink-0 ${meta.tile}`}>
                              <Icon className="w-[18px] h-[18px]" />
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{r.title}</p>
                                <span className="hidden sm:inline text-[10px] text-slate-400">{meta.label}</span>
                                {r.status !== 'SUCCESS' && <StatusBadge status={r.status} small />}
                              </div>
                              <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                                <time title={fullDate(r.at)}>{relTime(r.at)}</time> · {r.detail}
                              </p>
                            </div>

                            <div className="hidden md:flex items-center gap-0.5 w-40 justify-end" onClick={(e) => e.stopPropagation()}>
                              {r.ref && <CopyRef value={r.ref} label={r.refLabel || 'Copy'} />}
                              {r.href &&
                                (r.external ? (
                                  <a
                                    href={r.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label="Open on Stellar Expert"
                                    className="grid place-items-center w-6 h-6 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                ) : (
                                  <Link
                                    href={r.href}
                                    aria-label="Open audit report"
                                    className="grid place-items-center w-6 h-6 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
                                  >
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  </Link>
                                ))}
                            </div>

                            <div className="text-right shrink-0 w-20 sm:w-28">
                              {r.status !== 'SUCCESS' ? (
                                <>
                                  <p className="text-sm font-semibold tabular-nums text-slate-400">0</p>
                                  <p className="text-[11px] text-slate-500">{r.status === 'FAILED' ? 'not credited' : 'not charged'}</p>
                                </>
                              ) : (
                              <>
                              <p
                                className={`inline-flex items-center gap-1 text-sm font-semibold tabular-nums ${
                                  positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {positive ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />}
                                {positive ? '+' : '−'}
                                {Math.abs(r.credits)}
                              </p>
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                {r.xlm !== null ? `${r.xlm} XLM · ` : ''}bal {r.balanceAfter}
                              </p>
                              </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </main>

      <TransactionDrawer row={selected} wallet={address} onClose={() => setSelected(null)} />

      <PricingModal isOpen={showPricing} onClose={() => setShowPricing(false)} onPurchaseSuccess={() => load()} />
    </div>
  );
}
