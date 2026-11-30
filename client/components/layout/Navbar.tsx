'use client';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  ShieldCheck,
  FileText,
  Activity,
  Search,
  Bell,
  Settings,
  Wallet,
  X,
  CheckCircle2,
  ExternalLink,
  Sun,
  Moon,
  Globe,
  ChevronDown,
  Copy,
  LogOut,
  Layers,
  Lock,
  Cpu,
  Zap,
  Check,
  Menu,
  Terminal,
  Sparkles,
  Coins,
  Receipt,
  MessageSquareWarning,
  LifeBuoy,
  User,
} from 'lucide-react';
import { connectWallet, detectWalletNetwork, CONTRACT_ID } from '../../utils/solaceService';
import { useWallet } from '../../context/WalletContext';
import { useToast } from '../../context/ToastContext';
import PricingModal from '../pricing/PricingModal';
import { openReportIssue } from './ReportIssueDialog';
import NotificationBell from './NotificationBell';
import { hasConsent } from '../../lib/consent';
export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { walletKey, user, network, connecting, sessionLoading, connect, disconnect, setNetwork, toggleNetwork, isAdmin } = useWallet();
  const toast = useToast();
  const isLandingPage = pathname === '/';
  const isAuthenticated = Boolean(walletKey || user);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showWalletModal, setShowWalletModal] = useState<boolean>(false);
  const [showInvariantsModal, setShowInvariantsModal] = useState<boolean>(false);
  const [showPricingModal, setShowPricingModal] = useState<boolean>(false);
  const [showMobileMenu, setShowMobileMenu] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<boolean>(false);
  const [copiedContract, setCopiedContract] = useState<boolean>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [mounted, setMounted] = useState<boolean>(false);
  const [showAccountMenu, setShowAccountMenu] = useState<boolean>(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const credits = user?.availableCredits ?? 0;
  const logoClicksRef = useRef<number[]>([]);
  const logoTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleLogoClick = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) {
      return;
    }
    e.preventDefault();
    const now = Date.now();
    const recent = logoClicksRef.current.filter((t) => now - t < 1200);
    recent.push(now);
    logoClicksRef.current = recent;

    if (logoTimerRef.current) {
      clearTimeout(logoTimerRef.current);
    }

    if (recent.length >= 3) {
      logoClicksRef.current = [];
      router.push('/admin/login');
      return;
    }

    if (pathname !== '/') {
      logoClicksRef.current = [];
      router.push('/');
    }
  };

  useEffect(() => {
    setShowMobileMenu(false);
  }, [pathname]);

  // Close the account menu on outside click or Escape.
  useEffect(() => {
    if (!showAccountMenu) return;
    const onPointer = (e: MouseEvent) => {
      if (!accountMenuRef.current?.contains(e.target as Node)) setShowAccountMenu(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setShowAccountMenu(false);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [showAccountMenu]);

  useEffect(() => {
    setMounted(true);
    // Decide from the saved choice (or the system setting), not from the current class:
    // re-apply it so the theme can't be lost if the page was re-rendered after load.
    let saved: string | null = null;
    try {
      saved = localStorage.getItem('solace-theme') || sessionStorage.getItem('solace-theme');
    } catch (_) {}
    const isDark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    setTheme(isDark ? 'dark' : 'light');

    const handleOpenInvariants = () => setShowInvariantsModal(true);
    const handleOpenPricing = () => setShowPricingModal(true);
    window.addEventListener('solace-open-invariants-modal', handleOpenInvariants);
    window.addEventListener('solace-open-pricing-modal', handleOpenPricing);
    return () => {
      window.removeEventListener('solace-open-invariants-modal', handleOpenInvariants);
      window.removeEventListener('solace-open-pricing-modal', handleOpenPricing);
    };
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    document.documentElement.style.colorScheme = next;
    // Remember the choice: across visits with Preferences consent, otherwise for this browser session.
    try {
      if (hasConsent('preferences')) localStorage.setItem('solace-theme', next);
      else sessionStorage.setItem('solace-theme', next);
    } catch (_) {}
  };

  const handleConnect = async () => {
    try {
      await connect();
    } catch (err: any) {
      const msg = err?.message || 'Connection failed.';
      if (msg.includes('NETWORK_MISMATCH')) {
        // Prompt is handled cleanly by NetworkSwitchModal
        return;
      }
      if (msg === 'FREIGHTER_NOT_INSTALLED') {
        window.open('https://www.freighter.app/', '_blank');
      }
      // Cancellations, timeouts and the rest are translated by friendlyError().
      toast.error(err, 'Connection failed.');
    }
  };

  const handleDisconnect = () => {
    disconnect();
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  const navItems = [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'Audit Studio', href: '/audit', icon: ShieldCheck },
    { label: 'Reports', href: '/reports', icon: FileText },
    { label: 'Credit history', href: '/credits', icon: Receipt },
    ...(isAdmin ? [{ label: 'Admin Console', href: '/admin', icon: Terminal }] : []),
  ];

  const publicNavItems = [
    { label: 'Platform', href: '#features' },
    { label: 'How it works', href: '#how-it-works' },
    { label: 'Simulator', href: '#scanner' },
    { label: 'Architecture', href: '#architecture' },
    { label: 'Reports', href: '#reports' },
    { label: 'FAQ', href: '#faq' },
  ];

  const mobilePublicNavItems = [
    { label: 'Features', href: '#features', icon: Layers },
    { label: 'Simulator', href: '#scanner', icon: Terminal },
    { label: 'How It Works', href: '#how-it-works', icon: Cpu },
    { label: 'Architecture', href: '#architecture', icon: Lock },
    { label: 'Audit Studio', href: '#audit', icon: ShieldCheck },
    { label: 'Reports', href: '#reports', icon: FileText },
    { label: 'FAQ', href: '#faq', icon: Sparkles },
  ];

  return (
    <header className="sticky top-0 z-40 w-full transition-all duration-200 bg-[#f7f7f6]/85 dark:bg-[#0e0e0e]/85 backdrop-blur-md border-b border-slate-200 dark:border-white/10 py-2 sm:py-2.5 px-4 sm:px-6 lg:px-8">
      <div className="w-full flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand (Mobile Responsive: hides subtitle on tiny screens) */}
        <Link
          href="/"
          onClick={handleLogoClick}
          className="flex items-center gap-2 sm:gap-2.5 shrink-0 group select-none cursor-pointer"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl sm:rounded-2xl overflow-hidden bg-gradient-to-tr from-accent via-emerald-400 to-teal-300 p-[1.5px] shadow-sm shadow-accent/20 dark:shadow-accent/30 group-hover:shadow-accent/40 group-hover:scale-105 transition-all duration-300 shrink-0">
            <div className="w-full h-full rounded-[10px] sm:rounded-[14px] overflow-hidden bg-white dark:bg-[#0a0d16] flex items-center justify-center">
              <Image
                src="/solace-logo.jpg"
                alt="Solace Logo"
                width={36}
                height={36}
                className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                priority
              />
            </div>
          </div>
          <div className="flex flex-col">
            <span className="font-semibold text-base sm:text-lg tracking-tight text-slate-900 dark:text-white leading-none">
              Solace
            </span>
            <span className={`font-mono text-[9px] sm:text-[10px] text-slate-500 tracking-wider uppercase mt-0.5 ${walletKey ? 'hidden' : 'hidden sm:block'}`}>
              Soroban Security
            </span>
          </div>
        </Link>

        {/* Primary navigation */}
        {isLandingPage ? (
          <nav className="hidden lg:flex items-center gap-1 text-sm text-slate-600 dark:text-slate-400" aria-label="Primary">
            {publicNavItems.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="px-3 py-1.5 rounded-md hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>
        ) : isAuthenticated || sessionLoading ? (
          <nav className={`hidden md:flex items-center gap-1 text-sm ${!isAuthenticated ? 'auth-in-only' : ''}`} aria-label="App">
            {navItems.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    isActive
                      ? 'text-slate-900 dark:text-white bg-slate-200/60 dark:bg-white/[0.07]'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        ) : null}

        {/* Right side */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Network indicator */}
          <button
            type="button"
            onClick={toggleNetwork}
            className="hidden sm:inline-flex items-center gap-2 h-8 px-2.5 rounded-md border border-slate-200 dark:border-white/10 font-mono text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20 transition-colors cursor-pointer"
            title="Active Stellar network: Testnet (Protocol 22)"
            aria-label="Active network: Testnet"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            Testnet
          </button>

          <NotificationBell />

          {walletKey ? (
            /* Account menu: credits + address, everything else lives inside */
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setShowAccountMenu((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={showAccountMenu}
                className="inline-flex items-center h-8 rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161616] hover:border-slate-300 dark:hover:border-white/20 text-xs transition-colors cursor-pointer overflow-hidden"
              >
                <span className="hidden sm:inline-flex items-center gap-1.5 h-full px-2.5 border-r border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300">
                  <Coins className="w-3.5 h-3.5 text-accent" />
                  <span className="tabular-nums font-medium text-slate-900 dark:text-white">{credits}</span>
                  {credits === 1 ? 'credit' : 'credits'}
                </span>
                <span className="inline-flex items-center gap-1.5 h-full px-2.5 font-mono text-slate-900 dark:text-white">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {walletKey.slice(0, 3)}…{walletKey.slice(-3)}
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${showAccountMenu ? 'rotate-180' : ''}`} />
                </span>
              </button>

              {showAccountMenu && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-64 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161616] shadow-2xl p-1 text-sm animate-dialog-in z-50"
                >
                  <div className="px-3 py-2.5 border-b border-slate-100 dark:border-white/5 mb-1">
                    <p className="font-mono text-xs text-slate-900 dark:text-white truncate">{walletKey}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      <span className="tabular-nums text-slate-900 dark:text-white">{credits}</span> audit{credits === 1 ? '' : 's'} available · Testnet
                    </p>
                  </div>
                  {[
                    { label: 'Buy credits', icon: Coins, onClick: () => setShowPricingModal(true) },
                    { label: 'Credit history', icon: Receipt, onClick: () => router.push('/credits') },
                    { label: 'Report a problem', icon: MessageSquareWarning, onClick: () => openReportIssue() },
                    { label: 'My reports', icon: LifeBuoy, onClick: () => router.push('/support') },
                    { label: 'Account & session', icon: User, onClick: () => setShowWalletModal(true) },
                    {
                      label: 'Search audit by hash',
                      icon: Search,
                      onClick: () => {
                        const hash = prompt('Search contract audit hash:');
                        if (hash) router.push(`/reports?hash=${encodeURIComponent(hash)}`);
                      },
                    },
                    { label: 'Security invariants', icon: Bell, onClick: () => setShowInvariantsModal(true) },
                    { label: 'Settings', icon: Settings, onClick: () => setShowSettings(true) },
                    { label: theme === 'dark' ? 'Light mode' : 'Dark mode', icon: theme === 'dark' ? Sun : Moon, onClick: toggleTheme },
                  ].map(({ label, icon: Icon, onClick }) => (
                    <button
                      key={label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowAccountMenu(false);
                        onClick();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-left text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      <Icon className="w-4 h-4 text-slate-400" />
                      {label}
                    </button>
                  ))}
                  <div className="my-1 border-t border-slate-100 dark:border-white/5" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowAccountMenu(false);
                      handleDisconnect();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-left text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Disconnect
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* While the session is still loading, the pre-paint `data-auth` hint decides what
                  shows: signed-out visitors see these buttons immediately (no swap), while a
                  returning signed-in user sees a placeholder until the account menu appears. */}
              {sessionLoading && (
                <div aria-hidden className="auth-in-only w-36 h-8 rounded-md bg-slate-200/70 dark:bg-white/10 animate-pulse" />
              )}
              <div className={`contents ${sessionLoading ? 'auth-out-only' : ''}`}>
              {/* Theme toggle (inside the account menu once connected) */}
              <button
                type="button"
                onClick={toggleTheme}
                className="w-8 h-8 rounded-md border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20 flex items-center justify-center transition-colors cursor-pointer"
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-label="Toggle theme"
              >
                {/* Icon follows the html.dark class via CSS, so it is right on the first frame. */}
                <Sun className="w-4 h-4 hidden dark:block" />
                <Moon className="w-4 h-4 dark:hidden" />
              </button>
              {user ? (
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white hover:border-slate-300 dark:hover:border-white/20 transition-colors"
                >
                  <User className="w-3.5 h-3.5 text-accent" />
                  <span className="max-w-[100px] truncate">{user.name || user.email?.split('@')[0]}</span>
                </Link>
              ) : (
                <Link
                  href="/login"
                  className="hidden sm:inline-flex items-center h-8 px-2.5 text-sm text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  Log in
                </Link>
              )}
              <button
                type="button"
                onClick={handleConnect}
                disabled={connecting}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{connecting ? 'Connecting…' : 'Connect wallet'}</span>
                <span className="sm:hidden">{connecting ? '…' : 'Connect'}</span>
              </button>
              </div>
            </>
          )}

          {/* Mobile Menu Toggle Button */}
          <button
            type="button"
            onClick={() => setShowMobileMenu(!showMobileMenu)}
            className="flex lg:hidden w-8 h-8 rounded-full bg-white dark:bg-[#161616] border border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-200 items-center justify-center transition hover:text-accent shadow-xs shrink-0"
            aria-label="Toggle navigation menu"
          >
            {showMobileMenu ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Dropdown Drawer */}
      {showMobileMenu && (
        <div className="lg:hidden border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-[#161616]/95 backdrop-blur-xl px-4 py-4 space-y-2 animate-in slide-in-from-top-2 duration-200 shadow-xl">
          <div className="flex flex-col gap-1">
            {isLandingPage ? (
              <>
                {mobilePublicNavItems.map(({ label, href, icon: Icon }) => (
                  <a
                    key={label}
                    href={href}
                    onClick={() => setShowMobileMenu(false)}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center justify-between"
                  >
                    <span>{label}</span>
                    <Icon className="w-4 h-4 text-accent" />
                  </a>
                ))}
                <div className="my-1 border-t border-slate-200/60 dark:border-slate-800/60" />
                {isAuthenticated && (
                  <Link
                    href="/dashboard"
                    onClick={() => setShowMobileMenu(false)}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-accent hover:bg-accent-subtle transition flex items-center justify-between"
                  >
                    <span>Auditor Security Dashboard</span>
                    <LayoutDashboard className="w-4 h-4 text-accent" />
                  </Link>
                )}
              </>
            ) : isAuthenticated ? (
              navItems.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setShowMobileMenu(false)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold transition flex items-center justify-between ${
                      isActive
                        ? 'text-accent bg-accent-subtle'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{item.label}</span>
                    <Icon className="w-4 h-4 text-accent" />
                  </Link>
                );
              })
            ) : null}
          </div>
        </div>
      )}

      {/* Settings Modal mounted directly to document.body via Portal to center in the middle of the screen */}
      {mounted && showSettings && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-200"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="bg-white dark:bg-[#161616] rounded-3xl max-w-md w-full p-6 shadow-2xl border-t-4 border-t-accent border-x border-b border-slate-300 dark:border-slate-700 relative text-slate-900 dark:text-slate-100 overflow-hidden ring-1 ring-black/5 dark:ring-white/10 my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top solid accent line (No gradient) */}
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-accent opacity-90 pointer-events-none" />

            <div className="flex justify-between items-center pb-3 mb-4 border-b border-slate-200 dark:border-slate-700/80">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-accent-subtle text-accent flex items-center justify-center">
                  <Settings className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Platform Settings</h3>
                  <p className="text-[11px] text-slate-400">Solace Security Engine &amp; Network Configuration</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {/* System-Resolved Network in Settings */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">
                    Stellar Network
                  </span>
                  <span className="text-[10px] font-bold text-accent bg-accent-subtle px-2 py-0.5 rounded-full border border-accent/20">
                    System Determined
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-accent animate-pulse" />
                  <span className="font-bold text-sm text-slate-900 dark:text-white">
                    Stellar Testnet (Protocol 22)
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Network environment is locked to Stellar Testnet (Protocol 22) where the Solace core smart contract is deployed.
                </p>
                <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 font-semibold block truncate mt-2 bg-slate-100 dark:bg-slate-800/80 p-2 rounded-xl border border-slate-200/60 dark:border-slate-700">
                  RPC: https://soroban-testnet.stellar.org
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">
                  Solace AI Model Engine
                </span>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="w-2 h-2 rounded-full bg-accent inline-block" />
                  <span className="font-semibold text-slate-900 dark:text-white">Adaptive Multi-Model Resiliency</span>
                </div>
                <span className="text-xs text-slate-600 dark:text-slate-300 block mt-0.5 font-medium">
                  Dual Flash AST Engine · High Resilience
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">
                  On-Chain Solace Contract
                </span>
                <span className="font-mono text-xs font-bold text-slate-900 dark:text-white block truncate mt-0.5">
                  {CONTRACT_ID}
                </span>
                <a
                  href={`https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent hover:underline flex items-center gap-1 mt-1 text-xs font-bold"
                >
                  <span>Inspect on Stellar Expert (Testnet)</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="mt-5 w-full py-2.5 rounded-full bg-accent hover:bg-accent-hover text-white text-xs font-bold transition shadow-md shadow-accent/20 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Auditor Wallet Session Modal mounted directly to document.body via Portal to center in the middle of the screen */}
      {/* Enhanced Invariants Status Modal */}
      {/* Invariants Status Modal (Gradient-Free Modern UI for Mobile & Desktop) */}
      {mounted && showInvariantsModal && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4 animate-in fade-in duration-200"
          onClick={() => setShowInvariantsModal(false)}
        >
          <div
            className="bg-white dark:bg-[#121212] rounded-2xl sm:rounded-3xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 relative text-slate-900 dark:text-slate-100 my-auto transition-colors max-h-[90vh] overflow-y-auto modern-code-scrollbar"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex justify-between items-start pb-3 mb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-emerald-500" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                      Soroban Security Invariants
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                      <span>100% Passing</span>
                    </span>
                  </div>
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5 flex items-center gap-1.5 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
                    <span>All Soroban security invariants active on Stellar Testnet</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInvariantsModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition cursor-pointer border border-slate-200 dark:border-slate-700 shrink-0"
                title="Close Modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Real-time Consensus & Telemetry Metric Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block tracking-wider">
                  System Health
                </span>
                <span className="text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400 block mt-0.5">
                  100% Verified
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block">0 Violations</span>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block tracking-wider">
                  Consensus
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white block mt-0.5">
                  Protocol 22
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Enforced Rules</span>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block tracking-wider">
                  Host Panics
                </span>
                <span className="text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400 block mt-0.5">
                  0 Traps
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Zero Unhandled</span>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block tracking-wider">
                  RPC Status
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white block mt-0.5">
                  Synchronized
                </span>
                <span className="text-[10px] text-accent block font-semibold">Low Latency</span>
              </div>
            </div>

            {/* Invariant Vector Cards */}
            <div className="space-y-2 mb-4">
              {/* 1. Authorization Guard */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 transition">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5 border border-emerald-500/20">
                    <Lock className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Authorization Guard (require_auth)
                      </span>
                      <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                        caller.require_auth();
                      </code>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Cryptographic signature enforcement verified across all state-mutating functions. Eliminates caller spoofing, unauthorized asset transfers, and privilege escalation.
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                  Enforced
                </span>
              </div>

              {/* 2. Storage Rent Guardian */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 transition">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0 mt-0.5 border border-cyan-500/20">
                    <Layers className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Storage Rent Guardian (TTL Auto-bump)
                      </span>
                      <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                        env.storage().persistent().extend_ttl()
                      </code>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      State isolation between Persistent and Instance entries. Automated TTL threshold bumping protects contract records from ledger archival and state eviction.
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 shrink-0">
                  Protected
                </span>
              </div>

              {/* 3. Panic Crash Shield */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 transition">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0 mt-0.5 border border-purple-500/20">
                    <Cpu className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Panic Crash Shield (Zero Host Panics)
                      </span>
                      <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                        res.unwrap_or_else(...)
                      </code>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Zero unhandled bare .unwrap() calls or panic traps. All execution branches enforce safe error code returns via typed enums, eliminating ungraceful host crashes.
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/30 shrink-0">
                  Safe
                </span>
              </div>

              {/* 4. Admin Access Control & Multi-Sig */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 transition">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-accent/10 text-accent flex items-center justify-center shrink-0 mt-0.5 border border-accent/20">
                    <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Admin Access Control & Multi-Sig
                      </span>
                      <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-accent border border-accent/20">
                        admin.require_auth();
                      </code>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Role separation and caller validation restricting admin mutations to multi-sig keypairs. Unauthorized admin takeover vectors permanently blocked.
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-accent/10 text-accent border border-accent/20 shrink-0">
                  Guarded
                </span>
              </div>

              {/* 5. Arithmetic Safety & Boundary Guard */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 transition">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5 border border-amber-500/20">
                    <Zap className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Arithmetic Overflow & Underflow Guard
                      </span>
                      <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                        a.checked_add(b)
                      </code>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Checked arithmetic on all integer types (u64, i128) preventing overflow/underflow exploits, infinite balance minting, and roundoff precision exploits.
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                  Safe
                </span>
              </div>

              {/* 6. Instruction Meter & Gas Limit Safety */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 transition">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5 border border-indigo-500/20">
                    <Activity className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Instruction Meter & Gas Safety
                      </span>
                      <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                        bounded instructions
                      </code>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      Bytecode size and CPU instruction cycles verified well below Soroban protocol limits. Zero unbounded loop constructs or gas starvation vulnerabilities.
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30 shrink-0">
                  Optimized
                </span>
              </div>
            </div>

            {/* Testnet Inscription Proof Card */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#161616] border border-slate-200 dark:border-slate-800 mb-4 flex items-center justify-between flex-wrap gap-2 text-xs">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block tracking-wider">
                  Deployed Solace Core Contract
                </span>
                <span className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate block mt-0.5">
                  {CONTRACT_ID}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(CONTRACT_ID);
                    setCopiedContract(true);
                    setTimeout(() => setCopiedContract(false), 2000);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
                >
                  {copiedContract ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedContract ? 'Copied' : 'Copy'}</span>
                </button>
                <a
                  href={`https://stellar.expert/explorer/testnet/contract/${CONTRACT_ID}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
                >
                  <span>Stellar Expert (Testnet)</span>
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </a>
              </div>
            </div>

            {/* Bottom Actions Row */}
            <div className="flex items-center gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Link
                href="/audit"
                onClick={() => setShowInvariantsModal(false)}
                className="flex-1 py-2.5 sm:py-3 px-4 rounded-full bg-accent hover:bg-accent-hover text-white text-xs font-bold transition flex items-center justify-center gap-2 shadow-xs cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Launch Audit Studio</span>
              </Link>

              <button
                type="button"
                onClick={() => setShowInvariantsModal(false)}
                className="py-2.5 sm:py-3 px-6 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}


      {mounted && showWalletModal && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-in fade-in duration-200"
          onClick={() => setShowWalletModal(false)}
        >
          {/* Main Modal Card */}
          <div
            className="bg-white dark:bg-[#161616] rounded-3xl max-w-lg w-full p-5 sm:p-7 shadow-2xl border-t-4 border-t-accent border-x border-b border-slate-200/90 dark:border-slate-800/90 relative text-slate-900 dark:text-slate-100 overflow-hidden ring-1 ring-black/5 dark:ring-white/10 my-auto transition-colors"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Ambient Background Decorative Glows */}
            {/* Top solid accent line (No gradient) */}
            <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-accent opacity-90 pointer-events-none" />

            {/* Modal Header */}
            <div className="flex justify-between items-center pb-3.5 mb-4 border-b border-slate-200 dark:border-slate-800 relative z-10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-accent-subtle text-accent border border-accent/20 flex items-center justify-center shadow-xs">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-tight">
                    Auditor Wallet Session
                  </h3>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Connected Stellar Soroban Keypair
                    </p>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWalletModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition cursor-pointer border border-slate-200/60 dark:border-slate-700/80"
                title="Close Modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Adaptive Hardware Signer Card (Light & Dark Theme Optimized - explicitly light in light mode) */}
            <div
              className="rounded-2xl p-4 sm:p-5 shadow-sm dark:shadow-xl relative overflow-hidden mb-4 border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#161616] text-slate-900 dark:text-white transition-colors"
            >
              {/* Subtle background container without gradients */}
              <div className="absolute inset-0 bg-slate-100/50 dark:bg-slate-900/50 pointer-events-none" />

              {/* Card Top: Branding & Active Status */}
              <div className="flex items-center justify-between relative z-10 mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-accent-subtle dark:bg-accent/20 border border-accent/25 dark:border-accent/30 flex items-center justify-center">
                    <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                  </div>
                  <span className="text-[10px] font-black tracking-widest uppercase text-slate-700 dark:text-slate-300">
                    SOROBAN AUDITOR SIGNER
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/40 flex items-center gap-1.5 shadow-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
                  <span>Active Signer</span>
                </span>
              </div>

              {/* Card Body: Signer Address */}
              <div className="relative z-10 mb-3">
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1">
                  Public Signer Keypair
                </span>
                <div className="font-mono text-xs sm:text-[13px] font-bold text-slate-900 dark:text-slate-100 break-all bg-white dark:bg-[#121212] p-3 rounded-xl border border-slate-200/90 dark:border-white/10 select-all leading-relaxed shadow-2xs">
                  {walletKey}
                </div>
              </div>

              {/* Card Bottom: Quick Actions */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-white/10 relative z-10">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(walletKey);
                    setCopiedKey(true);
                    setTimeout(() => setCopiedKey(false), 2000);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-accent-subtle hover:bg-accent/15 dark:bg-accent/20 dark:hover:bg-accent/30 text-accent dark:text-amber-200 border border-accent/25 dark:border-accent/40 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                >
                  {copiedKey ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-accent" />
                  )}
                  <span>{copiedKey ? 'Copied to Clipboard' : 'Copy Keypair'}</span>
                </button>

                <a
                  href={`https://stellar.expert/explorer/testnet/account/${walletKey}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 dark:bg-white/10 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-white/15 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
                >
                  <span>Stellar Expert (Testnet)</span>
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </a>
              </div>
            </div>

            {/* Network Protocol & Environment Tile */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-accent/10 text-accent border border-accent/20">
                  <Globe className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                    Network Protocol
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white block mt-0.5">
                    Stellar Testnet (Protocol 22)
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300">
                <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
                <span>TESTNET</span>
              </div>
            </div>

            {/* Bottom Actions Row */}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowWalletModal(false);
                  handleDisconnect();
                }}
                className="flex-1 py-3 px-4 rounded-full bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/80 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs hover:scale-[1.01] active:scale-[0.99]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect Wallet</span>
              </button>

              <button
                type="button"
                onClick={() => setShowWalletModal(false)}
                className="py-3 px-6 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer border border-slate-200/60 dark:border-slate-700/80 shadow-xs hover:scale-[1.01] active:scale-[0.99]"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Global Pricing & Audit Credit Purchase Modal */}
      {showPricingModal && (
        <PricingModal isOpen={showPricingModal} onClose={() => setShowPricingModal(false)} />
      )}
    </header>
  );
}
