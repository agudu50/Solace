'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, CheckCircle2, Circle, Clock, Copy, LifeBuoy, Mail, MessageSquareWarning, Plus } from 'lucide-react';
import { fetchMyIssues, markNotificationsRead, type MyIssue } from '../../utils/opsService';
import { useWallet } from '../../context/WalletContext';
import { openReportIssue } from '../../components/layout/ReportIssueDialog';

type Filter = 'all' | 'active' | 'resolved';

const STATUS = {
  open: { label: 'Received', cls: 'bg-slate-500/10 text-slate-700 dark:text-slate-300', dot: 'bg-slate-400' },
  in_progress: { label: 'In progress', cls: 'bg-accent/20 text-amber-800 dark:text-accent', dot: 'bg-amber-500' },
  resolved: { label: 'Resolved', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', dot: 'bg-emerald-500' },
} as const;

const KIND_LABEL: Record<string, string> = {
  bug: 'Something broken',
  audit: 'Audit result',
  payment: 'Payment or credits',
  account: 'Account or wallet',
  other: 'Other',
};

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

function TicketChip({ ticket }: { ticket: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(ticket);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch (_) {}
      }}
      aria-label={`Copy ticket ${ticket}`}
      className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md bg-slate-100 dark:bg-white/[0.06] font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-white/10 transition cursor-pointer"
    >
      {ticket}
      {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 opacity-50" />}
    </button>
  );
}

/** Received → In progress → Resolved, with the timestamps we know. */
function Progress({ issue }: { issue: MyIssue }) {
  const steps = [
    { key: 'open', label: 'Received', at: issue.created_at },
    { key: 'in_progress', label: 'In progress', at: issue.status === 'in_progress' ? issue.updated_at : null },
    { key: 'resolved', label: 'Resolved', at: issue.resolved_at },
  ];
  const reached = issue.status === 'resolved' ? 2 : issue.status === 'in_progress' ? 1 : 0;
  return (
    <ol className="flex items-center gap-2 text-[11px]">
      {steps.map((s, i) => {
        const done = i <= reached;
        return (
          <li key={s.key} className="flex items-center gap-2 min-w-0">
            <span className={`inline-flex items-center gap-1 ${done ? 'text-slate-900 dark:text-white' : 'text-slate-400'}`} title={s.at ? when(s.at) : undefined}>
              {done ? <CheckCircle2 className={`w-3.5 h-3.5 ${i === 2 ? 'text-emerald-500' : 'text-slate-500'}`} /> : <Circle className="w-3.5 h-3.5" />}
              {s.label}
            </span>
            {i < steps.length - 1 && <span className={`w-6 h-px ${i < reached ? 'bg-slate-400' : 'bg-slate-200 dark:bg-white/10'}`} />}
          </li>
        );
      })}
    </ol>
  );
}

export default function SupportPage() {
  const router = useRouter();
  const { walletKey, user, sessionLoading } = useWallet();
  const [issues, setIssues] = useState<MyIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    if (!sessionLoading && !walletKey && !user) router.replace('/login?redirect=/support');
  }, [sessionLoading, walletKey, user, router]);

  const load = useCallback(async () => {
    try {
      setIssues(await fetchMyIssues());
      setError('');
    } catch (e: any) {
      setError(e?.message || 'Could not load your reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!walletKey && !user) return;
    load();
    // Opening this page counts as seeing the updates.
    markNotificationsRead().catch(() => {});
    const onNotify = () => load();
    window.addEventListener('solace-notify', onNotify);
    window.addEventListener('focus', onNotify);
    return () => {
      window.removeEventListener('solace-notify', onNotify);
      window.removeEventListener('focus', onNotify);
    };
  }, [walletKey, user, load]);

  const counts = useMemo(
    () => ({
      all: issues.length,
      active: issues.filter((i) => i.status !== 'resolved').length,
      resolved: issues.filter((i) => i.status === 'resolved').length,
    }),
    [issues]
  );
  const visible = issues.filter((i) => (filter === 'all' ? true : filter === 'resolved' ? i.status === 'resolved' : i.status !== 'resolved'));

  return (
    <div className="w-full min-h-screen bg-[#f5f5f3] dark:bg-[#0b0b0b] text-slate-800 dark:text-slate-100 pb-24 md:pb-12">
      <main className="w-full max-w-[900px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white transition">
              <ArrowLeft className="w-3.5 h-3.5" /> Dashboard
            </Link>
            <h1 className="mt-3 text-[28px] sm:text-[32px] font-semibold tracking-tight text-slate-900 dark:text-white">My reports</h1>
            <p className="mt-1 text-sm text-slate-500 max-w-md">Every problem you&apos;ve reported, its ticket number, and what the admin team did about it.</p>
          </div>
          <button
            type="button"
            data-tour="report-problem"
            onClick={() => openReportIssue()}
            className="self-start sm:self-auto inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Report a problem
          </button>
        </div>

        <div role="tablist" aria-label="Filter reports" className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#141414] border border-slate-200/80 dark:border-white/[0.08]">
          {(
            [
              ['all', 'All'],
              ['active', 'Active'],
              ['resolved', 'Resolved'],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={filter === id}
              onClick={() => setFilter(id)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium transition cursor-pointer ${
                filter === id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
              <span className="tabular-nums text-[10px] opacity-70">{counts[id]}</span>
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-32 rounded-3xl bg-white dark:bg-[#141414] animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <p className="rounded-2xl bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</p>
        ) : visible.length === 0 ? (
          <div className="rounded-3xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#141414] py-16 px-6 text-center">
            <span className="mx-auto grid place-items-center w-11 h-11 rounded-2xl bg-slate-100 dark:bg-white/[0.05]">
              <LifeBuoy className="w-5 h-5 text-slate-400" />
            </span>
            <p className="mt-3 text-sm font-medium text-slate-900 dark:text-white">{issues.length ? 'Nothing in this view' : 'No reports yet'}</p>
            <p className="mt-1 text-xs text-slate-500">If something isn&apos;t working, report it and you&apos;ll be able to follow it here.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {visible.map((i) => {
              const st = STATUS[i.status] || STATUS.open;
              return (
                <li key={i.id} className="rounded-3xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#141414] p-5 sm:p-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <TicketChip ticket={i.ticket} />
                    <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-full text-[11px] font-medium ${st.cls}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                      {st.label}
                    </span>
                    <span className="text-[11px] text-slate-400">{KIND_LABEL[i.kind] || i.kind}</span>
                    <span className="ml-auto text-[11px] text-slate-400">{when(i.created_at)}</span>
                  </div>

                  <h2 className="mt-3 text-[15px] font-semibold text-slate-900 dark:text-white break-words">{i.title}</h2>
                  {i.description && (
                    <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-line break-words line-clamp-4">
                      {i.description.split('\n---\nContext:')[0]}
                    </p>
                  )}

                  <div className="mt-4">
                    <Progress issue={i} />
                  </div>

                  {i.status === 'resolved' && i.resolution_note && (
                    <div className="mt-4 rounded-2xl bg-emerald-500/[0.07] px-4 py-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Resolution · {when(i.resolved_at)}
                      </p>
                      <p className="mt-1 text-[13px] text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line break-words">{i.resolution_note}</p>
                    </div>
                  )}
                  {i.status === 'in_progress' && (
                    <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-amber-800 dark:text-accent">
                      <Clock className="w-3.5 h-3.5" /> An admin is working on this.
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-500">
                    {i.email ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5" /> Updates to {i.email}
                      </span>
                    ) : (
                      <span>In-app notifications only</span>
                    )}
                    {i.status === 'resolved' && (
                      <button
                        type="button"
                        onClick={() =>
                          openReportIssue({
                            kind: i.kind,
                            title: `Still happening: ${i.title}`.slice(0, 200),
                            context: `Follow-up to ${i.ticket}`,
                          })
                        }
                        className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <MessageSquareWarning className="w-3.5 h-3.5" /> Still happening?
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
