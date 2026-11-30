'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDownLeft, ArrowUpRight, Coins, Download, ExternalLink, FileCode, Plus, ShieldCheck } from 'lucide-react';
import { fetchUserCreditHistory, type CreditHistory } from '../../utils/solaceService';
import { useWallet } from '../../context/WalletContext';
import PricingModal from '../../components/pricing/PricingModal';
import { Tile, TileHeader, Tray } from '../../components/dashboard/Overview';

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
  refLabel?: string;
}

const KIND_STYLE: Record<Kind, { label: string; chip: string }> = {
  purchase: { label: 'Purchase', chip: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25' },
  grant: { label: 'Admin grant', chip: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25' },
  audit: { label: 'Audit', chip: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25' },
};

const fmtDate = (ms: number) =>
  ms
    ? new Date(ms).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

function toRows(h: CreditHistory | null): LedgerRow[] {
  if (!h) return [];
  const rows: LedgerRow[] = [];
  for (const p of h.purchases || []) {
    rows.push({
      id: `p-${p.id}`,
      kind: 'purchase',
      at: Date.parse(p.timestamp) || 0,
      title: `${p.packageName || 'Credit'} bundle`,
      detail: p.status ? p.status.toLowerCase().replace(/_/g, ' ') : 'confirmed',
      credits: p.creditsGranted ?? 0,
      xlm: typeof p.priceXLM === 'number' ? p.priceXLM : null,
      href: p.explorerUrl || (p.txHash ? `https://stellar.expert/explorer/testnet/tx/${p.txHash}` : undefined),
      external: true,
      refLabel: p.txHash ? `${p.txHash.slice(0, 8)}…${p.txHash.slice(-6)}` : undefined,
    });
  }
  for (const a of h.adjustments || []) {
    rows.push({
      id: `g-${a.id}`,
      kind: 'grant',
      at: Date.parse(a.timestamp) || 0,
      title: a.credits >= 0 ? 'Credits added by an administrator' : 'Credits removed by an administrator',
      detail: a.reason || 'No reason given',
      credits: a.credits,
      xlm: null,
    });
  }
  for (const c of h.consumptions || []) {
    rows.push({
      id: `c-${c.id}`,
      kind: 'audit',
      at: Date.parse(c.timestamp) || 0,
      title: 'Contract audit',
      detail: `Balance after: ${c.remainingCredits}`,
      credits: -1,
      xlm: null,
      href: c.contractHash ? `/reports?hash=${c.contractHash}` : undefined,
      refLabel: c.contractHash ? `#${c.contractHash.slice(0, 8)}` : undefined,
    });
  }
  return rows.sort((x, y) => y.at - x.at);
}

function downloadCsv(rows: LedgerRow[]) {
  const esc = (v: string | number | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['Date', 'Type', 'Description', 'Detail', 'Credits', 'XLM', 'Reference'].map(esc).join(','),
    ...rows.map((r) =>
      [new Date(r.at).toISOString(), KIND_STYLE[r.kind].label, r.title, r.detail, r.credits, r.xlm ?? '', r.href ?? ''].map(esc).join(',')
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

export default function CreditHistoryPage() {
  const router = useRouter();
  const { walletKey, user, sessionLoading } = useWallet();
  const address = walletKey || user?.address || '';
  const [history, setHistory] = useState<CreditHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [showPricing, setShowPricing] = useState(false);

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

  // Live: admin grants, purchases and audits elsewhere refresh this ledger.
  useEffect(() => {
    const onCredits = () => load();
    window.addEventListener('solace-credits-updated', onCredits);
    return () => window.removeEventListener('solace-credits-updated', onCredits);
  }, [load]);

  const rows = useMemo(() => toRows(history), [history]);
  const visible = filter === 'all' ? rows : rows.filter((r) => r.kind === filter);

  const totals = useMemo(() => {
    const t = { xlm: 0, bought: 0, granted: 0, spent: 0 };
    for (const r of rows) {
      if (r.kind === 'purchase') {
        t.bought += r.credits;
        t.xlm += r.xlm ?? 0;
      } else if (r.kind === 'grant') t.granted += r.credits;
      else t.spent += 1;
    }
    return t;
  }, [rows]);

  const available = history?.balance?.availableCredits ?? user?.availableCredits ?? 0;

  if (sessionLoading || !address) {
    return <div className="min-h-[60vh] grid place-items-center text-xs text-slate-500">Loading credit history…</div>;
  }

  const KPIS = [
    { label: 'Available now', value: available, foot: available === 1 ? 'credit' : 'credits', icon: Coins },
    { label: 'Total paid', value: `${totals.xlm} XLM`, foot: `${totals.bought} credits bought`, icon: ArrowDownLeft },
    { label: 'Admin grants', value: totals.granted, foot: 'credits from administrators', icon: ShieldCheck },
    { label: 'Spent on audits', value: totals.spent, foot: totals.spent === 1 ? 'audit run' : 'audits run', icon: FileCode },
  ];

  return (
    <div className="w-full min-h-screen bg-[#f2f2f0] dark:bg-[#0b0b0b] text-slate-800 dark:text-slate-100 pb-24 md:pb-10">
      <main className="w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <Link href="/dashboard" className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white transition">
              ← Dashboard
            </Link>
            <h1 className="mt-2 text-2xl sm:text-[28px] font-medium tracking-tight text-slate-900 dark:text-white">Credit history</h1>
            <p className="mt-1 text-sm text-slate-500 max-w-lg">
              Every credit in and out of your wallet: bundles you paid for, credits an administrator added, and audits you ran.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadCsv(visible)}
              disabled={!visible.length}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141414] text-xs font-medium hover:border-slate-300 dark:hover:border-white/20 transition disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-4 h-4" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => setShowPricing(true)}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-accent hover:bg-accent-hover text-slate-950 text-xs font-semibold transition cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Buy credits
            </button>
          </div>
        </div>

        <Tray index={0}>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5">
            {KPIS.map(({ label, value, foot, icon: Icon }) => (
              <Tile key={label} className="p-4 sm:p-5">
                <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <Icon className="w-4 h-4 text-slate-400" />
                  {label}
                </div>
                <p className="mt-4 text-3xl font-medium tracking-tight tabular-nums text-slate-900 dark:text-white">{value}</p>
                <p className="mt-1 text-[11px] text-slate-500">{foot}</p>
              </Tile>
            ))}
          </div>
        </Tray>

        <Tray index={1}>
          <Tile flat>
            <TileHeader
              title="Ledger"
              action={
                <div role="tablist" aria-label="Filter transactions" className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.05]">
                  {(
                    [
                      ['all', 'All'],
                      ['purchase', 'Purchases'],
                      ['grant', 'Admin grants'],
                      ['audit', 'Audits'],
                    ] as [Filter, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      role="tab"
                      aria-selected={filter === id}
                      type="button"
                      onClick={() => setFilter(id)}
                      className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition cursor-pointer ${
                        filter === id
                          ? 'bg-white dark:bg-[#1f1f1f] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              }
            />

            <div className="p-3 sm:p-4">
              {loading ? (
                <div className="space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-14 rounded-xl bg-slate-100 dark:bg-white/[0.04] animate-pulse" />
                  ))}
                </div>
              ) : visible.length === 0 ? (
                <div className="py-14 text-center">
                  <Coins className="mx-auto w-6 h-6 text-slate-400" />
                  <p className="mt-3 text-sm text-slate-900 dark:text-white">No transactions yet</p>
                  <p className="mt-1 text-xs text-slate-500">Purchases, admin grants and audits will appear here as they happen.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-200/80 dark:divide-white/[0.07]">
                  {visible.map((r) => {
                    const k = KIND_STYLE[r.kind];
                    const positive = r.credits > 0;
                    const ref = r.href ? (
                      r.external ? (
                        <a href={r.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white">
                          {r.refLabel || 'View'} <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <Link href={r.href} className="font-mono text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white">
                          {r.refLabel || 'View'}
                        </Link>
                      )
                    ) : null;
                    return (
                      <li key={r.id} className="py-3 flex items-center gap-3 sm:gap-4">
                        <span
                          className={`grid place-items-center w-9 h-9 rounded-xl shrink-0 ${
                            positive ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-slate-100 dark:bg-white/[0.06] text-slate-500'
                          }`}
                        >
                          {positive ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm text-slate-900 dark:text-white truncate">{r.title}</p>
                            <span className={`px-1.5 h-5 inline-flex items-center rounded-md border text-[10px] font-medium ${k.chip}`}>{k.label}</span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                            {fmtDate(r.at)} · {r.detail}
                          </p>
                        </div>
                        <div className="hidden sm:block w-32 text-right">{ref}</div>
                        <div className="text-right shrink-0 w-20 sm:w-24">
                          <p className={`text-sm font-semibold tabular-nums ${positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-white'}`}>
                            {positive ? '+' : ''}
                            {r.credits}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">{r.xlm !== null ? `${r.xlm} XLM` : ' '}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Tile>
        </Tray>
      </main>

      <PricingModal isOpen={showPricing} onClose={() => setShowPricing(false)} onPurchaseSuccess={() => load()} />
    </div>
  );
}
