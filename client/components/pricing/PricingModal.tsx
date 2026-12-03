'use client';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X, Zap, Coins, ExternalLink, AlertCircle, Infinity as InfinityIcon, Loader2, Check } from 'lucide-react';
import {
  AuditPackage,
  PREPAID_PACKAGES,
  fetchAuditPackages,
  purchaseCreditPackage,
  fetchUserCreditBalance,
  UserCreditBalance,
  CreditPurchaseReceipt,
} from '../../utils/solaceService';
import { useWallet } from '../../context/WalletContext';

interface PricingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPurchaseSuccess?: (receipt: CreditPurchaseReceipt) => void;
}

const POPULAR_ID = 2;

export default function PricingModal({ isOpen, onClose, onPurchaseSuccess }: PricingModalProps) {
  const { walletKey, network, connect } = useWallet();
  const [packages, setPackages] = useState<AuditPackage[]>(PREPAID_PACKAGES);
  const [selectedPkgId, setSelectedPkgId] = useState<number>(POPULAR_ID);
  const [purchasing, setPurchasing] = useState(false);
  const [purchaseStep, setPurchaseStep] = useState('');
  const [error, setError] = useState('');
  const [successReceipt, setSuccessReceipt] = useState<CreditPurchaseReceipt | null>(null);
  const [creditBalance, setCreditBalance] = useState<UserCreditBalance | null>(null);
  const [mounted, setMounted] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!isOpen) return;
    fetchAuditPackages().then(setPackages);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !walletKey) return;
    fetchUserCreditBalance(walletKey).then(setCreditBalance);
  }, [isOpen, walletKey]);

  // Live balance pushed by WalletContext (admin grants, purchases, audits).
  useEffect(() => {
    const onCredits = (e: Event) => {
      const bal = (e as CustomEvent).detail?.balance;
      if (bal && typeof bal.availableCredits === 'number') setCreditBalance(bal);
    };
    window.addEventListener('solace-credits-updated', onCredits);
    return () => window.removeEventListener('solace-credits-updated', onCredits);
  }, []);

  // Lock page scroll, close on Escape, move focus into the dialog.
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !purchasing) onClose();
    };
    window.addEventListener('keydown', onKey);
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose, purchasing]);

  if (!isOpen || !mounted) return null;

  const selected = packages.find((p) => p.id === selectedPkgId) || packages[0];

  const handlePurchase = async () => {
    if (!selected) return;
    setError('');
    setSuccessReceipt(null);

    let activeWallet = walletKey;
    if (!activeWallet) {
      try {
        setPurchasing(true);
        setPurchaseStep('Connecting Freighter…');
        activeWallet = await connect();
      } catch (err: any) {
        if (err?.message !== 'FREIGHTER_NOT_INSTALLED') {
          setError(err?.message || 'Wallet connection was cancelled.');
        }
        setPurchaseStep('');
        setPurchasing(false);
        return;
      }
      if (!activeWallet) {
        setPurchaseStep('');
        setPurchasing(false);
        return;
      }
    }

    setPurchasing(true);
    setPurchaseStep(`Approve ${selected.priceXLM} XLM in Freighter…`);

    try {
      const receipt = await purchaseCreditPackage(activeWallet, selected.id, network);
      setSuccessReceipt(receipt);
      setCreditBalance(receipt.creditBalance);
      onPurchaseSuccess?.(receipt);
    } catch (err: any) {
      console.error('Purchase failed:', err);
      setError(err?.message || 'Transaction was declined or failed on Stellar.');
    } finally {
      setPurchaseStep('');
      setPurchasing(false);
    }
  };

  const balance = walletKey && creditBalance ? creditBalance.availableCredits : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !purchasing) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pricing-title"
        tabIndex={-1}
        className="relative w-full sm:max-w-4xl max-h-[92vh] sm:max-h-[88vh] flex flex-col bg-white dark:bg-[#161616] border border-slate-200 dark:border-white/10 rounded-t-3xl sm:rounded-3xl shadow-2xl shadow-black/30 outline-none overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 sm:px-7 pt-5 sm:pt-6 pb-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="grid place-items-center w-10 h-10 rounded-xl bg-accent text-slate-950 shrink-0">
              <Coins className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 id="pricing-title" className="text-lg sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
                Buy audit credits
              </h2>
              <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400">
                One credit pays for one full audit. Credits never expire.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {balance !== null && (
              <span className="hidden sm:inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] text-xs text-slate-600 dark:text-slate-300">
                Balance
                <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                  {balance} {balance === 1 ? 'credit' : 'credits'}
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={purchasing}
              className="grid place-items-center w-9 h-9 rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition cursor-pointer disabled:opacity-40"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 pb-5">
          {balance !== null && (
            <p className="sm:hidden mb-4 text-xs text-slate-600 dark:text-slate-300">
              Current balance: <span className="font-semibold text-slate-900 dark:text-white">{balance} {balance === 1 ? 'credit' : 'credits'}</span>
            </p>
          )}

          {successReceipt && (
            <div role="status" className="mb-5 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0 text-sm">
                <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                  {successReceipt.creditsGranted} credits added to your balance
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-emerald-700 dark:text-emerald-300/90">
                  <span className="font-mono">Tx {successReceipt.transactionHash.slice(0, 12)}…</span>
                  <a
                    href={successReceipt.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
                  >
                    View on Stellar Expert <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-5 p-4 rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
              <span className="break-words">{error}</span>
            </div>
          )}

          {/* Packages */}
          <div role="radiogroup" aria-label="Credit packages" className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 pt-3">
            {packages.map((pkg) => {
              const isSelected = selectedPkgId === pkg.id;
              const isPopular = pkg.id === POPULAR_ID;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={purchasing}
                  onClick={() => setSelectedPkgId(pkg.id)}
                  className={`relative text-left p-5 rounded-2xl border-2 transition-all cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/40 ${
                    isSelected
                      ? 'border-slate-900 dark:border-white bg-white dark:bg-white/[0.04] shadow-lg shadow-slate-900/5'
                      : 'border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-transparent hover:border-slate-300 dark:hover:border-white/25'
                  }`}
                >
                  {isPopular && (
                    <span className="absolute -top-2.5 left-5 px-2 py-0.5 rounded-full bg-accent text-slate-950 text-[10px] font-bold uppercase tracking-wider">
                      {pkg.badge || 'Best value'}
                    </span>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{pkg.name}</span>
                    <span
                      aria-hidden
                      className={`grid place-items-center w-5 h-5 rounded-full border-2 transition ${
                        isSelected ? 'border-slate-900 bg-slate-900 dark:border-white dark:bg-white' : 'border-slate-300 dark:border-white/25'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 text-white dark:text-slate-900" strokeWidth={3} />}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="text-4xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white">{pkg.priceXLM}</span>
                    <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">XLM</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{pkg.credits} audits</span> · {pkg.pricePerAuditXLM} XLM each
                  </p>

                  <p className="mt-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{pkg.description}</p>

                  <ul className="mt-4 pt-4 border-t border-slate-200 dark:border-white/10 space-y-2">
                    {pkg.features.map((feat, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </button>
              );
            })}
          </div>

          <p className="mt-5 flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <InfinityIcon className="w-4 h-4 shrink-0 text-slate-400" />
            One-time purchase, not a subscription. Credits never expire, and you won&apos;t be charged again automatically.
          </p>
        </div>

        {/* Sticky checkout bar */}
        <div className="border-t border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-[#121212] px-5 sm:px-7 py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
          <div className="min-w-0 flex-1" aria-live="polite">
            {purchasing && purchaseStep ? (
              <p className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                {purchaseStep}
              </p>
            ) : selected ? (
              <>
                <p className="text-sm text-slate-900 dark:text-white">
                  <span className="font-semibold">{selected.name}</span> · {selected.credits} audit credits
                </p>
                <p className="text-xs text-slate-500">
                  Paid in XLM using Freighter on Stellar {network === 'mainnet' ? 'Mainnet' : 'Testnet'}
                  {balance !== null && ` · balance after: ${balance + selected.credits}`}
                </p>
              </>
            ) : null}
          </div>
          <button
            type="button"
            onClick={handlePurchase}
            disabled={purchasing || !selected}
            className="h-12 px-6 rounded-xl bg-accent hover:bg-accent-hover text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-md shadow-accent/30 transition enabled:hover:-translate-y-px enabled:active:translate-y-0 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/40"
          >
            {purchasing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            {purchasing ? 'Processing…' : walletKey ? `Pay ${selected?.priceXLM ?? ''} XLM` : 'Connect wallet & pay'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
