'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { ExternalLink, FileText, Loader2 } from 'lucide-react';
import { useWallet } from '../../context/WalletContext';
import { TERMS_EFFECTIVE, TERMS_SECTIONS, TERMS_VERSION } from '../../lib/terms';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

function authHeaders(): Record<string, string> {
  try {
    const t = sessionStorage.getItem('solace_auth_token') || localStorage.getItem('solace_auth_token');
    return t ? { Authorization: `Bearer ${t}` } : {};
  } catch {
    return {};
  }
}

/**
 * Blocks the app for a signed-in user until they accept the current Terms &
 * Conditions. Acceptance is stored on the server per account, so it follows the
 * user across browsers. When the terms version changes, everyone is asked again.
 * The /terms page itself stays readable.
 */
export default function TermsGate() {
  const { user, disconnect } = useWallet();
  const pathname = usePathname();
  const [status, setStatus] = useState<'unknown' | 'needed' | 'ok'>('unknown');
  const [reaccept, setReaccept] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const check = useCallback(async () => {
    if (!user) {
      setStatus('unknown');
      return;
    }
    try {
      const res = await fetch(`${API}/api/auth/terms`, { headers: authHeaders(), credentials: 'include' });
      if (!res.ok) return; // session problem: other parts of the app handle sign-in
      const data = await res.json();
      setReaccept(Boolean(data.accepted));
      setStatus(data.upToDate ? 'ok' : 'needed');
    } catch {
      /* network error: don't block the app on a failed check */
    }
  }, [user]);

  useEffect(() => {
    check();
  }, [check]);

  useEffect(() => {
    if (status !== 'needed') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [status]);

  const accept = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${API}/api/auth/terms/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        credentials: 'include',
        body: JSON.stringify({ version: TERMS_VERSION }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not save your acceptance.');
      setStatus('ok');
    } catch (err: any) {
      setError(err?.message || 'Could not save your acceptance. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!mounted || !user || status !== 'needed' || pathname === '/terms') return null;

  return createPortal(
    <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/70 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="terms-title"
        className="w-full sm:max-w-xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
      >
        <div className="px-6 pt-6 pb-4">
          <span className="grid place-items-center w-10 h-10 rounded-xl bg-accent text-slate-950">
            <FileText className="w-5 h-5" />
          </span>
          <h2 id="terms-title" className="mt-4 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {reaccept ? 'Our terms have been updated' : 'Before you start'}
          </h2>
          <p className="mt-1 text-[13px] text-slate-500 dark:text-slate-400">
            Please review and accept the Solace Terms &amp; Conditions (effective {TERMS_EFFECTIVE}) to continue.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto px-6">
          <ul className="space-y-2.5 pb-2">
            {TERMS_SECTIONS.map((s) => (
              <li key={s.id} className="rounded-2xl bg-slate-50 dark:bg-white/[0.03] px-4 py-3">
                <p className="text-[13px] font-medium text-slate-900 dark:text-white">{s.title.replace(/^\d+\.\s*/, '')}</p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{s.summary}</p>
              </li>
            ))}
          </ul>
          <Link
            href="/terms"
            target="_blank"
            className="inline-flex items-center gap-1 my-3 text-xs font-medium text-slate-700 dark:text-slate-200 underline underline-offset-2 hover:text-slate-900 dark:hover:text-white"
          >
            Read the full terms <ExternalLink className="w-3 h-3" />
          </Link>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-[#121212] space-y-3">
          <label className="flex items-start gap-2.5 text-[13px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 accent-[#fdda24] cursor-pointer"
            />
            <span>
              I have read and agree to the Terms &amp; Conditions, including that AI audit results are advisory and that credits are
              non-refundable except as described.
            </span>
          </label>
          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              onClick={() => disconnect()}
              className="h-11 px-4 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition cursor-pointer"
            >
              Decline &amp; disconnect
            </button>
            <button
              type="button"
              onClick={accept}
              disabled={!agreed || saving}
              className="h-11 px-5 rounded-xl bg-accent hover:bg-accent-hover text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Accept and continue
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
