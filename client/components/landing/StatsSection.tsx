'use client';
import React, { useEffect, useState } from 'react';
import { container } from './primitives';
import { fetchCommunityStats, type CommunityStats } from '../../utils/opsService';

/**
 * Ecosystem marquee: the stack Solace is built on and verifies against,
 * rendered as mono wordmarks. Loops infinitely, pauses on hover and is static
 * for reduced-motion users.
 */
const STACK = [
  'Stellar',
  'Soroban',
  'Freighter',
  'Stellar RPC',
  'Stellar Expert',
  'Rust · WASM',
  'Protocol 22',
  'Horizon',
];

function Track({ hidden = false }: { hidden?: boolean }) {
  return (
    <ul className="flex shrink-0 items-center" aria-hidden={hidden || undefined}>
      {STACK.map((name) => (
        <li
          key={name}
          className="flex items-center gap-3 px-8 sm:px-10 h-16 border-r border-slate-200 dark:border-white/10 font-mono text-sm sm:text-[15px] tracking-tight whitespace-nowrap text-slate-400 dark:text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          <span className="w-1.5 h-1.5 rounded-[1px] bg-current opacity-60" aria-hidden />
          {name}
        </li>
      ))}
    </ul>
  );
}

export default function StatsSection() {
  const [stats, setStats] = useState<CommunityStats | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      fetchCommunityStats().then((data) => {
        if (active && data) setStats(data);
      });
    };
    load();
    // Refresh shortly after mount so the initial presence heartbeat is reflected, then poll every 30s.
    const initialRefresh = setTimeout(load, 1200);
    const interval = setInterval(load, 30_000);
    return () => {
      active = false;
      clearTimeout(initialRefresh);
      clearInterval(interval);
    };
  }, []);

  return (
    <section className="w-full border-b border-slate-200 dark:border-white/10" aria-label="Built on the Stellar stack">
      <div className={`${container} py-6 sm:py-8 border-b border-slate-200 dark:border-white/10`}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <p className="eyebrow">Live network activity</p>
          <dl className="grid grid-cols-3 gap-6 sm:gap-10">
            <div>
              <dt className="eyebrow">Page visitors</dt>
              <dd className="mt-1 text-xl sm:text-2xl font-medium tracking-tight tabular-nums text-slate-900 dark:text-white">
                {stats ? stats.visitors.toLocaleString() : '—'}
              </dd>
            </div>
            <div>
              <dt className="eyebrow">Members</dt>
              <dd className="mt-1 text-xl sm:text-2xl font-medium tracking-tight tabular-nums text-slate-900 dark:text-white">
                {stats ? stats.members.toLocaleString() : '—'}
              </dd>
            </div>
            <div>
              <dt className="eyebrow flex items-center gap-1.5">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden />
                Online now
              </dt>
              <dd className="mt-1 text-xl sm:text-2xl font-medium tracking-tight tabular-nums text-slate-900 dark:text-white">
                {stats ? stats.online.toLocaleString() : '—'}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div className={`${container} pt-10 pb-4`}>
        <p className="eyebrow">Built natively for the Stellar smart contract stack</p>
      </div>
      <div className="group relative overflow-hidden border-t border-slate-200 dark:border-white/10">
        <div className="flex w-max animate-marquee group-hover:[animation-play-state:paused] motion-reduce:animate-none">
          <Track />
          <Track hidden />
        </div>
      </div>
    </section>
  );
}
