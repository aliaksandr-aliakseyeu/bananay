import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { canCollectVisitorAnalytics } from './activation.js';
import { ANALYTICS_CONSENT_STORAGE_KEY, hasAnalyticsConsent } from './consent.js';
import { processVisitorTelemetry, ANALYTICS_CLOUD_ROLE_NAME } from './telemetry.js';
import { getPageViewKey, sanitizeUrl } from './url-sanitize.js';
import {
  createAnalyticsConfig,
  getVisitorAnalyticsStateForTests,
  resetVisitorAnalyticsForTests,
  setAnalyticsSdkLoaderForTests,
  syncVisitorAnalytics,
} from './visitor-analytics.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');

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

function installBrowser({ href, hostname, consent } = {}) {
  const url = new URL(href || 'https://bananay.example/en/about?utm_source=news&token=secret#section');
  const listeners = new Map();

  globalThis.window = globalThis;
  globalThis.localStorage = createMemoryStorage(
    consent ? { [ANALYTICS_CONSENT_STORAGE_KEY]: consent } : {},
  );
  globalThis.sessionStorage = createMemoryStorage();
  globalThis.document = {
    cookie: '',
    referrer: 'https://google.example/search?q=secret&utm_medium=cpc',
  };
  globalThis.location = {
    href: url.href,
    hostname: hostname || url.hostname,
    origin: url.origin,
    pathname: url.pathname,
    search: url.search,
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

  return {
    setHref(nextHref) {
      const nextUrl = new URL(nextHref);
      globalThis.location.href = nextUrl.href;
      globalThis.location.hostname = nextUrl.hostname;
      globalThis.location.origin = nextUrl.origin;
      globalThis.location.pathname = nextUrl.pathname;
      globalThis.location.search = nextUrl.search;
    },
  };
}

function createMockSdk() {
  const instances = [];

  class ApplicationInsights {
    constructor({ config }) {
      this.config = config;
      this.initializers = [];
      this.pageViews = [];
      this.loaded = false;
      this.unloaded = false;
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
      const item = {
        name: 'Microsoft.ApplicationInsights.Pageview',
        baseType: 'PageviewData',
        baseData: {
          name: pageView.name,
          uri: pageView.uri,
          refUri: pageView.refUri,
          properties: { ...(pageView.properties || {}) },
        },
        data: { ...(pageView.properties || {}) },
        tags: {},
      };

      const allowed = this.initializers.every((initializer) => initializer(item) !== false);
      if (allowed) {
        this.pageViews.push(item);
      }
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

const enabledRuntime = {
  connectionString: 'InstrumentationKey=test-key;IngestionEndpoint=https://example.invalid/',
  analyticsEnabled: true,
  consentGranted: true,
  hostname: 'bananay.example',
  nodeEnv: 'production',
};

describe('visitor analytics activation', () => {
  it('disables analytics when the connection string is missing', () => {
    assert.equal(
      canCollectVisitorAnalytics({
        ...enabledRuntime,
        connectionString: '',
        isBrowser: true,
      }),
      false,
    );
  });

  it('disables analytics before consent', () => {
    assert.equal(
      canCollectVisitorAnalytics({
        ...enabledRuntime,
        consentGranted: false,
        isBrowser: true,
      }),
      false,
    );
  });

  it('disables analytics outside the approved production build', () => {
    assert.equal(
      canCollectVisitorAnalytics({
        ...enabledRuntime,
        analyticsEnabled: false,
        isBrowser: true,
      }),
      false,
    );
  });

  it('disables analytics on localhost even if other flags are set', () => {
    assert.equal(
      canCollectVisitorAnalytics({
        ...enabledRuntime,
        hostname: 'localhost',
        isBrowser: true,
      }),
      false,
    );
  });

  it('never enables analytics during SSR', () => {
    assert.equal(
      canCollectVisitorAnalytics({
        ...enabledRuntime,
        isBrowser: false,
      }),
      false,
    );
  });
});

describe('url sanitization', () => {
  it('keeps only UTM campaign parameters and strips fragments', () => {
    assert.equal(
      sanitizeUrl('https://bananay.example/en/about?utm_source=news&token=secret&email=a@b.c#hash'),
      'https://bananay.example/en/about?utm_source=news',
    );
  });

  it('maps unknown or sensitive paths to a public route template', () => {
    assert.equal(
      sanitizeUrl('https://bananay.example/en/orders/550e8400-e29b-41d4-a716-446655440000'),
      'https://bananay.example/en/[unknown]',
    );
  });

  it('drops unsafe UTM values', () => {
    assert.equal(
      sanitizeUrl('https://bananay.example/en/about?utm_source=news&utm_campaign=user@mail.com'),
      'https://bananay.example/en/about?utm_source=news',
    );
  });

  it('treats hash-only changes as the same page view key', () => {
    assert.equal(
      getPageViewKey('https://bananay.example/en/about#one'),
      getPageViewKey('https://bananay.example/en/about#two'),
    );
  });

  it('treats query-only UTM changes as a new page view key', () => {
    assert.notEqual(
      getPageViewKey('https://bananay.example/en?utm_source=a'),
      getPageViewKey('https://bananay.example/en?utm_source=b'),
    );
  });
});

describe('telemetry filtering', () => {
  it('drops non page-view telemetry', () => {
    assert.equal(
      processVisitorTelemetry(
        { name: 'Microsoft.ApplicationInsights.RemoteDependency', baseType: 'RemoteDependencyData' },
        { hostname: 'bananay.example' },
      ),
      false,
    );
  });

  it('adds site_domain and cloud role to page views', () => {
    const item = {
      name: 'Microsoft.ApplicationInsights.Pageview',
      baseType: 'PageviewData',
      baseData: {
        uri: 'https://bananay.example/en?token=secret&utm_campaign=spring',
        refUri: 'https://google.example/?q=hidden',
      },
      tags: {},
      data: {},
    };

    assert.equal(processVisitorTelemetry(item, { hostname: 'bananay.example', origin: 'https://bananay.example' }), true);
    assert.equal(item.data.site_domain, 'bananay.example');
    assert.equal(item.baseData.properties.site_domain, 'bananay.example');
    assert.equal(item.tags['ai.cloud.role'], ANALYTICS_CLOUD_ROLE_NAME);
    assert.equal(item.baseData.uri, 'https://bananay.example/en?utm_campaign=spring');
    assert.equal(item.baseData.refUri, 'https://google.example');
    assert.equal(item.baseData.name, '/en');
    assert.equal(item.tags['ai.operation.name'], '/en');
  });

  it('registers the telemetry initializer once after SDK load', async () => {
    installBrowser({ consent: 'granted' });
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    await syncVisitorAnalytics(enabledRuntime);

    assert.equal(sdk.instances[0].loaded, true);
    assert.equal(sdk.instances[0].initializers.length, 1);
    assert.equal(sdk.instances[0].context.application.ver, undefined);
  });

  it('disables unrelated automatic collection in SDK config', () => {
    const config = createAnalyticsConfig('InstrumentationKey=test');
    assert.equal(config.disableAjaxTracking, true);
    assert.equal(config.disableFetchTracking, true);
    assert.equal(config.disableExceptionTracking, true);
    assert.equal(config.enableUnhandledPromiseRejectionTracking, false);
    assert.equal(config.disableCorrelationHeaders, true);
    assert.equal(config.enableAutoRouteTracking, false);
    assert.equal(config.autoTrackPageVisitTime, false);
    assert.equal(config.loggingLevelTelemetry, 0);
    assert.equal(config.featureOptIn.sdkStats.mode, 2);
    assert.equal(config.extensionConfig.AppInsightsCfgSyncPlugin.syncMode, 0);
    assert.equal(config.extensionConfig.AppInsightsCfgSyncPlugin.blkCdnCfg, true);
  });
});

describe('visitor analytics runtime', () => {
  beforeEach(() => {
    resetVisitorAnalyticsForTests();
  });

  afterEach(() => {
    resetVisitorAnalyticsForTests();
  });

  it('does not initialize without a connection string', async () => {
    installBrowser({ consent: 'granted' });
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const result = await syncVisitorAnalytics({
      ...enabledRuntime,
      connectionString: '',
    });

    assert.equal(result.collected, false);
    assert.equal(sdk.instances.length, 0);
  });

  it('does not initialize before consent and does not create analytics cookies', async () => {
    installBrowser();
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const result = await syncVisitorAnalytics({
      ...enabledRuntime,
      consentGranted: false,
    });

    assert.equal(hasAnalyticsConsent(), false);
    assert.equal(result.collected, false);
    assert.equal(sdk.instances.length, 0);
    assert.equal(document.cookie.includes('ai_user'), false);
  });

  it('initializes only once and tracks the initial page load once', async () => {
    installBrowser({ consent: 'granted' });
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const first = await syncVisitorAnalytics(enabledRuntime);
    const second = await syncVisitorAnalytics(enabledRuntime);

    assert.equal(first.collected, true);
    assert.equal(second.reason, 'duplicate');
    assert.equal(sdk.instances.length, 1);
    assert.equal(sdk.instances[0].pageViews.length, 1);
    assert.equal(sdk.instances[0].pageViews[0].data.site_domain, 'bananay.example');
    assert.equal(getVisitorAnalyticsStateForTests().initialized, true);
  });

  it('tracks client-side navigation and back/forward as separate page views', async () => {
    const browser = installBrowser({
      href: 'https://bananay.example/en',
      consent: 'granted',
    });
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    await syncVisitorAnalytics({ ...enabledRuntime, href: 'https://bananay.example/en' });
    browser.setHref('https://bananay.example/en/about');
    await syncVisitorAnalytics({ ...enabledRuntime, href: 'https://bananay.example/en/about' });
    browser.setHref('https://bananay.example/en');
    await syncVisitorAnalytics({ ...enabledRuntime, href: 'https://bananay.example/en' });

    assert.equal(sdk.instances[0].pageViews.length, 3);
    assert.deepEqual(
      sdk.instances[0].pageViews.map((item) => item.baseData.uri),
      [
        'https://bananay.example/en',
        'https://bananay.example/en/about',
        'https://bananay.example/en',
      ],
    );
  });

  it('does not duplicate page views on re-render of the same URL', async () => {
    installBrowser({ href: 'https://bananay.example/en/benefits', consent: 'granted' });
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    await syncVisitorAnalytics({ ...enabledRuntime, href: 'https://bananay.example/en/benefits' });
    await syncVisitorAnalytics({ ...enabledRuntime, href: 'https://bananay.example/en/benefits' });
    await syncVisitorAnalytics({ ...enabledRuntime, href: 'https://bananay.example/en/benefits' });

    assert.equal(sdk.instances[0].pageViews.length, 1);
  });

  it('stops collection when consent is withdrawn', async () => {
    installBrowser({ consent: 'granted' });
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    await syncVisitorAnalytics(enabledRuntime);
    localStorage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, 'denied');

    const result = await syncVisitorAnalytics({
      ...enabledRuntime,
      consentGranted: false,
    });

    assert.equal(result.collected, false);
    assert.equal(sdk.instances[0].unloaded, true);
    assert.equal(getVisitorAnalyticsStateForTests().initialized, false);
  });

  it('does not break the website when the SDK throws', async () => {
    installBrowser({ consent: 'granted' });
    setAnalyticsSdkLoaderForTests(async () => {
      throw new Error('sdk failed');
    });

    const result = await syncVisitorAnalytics(enabledRuntime);
    assert.equal(result.collected, false);
    assert.equal(result.reason, 'sdk-error');
  });

  it('does not collect analytics in non-production local environments', async () => {
    installBrowser({ href: 'http://localhost:3000/en', hostname: 'localhost', consent: 'granted' });
    const sdk = createMockSdk();
    setAnalyticsSdkLoaderForTests(sdk.loader);

    const result = await syncVisitorAnalytics({
      ...enabledRuntime,
      hostname: 'localhost',
    });

    assert.equal(result.collected, false);
    assert.equal(sdk.instances.length, 0);
  });
});

describe('build and deployment configuration', () => {
  it('references the GitHub repository variable and production analytics flag', () => {
    const workflow = readFileSync(
      join(repoRoot, '.github/workflows/bananay-AutoDeployTrigger-5a231964-d567-4372-9374-f2cd9f7d5e12.yml'),
      'utf8',
    );

    assert.match(
      workflow,
      /NEXT_PUBLIC_APPLICATIONINSIGHTS_CONNECTION_STRING=\$\{\{ vars\.NEXT_PUBLIC_APPLICATIONINSIGHTS_CONNECTION_STRING \}\}/,
    );
    assert.match(workflow, /NEXT_PUBLIC_ANALYTICS_ENABLED=true/);
    assert.match(workflow, /azure\/container-apps-deploy-action@v2/);
    assert.doesNotMatch(workflow, /InstrumentationKey=/);
  });

  it('exposes the connection string to the Docker frontend build stage', () => {
    const dockerfile = readFileSync(join(repoRoot, 'Dockerfile'), 'utf8');
    const builderIndex = dockerfile.indexOf('AS builder');
    const runnerIndex = dockerfile.indexOf('AS runner');
    const builder = dockerfile.slice(builderIndex, runnerIndex);

    assert.match(builder, /ARG NEXT_PUBLIC_APPLICATIONINSIGHTS_CONNECTION_STRING=/);
    assert.match(
      builder,
      /ENV NEXT_PUBLIC_APPLICATIONINSIGHTS_CONNECTION_STRING=\$NEXT_PUBLIC_APPLICATIONINSIGHTS_CONNECTION_STRING/,
    );
    assert.match(builder, /RUN npm run build/);
    assert.doesNotMatch(dockerfile.slice(runnerIndex), /NEXT_PUBLIC_APPLICATIONINSIGHTS_CONNECTION_STRING/);
  });
});
