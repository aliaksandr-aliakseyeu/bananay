import { getPageViewName, sanitizeReferrer, sanitizeUrl } from './url-sanitize.js';

export const ANALYTICS_CLOUD_ROLE_NAME = 'bananay-web';

function getBaseType(item) {
  return item?.baseType || item?.data?.baseType || '';
}

function getBaseData(item) {
  if (item?.baseData && typeof item.baseData === 'object') {
    return item.baseData;
  }

  if (item?.data?.baseData && typeof item.data.baseData === 'object') {
    return item.data.baseData;
  }

  return null;
}

function isPageViewItem(item) {
  const baseType = getBaseType(item);
  const name = String(item?.name || '');

  if (baseType === 'PageviewPerfData' || /PageviewPerformance/i.test(name)) {
    return false;
  }

  return baseType === 'PageviewData' || /(^|\.)Pageview$/i.test(name);
}

function ensureCustomProperties(item) {
  if (!item.data || typeof item.data !== 'object') {
    item.data = {};
  }

  return item.data;
}

export function processVisitorTelemetry(item, { hostname, origin } = {}) {
  if (!item || !isPageViewItem(item)) {
    return false;
  }

  const siteDomain = hostname || '';
  const baseOrigin = origin || (siteDomain ? `https://${siteDomain}` : 'https://localhost');
  const baseData = getBaseData(item);
  const pageName = getPageViewName(
    baseData?.uri || baseData?.url || item.tags?.['ai.operation.name'] || '',
    baseOrigin,
  );

  if (baseData) {
    if (baseData.uri) {
      baseData.uri = sanitizeUrl(baseData.uri, baseOrigin);
    }
    if (baseData.url) {
      baseData.url = sanitizeUrl(baseData.url, baseOrigin);
    }
    if (baseData.refUri) {
      baseData.refUri = sanitizeReferrer(baseData.refUri, baseOrigin);
    }
    if (baseData.properties?.refUri) {
      baseData.properties.refUri = sanitizeReferrer(baseData.properties.refUri, baseOrigin);
    }
    if (pageName) {
      baseData.name = pageName;
    }
  }

  if (item.tags && typeof item.tags === 'object') {
    item.tags['ai.cloud.role'] = ANALYTICS_CLOUD_ROLE_NAME;
    if (pageName) {
      item.tags['ai.operation.name'] = pageName;
    }
  } else {
    item.tags = {
      'ai.cloud.role': ANALYTICS_CLOUD_ROLE_NAME,
      ...(pageName ? { 'ai.operation.name': pageName } : {}),
    };
  }

  const properties = ensureCustomProperties(item);
  properties.site_domain = siteDomain;

  if (baseData) {
    if (!baseData.properties || typeof baseData.properties !== 'object') {
      baseData.properties = {};
    }
    baseData.properties.site_domain = siteDomain;
  }

  return true;
}
