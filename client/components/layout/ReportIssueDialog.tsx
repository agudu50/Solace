'use client';
import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, CheckCircle2, Copy, Loader2, MessageSquareWarning, X } from 'lucide-react';
import Link from 'next/link';
import { useWallet } from '../../context/WalletContext';
import { hasConsent } from '../../lib/consent';
import { reportIssue } from '../../utils/opsService';
import { useToast } from '../../context/ToastContext';
import { btn } from '../landing/primitives';

export interface ReportIssueDetail {
  title?: string;
  context?: string;
  /** Pre-selects the category: bug | audit | payment | account | other. */
  kind?: string;
  /** Pre-fills the description so the user only has to add their own words. */
  description?: string;
}

/** Opens the dialog from anywhere: `openReportIssue({ title, context })`. */
export function openReportIssue(detail: ReportIssueDetail = {}) {
  window.dispatchEvent(new CustomEvent<ReportIssueDetail>('solace:report-issue', { detail }));
}

const KINDS = [
  { value: 'bug', label: 'Something is broken' },
  { value: 'audit', label: 'Audit result looks wrong' },
  { value: 'payment', label: 'Payment or credits' },
  { value: 'account', label: 'Account or wallet' },
  { value: 'other', label: 'Other' },
];

const field =
  'w-full rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0e0e0e] px-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20';

export default function ReportIssueDialog() {
  const pathname = usePathname();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('bug');
  const [description, setDescription] = useState('');
  const [context, setContext] = useState('');
  const [sending, setSending] = useState(false);
  const [email, setEmail] = useState('');
  const [sentTicket, setSentTicket] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { user } = useWallet();
  const emailOk = !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<ReportIssueDetail>).detail || {};
      setTitle(d.title || '');
      setContext(d.context || '');
      setDescription(d.description || '');
      setKind(d.kind && ['bug', 'audit', 'payment', 'account', 'other'].includes(d.kind) ? d.kind : 'bug');
      setSentTicket(null);
      setCopied(false);
      let remembered = '';
      try {
        remembered = localStorage.getItem('solace_report_email') || '';
      } catch (_) {}
      setEmail(remembered || (user as any)?.email || '');
      setOpen(true);
    };
    window.addEventListener('solace:report-issue', onOpen);
    return () => window.removeEventListener('solace:report-issue', onOpen);
  }, [user]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => titleRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3 || !emailOk) return;
    setSending(true);
    try {
      const res: any = await reportIssue({
        title: title.trim(),
        description: description.trim() || undefined,
        kind,
        page: pathname || '/',
        context: context || undefined,
        email: email.trim() || undefined,
      });
      try {
        if (email.trim() && hasConsent('preferences')) localStorage.setItem('solace_report_email', email.trim());
      } catch (_) {}
      const ticket = res?.ticket || res?.data?.ticket || null;
      setSentTicket(ticket || 'received');
      toast.success(ticket ? `Report ${ticket} sent` : 'Report sent', 'An admin will look into it.');
    } catch (err) {
      toast.error(err, 'Could not send your report.');
    } finally {
      setSending(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[105] grid place-items-center p-4 bg-black/50"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <motion.form
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-title"
            onSubmit={submit}
            initial={{ opacity: 0, y: 16, rotateX: 12 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.35, ease: [0.165, 0.84, 0.44, 1] }}
            style={{ transformPerspective: 1000 }}
            className="w-full max-w-md rounded-[18px] border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161616] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="grid place-items-center w-9 h-9 rounded-xl bg-accent-subtle text-accent">
                  <MessageSquareWarning className="w-4 h-4" />
                </span>
                <div>
                  <h2 id="report-title" className="text-base font-medium text-slate-900 dark:text-white">
                    Report a problem
                  </h2>
                  <p className="text-xs text-slate-500">Goes straight to the Solace admin team.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="grid place-items-center w-8 h-8 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {sentTicket ? (
              <div className="mt-6 text-center">
                <CheckCircle2 className="mx-auto w-10 h-10 text-emerald-500" />
                <p className="mt-3 text-sm font-medium text-slate-900 dark:text-white">Report sent</p>
                {sentTicket !== 'received' && (
                  <>
                    <p className="mt-1 text-xs text-slate-500">Your ticket number</p>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(sentTicket);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1400);
                        } catch (_) {}
                      }}
                      className="mt-2 inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-accent/20 text-slate-900 dark:text-accent font-mono text-base font-semibold tracking-wide cursor-pointer hover:bg-accent/30 transition"
                      aria-label={`Copy ticket ${sentTicket}`}
                    >
                      {sentTicket}
                      {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 opacity-60" />}
                    </button>
                  </>
                )}
                <p className="mt-3 text-xs text-slate-500 leading-relaxed">
                  {email.trim() ? `We'll email ${email.trim()} when it's resolved.` : "You'll get a notification here when it's resolved."}
                </p>
                <div className="mt-6 flex justify-center gap-2">
                  {user && (
                    <Link href="/support" onClick={() => setOpen(false)} className={btn.secondary}>
                      My reports
                    </Link>
                  )}
                  <button type="button" onClick={() => setOpen(false)} className={btn.primary}>
                    Done
                  </button>
                </div>
              </div>
            ) : (
            <>
            <div className="mt-5 space-y-3.5">
              <div>
                <label htmlFor="report-what" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  What happened?
                </label>
                <input
                  id="report-what"
                  ref={titleRef}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  required
                  minLength={3}
                  placeholder="e.g. Buy credits button does nothing"
                  className={`${field} h-10`}
                />
              </div>
              <div>
                <label htmlFor="report-kind" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Type
                </label>
                <select id="report-kind" value={kind} onChange={(e) => setKind(e.target.value)} className={`${field} h-10 cursor-pointer`}>
                  {KINDS.map((k) => (
                    <option key={k.value} value={k.value}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="report-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Email for updates <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  id="report-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={256}
                  placeholder="you@example.com"
                  aria-invalid={!emailOk}
                  aria-describedby="report-email-hint"
                  className={`${field} h-10 ${!emailOk ? 'border-red-400 focus:border-red-400 focus:ring-red-400/20' : ''}`}
                />
                <p id="report-email-hint" className={`mt-1 text-[11px] ${emailOk ? 'text-slate-500' : 'text-red-600 dark:text-red-400'}`}>
                  {emailOk
                    ? "We'll email you when it's resolved. Signed-in users also get an in-app notification."
                    : 'That email address does not look right.'}
                </p>
              </div>
              <div>
                <label htmlFor="report-details" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Details <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <textarea
                  id="report-details"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={4000}
                  rows={4}
                  placeholder="What were you trying to do? What did you expect?"
                  className={`${field} py-2 resize-none`}
                />
              </div>
              {context && (
                <p className="rounded-md bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 p-2.5 font-mono text-[10px] text-slate-500 break-words whitespace-pre-line max-h-24 overflow-y-auto">
                  Attached: {context}
                </p>
              )}
              <p className="text-[11px] text-slate-500">We include the page you are on{context ? ' and the error above' : ''}. No contract code is sent.</p>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
                Cancel
              </button>
              <button type="submit" disabled={sending || title.trim().length < 3 || !emailOk} className={btn.primary}>
                {sending && <Loader2 className="w-4 h-4 animate-spin" />}
                Send report
              </button>
            </div>
            </>
            )}
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
