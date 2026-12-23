const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);

export function getAnalyticsConnectionString() {
  return (process.env.NEXT_PUBLIC_APPLICATIONINSIGHTS_CONNECTION_STRING || '').trim();
}

export function isAnalyticsBuildEnabled() {
  return (process.env.NEXT_PUBLIC_ANALYTICS_ENABLED || '').trim() === 'true';
}

export function isLocalHostname(hostname = '') {
  return LOCAL_HOSTNAMES.has(String(hostname).toLowerCase());
}

export function canCollectVisitorAnalytics({
  connectionString = getAnalyticsConnectionString(),
  analyticsEnabled = isAnalyticsBuildEnabled(),
  consentGranted = false,
  hostname = '',
  nodeEnv = process.env.NODE_ENV,
  isBrowser = typeof window !== 'undefined',
} = {}) {
  if (!isBrowser) {
    return false;
  }

  if (nodeEnv === 'test') {
    return false;
  }

  if (!connectionString) {
    return false;
  }

  if (!analyticsEnabled) {
    return false;
  }

  if (!consentGranted) {
    return false;
  }

  if (isLocalHostname(hostname)) {
    return false;
  }

  return true;
}
