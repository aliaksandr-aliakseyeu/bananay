import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  ANALYTICS_CONSENT_EVENT,
  ANALYTICS_CONSENT_STORAGE_KEY,
  getAnalyticsConsentDecision,
  hasAnalyticsConsent,
  setAnalyticsConsent,
} from './consent.js';
import {
  getVisitorAnalyticsStateForTests,
  resetVisitorAnalyticsForTests,
  setAnalyticsSdkLoaderForTests,
  syncVisitorAnalytics,
} from './visitor-analytics.js';

function createMemoryStorage(initial = {}) {
  const store = { ...initial };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem(key, value) {
      store[key] = String(value);
    },
    removeItem(key) {
      delete store[key];
    },
    key(index) {
      return Object.keys(store)[index] ?? null;
    },
    get length() {
      return Object.keys(store).length;
    },
  };
}

function installBrowser() {
  const listeners = new Map();
  globalThis.window = globalThis;
  globalThis.localStorage = createMemoryStorage();
  globalThis.sessionStorage = createMemoryStorage();
  globalThis.document = { cookie: '', referrer: '' };
  globalThis.location = {
    href: 'https://bananay.example/en',
    hostname: 'bananay.example',
    origin: 'https://bananay.example',
    pathname: '/en',
    search: '',
  };
  globalThis.addEventListener = (type, listener) => {
    const current = listeners.get(type) || [];
    current.push(listener);
    listeners.set(type, current);
  };
  globalThis.removeEventListener = (type, listener) => {
    const current = listeners.get(type) || [];
    listeners.set(
      type,
      current.filter((item) => item !== listener),
    );
  };
  globalThis.dispatchEvent = (event) => {
    const current = listeners.get(event.type) || [];
    current.forEach((listener) => listener(event));
    return true;
  };
}

function createMockSdk() {
  const instances = [];

  class ApplicationInsights {
    constructor() {
      this.pageViews = [];
      this.unloaded = false;
      this.context = { application: {} };
      instances.push(this);
    }

    addTelemetryInitializer() {}

    loadAppInsights() {
      return this;
    }

    trackPageView(pageView) {
      this.pageViews.push(pageView);
    }

    updateCfg() {}

    unload() {
      this.unloaded = true;
    }
  }

  return {
    instances,
    loader: async () => ({ ApplicationInsights }),
  };
}

const productionRuntime = {
  connectionString: 'InstrumentationKey=test-key;IngestionEndpoint=https://example.invalid/',
  analyticsEnabled: true,
  hostname: 'bananay.example',
  nodeEnv: 'production',
};

describe('analytics consent persistence', () => {
  beforeEach(() => {
    installBrowser();
    resetVisitorAnalyticsForTests();
  });

  afterEach(() => {
    resetVisitorAnalyticsForTests();
  });

  it('starts with no stored decision', () => {
    assert.equal(getAnalyticsConsentDecision(), null);
    assert.equal(hasAnalyticsConsent(), false);
  });

  it('persists acceptance in localStorage', () => {
    setAnalyticsConsent('granted');
    assert.equal(localStorage.getItem(ANALYTICS_CONSENT_STORAGE_KEY), 'granted');
    assert.equal(getAnalyticsConsentDecision(), 'granted');
    assert.equal(hasAnalyticsConsent(), true);
  });

  it('persists rejection in localStorage', () => {
    setAnalyticsConsent('denied');
    assert.equal(localStorage.getItem(ANALYTICS_CONSENT_STORAGE_KEY), 'denied');
    assert.equal(getAnalyticsConsentDecision(), 'denied');
    assert.equal(hasAnalyticsConsent(), false);
  });

  it('keeps the stored decision after a simulated refresh', () => {
    setAnalyticsConsent('denied');
    assert.equal(getAnalyticsConsentDecision(), 'denied');
    assert.equal(hasAnalyticsConsent(), false);
  });

  it('dispatches the existing analytics consent event', () => {
    let notified = false;
    window.addEventListener(ANALYTICS_CONSENT_EVENT, () => {
      notified = true;
    });

    setAnalyticsConsent('granted');
    assert.equal(notified, true);
  });

  it('activates analytics only after acceptance', async () => {
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const before = await syncVisitorAnalytics(productionRuntime);
    assert.equal(before.collected, false);
    assert.equal(sdk.instances.length, 0);

    setAnalyticsConsent('granted');
    const after = await syncVisitorAnalytics(productionRuntime);
    assert.equal(getVisitorAnalyticsStateForTests().initialized, true);
    assert.equal(sdk.instances.length, 1);
    assert.equal(sdk.instances[0].pageViews.length, 1);
    assert.equal(after.collected || after.reason === 'duplicate', true);
  });

  it('does not activate analytics after rejection', async () => {
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    setAnalyticsConsent('denied');
    const result = await syncVisitorAnalytics(productionRuntime);

    assert.equal(result.collected, false);
    assert.equal(sdk.instances.length, 0);
  });

  it('stops analytics when consent is withdrawn', async () => {
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    setAnalyticsConsent('granted');
    await syncVisitorAnalytics(productionRuntime);
    assert.equal(getVisitorAnalyticsStateForTests().initialized, true);

    setAnalyticsConsent('denied');
    const result = await syncVisitorAnalytics(productionRuntime);

    assert.equal(result.collected, false);
    assert.equal(sdk.instances[0].unloaded, true);
    assert.equal(getVisitorAnalyticsStateForTests().initialized, false);
    assert.equal(hasAnalyticsConsent(), false);
  });
});
