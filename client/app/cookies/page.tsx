import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { COOKIE_CATALOG, type ConsentCategory } from '../../lib/consent';
import CookieSettingsButton from './CookieSettingsButton';

export const metadata = {
  title: 'Cookie Policy · Solace',
  description: 'Which cookies and browser storage Solace uses, why, and how to change your choice.',
};

export default function CookiesPage() {
  const cats = Object.keys(COOKIE_CATALOG) as ConsentCategory[];
  return (
    <div className="w-full min-h-screen bg-[#f5f5f3] dark:bg-[#0b0b0b] text-slate-800 dark:text-slate-100 pb-24 md:pb-16">
      <main className="w-full max-w-[900px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white transition">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Solace
        </Link>

        <header className="mt-4 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="max-w-xl">
            <h1 className="text-[30px] sm:text-[36px] font-semibold tracking-tight text-slate-900 dark:text-white">Cookie Policy</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
              Solace uses a small number of cookies and browser storage entries. Essential ones make wallet sign-in and your audits work.
              Preferences and analytics are optional and off until you allow them. We do not use advertising or third-party tracking
              cookies.
            </p>
          </div>
          <CookieSettingsButton />
        </header>

        <div className="mt-8 space-y-5">
          {cats.map((cat) => {
            const info = COOKIE_CATALOG[cat];
            return (
              <section key={cat} className="rounded-3xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#141414] overflow-hidden">
                <div className="px-5 sm:px-6 pt-5 pb-4">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">{info.title}</h2>
                    <span
                      className={`h-5 px-2 inline-flex items-center rounded-full text-[10px] font-medium ${
                        cat === 'necessary' ? 'bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300' : 'bg-accent/20 text-amber-800 dark:text-accent'
                      }`}
                    >
                      {cat === 'necessary' ? 'Always on' : 'Optional'}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-400">{info.description}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12px]">
                    <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-500">
                      <tr>
                        <th className="px-5 sm:px-6 py-2 font-medium">Name</th>
                        <th className="px-3 py-2 font-medium">Type</th>
                        <th className="px-3 py-2 font-medium">Purpose</th>
                        <th className="px-5 sm:px-6 py-2 font-medium">Kept</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05] text-slate-700 dark:text-slate-300 align-top">
                      {info.items.map((it) => (
                        <tr key={it.name}>
                          <td className="px-5 sm:px-6 py-2.5 font-mono text-[11px] text-slate-900 dark:text-white break-all min-w-[140px]">{it.name}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">{it.kind}</td>
                          <td className="px-3 py-2.5 min-w-[200px]">{it.purpose}</td>
                          <td className="px-5 sm:px-6 py-2.5 text-slate-500 min-w-[120px]">{it.duration}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>

        <section className="mt-8 max-w-2xl space-y-3 text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Changing your choice</h2>
          <p>
            Use <span className="font-medium text-slate-800 dark:text-slate-200">Cookie settings</span> above or in the footer at any time. Turning a
            category off deletes what it stored on this device. You can also clear cookies and site data in your browser; you will then be signed
            out and asked again.
          </p>
          <p>
            Wallet transactions and the data described in our{' '}
            <Link href="/terms" className="underline underline-offset-2">
              Terms &amp; Conditions
            </Link>{' '}
            are handled separately from cookies.
          </p>
        </section>
      </main>
    </div>
  );
}
