export const ANALYTICS_CONSENT_STORAGE_KEY = 'bananay.analyticsConsent';
export const ANALYTICS_CONSENT_EVENT = 'bananay:analytics-consent';
export const ANALYTICS_CONSENT_SETTINGS_EVENT = 'bananay:cookie-settings';

const GRANTED = 'granted';
const DENIED = 'denied';

function readStoredConsent() {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const value = window.localStorage.getItem(ANALYTICS_CONSENT_STORAGE_KEY);
    if (value === GRANTED || value === DENIED) {
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

export function getAnalyticsConsentDecision() {
  return readStoredConsent();
}

export function hasAnalyticsConsent() {
  return readStoredConsent() === GRANTED;
}

export function setAnalyticsConsent(decision) {
  if (typeof window === 'undefined') {
    return;
  }

  if (decision !== GRANTED && decision !== DENIED) {
    return;
  }

  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, decision);
  } catch {
    // Consent persistence must never break the website.
  }

  window.dispatchEvent(new Event(ANALYTICS_CONSENT_EVENT));
}

export function openAnalyticsConsentSettings() {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(new Event(ANALYTICS_CONSENT_SETTINGS_EVENT));
}

export function subscribeAnalyticsConsent(listener) {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const onStorage = (event) => {
    if (!event || event.key === ANALYTICS_CONSENT_STORAGE_KEY || event.key === null) {
      listener();
    }
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener(ANALYTICS_CONSENT_EVENT, listener);

  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(ANALYTICS_CONSENT_EVENT, listener);
  };
}
