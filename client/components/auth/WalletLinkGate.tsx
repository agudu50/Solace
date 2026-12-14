'use client';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Loader2, Wallet } from 'lucide-react';
import { useWallet } from '../../context/WalletContext';
import { useToast } from '../../context/ToastContext';

/**
 * An account created with email has no wallet yet. Before using the app its owner
 * confirms one with a signature: that wallet then signs them in and is the only one
 * that can buy their credits.
 */
export default function WalletLinkGate() {
  const { user, sessionLoading, requestWalletAddress, linkWallet, disconnect } = useWallet();
  const toast = useToast();
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [linking, setLinking] = useState(false);

  useEffect(() => setMounted(true), []);

  if (!mounted || sessionLoading || !user || user.address || pathname === '/terms' || pathname === '/cookies') return null;

  const link = async () => {
    setLinking(true);
    try {
      const address = await requestWalletAddress();
      await linkWallet(address);
      toast.success('Wallet added', 'From now on, sign in by confirming with this wallet.');
    } catch (err) {
      toast.error(err, 'Could not add your wallet.');
    } finally {
      setLinking(false);
    }
  };

  return createPortal(
    // Below the terms prompt (z-130), so new users accept the terms first.
    <div className="fixed inset-0 z-[125] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="wallet-link-title" className="w-full max-w-md rounded-2xl border-2 border-slate-900 dark:border-accent bg-white dark:bg-[#161616] p-6 shadow-2xl">
        <span className="grid place-items-center w-10 h-10 rounded-xl bg-accent text-slate-950">
          <Wallet className="w-5 h-5" />
        </span>
        <h2 id="wallet-link-title" className="mt-4 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Add your Stellar wallet
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Confirm your wallet in Freighter to finish setting up. You will buy credits with it, and from your next visit
          you sign in by confirming with it instead of your email and password. Signing is free.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <button type="button" onClick={link} disabled={linking} className="h-11 rounded-xl bg-accent text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
            {linking && <Loader2 className="w-4 h-4 animate-spin" />}
            {linking ? 'Waiting for wallet…' : 'Confirm wallet'}
          </button>
          <button type="button" onClick={() => disconnect()} disabled={linking} className="h-10 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
            Sign out
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
