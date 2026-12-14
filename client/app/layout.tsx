import type { Metadata } from 'next';
import React from 'react';
import dynamic from 'next/dynamic';
import { Inter, DM_Mono } from 'next/font/google';
import './globals.css';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import SidebarDock from '../components/layout/SidebarDock';
import { WalletProvider } from '../context/WalletContext';
import { ToastProvider } from '../context/ToastContext';
import NavProgress from '../components/layout/NavProgress';
import PresenceBeacon from '../components/layout/PresenceBeacon';
import TermsGate from '../components/auth/TermsGate';
import WalletLinkGate from '../components/auth/WalletLinkGate';
import PageTour from '../components/layout/PageTour';
import CookieConsent from '../components/layout/CookieConsent';
const ReportIssueDialog = dynamic(() => import('../components/layout/ReportIssueDialog'), { ssr: false });

const sans = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const mono = DM_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono', display: 'swap' });

export const metadata: Metadata = {
  title: 'Solace | AI-Powered Stellar & Soroban Smart Contract Auditor',
  description: 'Detect bugs and security vulnerabilities in Soroban smart contracts before and after deployment.',
  icons: {
    icon: '/solace-logo.jpg',
    shortcut: '/solace-logo.jpg',
    apple: '/solace-logo.jpg',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // No cookies() here: reading request cookies makes every route dynamic (no
  // prefetch, a server round-trip per click). The wallet session is restored
  // client-side by WalletProvider, which never used these initial values.

  // Render the app's dark theme by default so the server HTML cannot briefly expose the
  // light-mode background. The head script adjusts this before paint for saved/system light mode.
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* Critical theme colours, inline so the very first frame is already the right
            colour even before the Tailwind stylesheet has loaded (otherwise the browser
            paints its default white page, then the body fades to dark: a light flicker). */}
        <style
          dangerouslySetInnerHTML={{
            __html: `html{background:#f7f7f6;color-scheme:light}html.dark{background:#0e0e0e;color-scheme:dark}` +
              // Pre-paint auth hint (set by the script below) so the navbar shows the right
              // controls on the first frame instead of swapping them once the session loads.
              `html[data-auth="in"] .auth-out-only{display:none!important}html:not([data-auth="in"]) .auth-in-only{display:none!important}`,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                const theme = localStorage.getItem('solace-theme') || sessionStorage.getItem('solace-theme');
                const dark = theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
                document.documentElement.classList.toggle('dark', dark);
                document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
                // Logins now live in sessionStorage (end when the browser closes).
                // Drop tokens persisted by older builds so they can't restore a session.
                localStorage.removeItem('solace_auth_token');
                localStorage.removeItem('solace_user_role');
                const isDisconnected = localStorage.getItem('solace_wallet_disconnected') === 'true';
                const authToken = sessionStorage.getItem('solace_auth_token');
                document.documentElement.setAttribute('data-auth', !isDisconnected && authToken ? 'in' : 'out');
                if (isDisconnected || !authToken) {
                  document.cookie = 'solace_connected_wallet=; path=/; max-age=0; SameSite=Lax';
                  document.cookie = 'solace_session=; path=/; max-age=0; SameSite=Lax';
                  localStorage.removeItem('solace_connected_wallet');
                }
                const storedNet = localStorage.getItem('solace-network');
                if (storedNet && !document.cookie.includes('solace_network=')) {
                  document.cookie = 'solace_network=' + storedNet + '; path=/; max-age=31536000; SameSite=Lax';
                }
              } catch (_) {}
            `,
          }}
        />
      </head>
      <body className={`${sans.variable} ${mono.variable} font-sans bg-transparent text-slate-800 dark:text-slate-100 min-h-screen antialiased flex flex-col justify-between selection:bg-accent selection:text-white overflow-x-hidden w-full max-w-full`}>
        <ToastProvider>
          <WalletProvider>
            <NavProgress />
            <PresenceBeacon />
            <ReportIssueDialog />
            <TermsGate />
            <WalletLinkGate />
            <CookieConsent />
            <Navbar />
            <div className="flex-grow w-full max-w-full overflow-x-hidden">
              <PageTour />
              {children}
            </div>
            <SidebarDock />
            <Footer />
          </WalletProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
