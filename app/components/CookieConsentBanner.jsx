'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  ANALYTICS_CONSENT_SETTINGS_EVENT,
  getAnalyticsConsentDecision,
  setAnalyticsConsent,
} from '@/app/lib/analytics/consent.js';

export function CookieConsentBanner() {
  const t = useTranslations('CookieConsent');
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!getAnalyticsConsentDecision()) {
      setVisible(true);
    }

    const openSettings = () => setVisible(true);
    window.addEventListener(ANALYTICS_CONSENT_SETTINGS_EVENT, openSettings);
    return () => window.removeEventListener(ANALYTICS_CONSENT_SETTINGS_EVENT, openSettings);
  }, []);

  if (!visible) {
    return null;
  }

  const decide = (decision) => {
    setAnalyticsConsent(decision);
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-labelledby="cookie-consent-title"
      aria-describedby="cookie-consent-text"
      className="fixed inset-x-0 bottom-0 z-[10000] p-4 sm:p-6"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-lg sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5">
        <div className="min-w-0">
          <p id="cookie-consent-title" className="text-sm font-semibold text-slate-900">
            {t('title')}
          </p>
          <p id="cookie-consent-text" className="mt-1 text-sm leading-6 text-slate-600">
            {t('text')}
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => decide('denied')}
            className="w-full rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 sm:w-auto"
          >
            {t('decline')}
          </button>
          <button
            type="button"
            onClick={() => decide('granted')}
            className="w-full rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 sm:w-auto"
          >
            {t('accept')}
          </button>
        </div>
      </div>
    </div>
  );
}
