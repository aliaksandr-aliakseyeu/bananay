import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { ANALYTICS_CONSENT_STORAGE_KEY } from './consent.js';
import {
  resetVisitorAnalyticsForTests,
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

function parsePayload(body) {
  if (!body) {
    return [];
  }

  const text = typeof body === 'string' ? body : Buffer.from(body).toString('utf8');
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const parsed = JSON.parse(line);
        return Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return [];
      }
    });
}

async function decodeBody(body) {
  if (!body) {
    return '';
  }

  if (typeof body === 'string') {
    return body;
  }

  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    return body.text();
  }

  if (body instanceof ArrayBuffer) {
    return Buffer.from(body).toString('utf8');
  }

  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('utf8');
  }

  if (typeof body.text === 'function') {
    return body.text();
  }

  return String(body);
}

async function readRequestBody(input, options = {}) {
  const opts = options || {};
  if (opts.body) {
    return decodeBody(opts.body);
  }

  if (input && typeof input === 'object' && typeof input.clone === 'function') {
    try {
      return decodeBody(await input.clone().text());
    } catch {
      try {
        return decodeBody(await input.text());
      } catch {
        return '';
      }
    }
  }

  return '';
}

function installSdkBrowser() {
  const listeners = new Map();
  globalThis.window = globalThis;
  globalThis.self = globalThis;
  globalThis.localStorage = createMemoryStorage({
    [ANALYTICS_CONSENT_STORAGE_KEY]: 'granted',
  });
  globalThis.sessionStorage = createMemoryStorage();
  globalThis.location = {
    href: 'https://bananay.example/en/about?utm_source=news&token=secret',
    hostname: 'bananay.example',
    origin: 'https://bananay.example',
    pathname: '/en/about',
    search: '?utm_source=news&token=secret',
    protocol: 'https:',
    host: 'bananay.example',
  };
  globalThis.document = {
    cookie: '',
    referrer: 'https://google.example/search?q=secret',
    title: 'About',
    readyState: 'complete',
    documentElement: { style: {} },
    body: { appendChild() {}, removeChild() {} },
    createElement: () => ({
      style: {},
      setAttribute() {},
      appendChild() {},
      addEventListener() {},
    }),
    getElementsByTagName: () => [],
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: 'Mozilla/5.0',
      language: 'en',
      sendBeacon: () => true,
    },
  });
  globalThis.screen = { width: 1280, height: 720 };
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    value: {
      now: () => Date.now(),
      getEntriesByType: () => [],
    },
  });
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

describe('application insights sdk payloads', () => {
  const originalFetch = globalThis.fetch;
  const originalXhr = globalThis.XMLHttpRequest;

  beforeEach(() => {
    installSdkBrowser();
    resetVisitorAnalyticsForTests();
  });

  afterEach(() => {
    resetVisitorAnalyticsForTests();
    globalThis.fetch = originalFetch;
    globalThis.XMLHttpRequest = originalXhr;
  });

  it('sends only filtered page-view telemetry to a mocked ingestion endpoint', async () => {
    const captured = [];
    const requestedUrls = [];

    globalThis.fetch = async (input, options = {}) => {
      const opts = options || {};
      const url = typeof input === 'string' ? input : input?.url || String(input);
      requestedUrls.push(url);
      captured.push(...parsePayload(await readRequestBody(input, opts)));
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => '',
        json: async () => ({}),
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    };

    globalThis.XMLHttpRequest = class {
      open(_method, url) {
        this.url = url;
      }
      setRequestHeader() {}
      send(body) {
        requestedUrls.push(this.url);
        captured.push(...parsePayload(body));
        if (typeof this.onload === 'function') {
          this.onload();
        }
      }
    };

    const result = await syncVisitorAnalytics({
      connectionString:
        'InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=https://example.invalid/',
      analyticsEnabled: true,
      hostname: 'bananay.example',
      origin: 'https://bananay.example',
      nodeEnv: 'production',
    });

    await new Promise((resolve) => setTimeout(resolve, 250));

    assert.equal(result.collected, true);
    assert.equal(
      requestedUrls.some((url) => String(url).includes('js.monitor.azure.com')),
      false,
    );
    assert.equal(
      requestedUrls.some((url) => String(url).includes('example.invalid')),
      true,
    );
    assert.equal(
      requestedUrls.every(
        (url) =>
          String(url).includes('example.invalid') || String(url).includes('/v2/track'),
      ),
      true,
    );

    const pageViews = captured.filter((item) =>
      String(item.baseType || item.name).includes('Pageview'),
    );
    const unexpected = captured.filter((item) => {
      const type = String(item.baseType || item.name);
      return !type.includes('Pageview') || type.includes('PageviewPerf');
    });

    assert.equal(unexpected.length, 0);
    assert.ok(pageViews.length >= 1);
    pageViews.forEach((item) => {
      const baseData = item.baseData || item.data?.baseData || {};
      const uri = baseData.uri || baseData.url || '';
      const refUri = baseData.refUri || baseData.properties?.refUri || '';
      const name = baseData.name || '';
      const serialized = JSON.stringify(item);
      assert.equal(serialized.includes('token='), false);
      assert.equal(serialized.includes('q=secret'), false);
      assert.equal(String(uri).includes('/en/about'), true);
      assert.equal(name, '/en/about');
      assert.equal(refUri === '' || refUri === 'https://google.example', true);
      assert.equal(item.tags?.['ai.cloud.role'], 'bananay-web');
      assert.equal(item.tags?.['ai.operation.name'], '/en/about');
      assert.equal(baseData.properties?.site_domain, 'bananay.example');
    });
  });
});
