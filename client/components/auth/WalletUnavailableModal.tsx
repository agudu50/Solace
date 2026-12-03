'use client';

import React, { useEffect, useState } from 'react';
import { ExternalLink, Wallet, X } from 'lucide-react';

interface WalletUnavailableModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCheckAgain: () => Promise<boolean>;
}

export default function WalletUnavailableModal({
  isOpen,
  onClose,
  onCheckAgain,
}: WalletUnavailableModalProps) {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setMessage('');
      return;
    }

    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !checking) onClose();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [checking, isOpen, onClose]);

  if (!isOpen) return null;

  const handleCheckAgain = async () => {
    setChecking(true);
    setMessage('');
    try {
      const detected = await onCheckAgain();
      if (detected) {
        onClose();
      } else {
        setMessage('Freighter is still not detected. Install or enable it, then check again.');
      }
    } catch {
      setMessage('Could not check for Freighter. Please refresh the page and try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-unavailable-title"
        aria-describedby="wallet-unavailable-description"
        className="relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#161616] dark:text-white"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close wallet prompt"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-accent/30 bg-accent/10 text-accent">
          <Wallet className="h-5 w-5" />
        </div>
        <h2 id="wallet-unavailable-title" className="pr-8 text-lg font-semibold">
          Wallet extension not found
        </h2>
        <p id="wallet-unavailable-description" className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Solace connects to Stellar through the Freighter browser extension, but it was not detected in this browser.
          Install or enable Freighter, then return here and check again.
        </p>

        {message && (
          <p role="status" className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            {message}
          </p>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.04]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleCheckAgain}
            disabled={checking}
            className="rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-accent-hover disabled:cursor-wait disabled:opacity-60"
          >
            {checking ? 'Checking…' : 'I installed it — check again'}
          </button>
          <a
            href="https://www.freighter.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.04]"
          >
            Get Freighter <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </section>
    </div>
  );
}
