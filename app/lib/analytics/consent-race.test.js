import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { ANALYTICS_CONSENT_STORAGE_KEY, setAnalyticsConsent } from './consent.js';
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

function installBrowser({ consent } = {}) {
  const listeners = new Map();
  globalThis.window = globalThis;
  globalThis.localStorage = createMemoryStorage(
    consent ? { [ANALYTICS_CONSENT_STORAGE_KEY]: consent } : {},
  );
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

function createDelayedMockSdk() {
  const instances = [];
  const pending = [];

  class ApplicationInsights {
    constructor() {
      this.pageViews = [];
      this.unloaded = false;
      this.loaded = false;
      this.initializers = [];
      this.context = { application: {} };
      instances.push(this);
    }

    addTelemetryInitializer(initializer) {
      this.initializers.push(initializer);
    }

    loadAppInsights() {
      this.loaded = true;
      document.cookie = 'ai_user=test-user; path=/';
      document.cookie = 'ai_session=test-session; path=/';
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
    loader: () =>
      new Promise((resolve) => {
        pending.push(() => resolve({ ApplicationInsights }));
      }),
    releaseNext() {
      const resume = pending.shift();
      if (resume) {
        resume();
      }
    },
    releaseAll() {
      pending.splice(0).forEach((resume) => resume());
    },
  };
}

const productionRuntime = {
  connectionString: 'InstrumentationKey=test-key;IngestionEndpoint=https://example.invalid/',
  analyticsEnabled: true,
  hostname: 'bananay.example',
  nodeEnv: 'production',
};

function cookieHasAnalyticsIds() {
  return document.cookie.includes('ai_user') || document.cookie.includes('ai_session');
}

describe('consent withdrawal race conditions', () => {
  beforeEach(() => {
    installBrowser({ consent: 'granted' });
    resetVisitorAnalyticsForTests();
  });

  afterEach(() => {
    resetVisitorAnalyticsForTests();
  });

  it('does not restore analytics if consent is withdrawn while the SDK is loading', async () => {
    const sdk = createDelayedMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const pending = syncVisitorAnalytics(productionRuntime);
    setAnalyticsConsent('denied');
    const withdrawal = syncVisitorAnalytics(productionRuntime);
    sdk.releaseAll();

    const [pendingResult, withdrawalResult] = await Promise.all([pending, withdrawal]);

    assert.equal(pendingResult.collected, false);
    assert.equal(withdrawalResult.collected, false);
    assert.equal(getVisitorAnalyticsStateForTests().hasClient, false);
    assert.equal(getVisitorAnalyticsStateForTests().initialized, false);
    assert.equal(sdk.instances.every((instance) => instance.pageViews.length === 0), true);
    assert.equal(cookieHasAnalyticsIds(), false);
  });

  it('lets a later acceptance win over a stale pending initialization', async () => {
    const sdk = createDelayedMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const firstPending = syncVisitorAnalytics(productionRuntime);
    setAnalyticsConsent('denied');
    await syncVisitorAnalytics(productionRuntime);
    setAnalyticsConsent('granted');
    const secondPending = syncVisitorAnalytics(productionRuntime);

    sdk.releaseAll();
    await Promise.all([firstPending, secondPending]);

    assert.equal(getVisitorAnalyticsStateForTests().initialized, true);
    assert.equal(getVisitorAnalyticsStateForTests().hasClient, true);
    const tracked = sdk.instances.filter((instance) => instance.pageViews.length > 0);
    assert.equal(tracked.length, 1);
    sdk.instances
      .filter((instance) => instance !== tracked[0])
      .forEach((instance) => {
        assert.equal(instance.pageViews.length, 0);
      });
    assert.equal(cookieHasAnalyticsIds(), true);
  });

  it('does not track a page view if consent is withdrawn while waiting for SDK initialization', async () => {
    const sdk = createDelayedMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const pending = syncVisitorAnalytics(productionRuntime);
    setAnalyticsConsent('denied');
    sdk.releaseAll();
    const result = await pending;

    assert.equal(result.collected, false);
    assert.equal(getVisitorAnalyticsStateForTests().hasClient, false);
    assert.equal(sdk.instances.every((instance) => instance.pageViews.length === 0), true);
    assert.equal(cookieHasAnalyticsIds(), false);
  });

  it('stops analytics when consent is withdrawn from another browser tab', async () => {
    const sdk = createDelayedMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const pending = syncVisitorAnalytics(productionRuntime);
    sdk.releaseAll();
    await pending;
    assert.equal(getVisitorAnalyticsStateForTests().initialized, true);

    localStorage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, 'denied');
    window.dispatchEvent({ type: 'storage', key: ANALYTICS_CONSENT_STORAGE_KEY });
    await syncVisitorAnalytics(productionRuntime);

    assert.equal(getVisitorAnalyticsStateForTests().initialized, false);
    assert.equal(getVisitorAnalyticsStateForTests().hasClient, false);
    assert.equal(sdk.instances[0].unloaded, true);
    assert.equal(cookieHasAnalyticsIds(), false);
  });
});
