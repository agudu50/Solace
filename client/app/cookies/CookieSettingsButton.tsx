'use client';

import { Cookie } from 'lucide-react';
import { openCookieSettings } from '../../lib/consent';

export default function CookieSettingsButton() {
  return (
    <button
      type="button"
      onClick={openCookieSettings}
      className="self-start inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition cursor-pointer"
    >
      <Cookie className="w-4 h-4" /> Cookie settings
    </button>
  );
}
