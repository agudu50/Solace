'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, CheckCircle2, Clock, RotateCcw } from 'lucide-react';
import { fetchNotifications, markNotificationsRead, type AppNotification } from '../../utils/opsService';
import { useWallet } from '../../context/WalletContext';
import { useToast } from '../../context/ToastContext';

function ago(iso: string) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  return d < 7 ? `${d}d` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const ICON: Record<string, { Icon: React.ElementType; cls: string }> = {
  issue_resolved: { Icon: CheckCircle2, cls: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  issue_updated: { Icon: Clock, cls: 'bg-accent/20 text-amber-700 dark:text-accent' },
};

/**
 * Bell with unread count. Refreshes when the server pings (`solace-notify`, via
 * the live stream in WalletContext), on window focus, and every 2 minutes as a
 * fallback. New "resolved" notifications also pop a toast.
 */
export default function NotificationBell() {
  const { user, walletKey } = useWallet();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const seen = useRef<Set<string> | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const signedIn = Boolean(user || walletKey);

  const load = useCallback(
    async (announce = false) => {
      if (!signedIn) return;
      try {
        const data = await fetchNotifications();
        setItems(data.items);
        setUnread(data.unread);
        if (seen.current && announce) {
          for (const n of data.items) {
            if (!seen.current.has(n.id) && !n.read_at) {
              if (n.type === 'issue_resolved') toast.success(n.title, n.body || undefined);
              else toast.info(n.title, n.body || undefined);
            }
          }
        }
        seen.current = new Set(data.items.map((n) => n.id));
      } catch (_) {
        /* not signed in yet / offline */
      }
    },
    [signedIn, toast]
  );

  useEffect(() => {
    seen.current = null;
    load(false);
    if (!signedIn) return;
    const onPing = () => load(true);
    const onFocus = () => load(true);
    window.addEventListener('solace-notify', onPing);
    window.addEventListener('focus', onFocus);
    const timer = setInterval(() => load(true), 120000);
    return () => {
      window.removeEventListener('solace-notify', onPing);
      window.removeEventListener('focus', onFocus);
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!signedIn) return null;

  const markAll = async () => {
    setUnread(0);
    setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() })));
    try {
      await markNotificationsRead();
    } catch (_) {}
  };

  const markOne = async (n: AppNotification) => {
    if (n.read_at) return;
    setUnread((u) => Math.max(0, u - 1));
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
    try {
      await markNotificationsRead([n.id]);
    } catch (_) {}
  };

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative grid place-items-center w-8 h-8 rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161616] text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 grid place-items-center rounded-full bg-accent text-slate-950 text-[10px] font-bold tabular-nums ring-2 ring-[#f7f7f6] dark:ring-[#0e0e0e]">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 mt-2 w-[min(92vw,360px)] rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161616] shadow-2xl overflow-hidden z-50"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-white/[0.06]">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={markAll}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" /> Mark all read
              </button>
            )}
          </div>

          <ul className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.05]">
            {items.length === 0 ? (
              <li className="px-4 py-10 text-center">
                <Bell className="mx-auto w-5 h-5 text-slate-300 dark:text-slate-600" />
                <p className="mt-2 text-xs text-slate-500">You&apos;re all caught up. Updates on your reports will show here.</p>
              </li>
            ) : (
              items.map((n) => {
                const meta = ICON[n.type] || { Icon: RotateCcw, cls: 'bg-slate-500/10 text-slate-500' };
                const Icon = meta.Icon;
                return (
                  <li key={n.id}>
                    <Link
                      href={n.link || '/support'}
                      onClick={() => {
                        markOne(n);
                        setOpen(false);
                      }}
                      className={`flex items-start gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors ${
                        n.read_at ? '' : 'bg-accent/[0.06]'
                      }`}
                    >
                      <span className={`grid place-items-center w-8 h-8 rounded-xl shrink-0 ${meta.cls}`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="text-[13px] font-medium text-slate-900 dark:text-white truncate">{n.title}</p>
                          {!n.read_at && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" aria-label="Unread" />}
                        </div>
                        {n.body && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3 break-words">{n.body}</p>}
                        <p className="mt-1 text-[10px] text-slate-400">{ago(n.created_at)}</p>
                      </div>
                    </Link>
                  </li>
                );
              })
            )}
          </ul>

          <Link
            href="/support"
            onClick={() => setOpen(false)}
            className="block px-4 py-2.5 text-center text-xs font-medium text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-white/[0.06] hover:bg-slate-50 dark:hover:bg-white/[0.03]"
          >
            View all my reports
          </Link>
        </div>
      )}
    </div>
  );
}
