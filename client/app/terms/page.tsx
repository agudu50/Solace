import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { TERMS_EFFECTIVE, TERMS_SECTIONS, TERMS_VERSION } from '../../lib/terms';

export const metadata = {
  title: 'Terms & Conditions · Solace',
  description: 'The terms for using Solace, the AI security auditor for Stellar Soroban smart contracts.',
};

export default function TermsPage() {
  return (
    <div className="w-full min-h-screen bg-[#f5f5f3] dark:bg-[#0b0b0b] text-slate-800 dark:text-slate-100 pb-24 md:pb-16">
      <main className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white transition">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Solace
        </Link>

        <header className="mt-4 max-w-2xl">
          <h1 className="text-[30px] sm:text-[36px] font-semibold tracking-tight text-slate-900 dark:text-white">Terms &amp; Conditions</h1>
          <p className="mt-2 text-sm text-slate-500">
            Effective {TERMS_EFFECTIVE} · Version {TERMS_VERSION}
          </p>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
            These terms explain how Solace works, what you can expect from its AI security reports, how credits and payments work, and
            what we expect from you. You must accept them before using the app.
          </p>
        </header>

        {/* At a glance */}
        <section className="mt-8 rounded-3xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#141414] p-5 sm:p-7">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">At a glance</h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {TERMS_SECTIONS.map((s) => (
              <li key={s.id} className="flex items-start gap-2.5 text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <span className="mt-2 w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                <span>
                  <a href={`#${s.id}`} className="font-medium text-slate-900 dark:text-white hover:underline">
                    {s.title.replace(/^\d+\.\s*/, '')}:
                  </a>{' '}
                  {s.summary}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-8 grid gap-8 lg:grid-cols-[220px_1fr]">
          {/* Contents */}
          <nav aria-label="Sections" className="hidden lg:block">
            <ol className="sticky top-24 space-y-1.5 text-[13px]">
              {TERMS_SECTIONS.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-slate-500 hover:text-slate-900 dark:hover:text-white transition">
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <article className="space-y-8 max-w-2xl">
            {TERMS_SECTIONS.map((s) => (
              <section key={s.id} id={s.id} className="scroll-mt-24">
                <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{s.title}</h2>
                <div className="mt-3 space-y-3 text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">
                  {s.body.map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              </section>
            ))}

            <p className="pt-4 border-t border-slate-200 dark:border-white/10 text-[13px] text-slate-500">
              Questions or problems? Use <span className="font-medium text-slate-700 dark:text-slate-300">Report a problem</span> from the
              wallet menu or the footer, and an administrator will get back to you.
            </p>
          </article>
        </div>
      </main>
    </div>
  );
}
