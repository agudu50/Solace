'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { HelpCircle } from 'lucide-react';
import { useWallet } from '../../context/WalletContext';

/**
 * Guided tour for new users: highlights one control at a time and says what it does.
 * Runs once per page; the "Page tips" button replays it. Steps whose control is not
 * on screen are left out.
 */
interface Step {
  target: string; // CSS selector
  title: string;
  text: string;
}

const TOURS: Record<string, Step[]> = {
  '/dashboard': [
    { target: '[aria-label="Audit credits: buy more"]', title: 'Audit credits', text: 'What you have left. One credit pays for one audit, and auditing the same code again is free. Click to buy more.' },
    { target: '[aria-label="Run a new audit"]', title: 'Run a new audit', text: 'Opens the Audit Studio, where you paste your Soroban contract.' },
    { target: '[aria-label="Overview view"]', title: 'Finding overview', text: 'Switch between a breakdown of problem types and a 3D view of their risk.' },
    { target: '[data-tour="activity"]', title: 'Your history', text: 'Recent audits, open recommendations and account activity. Mark a recommendation resolved once you fix it.' },
  ],
  '/audit': [
    { target: '[aria-label="Deployment stage"]', title: 'Deployment stage', text: 'Choose whether the contract is still being written or is already live.' },
    { target: '[aria-label="Soroban contract source"]', title: 'Your contract', text: 'Paste your Soroban (Rust) code here, or try the template that is already loaded.' },
    { target: '[data-tour="run-audit"]', title: 'Run the audit', text: 'Uses one credit. The risk score runs from 0 to 100: higher is riskier, and 30 or lower counts as secure.' },
    { target: '[aria-label="Studio view"]', title: 'Studio views', text: 'Move between your code with its report and the pass rate across your audits.' },
  ],
  '/reports': [
    { target: '[aria-label="Contract SHA-256 hash"]', title: 'Search by hash', text: 'Paste a contract hash to find its record on Stellar.' },
    { target: '[aria-label="Sort reports"]', title: 'Recent verified audits', text: 'Sort reports by date or score. Open one to see its recommendations and fixes.' },
  ],
  '/credits': [
    { target: '[data-tour="credit-actions"]', title: 'Buy and export', text: 'Buy a credit bundle with XLM, or export your history as CSV.' },
    { target: '[aria-label="Filter transactions"]', title: 'Filter transactions', text: 'Show only purchases, admin grants or audits.' },
    { target: '[aria-label="Search transactions"]', title: 'Find one', text: 'Search by hash or bundle. Open a row for its details.' },
  ],
  '/support': [
    { target: '[data-tour="report-problem"]', title: 'Report a problem', text: 'Each report gets a ticket number you can quote.' },
    { target: '[aria-label="Filter reports"]', title: 'Follow your reports', text: 'See which are still active and which are resolved.' },
  ],
};

const storageKey = (path: string) => `solace_tour_done:${path}`;
const PAD = 6;
const CARD_WIDTH = 320;
const CARD_HEIGHT = 200; // generous estimate, used only to choose above or below

const visible = (selector: string) => {
  const el = document.querySelector<HTMLElement>(selector);
  return el && el.getClientRects().length ? el : null;
};

export default function PageTour() {
  const pathname = usePathname();
  const { user } = useWallet();
  const signedIn = Boolean(user);
  const [steps, setSteps] = useState<Step[]>([]);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = steps[index];

  const start = useCallback(() => {
    setIndex(0);
    setSteps((TOURS[pathname] || []).filter((s) => visible(s.target)));
  }, [pathname]);

  const finish = useCallback(() => {
    setSteps([]);
    setRect(null);
    try {
      localStorage.setItem(storageKey(pathname), '1');
    } catch (_) {}
  }, [pathname]);

  // Leaving the page ends the tour; a first visit starts it once the page has content.
  useEffect(() => {
    setSteps([]);
    setRect(null);
    if (!signedIn || !TOURS[pathname]) return;
    try {
      if (localStorage.getItem(storageKey(pathname)) === '1') return;
    } catch (_) {}
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > 20) clearInterval(timer);
      // Wait behind the terms or cookie prompts.
      if (document.querySelector('[role="dialog"]') || !TOURS[pathname].some((s) => visible(s.target))) return;
      clearInterval(timer);
      start();
    }, 1000);
    return () => clearInterval(timer);
  }, [pathname, signedIn, start]);

  // Keep the highlight on its control while the page scrolls, resizes or animates.
  useEffect(() => {
    if (!step) return;
    visible(step.target)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const track = () => setRect(visible(step.target)?.getBoundingClientRect() ?? null);
    track();
    nextRef.current?.focus({ preventScroll: true });
    const timer = setInterval(track, 200);
    window.addEventListener('scroll', track, true);
    window.addEventListener('resize', track);
    return () => {
      clearInterval(timer);
      window.removeEventListener('scroll', track, true);
      window.removeEventListener('resize', track);
    };
  }, [step]);

  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, finish]);

  if (!signedIn || !TOURS[pathname]) return null;

  if (!step || !rect) {
    return (
      <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-3 flex justify-end">
        <button type="button" onClick={start} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border-2 border-slate-900 dark:border-accent text-xs font-medium text-slate-900 dark:text-white">
          <HelpCircle className="w-3.5 h-3.5" />
          Page tips
        </button>
      </div>
    );
  }

  const width = Math.min(CARD_WIDTH, window.innerWidth - 24);
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
  const below = rect.bottom + PAD + 12;
  const top =
    below + CARD_HEIGHT < window.innerHeight
      ? below
      : rect.top - PAD - 12 - CARD_HEIGHT > 0
      ? rect.top - PAD - 12 - CARD_HEIGHT
      : Math.max(12, window.innerHeight - CARD_HEIGHT - 12);
  const last = index === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[90]">
      {/* Dims the page; the clear window is the highlighted control. */}
      <div
        aria-hidden
        className="absolute rounded-lg border-2 border-slate-900 dark:border-accent pointer-events-none transition-all duration-200"
        style={{
          top: rect.top - PAD,
          left: rect.left - PAD,
          width: rect.width + PAD * 2,
          height: rect.height + PAD * 2,
          boxShadow: '0 0 0 4px var(--e-global-color-accent), 0 0 0 9999px rgba(0,0,0,0.6)',
        }}
      />
      <div
        role="group"
        aria-label={`Tip ${index + 1} of ${steps.length}: ${step.title}`}
        className="absolute rounded-xl border-2 border-slate-900 dark:border-accent bg-white dark:bg-[#161616] p-4 shadow-2xl"
        style={{ top, left, width }}
      >
        <p className="text-[11px] text-slate-500">
          {index + 1} of {steps.length}
        </p>
        <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{step.title}</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{step.text}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={finish} className="text-xs text-slate-500 underline underline-offset-2 hover:text-slate-900 dark:hover:text-white">
            Skip
          </button>
          <button
            ref={nextRef}
            type="button"
            onClick={() => (last ? finish() : setIndex(index + 1))}
            className="h-8 px-4 rounded-md bg-slate-900 text-white dark:bg-accent dark:text-slate-900 text-xs font-semibold"
          >
            {last ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
