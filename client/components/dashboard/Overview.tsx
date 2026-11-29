'use client';
import React from 'react';
import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE_OUT } from '../landing/motion';

/* ------------------------------------------------------------------ */
/* Surfaces: a white tray holding softer inner tiles                    */
/* ------------------------------------------------------------------ */

export function Tray({
  children,
  className = '',
  index = 0,
}: {
  children: React.ReactNode;
  className?: string;
  index?: number;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.05 + index * 0.06, ease: EASE_OUT }}
      className={`rounded-[18px] border border-slate-200/80 dark:border-white/10 bg-white dark:bg-[#141414] p-1.5 ${className}`}
    >
      {children}
    </motion.section>
  );
}

/** Inner card. `flat` drops the fill for content that sits directly on the tray. */
export function Tile({ children, className = '', flat = false }: { children: React.ReactNode; className?: string; flat?: boolean }) {
  return (
    <div
      className={`rounded-[14px] ${
        flat ? '' : 'border border-slate-200/70 dark:border-white/[0.07] bg-[#fafaf9] dark:bg-[#1a1a1a]'
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function TileHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-4 sm:pt-5">
      <h2 className="text-[15px] font-medium tracking-tight text-slate-900 dark:text-white">{title}</h2>
      {action}
    </div>
  );
}

export function ViewAll({ href, label = 'View all' }: { href: string; label?: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center h-7 px-3 rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.03] text-xs text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20 hover:text-slate-900 dark:hover:text-white transition-colors"
    >
      {label}
    </Link>
  );
}

/** Fine vertical hatching, used as a texture on tracks and empty segments. */
export const hatch =
  '[background-image:repeating-linear-gradient(90deg,rgb(148_163_184/0.35)_0_1px,transparent_1px_5px)] dark:[background-image:repeating-linear-gradient(90deg,rgb(255_255_255/0.12)_0_1px,transparent_1px_5px)]';

/* ------------------------------------------------------------------ */
/* Severity bar: proportional blocks                                    */
/* ------------------------------------------------------------------ */

export interface SeverityCounts {
  CRITICAL: number;
  HIGH: number;
  MEDIUM: number;
  LOW: number;
}

const SEV_STYLE: Record<keyof SeverityCounts, { label: string; cls: string }> = {
  CRITICAL: { label: 'Critical', cls: 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' },
  HIGH: { label: 'High', cls: 'bg-accent text-slate-950 font-semibold' },
  MEDIUM: { label: 'Medium', cls: 'bg-slate-200 text-slate-800 dark:bg-white/15 dark:text-slate-100' },
  LOW: { label: 'Low', cls: `bg-slate-100 text-slate-600 dark:bg-white/[0.05] dark:text-slate-300 ${hatch}` },
};

export function SeverityBar({ counts }: { counts: SeverityCounts }) {
  const reduce = useReducedMotion();
  const order = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
  const total = order.reduce((n, k) => n + counts[k], 0);

  if (total === 0) {
    return (
      <div className={`h-12 rounded-xl border border-dashed border-slate-300 dark:border-white/15 grid place-items-center text-xs text-slate-500 ${hatch}`}>
        No findings in this scope
      </div>
    );
  }

  return (
    <div className="flex gap-1.5 h-12" role="list" aria-label="Findings by severity">
      {order
        .filter((k) => counts[k] > 0)
        .map((k, i) => (
          <motion.div
            key={k}
            role="listitem"
            initial={{ flexGrow: reduce ? counts[k] : 0.0001, opacity: 0 }}
            animate={{ flexGrow: counts[k], opacity: 1 }}
            transition={{ duration: 0.9, delay: 0.25 + i * 0.08, ease: EASE_OUT }}
            // 4 blocks × 64px still fits a 320px phone; labels shrink below sm.
            style={{ flexBasis: 0, minWidth: 64 }}
            className={`rounded-xl grid place-items-center px-1.5 text-[11px] sm:text-xs font-medium whitespace-nowrap overflow-hidden ${SEV_STYLE[k].cls}`}
          >
            {counts[k]} {SEV_STYLE[k].label}
          </motion.div>
        ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Score strip: every audit placed on a 0–100 track                     */
/* ------------------------------------------------------------------ */

/**
 * Risk zones on the 0–100 risk scale (higher = riskier). Thresholds match the
 * server (`isSecure = riskScore <= 30`) and the audit page verdict (>70 critical).
 */
export const RISK_BANDS = [
  {
    key: 'secure',
    label: 'Secure',
    min: 0,
    max: 30,
    bar: 'bg-emerald-500',
    soft: 'bg-emerald-500/15',
    text: 'text-emerald-700 dark:text-emerald-400',
    chip: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    meaning: 'Core Soroban invariants hold. Auth guards, storage rent and error handling look sound.',
  },
  {
    key: 'moderate',
    label: 'Moderate',
    min: 31,
    max: 50,
    bar: 'bg-amber-400',
    soft: 'bg-amber-400/15',
    text: 'text-amber-700 dark:text-amber-300',
    chip: 'bg-amber-400/15 text-amber-800 dark:text-amber-200 border-amber-400/40',
    meaning: 'Weaknesses an attacker could chain together. Review TTL, panics and arithmetic before mainnet.',
  },
  {
    key: 'high',
    label: 'High',
    min: 51,
    max: 70,
    bar: 'bg-orange-500',
    soft: 'bg-orange-500/15',
    text: 'text-orange-700 dark:text-orange-300',
    chip: 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/30',
    meaning: 'Exploitable paths likely exist. Fix the flagged entrypoints before deploying.',
  },
  {
    key: 'critical',
    label: 'Critical',
    min: 71,
    max: 100,
    bar: 'bg-rose-500',
    soft: 'bg-rose-500/15',
    text: 'text-rose-700 dark:text-rose-400',
    chip: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
    meaning: 'Funds or admin control are at direct risk. Do not deploy until these are resolved.',
  },
] as const;

export type RiskBand = (typeof RISK_BANDS)[number];

export const bandFor = (score: number): RiskBand =>
  RISK_BANDS.find((b) => score <= b.max) ?? RISK_BANDS[RISK_BANDS.length - 1];

const SECURE_THRESHOLD = 30;
const clamp = (n: number) => Math.max(0, Math.min(100, n));

export function ScoreStrip({
  items,
  active,
}: {
  items: { id: string; score: number; label: string; secure: boolean }[];
  /** The contract currently in focus; highlighted on the scale and explained in words. */
  active?: { score: number; label: string } | null;
}) {
  const reduce = useReducedMotion();
  const avg = items.length ? Math.round(items.reduce((n, x) => n + x.score, 0) / items.length) : null;
  const focus = active ? { ...active, score: clamp(Math.round(active.score)) } : null;
  const band = focus ? bandFor(focus.score) : null;

  const delta = focus ? focus.score - SECURE_THRESHOLD : 0;
  const saferThan =
    focus && items.length > 1
      ? Math.round((items.filter((x) => x.score > focus.score).length / items.length) * 100)
      : null;

  if (!focus && items.length === 0) {
    return (
      <div className={`h-24 rounded-xl border border-dashed border-slate-300 dark:border-white/15 grid place-items-center text-xs text-slate-500 ${hatch}`}>
        Run an audit to see where your contract falls on the risk scale
      </div>
    );
  }

  return (
    <div>
      {/* Verdict: number, zone, and what it means */}
      {focus && band && (
        <div className="mb-5 flex flex-col sm:flex-row sm:items-end gap-3 sm:gap-5">
          <div className="flex items-baseline gap-1.5 shrink-0">
            <span className={`text-4xl font-medium tracking-tight tabular-nums leading-none ${band.text}`}>{focus.score}</span>
            <span className="text-xs text-slate-500">/100 risk</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md border text-[11px] font-semibold ${band.chip}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${band.bar}`} />
                {band.label} zone · {band.min}–{band.max}
              </span>
              <span className="text-[11px] text-slate-500">
                {delta > 0
                  ? `${delta} pts above the secure threshold`
                  : delta === 0
                    ? 'Exactly at the secure threshold'
                    : `${-delta} pts inside the secure zone`}
                {saferThan !== null && ` · safer than ${saferThan}% of your audits`}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <span className="font-medium text-slate-800 dark:text-slate-200">{focus.label}:</span> {band.meaning}
            </p>
          </div>
        </div>
      )}

      {/* Scale */}
      <div className="relative pt-9" role="img" aria-label={focus && band ? `${focus.label} scores ${focus.score} of 100, in the ${band.label} risk zone` : 'Risk score distribution'}>
        {/* Active marker callout */}
        {focus && band && (
          <motion.div
            initial={{ left: reduce ? `${focus.score}%` : '0%', opacity: 0 }}
            animate={{ left: `${focus.score}%`, opacity: 1 }}
            transition={{ duration: 1.1, delay: 0.35, ease: EASE_OUT }}
            className="absolute top-0 z-20 -translate-x-1/2 flex flex-col items-center pointer-events-none"
          >
            <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-[10px] font-semibold whitespace-nowrap shadow-md">
              This contract · {focus.score}
            </span>
            <span className="w-0 h-0 border-x-[5px] border-x-transparent border-t-[5px] border-t-slate-900 dark:border-t-white" />
          </motion.div>
        )}

        <div className="relative h-10">
          {/* Zone segments, proportional to their range */}
          <div className="absolute inset-0 flex gap-[3px]">
            {RISK_BANDS.map((b) => {
              const isActive = band?.key === b.key;
              return (
                <div
                  key={b.key}
                  style={{ flexGrow: b.max - b.min + (b.min === 0 ? 0 : 1), flexBasis: 0 }}
                  className={`relative h-full first:rounded-l-xl last:rounded-r-xl overflow-hidden transition-opacity ${b.soft} ${
                    band && !isActive ? 'opacity-50' : ''
                  }`}
                >
                  <div className={`absolute inset-x-0 bottom-0 ${isActive ? 'h-1.5' : 'h-1'} ${b.bar}`} />
                </div>
              );
            })}
          </div>

          {/* Secure threshold */}
          <div
            aria-hidden
            className="absolute -top-1 -bottom-1 w-px border-l border-dashed border-emerald-600/70 dark:border-emerald-400/60 z-10"
            style={{ left: `${SECURE_THRESHOLD}%` }}
          />

          {/* Average tick */}
          {avg !== null && items.length > 1 && (
            <motion.div
              initial={{ left: reduce ? `${avg}%` : '0%', opacity: 0 }}
              animate={{ left: `${avg}%`, opacity: 1 }}
              transition={{ duration: 1, delay: 0.45, ease: EASE_OUT }}
              title={`Average across ${items.length} audits: ${avg}/100`}
              className="absolute inset-y-1 -ml-px w-0.5 rounded-full bg-slate-500/70 dark:bg-slate-300/60 z-10"
            />
          )}

          {/* Every audit in scope */}
          {items.map((it, i) => (
            <motion.span
              key={it.id}
              title={`${it.label}: ${it.score}/100 · ${bandFor(it.score).label}`}
              initial={{ left: reduce ? `${it.score}%` : '0%', opacity: 0 }}
              animate={{ left: `${it.score}%`, opacity: 1 }}
              transition={{ duration: 0.9, delay: 0.3 + i * 0.04, ease: EASE_OUT }}
              className={`absolute top-1/2 w-2.5 h-2.5 -ml-[5px] -translate-y-1/2 rounded-full ring-2 ring-white dark:ring-[#1a1a1a] opacity-80 z-10 ${bandFor(it.score).bar}`}
            />
          ))}

          {/* Focus marker */}
          {focus && band && (
            <motion.span
              initial={{ left: reduce ? `${focus.score}%` : '0%', scale: 0.4, opacity: 0 }}
              animate={{ left: `${focus.score}%`, scale: 1, opacity: 1 }}
              transition={{ duration: 1.1, delay: 0.35, ease: EASE_OUT }}
              className="absolute top-1/2 z-20 -ml-[9px] -mt-[9px] w-[18px] h-[18px] rounded-full bg-white dark:bg-[#141414] ring-[3px] ring-slate-900 dark:ring-white shadow-lg grid place-items-center"
            >
              <span className={`w-2 h-2 rounded-full ${band.bar}`} />
            </motion.span>
          )}
        </div>
      </div>

      {/* Zone labels */}
      <div className="mt-2 flex gap-[3px]">
        {RISK_BANDS.map((b) => (
          <div
            key={b.key}
            style={{ flexGrow: b.max - b.min + (b.min === 0 ? 0 : 1), flexBasis: 0 }}
            className="min-w-0"
          >
            <p className={`text-[11px] font-medium truncate ${band?.key === b.key ? b.text : 'text-slate-500'}`}>{b.label}</p>
            <p className="font-mono text-[10px] text-slate-400">{b.min}–{b.max}</p>
          </div>
        ))}
      </div>

      {/* Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-white dark:bg-[#141414] ring-2 ring-slate-900 dark:ring-white" /> Active contract
        </span>
        {items.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-slate-400" /> Other audits ({items.length})
          </span>
        )}
        {avg !== null && items.length > 1 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-0.5 h-3 rounded-full bg-slate-500/70" /> Average {avg}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 border-l border-dashed border-emerald-600" /> Secure threshold (30)
        </span>
        <span className="ml-auto">Lower is safer</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Surface gauge: half donut in accent tints                            */
/* ------------------------------------------------------------------ */

const TINTS = [1, 0.75, 0.55, 0.40, 0.28, 0.18, 0.10];

export function SurfaceGauge({
  segments,
  centerLabel,
  onSelectSegment,
}: {
  segments: { label: string; value: number; description?: string; color?: string; severity?: string }[];
  centerLabel: string;
  onSelectSegment?: (segment: { label: string; value: number }) => void;
}) {
  const reduce = useReducedMotion();
  const total = segments.reduce((n, s) => n + s.value, 0);
  const R = 80;
  const C = Math.PI * R; // half circumference
  const GAP = 4;
  let start = 0;

  return (
    <div>
      <div className="relative mx-auto w-full max-w-[280px] [perspective:600px]">
        <motion.svg
          viewBox="0 0 200 112"
          className="w-full"
          aria-hidden
          initial={{ rotateX: reduce ? 0 : 35, opacity: 0 }}
          animate={{ rotateX: 0, opacity: 1 }}
          transition={{ duration: 0.9, ease: EASE_OUT }}
        >
          <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" strokeWidth="26" className="stroke-slate-100 dark:stroke-white/[0.06]" />
          {total > 0 &&
            segments.map((s, i) => {
              const len = (s.value / total) * C;
              const seg = Math.max(0, len - (i < segments.length - 1 ? GAP : 0));
              const offset = -start;
              start += len;
              if (s.value === 0) return null;
              const segmentStroke = s.color || `rgb(var(--e-global-color-accent-rgb) / ${TINTS[i] ?? 0.1})`;
              return (
                <motion.path
                  key={s.label}
                  d="M 20 100 A 80 80 0 0 1 180 100"
                  fill="none"
                  strokeWidth="26"
                  style={{ stroke: segmentStroke }}
                  strokeDashoffset={offset}
                  initial={{ strokeDasharray: reduce ? `${seg} ${C * 2}` : `0 ${C * 2}` }}
                  animate={{ strokeDasharray: `${seg} ${C * 2}` }}
                  transition={{ duration: 0.8, delay: 0.3 + i * 0.12, ease: EASE_OUT }}
                  className="cursor-pointer hover:opacity-80 transition-opacity focus:outline-none"
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${s.label}: ${s.value} findings`}
                  onClick={() => onSelectSegment?.(s)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectSegment?.(s);
                    }
                  }}
                />
              );
            })}
        </motion.svg>
        <div className="absolute inset-x-0 bottom-0 text-center pointer-events-none">
          <p className="text-3xl font-medium tabular-nums tracking-tight text-slate-900 dark:text-white leading-none">{total}</p>
          <p className="mt-1 text-xs text-slate-500">{centerLabel}</p>
        </div>
      </div>

      <ul className="mt-5 space-y-1">
        {segments.map((s, i) => {
          const swatchBg = s.value > 0 ? (s.color || '#ef4444') : (s.color ? `${s.color}35` : '#94a3b8');
          return (
            <li key={s.label}>
              <button
                type="button"
                onClick={() => onSelectSegment?.(s)}
                className="group/item w-full flex flex-col gap-0.5 text-left p-2 rounded-xl border border-transparent hover:border-slate-200 dark:hover:border-white/10 hover:bg-slate-50 dark:hover:bg-white/[0.04] active:bg-slate-100 dark:active:bg-white/[0.08] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                title={`Click to inspect ${s.label} rules & remediation code`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3 h-3 rounded-[3px] shrink-0 shadow-xs"
                    style={{ background: swatchBg }}
                  />
                  <span className="text-slate-800 dark:text-slate-200 font-medium flex-1 text-xs sm:text-sm group-hover/item:text-amber-600 dark:group-hover/item:text-accent transition-colors">
                    {s.label}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {s.value > 0 && s.severity === 'critical' && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold uppercase tracking-wider bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25">
                        Critical
                      </span>
                    )}
                    {s.value > 0 && s.severity === 'high' && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold uppercase tracking-wider bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/25">
                        High
                      </span>
                    )}
                    <span className="tabular-nums font-semibold text-slate-900 dark:text-white text-xs sm:text-sm">
                      {s.value}
                    </span>
                  </div>
                </div>
                {s.description && (
                  <p className="pl-5 text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
                    {s.description}
                  </p>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Feed column: items with a coloured leading edge                      */
/* ------------------------------------------------------------------ */

export interface FeedItem {
  id: string;
  title: string;
  meta: React.ReactNode;
  tone: 'ink' | 'accent' | 'amber' | 'emerald' | 'sky' | 'slate';
  href?: string;
  action?: React.ReactNode;
  resolved?: boolean;
}

const EDGE: Record<FeedItem['tone'], string> = {
  ink: 'border-slate-900 dark:border-white',
  accent: 'border-accent',
  amber: 'border-amber-400',
  emerald: 'border-emerald-500',
  sky: 'border-sky-500',
  slate: 'border-slate-300 dark:border-white/20',
};

export function FeedList({ items, empty }: { items: FeedItem[]; empty: string }) {
  if (items.length === 0) {
    return <p className="px-4 sm:px-5 py-8 text-xs text-slate-500">{empty}</p>;
  }
  return (
    <motion.ul
      initial="hidden"
      animate="show"
      variants={{ show: { transition: { staggerChildren: 0.06, delayChildren: 0.35 } } }}
      className="px-4 sm:px-5 pb-4 divide-y divide-slate-200/70 dark:divide-white/[0.07]"
    >
      {items.map((it) => {
        const bodyContent = (
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className={`text-sm ${it.resolved ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white'} truncate group-hover:text-amber-600 dark:group-hover:text-accent transition-colors`}>
                {it.title}
              </p>
              {it.resolved && (
                <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  Resolved
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 truncate">{it.meta}</p>
          </div>
        );

        return (
          <motion.li
            key={it.id}
            variants={{ hidden: { opacity: 0, x: -6 }, show: { opacity: 1, x: 0, transition: { duration: 0.4, ease: EASE_OUT } } }}
            className="py-3"
          >
            <div className={`pl-3 border-l-2 ${EDGE[it.tone]} flex items-center justify-between gap-2`}>
              {it.href ? (
                <Link href={it.href} className="group min-w-0 flex-1 block">
                  {bodyContent}
                </Link>
              ) : (
                bodyContent
              )}
              {it.action && (
                <div className="shrink-0 pl-1" onClick={(e) => e.stopPropagation()}>
                  {it.action}
                </div>
              )}
            </div>
          </motion.li>
        );
      })}
    </motion.ul>
  );
}
