'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ExternalLink, Globe2 } from 'lucide-react';
import { useWallet } from '../../context/WalletContext';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

interface Publication {
  auditId: string;
  digest: string;
  transactionHash: string;
  explorerUrl: string;
  publishedAt: string;
  contractName: string;
  contractHash: string;
  riskScore: number;
  auditType: string;
  ipfsPinned?: boolean;
  ipfsUrl?: string;
  ipfsReadableUrl?: string | null;
}

const riskTone = (s: number) =>
  s > 70 ? 'bg-red-500/10 text-red-600 dark:text-red-400' : s > 30 ? 'bg-amber-400/15 text-amber-700 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';

/**
 * The signed-in user's reports that were published on Stellar, with links to the
 * public report page and the ledger transaction. Hidden when there are none.
 */
export default function MyPublishedReports() {
  const { user, walletKey } = useWallet();
  const [items, setItems] = useState<Publication[] | null>(null);

  useEffect(() => {
    if (!user && !walletKey) {
      setItems(null);
      return;
    }
    let cancelled = false;
    const token = (() => {
      try {
        return sessionStorage.getItem('solace_auth_token') || '';
      } catch {
        return '';
      }
    })();
    fetch(`${API}/api/audit/published/mine`, {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((r) => r.json())
      .then((d) => !cancelled && setItems(d.success ? d.publications || [] : []))
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, [user, walletKey]);

  if (!items || items.length === 0) return null;

  return (
    <section className="mb-6 rounded-3xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#141414] overflow-hidden">
      <div className="px-5 sm:px-6 pt-5 pb-3 flex items-center gap-2">
        <Globe2 className="w-4 h-4 text-slate-500" />
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-white">Published on Stellar</h2>
        <span className="ml-1 text-xs text-slate-500">{items.length}</span>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-white/[0.05]">
        {items.map((p) => (
          <li key={p.digest} className="px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{p.contractName || 'Soroban contract'}</p>
                <span className={`h-5 px-1.5 inline-flex items-center rounded-md text-[10px] font-semibold tabular-nums ${riskTone(p.riskScore)}`}>
                  Risk {p.riskScore}/100
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Published {new Date(p.publishedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} ·{' '}
                <span className="font-mono">#{p.digest.slice(0, 10)}…</span>
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                href={`/reports/public/${p.digest}`}
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition"
              >
                View report <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
              {p.ipfsPinned && p.ipfsUrl && (
                <a
                  href={p.ipfsReadableUrl || p.ipfsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={p.ipfsReadableUrl ? "Readable copy stored on IPFS, independent of Solace" : "The exact data file stored on IPFS, for technical verification"}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition"
                >
                  {p.ipfsReadableUrl ? 'IPFS copy' : 'Raw file'} <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              {p.transactionHash && (
                <a
                  href={`https://stellar.expert/explorer/testnet/tx/${p.transactionHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition"
                >
                  Transaction <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
