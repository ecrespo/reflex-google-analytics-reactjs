import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";

// Stub browser globals and React/react-ga4 modules before loading the JSX bridge.
const storage = new Map();
globalThis.window = {
  location: {
    href: "https://app.example.com/shop?token=secret#section",
    origin: "https://app.example.com",
    pathname: "/shop",
    search: "?token=secret",
    hash: "#section",
  },
  localStorage: {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  },
};
globalThis.document = { title: "Demo Page" };

const gaCalls = {
  initialize: [],
  gtag: [],
  send: [],
};

const stubModules = {
  react: `
    export const useEffect = () => {};
    export const useRef = (value) => ({ current: value });
  `,
  "react-router": `
    export const useLocation = () => ({ pathname: "/", search: "", hash: "" });
  `,
  "react-ga4": `
    const calls = globalThis.__testGaCalls;
    const ReactGA = {
      _testMode: false,
      _gtag(...args) {
        calls.gtag.push(args);
      },
      gtag(...args) {
        this._gtag(...args);
      },
      initialize(configs, options) {
        calls.initialize.push({ configs, options });
      },
      send(payload) {
        calls.send.push(payload);
      },
    };
    export default ReactGA;
  `,
};

globalThis.__testGaCalls = gaCalls;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(stubModules, specifier)) {
      return { url: `stub:${specifier}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("stub:")) {
      const name = url.slice("stub:".length);
      return { format: "module", source: stubModules[name], shortCircuit: true };
    }
    if (url.endsWith(".jsx")) {
      return { format: "module", source: readFileSync(new URL(url), "utf8"), shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { __testing } = await import(
  new URL(
    "../custom_components/reflex_google_analytics_reactjs/google_analytics.jsx",
    import.meta.url,
  )
);

const resetBridgeState = () => {
  __testing.state.initialized = false;
  __testing.state.disabled = false;
  __testing.state.disabledReason = null;
  __testing.state.testMode = false;
  __testing.state.includeSearch = true;
  __testing.state.includeHash = false;
  __testing.state.locationOverridden = false;
  __testing.state.measurementId = null;
  __testing.state.measurementIds = [];
  __testing.state.pending = [];
  __testing.state.lastPage = null;
  gaCalls.initialize.length = 0;
  gaCalls.gtag.length = 0;
  gaCalls.send.length = 0;
  storage.clear();
};

test("toJsonSafe handles circular refs, shared DAG refs, BigInt, Symbol, Dates, and non-finite numbers", () => {
  const { toJsonSafe } = __testing;

  const shared = { id: 1 };
  const circular = { name: "root" };
  circular.self = circular;

  const result = toJsonSafe({
    undef: undefined,
    big: 42n,
    sym: Symbol("ga"),
    fn: () => {},
    nan: Number.NaN,
    inf: Number.POSITIVE_INFINITY,
    validDate: new Date("2026-12-28T00:00:00.000Z"),
    invalidDate: new Date("not-a-date"),
    dagA: shared,
    dagB: shared,
    circular,
  });

  assert.equal("undef" in result, false);
  assert.equal(result.big, "42");
  assert.equal(result.sym, "Symbol(ga)");
  assert.equal(result.fn, "[function]");
  assert.equal(result.nan, null);
  assert.equal(result.inf, null);
  assert.equal(result.validDate, "2026-12-28T00:00:00.000Z");
  assert.equal(result.invalidDate, null);
  assert.deepEqual(result.dagA, { id: 1 });
  assert.deepEqual(result.dagB, { id: 1 });
  assert.deepEqual(result.circular, { name: "root", self: "[circular]" });

  // Depth > 6 collapses to "[nested]".
  let deep = { leaf: true };
  for (let i = 0; i < 8; i += 1) deep = { next: deep };
  const serialized = JSON.stringify(toJsonSafe(deep));
  assert.match(serialized, /"\[nested\]"/);
});

test("isSafeGtagUrl accepts https and safe relative paths and rejects unsafe inputs", () => {
  const { isSafeGtagUrl } = __testing;

  for (const valid of [
    "https://www.googletagmanager.com/gtag/js",
    "https://metrics.example.com/gtag/js?id=G-1",
    "/metrics/gtag.js",
    "/gtag/js?v=1",
  ]) {
    assert.equal(isSafeGtagUrl(valid), true, `expected valid: ${valid}`);
  }

  for (const invalid of [
    "",
    "   ",
    null,
    123,
    "http://example.com/gtag.js",
    "javascript:alert(1)",
    "//evil.example/gtag.js",
    "https://user:pass@example.com/gtag.js",
    "https://example.com/gtag.js\nx",
    "https://example.com/gtag.js\x00",
    "https://example.com/gtag.js\x7f",
    "/bad\\path",
    "relative/gtag.js",
  ]) {
    assert.equal(isSafeGtagUrl(invalid), false, `expected invalid: ${String(invalid)}`);
  }
});

test("isSafeNonce validates CSP3 nonce token format", () => {
  const { isSafeNonce } = __testing;

  assert.equal(isSafeNonce("abc123+/=_-XYZ"), true);
  assert.equal(isSafeNonce("  nonce-123  "), true);

  for (const invalid of ["", "   ", null, 42, 'bad"><script>', "has space", "line\nbreak"]) {
    assert.equal(isSafeNonce(invalid), false, `expected invalid nonce: ${String(invalid)}`);
  }
});

test("normalizeTrackers normalizes and deduplicates trackers", () => {
  const { normalizeTrackers } = __testing;

  assert.deepEqual(normalizeTrackers(undefined, " G-MAIN1 "), [{ trackingId: "G-MAIN1" }]);
  assert.deepEqual(
    normalizeTrackers(
      [
        " G-ONE ",
        { trackingId: "G-ONE" },
        { tracking_id: "AW-TWO", gtagOptions: { send_page_view: false } },
        { trackingId: "" },
        null,
      ],
      "G-IGNORED",
    ),
    [
      { trackingId: "G-ONE" },
      { trackingId: "AW-TWO", gtagOptions: { send_page_view: false } },
    ],
  );
});

test("pathIsExcluded matches exact and wildcard prefix routes", () => {
  const { pathIsExcluded } = __testing;

  assert.equal(pathIsExcluded("/admin", ["/admin"]), true);
  assert.equal(pathIsExcluded("/admin/panel", ["/admin"]), false);
  assert.equal(pathIsExcluded("/admin", ["/admin/*"]), true);
  assert.equal(pathIsExcluded("/admin/panel", ["/admin/*"]), true);
  assert.equal(pathIsExcluded("/administrator", ["/admin/*"]), false);
  assert.equal(pathIsExcluded("/home", [null, "", "/admin/*"]), false);
});

test("pageLocation filters search/hash and rejects protocol-relative or non-HTTP URLs", () => {
  const { pageLocation, state } = __testing;
  resetBridgeState();

  state.includeSearch = false;
  state.includeHash = false;
  assert.equal(pageLocation("/checkout?secret=1#top"), "https://app.example.com/checkout");
  assert.equal(pageLocation("//evil.example/steal"), "https://app.example.com/shop");
  assert.equal(pageLocation("javascript:alert(1)"), "https://app.example.com/shop");

  state.includeSearch = true;
  state.includeHash = true;
  assert.equal(pageLocation("/checkout?plan=pro#pay"), "https://app.example.com/checkout?plan=pro#pay");
});

test("whenReady bounds pending command queue to MAX_PENDING_COMMANDS", () => {
  const { whenReady, state, MAX_PENDING_COMMANDS } = __testing;
  resetBridgeState();

  const seen = [];
  const total = MAX_PENDING_COMMANDS + 25;
  for (let i = 0; i < total; i += 1) {
    assert.equal(
      whenReady(() => seen.push(i)),
      true,
    );
  }

  assert.equal(state.pending.length, MAX_PENDING_COMMANDS);
  state.pending.forEach((fn) => fn());
  assert.equal(seen[0], 25);
  assert.equal(seen[seen.length - 1], total - 1);
});

test("initialize rejects unsafe gtagUrl and ignores unsafe CSP nonce", () => {
  const { initialize, state } = __testing;
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));

  try {
    resetBridgeState();
    initialize({ measurementId: "G-SAFE1", gtagUrl: "javascript:alert(1)", testMode: true });
    assert.equal(state.disabled, true);
    assert.equal(state.disabledReason, "invalid_gtag_url");
    assert.equal(gaCalls.initialize.length, 0);

    resetBridgeState();
    initialize({ measurementId: "G-SAFE1", nonce: 'bad"><script>', testMode: true });
    assert.equal(state.initialized, true);
    assert.equal(gaCalls.initialize.length, 1);
    assert.equal(gaCalls.initialize[0].options.nonce, undefined);

    resetBridgeState();
    initialize({
      measurementId: "G-SAFE1",
      gtagUrl: "/metrics/gtag.js",
      nonce: "validNonce_123==",
      testMode: true,
    });
    assert.equal(state.initialized, true);
    assert.equal(gaCalls.initialize.length, 1);
    assert.equal(gaCalls.initialize[0].options.gtagUrl, "/metrics/gtag.js");
    assert.equal(gaCalls.initialize[0].options.nonce, "validNonce_123==");
    assert.ok(warnings.length >= 2);
  } finally {
    console.warn = originalWarn;
  }
});
