'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { ChevronDown, Cookie, Lock, X } from 'lucide-react';
import { COOKIE_CATALOG, readConsent, saveConsent, type ConsentCategory } from '../../lib/consent';

/**
 * First-visit cookie banner + a settings dialog (reopened from the footer via
 * `openCookieSettings()`). Rejecting is as easy as accepting: both are one click.
 */
export default function CookieConsent() {
  const [mounted, setMounted] = useState(false);
  const [banner, setBanner] = useState(false);
  const [settings, setSettings] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [expanded, setExpanded] = useState<ConsentCategory | null>(null);

  useEffect(() => {
    setMounted(true);
    const c = readConsent();
    if (!c) setBanner(true);
    else {
      setPrefs(c.preferences);
      setAnalytics(c.analytics);
    }
    const onOpen = () => {
      const cur = readConsent();
      setPrefs(Boolean(cur?.preferences));
      setAnalytics(Boolean(cur?.analytics));
      setSettings(true);
    };
    window.addEventListener('solace-open-cookie-settings', onOpen);
    return () => window.removeEventListener('solace-open-cookie-settings', onOpen);
  }, []);

  useEffect(() => {
    if (!settings) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSettings(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settings]);

  const decide = (choice: { preferences: boolean; analytics: boolean }) => {
    saveConsent(choice);
    setPrefs(choice.preferences);
    setAnalytics(choice.analytics);
    setBanner(false);
    setSettings(false);
  };

  if (!mounted) return null;

  return createPortal(
    <>
      {banner && !settings && (
        <div
          role="region"
          aria-label="Cookie consent"
          className="fixed z-[100] inset-x-3 bottom-20 md:bottom-4 md:left-4 md:right-auto md:max-w-md rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#161616]/95 backdrop-blur-xl shadow-2xl p-5"
        >
          <div className="flex items-start gap-3">
            <span className="grid place-items-center w-10 h-10 rounded-2xl bg-accent/20 text-amber-700 dark:text-accent shrink-0">
              <Cookie className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">We use a few cookies</p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Essential ones keep you signed in with your wallet and save your audits. With your permission we also remember your
                preferences and count visits anonymously. No ads, no third-party trackers.{' '}
                <Link href="/cookies" className="underline underline-offset-2 text-slate-800 dark:text-slate-200">
                  Cookie policy
                </Link>
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => decide({ preferences: false, analytics: false })}
              className="h-10 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition cursor-pointer"
            >
              Essential only
            </button>
            <button
              type="button"
              onClick={() => decide({ preferences: true, analytics: true })}
              className="h-10 rounded-xl bg-accent hover:bg-accent-hover text-slate-950 text-xs font-semibold transition cursor-pointer"
            >
              Accept all
            </button>
          </div>
          <button
            type="button"
            onClick={() => setSettings(true)}
            className="mt-2 w-full h-8 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
          >
            Choose what to allow
          </button>
        </div>
      )}

      {settings && (
        <div
          className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/50 backdrop-blur-sm"
          onMouseDown={(e) => e.target === e.currentTarget && setSettings(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cookie-settings-title"
            className="w-full sm:max-w-lg max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-3">
              <div>
                <h2 id="cookie-settings-title" className="text-lg font-semibold text-slate-900 dark:text-white">
                  Cookie settings
                </h2>
                <p className="mt-1 text-xs text-slate-500">Choose what Solace may store on this device. You can change this any time from the footer.</p>
              </div>
              <button
                type="button"
                onClick={() => setSettings(false)}
                aria-label="Close"
                className="grid place-items-center w-9 h-9 rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ul className="flex-1 overflow-y-auto px-6 pb-2 space-y-2.5">
              {(Object.keys(COOKIE_CATALOG) as ConsentCategory[]).map((cat) => {
                const info = COOKIE_CATALOG[cat];
                const locked = cat === 'necessary';
                const on = locked ? true : cat === 'preferences' ? prefs : analytics;
                const set = cat === 'preferences' ? setPrefs : setAnalytics;
                const isOpen = expanded === cat;
                return (
                  <li key={cat} className="rounded-2xl bg-slate-50 dark:bg-white/[0.03] p-4">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 dark:text-white">{info.title}</p>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{info.description}</p>
                      </div>
                      {locked ? (
                        <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-slate-200/70 dark:bg-white/10 text-[10px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                          <Lock className="w-3 h-3" /> Always on
                        </span>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={`${info.title} cookies`}
                          onClick={() => set(!on)}
                          className={`relative shrink-0 w-11 h-6 rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                            on ? 'bg-slate-900 dark:bg-accent' : 'bg-slate-300 dark:bg-white/15'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white dark:bg-[#161616] shadow transition-transform ${on ? 'translate-x-5' : ''}`}
                          />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpanded(isOpen ? null : cat)}
                      aria-expanded={isOpen}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      {isOpen ? 'Hide' : 'Show'} {info.items.length} item{info.items.length === 1 ? '' : 's'}
                      <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isOpen && (
                      <ul className="mt-2 space-y-2">
                        {info.items.map((it) => (
                          <li key={it.name} className="rounded-xl bg-white dark:bg-[#141414] border border-slate-200/70 dark:border-white/[0.06] px-3 py-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <code className="font-mono font-semibold text-slate-800 dark:text-slate-200 break-all">{it.name}</code>
                              <span className="text-slate-400">{it.kind}</span>
                            </div>
                            <p className="mt-0.5 text-slate-600 dark:text-slate-400">{it.purpose}</p>
                            <p className="text-slate-400">Kept: {it.duration}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => decide({ preferences: false, analytics: false })}
                className="h-10 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.05] transition cursor-pointer"
              >
                Essential only
              </button>
              <button
                type="button"
                onClick={() => decide({ preferences: prefs, analytics })}
                className="h-10 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition cursor-pointer"
              >
                Save choices
              </button>
              <button
                type="button"
                onClick={() => decide({ preferences: true, analytics: true })}
                className="h-10 rounded-xl bg-accent hover:bg-accent-hover text-slate-950 text-xs font-semibold transition cursor-pointer"
              >
                Accept all
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}
