/**
 * Cookie & storage consent.
 *
 * The choice is stored in the `solace_consent` cookie (1 year) so it is readable
 * on every page. Bump CONSENT_VERSION when the cookie list changes materially:
 * everyone is asked again.
 *
 *  - necessary   always on: sign-in session, wallet connection, your audits.
 *  - preferences theme, network choice, remembered report email.
 *  - analytics   anonymous presence counter (which page is open, unique devices).
 */
export const CONSENT_VERSION = 1;
const COOKIE = 'solace_consent';

export type ConsentCategory = 'necessary' | 'preferences' | 'analytics';

export interface Consent {
  v: number;
  preferences: boolean;
  analytics: boolean;
  at: string;
}

export interface CookieInfo {
  name: string;
  kind: 'Cookie' | 'Local storage' | 'Session storage' | 'Cookie / local storage';
  purpose: string;
  duration: string;
}

export const COOKIE_CATALOG: Record<ConsentCategory, { title: string; description: string; items: CookieInfo[] }> = {
  necessary: {
    title: 'Strictly necessary',
    description: 'Needed to sign you in with your wallet, keep you signed in and show your own audits. These cannot be switched off.',
    items: [
      { name: 'solace_session', kind: 'Cookie', purpose: 'Secure, HTTP-only sign-in session after you sign the wallet challenge.', duration: 'Until you close the browser (server session ends after 24 h)' },
      { name: 'solace_connected_wallet', kind: 'Cookie', purpose: 'Remembers which Stellar wallet is connected.', duration: 'Until you close the browser' },
      { name: 'solace_consent', kind: 'Cookie', purpose: 'Stores the choices you make in this banner.', duration: '1 year' },
      { name: 'solace_auth_token, solace_user_role', kind: 'Session storage', purpose: 'Authenticates API requests in this tab.', duration: 'Until the tab closes' },
      { name: 'solace_wallet_disconnected', kind: 'Local storage', purpose: 'Keeps you signed out after you disconnect.', duration: 'Until cleared' },
      { name: 'solace_audit_history, solace-active-contract-audit, solace_editor_code', kind: 'Local storage', purpose: 'Your audit reports, the active contract and unsaved editor code, so they survive a refresh.', duration: 'Until cleared' },
      { name: 'solace_resolved_issues', kind: 'Local storage', purpose: 'Findings you marked as resolved on your dashboard.', duration: 'Until cleared' },
    ],
  },
  preferences: {
    title: 'Preferences',
    description: 'Remember your choices so you do not have to set them again.',
    items: [
      { name: 'solace-theme', kind: 'Local storage', purpose: 'Light or dark mode.', duration: 'Until cleared' },
      { name: 'solace_network, solace-network', kind: 'Cookie / local storage', purpose: 'Selected Stellar network.', duration: '1 year' },
      { name: 'solace_report_email', kind: 'Local storage', purpose: 'Pre-fills your email the next time you report a problem.', duration: 'Until cleared' },
    ],
  },
  analytics: {
    title: 'Analytics',
    description: 'An anonymous presence counter so we can see how many people use Solace and which pages they open. No advertising, nothing shared with third parties.',
    items: [
      { name: 'solace_client_id', kind: 'Local storage', purpose: 'Random device id used to count unique visitors.', duration: 'Until cleared' },
      { name: 'solace_visitor_id', kind: 'Session storage', purpose: 'Random per-tab id for the live "who is online" count.', duration: 'Until the tab closes' },
    ],
  },
};

/** Storage keys to delete when a category is turned off. */
const KEYS_BY_CATEGORY: Record<'preferences' | 'analytics', { local: string[]; session: string[]; cookies: string[] }> = {
  preferences: { local: ['solace-theme', 'solace-network', 'solace_report_email'], session: [], cookies: ['solace_network'] },
  analytics: { local: ['solace_client_id'], session: ['solace_visitor_id'], cookies: [] },
};

export function readConsent(): Consent | null {
  if (typeof document === 'undefined') return null;
  try {
    const raw = document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE}=`));
    if (!raw) return null;
    const parsed = JSON.parse(decodeURIComponent(raw.slice(COOKIE.length + 1)));
    if (!parsed || parsed.v !== CONSENT_VERSION) return null;
    return { v: parsed.v, preferences: Boolean(parsed.preferences), analytics: Boolean(parsed.analytics), at: parsed.at };
  } catch {
    return null;
  }
}

/** True when the category is allowed. `necessary` is always allowed. */
export function hasConsent(category: ConsentCategory): boolean {
  if (category === 'necessary') return true;
  const c = readConsent();
  return Boolean(c && c[category]);
}

export function saveConsent(choice: { preferences: boolean; analytics: boolean }) {
  const value: Consent = { v: CONSENT_VERSION, preferences: choice.preferences, analytics: choice.analytics, at: new Date().toISOString() };
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE}=${encodeURIComponent(JSON.stringify(value))}; path=/; max-age=31536000; SameSite=Lax${secure}`;

  // Withdrawing consent removes what that category stored.
  for (const cat of ['preferences', 'analytics'] as const) {
    if (value[cat]) continue;
    const k = KEYS_BY_CATEGORY[cat];
    try {
      k.local.forEach((key) => localStorage.removeItem(key));
      k.session.forEach((key) => sessionStorage.removeItem(key));
      k.cookies.forEach((name) => (document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`));
    } catch (_) {}
  }

  window.dispatchEvent(new CustomEvent('solace-consent-changed', { detail: value }));
  return value;
}

/** Reopen the cookie settings from anywhere (footer link, policy page). */
export function openCookieSettings() {
  window.dispatchEvent(new CustomEvent('solace-open-cookie-settings'));
}
