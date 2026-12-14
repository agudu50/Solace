'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
  connectWallet as freighterConnect,
  detectWalletNetwork,
  getFreighterNetworkDetails,
  type FreighterNetworkResult,
  checkFreighterInstalled,
  WatchWalletChanges,
  authenticateWalletSession,
  fetchCurrentUserSession,
  logoutUserSession,
  registerWithEmail as apiRegisterEmail,
  loginWithEmail as apiLoginEmail,
  linkWalletToAccount as apiLinkWallet,
  type AuthUser,
} from '../utils/solaceService';
import NetworkSwitchModal from '../components/auth/NetworkSwitchModal';
import WalletUnavailableModal from '../components/auth/WalletUnavailableModal';
import { useToast } from './ToastContext';
import { hasConsent } from '../lib/consent';

const CREDITS_API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

interface WalletContextType {
  walletKey: string;
  user: AuthUser | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  network: 'testnet' | 'mainnet';
  walletNetwork: string;
  networkMismatch: boolean;
  showNetworkModal: boolean;
  setShowNetworkModal: (show: boolean) => void;
  checkWalletNetwork: () => Promise<boolean>;
  connecting: boolean;
  /** True until the initial session restore on page load has settled. */
  sessionLoading: boolean;
  freighterReady: boolean | null;
  connect: () => Promise<string>;
  authenticate: (action?: 'solace-auth-login' | 'solace-admin-login') => Promise<AuthUser>;
  loginWithEmail: (email: string, password: string) => Promise<AuthUser>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<AuthUser>;
  linkWallet: (address: string) => Promise<void>;
  /** Freighter address only; no sign-in, safe to cancel. */
  requestWalletAddress: () => Promise<string>;
  refreshUser: () => Promise<void>;
  disconnect: () => void;
  setNetwork: (network: 'testnet' | 'mainnet') => void;
  toggleNetwork: () => void;
  setWalletKeyDirectly: (key: string) => void;
}

const WalletContext = createContext<WalletContextType | undefined>(undefined);

/** Pages where a successful wallet connect should continue on to the dashboard. */
const ENTRY_PATHS = new Set(['/', '/login', '/signup', '/forgot-password']);
const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const SESSION_ACTIVITY_KEY = 'solace_session_last_activity';
// Signing out reloads the page, so the message to show afterwards is parked here.
const SIGNED_OUT_KEY = 'solace_signed_out_notice';

function recordSessionActivity() {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(SESSION_ACTIVITY_KEY, String(Date.now()));
    }
  } catch (_) {}
}

function startSessionActivity() {
  try {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('solace_wallet_disconnected');
    }
  } catch (_) {}
  recordSessionActivity();
}

function getSessionActivity() {
  try {
    return typeof window === 'undefined' ? 0 : Number(localStorage.getItem(SESSION_ACTIVITY_KEY));
  } catch (_) {
    return 0;
  }
}

export function WalletProvider({
  children,
  initialWallet = '',
  initialNetwork = 'testnet',
}: {
  children: ReactNode;
  initialWallet?: string;
  initialNetwork?: 'testnet' | 'mainnet';
}) {
  const router = useRouter();

  const [walletKey, setWalletKeyState] = useState<string>('');

  // Solace is strictly in the Stellar Testnet (Protocol 22) phase
  const [network, setNetworkState] = useState<'testnet' | 'mainnet'>('testnet');
  const [detectedWalletNetwork, setDetectedWalletNetwork] = useState<string>('TESTNET');
  const [networkMismatch, setNetworkMismatch] = useState<boolean>(false);
  const [showNetworkModal, setShowNetworkModal] = useState<boolean>(false);
  const [showWalletUnavailableModal, setShowWalletUnavailableModal] = useState<boolean>(false);
  const [connecting, setConnecting] = useState<boolean>(false);
  const [freighterReady, setFreighterReady] = useState<boolean | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionLoading, setSessionLoading] = useState<boolean>(true);

  const requestFreighterConnection = async () => {
    try {
      return await freighterConnect();
    } catch (err) {
      if (err instanceof Error && err.message === 'FREIGHTER_NOT_INSTALLED') {
        setShowWalletUnavailableModal(true);
      }
      throw err;
    }
  };
  const closeWalletUnavailableModal = useCallback(() => setShowWalletUnavailableModal(false), []);

  // Only super admins may use the admin console; the plain 'admin' role grants nothing.
  const isAdmin = Boolean(user && user.role === 'super_admin');
  const toast = useToast();

  const announceSignIn = (signedIn: AuthUser) => {
    const who = signedIn.name || (signedIn.address ? `${signedIn.address.slice(0, 5)}…${signedIn.address.slice(-4)}` : signedIn.email);
    toast.success('Signed in', who ? `Welcome, ${who}.` : undefined);
  };

  useEffect(() => {
    try {
      const reason = sessionStorage.getItem(SIGNED_OUT_KEY);
      if (!reason) return;
      sessionStorage.removeItem(SIGNED_OUT_KEY);
      // Red (the error style, without its "Report problem" button) so leaving stands out from signing in.
      toast.show({
        tone: 'error',
        title: 'Signed out',
        message: reason === 'idle' ? 'You were signed out after 30 minutes without activity.' : 'You have been signed out.',
        duration: 4000,
      });
    } catch (_) {}
  }, [toast]);

  // While a visitor is on an entry page, get the dashboard ready in the background so
  // it opens straight after they sign. router.prefetch does nothing under `next dev`,
  // so there a plain request makes the dev server compile the page ahead of time.
  const pathname = usePathname();
  useEffect(() => {
    if (!ENTRY_PATHS.has(pathname)) return;
    const timer = setTimeout(() => {
      if (process.env.NODE_ENV === 'development') fetch('/dashboard').catch(() => {});
      else router.prefetch('/dashboard');
    }, 1500); // after the entry page itself has loaded
    return () => clearTimeout(timer);
  }, [pathname, router]);

  // Live credit balance: the server pushes every change (admin grant, purchase,
  // audit) over Server-Sent Events. We update the user object (navbar badge) and
  // broadcast `solace-credits-updated` so pages holding their own balance refresh.
  const creditAddress = walletKey || user?.address || '';
  useEffect(() => {
    if (!creditAddress || typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    const es = new EventSource(`${CREDITS_API}/api/credits/stream/${creditAddress}`, { withCredentials: true });

    es.addEventListener('balance', (e) => {
      let evt: { balance?: any; reason?: string; delta?: number } = {};
      try {
        evt = JSON.parse((e as MessageEvent).data);
      } catch {
        return;
      }
      const balance = evt.balance;
      if (!balance || typeof balance.availableCredits !== 'number') return;

      setUser((prev) => (prev ? { ...prev, availableCredits: balance.availableCredits } : prev));
      window.dispatchEvent(new CustomEvent('solace-credits-updated', { detail: { balance, reason: evt.reason, delta: evt.delta } }));

      if (evt.reason === 'ADMIN_ADJUSTMENT' && evt.delta) {
        const n = Math.abs(evt.delta);
        const noun = n === 1 ? 'credit' : 'credits';
        if (evt.delta > 0) {
          toast.success(`${n} audit ${noun} added`, `An administrator credited your wallet. New balance: ${balance.availableCredits}.`);
        } else {
          toast.info(`${n} audit ${noun} removed`, `An administrator adjusted your balance. New balance: ${balance.availableCredits}.`);
        }
      }
    });
    // New notification for this wallet (content-free ping; the bell fetches details with the session).
    es.addEventListener('notify', () => {
      window.dispatchEvent(new CustomEvent('solace-notify'));
    });
    // EventSource reconnects on its own after network errors.
    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creditAddress]);
  const isSuperAdmin = Boolean(user && user.role === 'super_admin');

  // Load authenticated session on mount ONLY if active verified token or session cookie exists
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const isDisconnected = localStorage.getItem('solace_wallet_disconnected') === 'true';
      const token = sessionStorage.getItem('solace_auth_token');
      const hasCookie = document.cookie.includes('solace_session=');
      if (isDisconnected || (!token && !hasCookie)) {
        setUser(null);
        setWalletKeyState('');
        try {
          localStorage.removeItem('solace_connected_wallet');
          sessionStorage.removeItem('solace_auth_token');
          sessionStorage.removeItem('solace_user_role');
          document.cookie = 'solace_connected_wallet=; path=/; max-age=0; SameSite=Lax';
          document.cookie = 'solace_session=; path=/; max-age=0; SameSite=Lax';
        } catch (_) {}
        setSessionLoading(false);
        return;
      }

      // Immediately hydrate the cached wallet key while /api/auth/me verifies the session
      // so refreshing on authenticated pages does not flash "Log in / Connect wallet".
      const cachedWallet = localStorage.getItem('solace_connected_wallet');
      if (cachedWallet && /^G[A-Z0-9]{55}$/.test(cachedWallet)) {
        setWalletKeyState(cachedWallet);
      }
    }

    fetchCurrentUserSession().then((authenticatedUser) => {
      if (authenticatedUser) {
        setUser(authenticatedUser);
        setWalletKeyState(authenticatedUser.address || '');
      } else {
        setUser(null);
        setWalletKeyState('');
        try {
          localStorage.removeItem('solace_connected_wallet');
          sessionStorage.removeItem('solace_auth_token');
          sessionStorage.removeItem('solace_user_role');
          localStorage.setItem('solace_wallet_disconnected', 'true');
          document.cookie = 'solace_connected_wallet=; path=/; max-age=0; SameSite=Lax';
          document.cookie = 'solace_session=; path=/; max-age=0; SameSite=Lax';
        } catch (_) {}
      }
    })
      .catch(() => {})
      .finally(() => setSessionLoading(false));
  }, []);

  const syncWalletToStorageAndCookies = useCallback((key: string) => {
    if (typeof window === 'undefined') return;
    try {
      if (key && /^G[A-Z0-9]{55}$/.test(key)) {
        localStorage.removeItem('solace_wallet_disconnected');
        localStorage.setItem('solace_connected_wallet', key);
        // Session cookie (no max-age): cleared when the browser closes, like the login.
        document.cookie = `solace_connected_wallet=${key}; path=/; SameSite=Lax`;
      } else {
        localStorage.removeItem('solace_connected_wallet');
        document.cookie = 'solace_connected_wallet=; path=/; max-age=0; SameSite=Lax';
        document.cookie = 'solace_connected_wallet=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
      }
    } catch (_) {}
  }, []);

  const syncNetworkToStorageAndCookies = useCallback((net: 'testnet' | 'mainnet') => {
    if (typeof window === 'undefined') return;
    try {
      // Preference storage: only with consent (the app always runs on testnet anyway).
      if (hasConsent('preferences')) {
        localStorage.setItem('solace-network', 'testnet');
        document.cookie = `solace_network=testnet; path=/; max-age=31536000; SameSite=Lax`;
      }
    } catch (_) {}
  }, []);

  const setWalletKeyDirectly = useCallback((key: string) => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('solace_wallet_disconnected');
    }
    setWalletKeyState(key);
    syncWalletToStorageAndCookies(key);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('solace-wallet-updated', { detail: { walletKey: key } }));
    }
  }, [syncWalletToStorageAndCookies]);

  const setNetwork = useCallback((net: 'testnet' | 'mainnet') => {
    setNetworkState('testnet');
    syncNetworkToStorageAndCookies('testnet');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('solace-network-updated', { detail: { network: 'testnet' } }));
    }
  }, [syncNetworkToStorageAndCookies]);

  const toggleNetwork = useCallback(() => {
    // Contract is currently deployed on Testnet
    setNetwork('testnet');
  }, [setNetwork]);

  // Initial client hydration check and live wallet watcher
  useEffect(() => {
    try {
      // Preference storage: only with consent (the app always runs on testnet anyway).
      if (hasConsent('preferences')) {
        localStorage.setItem('solace-network', 'testnet');
        document.cookie = `solace_network=testnet; path=/; max-age=31536000; SameSite=Lax`;
      }
      setNetworkState('testnet');
    } catch (_) {}

    checkFreighterInstalled().then((installed) => {
      setFreighterReady(installed);
    });

    const handleWalletEvent = (e: any) => {
      const key = e.detail?.walletKey ?? '';
      setWalletKeyState(key);
      syncWalletToStorageAndCookies(key);
    };

    const handleNetworkEvent = () => {
      setNetworkState('testnet');
    };

    window.addEventListener('solace-wallet-updated', handleWalletEvent);
    window.addEventListener('solace-network-updated', handleNetworkEvent);

    return () => {
      window.removeEventListener('solace-wallet-updated', handleWalletEvent);
      window.removeEventListener('solace-network-updated', handleNetworkEvent);
    };
  }, [syncWalletToStorageAndCookies, syncNetworkToStorageAndCookies]);

  const checkWalletNetwork = useCallback(async (): Promise<boolean> => {
    try {
      const netInfo = await getFreighterNetworkDetails();
      if (netInfo && !netInfo.isTestnet) {
        setDetectedWalletNetwork(netInfo.network);
        setNetworkMismatch(true);
        setShowNetworkModal(true);
        return false;
      }
      setDetectedWalletNetwork('TESTNET');
      setNetworkMismatch(false);
      setShowNetworkModal(false);
      return true;
    } catch (_) {
      return true;
    }
  }, []);

  // Listen for window focus to check wallet network changes without continuous polling loops (prevents EventEmitter memory leaks)
  useEffect(() => {
    if (!walletKey || typeof window === 'undefined') {
      return;
    }

    const handleWindowFocus = () => {
      checkWalletNetwork();
    };

    window.addEventListener('focus', handleWindowFocus);
    return () => {
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [walletKey, checkWalletNetwork]);

  /**
   * Cryptographic challenge authentication workflow.
   * Prompts wallet to unlock with password and sign cryptographic challenge.
   */
  const authenticate = async (
    action: 'solace-auth-login' | 'solace-admin-login' = 'solace-auth-login'
  ): Promise<AuthUser> => {
    setConnecting(true);
    try {
      // 1. Network Guard: Check network FIRST before requesting signature
      const netInfo = await getFreighterNetworkDetails();
      if (netInfo && !netInfo.isTestnet) {
        setDetectedWalletNetwork(netInfo.network);
        setNetworkMismatch(true);
        setShowNetworkModal(true);
        throw new Error(`NETWORK_MISMATCH: Freighter is currently connected to ${netInfo.network}. Please switch to Stellar Testnet (Protocol 22) in your Freighter extension.`);
      }

      // 2. Prompt Freighter to unlock and approve access (requires password)
      const key = await requestFreighterConnection();
      if (!key || !/^G[A-Z0-9]{55}$/.test(key)) {
        throw new Error('Wallet authorization was cancelled. Please unlock Freighter and approve access.');
      }

      // 3. Cryptographically authenticate via challenge signature
      const authRes = await authenticateWalletSession(key, action, { skipNetworkCheck: true });
      if (!authRes || !authRes.success || !authRes.user) {
        throw new Error('Authentication signature verification failed.');
      }

      const authUser = authRes.user;

      // 4. ONLY ONCE AUTHENTICATED: Set session state and storage
      if (typeof window !== 'undefined') {
        localStorage.removeItem('solace_wallet_disconnected');
      }
      setWalletKeyState(key);
      syncWalletToStorageAndCookies(key);
      setUser(authUser);
      startSessionActivity();
      setNetworkMismatch(false);
      setShowNetworkModal(false);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('solace-wallet-updated', { detail: { walletKey: key, user: authUser } })
        );
      }

      announceSignIn(authUser);
      return authUser;
    } catch (err: any) {
      // On ANY cancellation or failure: strictly wipe state and DO NOT allow system access
      setUser(null);
      setWalletKeyState('');
      syncWalletToStorageAndCookies('');
      if (typeof window !== 'undefined') {
        localStorage.setItem('solace_wallet_disconnected', 'true');
        localStorage.removeItem('solace_connected_wallet');
        sessionStorage.removeItem('solace_auth_token');
        sessionStorage.removeItem('solace_user_role');
        document.cookie = 'solace_connected_wallet=; path=/; max-age=0; SameSite=Lax';
        document.cookie = 'solace_session=; path=/; max-age=0; SameSite=Lax';
      }
      throw err;
    } finally {
      setConnecting(false);
    }
  };

  /**
   * Standard wallet connect:
   * Prompts user to unlock Freighter with their password, verifies session on backend,
   * without falling back on cancellation. Redirects to /dashboard only when connecting from an entry page.
   */
  const connect = async (): Promise<string> => {
    setConnecting(true);
    // Warm the dashboard route while the user is busy in Freighter, so the
    // redirect after a successful sign-in doesn't wait on loading the page.
    const fromEntryPage = typeof window !== 'undefined' && ENTRY_PATHS.has(window.location.pathname);
    if (fromEntryPage) router.prefetch('/dashboard');
    try {
      // 1. Network Guard: Check network FIRST
      const netInfo = await getFreighterNetworkDetails();
      if (netInfo && !netInfo.isTestnet) {
        setDetectedWalletNetwork(netInfo.network);
        setNetworkMismatch(true);
        setShowNetworkModal(true);
        throw new Error(`NETWORK_MISMATCH: Freighter is currently connected to ${netInfo.network}. Please switch to Stellar Testnet (Protocol 22) in your Freighter extension.`);
      }

      // 2. Prompt Freighter to unlock and request access (user MUST type password in Freighter)
      const key = await requestFreighterConnection();
      if (!key || !/^G[A-Z0-9]{55}$/.test(key)) {
        throw new Error('Wallet authorization was cancelled. Please unlock Freighter and approve access.');
      }

      // 3. Establish cryptographically verified session on backend
      const authRes = await authenticateWalletSession(key, 'solace-auth-login', { skipNetworkCheck: true });
      if (!authRes || !authRes.success || !authRes.user) {
        throw new Error('Wallet authentication failed.');
      }

      const authUser = authRes.user;

      // 4. Set session state and storage ONLY on successful verification
      if (typeof window !== 'undefined') {
        localStorage.removeItem('solace_wallet_disconnected');
      }
      setWalletKeyState(key);
      syncWalletToStorageAndCookies(key);
      setUser(authUser);
      startSessionActivity();
      setNetworkMismatch(false);
      setShowNetworkModal(false);
      announceSignIn(authUser);

      if (typeof window !== 'undefined') {
        // Send users who connect from an entry page (landing, login, signup) to their dashboard
        // first, then notify listeners. Connecting from inside the app (e.g. /audit) keeps them in place.
        if (fromEntryPage && ENTRY_PATHS.has(window.location.pathname)) {
          // Show progress right away: the wallet popup has closed but the page hasn't changed yet.
          window.dispatchEvent(new Event('solace:navigate'));
          router.push('/dashboard');
        }
        window.dispatchEvent(
          new CustomEvent('solace-wallet-updated', { detail: { walletKey: key, user: authUser } })
        );
      }

      return key;
    } catch (err: any) {
      // On ANY cancellation or failure: strictly wipe state and DO NOT auto-connect
      setUser(null);
      setWalletKeyState('');
      syncWalletToStorageAndCookies('');
      if (typeof window !== 'undefined') {
        localStorage.setItem('solace_wallet_disconnected', 'true');
        localStorage.removeItem('solace_connected_wallet');
        sessionStorage.removeItem('solace_auth_token');
        sessionStorage.removeItem('solace_user_role');
        document.cookie = 'solace_connected_wallet=; path=/; max-age=0; SameSite=Lax';
        document.cookie = 'solace_session=; path=/; max-age=0; SameSite=Lax';
      }
      throw err;
    } finally {
      setConnecting(false);
    }
  };

  const refreshUser = useCallback(async () => {
    try {
      const activeUser = await fetchCurrentUserSession();
      if (activeUser) {
        setUser(activeUser);
        if (activeUser.address) {
          setWalletKeyState(activeUser.address);
          syncWalletToStorageAndCookies(activeUser.address);
        }
      }
    } catch (_) {}
  }, [syncWalletToStorageAndCookies]);

  // A cancelled wallet prompt or a sign-out sets 'solace_wallet_disconnected', which makes
  // every page load treat the visitor as signed out. A successful email sign-in must clear it,
  // or the new session is wiped again on the next load.
  const clearSignedOutFlag = () => {
    try {
      localStorage.removeItem('solace_wallet_disconnected');
      document.documentElement.setAttribute('data-auth', 'in');
    } catch (_) {}
  };

  /**
   * Ask Freighter for the wallet address only. Unlike connect(), this never signs in,
   * never replaces the current session and never signs anyone out if cancelled.
   * Used to link a wallet to an email account.
   */
  const requestWalletAddress = async (): Promise<string> => {
    const netInfo = await getFreighterNetworkDetails();
    if (netInfo && !netInfo.isTestnet) {
      setDetectedWalletNetwork(netInfo.network);
      setNetworkMismatch(true);
      setShowNetworkModal(true);
      throw new Error(`NETWORK_MISMATCH: Freighter is connected to ${netInfo.network}. Switch to Stellar Testnet and try again.`);
    }
    const key = await requestFreighterConnection();
    if (!key || !/^G[A-Z0-9]{55}$/.test(key)) throw new Error('Wallet access was cancelled in Freighter.');
    return key;
  };

  const loginWithEmail = async (email: string, pass: string): Promise<AuthUser> => {
    setConnecting(true);
    try {
      const res = await apiLoginEmail(email, pass);
      clearSignedOutFlag();
      setUser(res.user);
      startSessionActivity();
      if (res.user.address) {
        setWalletKeyState(res.user.address);
        syncWalletToStorageAndCookies(res.user.address);
      }
      announceSignIn(res.user);
      return res.user;
    } finally {
      setConnecting(false);
    }
  };

  const registerWithEmail = async (name: string, email: string, pass: string): Promise<AuthUser> => {
    setConnecting(true);
    try {
      const res = await apiRegisterEmail(name, email, pass);
      clearSignedOutFlag();
      setUser(res.user);
      startSessionActivity();
      announceSignIn(res.user);
      return res.user;
    } finally {
      setConnecting(false);
    }
  };

  const linkWallet = async (address: string): Promise<void> => {
    setConnecting(true);
    try {
      const res = await apiLinkWallet(address);
      setWalletKeyState(res.walletAddress);
      syncWalletToStorageAndCookies(res.walletAddress);
      await refreshUser();
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = useCallback(() => {
    // Immediate feedback: the reload below takes a moment, and "Signed out" shows after it.
    toast.show({ tone: 'error', title: 'Signing out…' });
    setWalletKeyState('');
    setUser(null);
    setNetworkMismatch(false);
    setShowNetworkModal(false);
    logoutUserSession();
    if (typeof window !== 'undefined') {
      try {
        // The idle timer records its own reason first; keep it.
        if (!sessionStorage.getItem(SIGNED_OUT_KEY)) sessionStorage.setItem(SIGNED_OUT_KEY, 'manual');
        localStorage.removeItem('solace_connected_wallet');
        sessionStorage.removeItem('solace_auth_token');
        sessionStorage.removeItem('solace_user_role');
        localStorage.removeItem(SESSION_ACTIVITY_KEY);
        localStorage.setItem('solace_wallet_disconnected', 'true');
        document.cookie = 'solace_connected_wallet=; path=/; max-age=0; SameSite=Lax';
        document.cookie = 'solace_connected_wallet=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
        document.cookie = 'solace_session=; path=/; max-age=0; SameSite=Lax';
      } catch (_) {}
      window.dispatchEvent(new CustomEvent('solace-wallet-updated', { detail: { walletKey: '', user: null } }));
      window.location.href = '/';
    }
  }, [toast]);

  useEffect(() => {
    if (!user || typeof window === 'undefined') return;

    let lastActivityAt = getSessionActivity();
    if (!Number.isFinite(lastActivityAt) || lastActivityAt <= 0) {
      lastActivityAt = Date.now();
      recordSessionActivity();
    }
    let lastPersistedActivityAt = lastActivityAt;

    const recordActivity = () => {
      lastActivityAt = Date.now();
      if (lastActivityAt - lastPersistedActivityAt >= 5_000) {
        lastPersistedActivityAt = lastActivityAt;
        recordSessionActivity();
      }
    };
    const checkIdleSession = () => {
      const sharedActivityAt = getSessionActivity();
      if (Number.isFinite(sharedActivityAt) && sharedActivityAt > lastActivityAt) {
        lastActivityAt = sharedActivityAt;
      }
      if (Date.now() - lastActivityAt >= SESSION_IDLE_TIMEOUT_MS) {
        try {
          sessionStorage.setItem(SIGNED_OUT_KEY, 'idle');
        } catch (_) {}
        disconnect();
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_ACTIVITY_KEY && event.newValue) {
        const sharedActivityAt = Number(event.newValue);
        if (Number.isFinite(sharedActivityAt) && sharedActivityAt > lastActivityAt) {
          lastActivityAt = sharedActivityAt;
        }
      } else if (event.key === 'solace_wallet_disconnected' && event.newValue === 'true') {
        disconnect();
      }
    };

    const activityEvents: Array<keyof WindowEventMap> = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart'];
    activityEvents.forEach((event) => window.addEventListener(event, recordActivity, { passive: true }));
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', checkIdleSession);
    const intervalId = window.setInterval(checkIdleSession, 15_000);

    return () => {
      activityEvents.forEach((event) => window.removeEventListener(event, recordActivity));
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', checkIdleSession);
      window.clearInterval(intervalId);
    };
  }, [user, disconnect]);

  const handleRecheckAndConnect = async (): Promise<boolean> => {
    try {
      const netInfo = await getFreighterNetworkDetails();
      if (!netInfo || netInfo.isTestnet) {
        setDetectedWalletNetwork('TESTNET');
        setNetworkMismatch(false);
        setShowNetworkModal(false);
        await connect();
        return true;
      }
      setDetectedWalletNetwork(netInfo.network);
      setNetworkMismatch(true);
      return false;
    } catch (err: any) {
      if (err?.message?.includes('NETWORK_MISMATCH')) {
        return false;
      }
      throw err;
    }
  };

  return (
    <WalletContext.Provider
      value={{
        walletKey,
        user,
        isAdmin,
        isSuperAdmin,
        network,
        walletNetwork: detectedWalletNetwork,
        networkMismatch,
        showNetworkModal,
        setShowNetworkModal,
        checkWalletNetwork,
        connecting,
        sessionLoading,
        freighterReady,
        connect,
        authenticate,
        loginWithEmail,
        registerWithEmail,
        linkWallet,
        requestWalletAddress,
        refreshUser,
        disconnect,
        setNetwork,
        toggleNetwork,
        setWalletKeyDirectly,
      }}
    >
      {children}
      <NetworkSwitchModal
        isOpen={showNetworkModal}
        onClose={() => setShowNetworkModal(false)}
        currentNetwork={detectedWalletNetwork}
        requiredNetwork="Stellar Testnet (Protocol 22)"
        onRecheckAndConnect={handleRecheckAndConnect}
      />
      <WalletUnavailableModal
        isOpen={showWalletUnavailableModal}
        onClose={closeWalletUnavailableModal}
        onCheckAgain={async () => {
          const detected = await checkFreighterInstalled();
          setFreighterReady(detected);
          return detected;
        }}
      />
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const context = useContext(WalletContext);
  if (!context) {
    throw new Error('useWallet must be used within a WalletProvider');
  }
  return context;
}
