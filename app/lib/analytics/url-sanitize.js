const ALLOWED_CAMPAIGN_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
]);

const KNOWN_LOCALES = new Set(['en', 'ka', 'ru']);
const KNOWN_PAGES = new Set([
  'about',
  'apps',
  'benefits',
  'for-whom',
  'how-it-works',
  'why-platform',
  'under-construction',
]);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LONG_HEX_PATTERN = /^[0-9a-f]{24,}$/i;
const JWT_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const SAFE_UTM_VALUE = /^[A-Za-z0-9._~-]{1,100}$/;

function isSensitiveValue(value) {
  if (!value) {
    return false;
  }

  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    decoded = value;
  }

  return (
    UUID_PATTERN.test(decoded) ||
    EMAIL_PATTERN.test(decoded) ||
    LONG_HEX_PATTERN.test(decoded) ||
    JWT_PATTERN.test(decoded)
  );
}

function sanitizeUtmValue(value) {
  if (!value || isSensitiveValue(value) || !SAFE_UTM_VALUE.test(value)) {
    return '';
  }

  return value;
}

export function getPublicRouteTemplate(pathname = '/') {
  const parts = String(pathname)
    .split('/')
    .filter(Boolean);

  if (parts.length === 0) {
    return '/';
  }

  const locale = KNOWN_LOCALES.has(parts[0]) ? parts[0] : null;
  if (!locale) {
    return '/[locale]';
  }

  if (parts.length === 1) {
    return `/${locale}`;
  }

  if (parts.length === 2 && KNOWN_PAGES.has(parts[1])) {
    return `/${locale}/${parts[1]}`;
  }

  return `/${locale}/[unknown]`;
}

export function getAllowedSearchParams(search = '') {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const allowed = new URLSearchParams();

  for (const key of ALLOWED_CAMPAIGN_PARAMS) {
    const value = sanitizeUtmValue(params.get(key) || '');
    if (value) {
      allowed.set(key, value);
    }
  }

  const serialized = allowed.toString();
  return serialized ? `?${serialized}` : '';
}

export function sanitizeUrl(rawUrl, baseOrigin = 'https://localhost') {
  if (!rawUrl) {
    return '';
  }

  try {
    const url = new URL(rawUrl, baseOrigin);
    const path = getPublicRouteTemplate(url.pathname);
    const search = getAllowedSearchParams(url.search);
    return `${url.origin}${path}${search}`;
  } catch {
    return '';
  }
}

export function sanitizeReferrer(rawReferrer, siteOrigin = 'https://localhost') {
  if (!rawReferrer) {
    return '';
  }

  try {
    const referrer = new URL(rawReferrer, siteOrigin);
    if (referrer.origin !== siteOrigin) {
      return referrer.origin;
    }

    return sanitizeUrl(referrer.href, siteOrigin);
  } catch {
    return '';
  }
}

export function getPageViewName(rawUrl, baseOrigin = 'https://localhost') {
  if (!rawUrl) {
    return '';
  }

  try {
    const url = new URL(rawUrl, baseOrigin);
    return getPublicRouteTemplate(url.pathname);
  } catch {
    return '';
  }
}

export function getPageViewKey(rawUrl, baseOrigin = 'https://localhost') {
  const sanitized = sanitizeUrl(rawUrl, baseOrigin);
  if (!sanitized) {
    return '';
  }

  try {
    const url = new URL(sanitized);
    return `${url.pathname}${url.search}`;
  } catch {
    return '';
  }
}

export { ALLOWED_CAMPAIGN_PARAMS };
