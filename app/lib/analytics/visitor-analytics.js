import {
  canCollectVisitorAnalytics,
  getAnalyticsConnectionString,
  isAnalyticsBuildEnabled,
} from './activation.js';
import { hasAnalyticsConsent, subscribeAnalyticsConsent } from './consent.js';
import { processVisitorTelemetry } from './telemetry.js';
import { getPageViewKey, getPageViewName, sanitizeReferrer, sanitizeUrl } from './url-sanitize.js';

const AI_COOKIE_NAMES = ['ai_user', 'ai_session', 'ai_authUser'];

let sdkLoader = defaultLoadSdk;
let appInsights = null;
let initPromise = null;
let lastPageKey = null;
let consentUnsubscribe = null;
let initialized = false;
let initGeneration = 0;
let testRuntimeOverrides = {};

async function defaultLoadSdk() {
  return import('@microsoft/applicationinsights-web');
}

export function createAnalyticsConfig(connectionString) {
  return {
    connectionString,
    disableAjaxTracking: true,
    disableFetchTracking: true,
    disableXhr: true,
    disableExceptionTracking: true,
    enableUnhandledPromiseRejectionTracking: false,
    autoExceptionInstrumented: false,
    disableCorrelationHeaders: true,
    enableCorsCorrelation: false,
    enableAutoRouteTracking: false,
    autoTrackPageVisitTime: false,
    enableRequestHeaderTracking: false,
    enableResponseHeaderTracking: false,
    enableAjaxPerfTracking: false,
    enableAjaxErrorStatusText: false,
    isBrowserLinkTrackingEnabled: false,
    disableDataLossAnalysis: true,
    loggingLevelTelemetry: 0,
    loggingLevelConsole: 0,
    enableDebug: false,
    enablePerfMgr: false,
    cookieCfg: { enabled: true },
    featureOptIn: {
      sdkStats: { mode: 2 },
    },
    extensionConfig: {
      AppInsightsCfgSyncPlugin: {
        syncMode: 0,
        blkCdnCfg: true,
      },
    },
  };
}

function getBrowserRuntime(callOverrides = {}) {
  const hasWindow = typeof window !== 'undefined';
  const merged = { ...testRuntimeOverrides, ...callOverrides };

  return {
    connectionString: merged.connectionString ?? getAnalyticsConnectionString(),
    analyticsEnabled: merged.analyticsEnabled ?? isAnalyticsBuildEnabled(),
    consentGranted: hasAnalyticsConsent(),
    hostname: merged.hostname ?? (hasWindow ? window.location.hostname : ''),
    origin: merged.origin ?? (hasWindow ? window.location.origin : ''),
    href: callOverrides.href ?? (hasWindow ? window.location.href : merged.href || ''),
    referrer:
      callOverrides.referrer ??
      (typeof document !== 'undefined' ? document.referrer : merged.referrer || ''),
    nodeEnv: merged.nodeEnv ?? process.env.NODE_ENV,
    isBrowser: merged.isBrowser ?? hasWindow,
  };
}

function canCollect(runtime) {
  return canCollectVisitorAnalytics(runtime);
}

function isCurrentGeneration(generation) {
  return generation === initGeneration;
}

function clearStorageByPrefix(storage) {
  if (!storage) {
    return;
  }

  const keys = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key && (/^ai_/i.test(key) || /AI_buffer/i.test(key) || /applicationinsights/i.test(key))) {
      keys.push(key);
    }
  }

  keys.forEach((key) => storage.removeItem(key));
}

export function clearAnalyticsBrowserState() {
  if (typeof document !== 'undefined') {
    const expires = 'Thu, 01 Jan 1970 00:00:00 GMT';
    AI_COOKIE_NAMES.forEach((name) => {
      document.cookie = `${name}=; expires=${expires}; path=/`;
    });
  }

  try {
    clearStorageByPrefix(window.localStorage);
    clearStorageByPrefix(window.sessionStorage);
  } catch {
    // Storage may be unavailable; analytics cleanup must stay silent.
  }
}

function attachTelemetryFilter(client, runtime) {
  client.addTelemetryInitializer((item) =>
    processVisitorTelemetry(item, {
      hostname: runtime.hostname,
      origin: runtime.origin,
    }),
  );
}

function discardAnalyticsClient(client, { wipeBrowserState = true } = {}) {
  try {
    if (client && typeof client.updateCfg === 'function') {
      client.updateCfg({ disableTelemetry: true }, true);
    }
    if (client && typeof client.unload === 'function') {
      client.unload(false);
    }
  } catch {
    // Discarding a stale client must never affect the website.
  }

  if (wipeBrowserState) {
    clearAnalyticsBrowserState();
  }
}

function shouldDiscardStaleClient(generation) {
  return !isCurrentGeneration(generation) || !canCollect(getBrowserRuntime());
}

function discardIfInactive(client, generation) {
  if (!shouldDiscardStaleClient(generation)) {
    return false;
  }

  discardAnalyticsClient(client, {
    wipeBrowserState: !canCollect(getBrowserRuntime()),
  });
  return true;
}

async function startVisitorAnalytics(runtime) {
  if (initialized && appInsights) {
    return appInsights;
  }

  if (initPromise) {
    return initPromise;
  }

  const generation = initGeneration;

  const pending = (async () => {
    const sdk = await sdkLoader();
    if (shouldDiscardStaleClient(generation)) {
      return null;
    }

    const ApplicationInsights = sdk.ApplicationInsights;
    const client = new ApplicationInsights({
      config: createAnalyticsConfig(runtime.connectionString),
    });

    if (discardIfInactive(client, generation)) {
      return null;
    }

    // Official npm SDK 3.4.8 contract: load first, then register the initializer once,
    // then track. loadAppInsights() does not emit a page view by itself.
    client.loadAppInsights();

    if (discardIfInactive(client, generation)) {
      return null;
    }

    attachTelemetryFilter(client, getBrowserRuntime());

    if (discardIfInactive(client, generation)) {
      return null;
    }

    appInsights = client;
    initialized = true;
    return client;
  })();

  initPromise = pending;

  try {
    const client = await pending;
    if (!isCurrentGeneration(generation)) {
      return null;
    }
    return client;
  } catch {
    if (isCurrentGeneration(generation)) {
      initPromise = null;
      initialized = false;
      appInsights = null;
    }
    return null;
  }
}

export function stopVisitorAnalytics() {
  initGeneration += 1;

  try {
    if (appInsights) {
      if (typeof appInsights.updateCfg === 'function') {
        appInsights.updateCfg({ disableTelemetry: true }, true);
      }
      if (typeof appInsights.unload === 'function') {
        appInsights.unload(false);
      }
    }
  } catch {
    // Stopping analytics must never affect the website.
  }

  appInsights = null;
  initPromise = null;
  initialized = false;
  lastPageKey = null;
  clearAnalyticsBrowserState();
}

function trackCurrentPageView(client, runtime) {
  if (!canCollect(getBrowserRuntime())) {
    return false;
  }

  const pageKey = getPageViewKey(runtime.href, runtime.origin);
  if (!pageKey || pageKey === lastPageKey) {
    return false;
  }

  const pageName = getPageViewName(runtime.href, runtime.origin);
  const sanitizedUrl = sanitizeUrl(runtime.href, runtime.origin);
  const sanitizedReferrer = sanitizeReferrer(runtime.referrer, runtime.origin);

  if (!canCollect(getBrowserRuntime())) {
    return false;
  }

  client.trackPageView({
    name: pageName || pageKey,
    uri: sanitizedUrl,
    refUri: sanitizedReferrer || undefined,
    properties: {
      site_domain: runtime.hostname,
    },
  });

  lastPageKey = pageKey;
  return true;
}

function ensureConsentListener() {
  if (consentUnsubscribe || typeof window === 'undefined') {
    return;
  }

  consentUnsubscribe = subscribeAnalyticsConsent(() => {
    syncVisitorAnalytics().catch(() => {});
  });
}

export async function syncVisitorAnalytics(overrides = {}) {
  try {
    if (typeof window === 'undefined') {
      return { collected: false, reason: 'server' };
    }

    if (overrides && Object.keys(overrides).length > 0) {
      testRuntimeOverrides = { ...testRuntimeOverrides, ...overrides };
    }

    ensureConsentListener();
    const runtime = getBrowserRuntime(overrides);

    if (!canCollect(runtime)) {
      stopVisitorAnalytics();
      return { collected: false, reason: 'disabled' };
    }

    const client = await startVisitorAnalytics(runtime);
    const liveRuntime = getBrowserRuntime();

    if (!canCollect(liveRuntime)) {
      stopVisitorAnalytics();
      return { collected: false, reason: 'disabled' };
    }

    if (!client) {
      return { collected: false, reason: initialized || initPromise ? 'duplicate' : 'sdk-error' };
    }

    const tracked = trackCurrentPageView(client, liveRuntime);
    return { collected: tracked, reason: tracked ? 'tracked' : 'duplicate' };
  } catch {
    return { collected: false, reason: 'error' };
  }
}

export function setAnalyticsSdkLoaderForTests(loader) {
  sdkLoader = loader || defaultLoadSdk;
}

export function resetVisitorAnalyticsForTests() {
  stopVisitorAnalytics();
  sdkLoader = defaultLoadSdk;
  testRuntimeOverrides = {};
  if (consentUnsubscribe) {
    consentUnsubscribe();
    consentUnsubscribe = null;
  }
}

export function getVisitorAnalyticsStateForTests() {
  return {
    initialized,
    lastPageKey,
    hasClient: Boolean(appInsights),
    initGeneration,
  };
}
