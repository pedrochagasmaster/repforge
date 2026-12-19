#!/usr/bin/env node
/**
 * Targeted pure-Node verification for:
 * 1. Finding #22: syncNativeControls keeps working after re-rendering [role="radio"] buttons.
 * 2. Finding #19: vendor/dnd-kit/dnd-kit.js loads dnd-kit.runtime.js only on demand.
 * 3. Finding #20: _headers and studio/_headers enforce CSP, X-Frame-Options, and Permissions-Policy.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { loadRootScripts } from "./lib/load-root.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(ROOT, file), "utf8");

function makeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      event.target ??= this;
      event.currentTarget = this;
      event.preventDefault ??= () => { event.defaultPrevented = true; };
      for (const fn of listeners.get(typeOf(event)) || []) fn(event);
      return !event.defaultPrevented;
    },
  };
  function typeOf(event) { return event.type; }
}

function makeSegmentedDom() {
  let activeElement = null;
  const resizeObservers = [];

  class MockEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = !!init.bubbles;
      this.defaultPrevented = false;
    }
    preventDefault() { this.defaultPrevented = true; }
  }

  function makeRadio(value, left, width, group) {
    const attrs = new Map([["role", "radio"]]);
    const el = {
      dataset: { value: String(value) },
      tabIndex: -1,
      offsetLeft: left,
      offsetWidth: width,
      parentNode: group,
      setAttribute(name, val) { attrs.set(name, String(val)); },
      getAttribute(name) { return attrs.get(name) ?? null; },
      focus() { activeElement = el; },
      closest(selector) { return selector === '[role="radio"]' ? el : null; },
      getBoundingClientRect() { return { left, right: left + width, top: 0, bottom: 36, width, height: 36 }; },
    };
    return el;
  }

  const thumb = {
    style: { left: "", width: "", transform: "", removeProperty() {} },
    getBoundingClientRect() {
      const left = parseFloat(thumb.style.left) || 0;
      const width = parseFloat(thumb.style.width) || 0;
      return { left, right: left + width, top: 0, bottom: 36, width, height: 36 };
    },
  };

  let radios = [];
  const groupTarget = makeEventTarget();
  const group = {
    ...groupTarget,
    dataset: { segmentInput: "restPresetInput" },
    matches(sel) { return sel === "[data-segment-input]"; },
    querySelectorAll(sel) {
      if (sel === '[role="radio"]') return radios.slice();
      return [];
    },
    querySelector(sel) {
      if (sel === ".native-segments__thumb") return thumb;
      return null;
    },
    contains(node) { return radios.includes(node); },
    getBoundingClientRect() { return { left: 0, right: 400, top: 0, bottom: 36, width: 400, height: 36 }; },
    setRadios(next) {
      radios.forEach((old) => { old.parentNode = null; });
      radios = next;
    },
  };

  const inputTarget = makeEventTarget();
  const input = {
    ...inputTarget,
    id: "restPresetInput",
    value: "",
  };

  const host = {
    matches() { return false; },
    querySelectorAll(sel) {
      if (sel === "[data-segment-input]") return [group];
      return [];
    },
  };

  const doc = {
    readyState: "complete",
    documentElement: { dataset: {} },
    get activeElement() { return activeElement; },
    getElementById(id) { return id === "restPresetInput" ? input : null; },
    querySelectorAll(sel) { return host.querySelectorAll(sel); },
    createElement() { return { style: {} }; },
    head: { append() {} },
    addEventListener() {},
  };

  class MockResizeObserver {
    constructor(cb) { this.cb = cb; resizeObservers.push(this); }
    observe() {}
  }

  return { doc, host, group, input, thumb, makeRadio, MockEvent, resizeObservers, MockResizeObserver, getActive: () => activeElement };
}

test("Finding #22: syncNativeControls handles re-rendered [role=radio] nodes for placement, keyboard, ResizeObserver, and pointer drag", () => {
  const dom = makeSegmentedDom();
  const sandbox = {
    document: dom.doc,
    Event: dom.MockEvent,
    Element: function Element() {},
    ResizeObserver: dom.MockResizeObserver,
    addEventListener() {},
    setInterval: () => 1,
    clearInterval() {},
    matchMedia: () => ({ matches: false }),
    Motion: {
      animate: () => Promise.resolve(),
      motionValue: (initial) => ({ get: () => initial, set() {}, stop() {}, on: () => () => {} }),
    },
  };
  loadRootScripts(["motion-layer.js"], { globals: sandbox, timeout: 1000 });

  const initialButtons = [
    dom.makeRadio("60", 4, 50, dom.group),
    dom.makeRadio("90", 58, 52, dom.group),
    dom.makeRadio("120", 114, 56, dom.group),
  ];
  dom.group.setRadios(initialButtons);
  dom.input.value = "90";
  sandbox.RepForgeMotion.syncNativeControls(dom.host);

  assert.equal(initialButtons[1].getAttribute("aria-checked"), "true");
  assert.equal(initialButtons[1].tabIndex, 0);
  assert.equal(dom.thumb.style.left, "58px");
  assert.equal(dom.thumb.style.width, "52px");

  // Re-render the segmented control with brand-new button nodes inside the same group.
  let changeEvents = 0;
  dom.input.addEventListener("change", () => { changeEvents++; });
  const rerendered = [
    dom.makeRadio("60", 4, 48, dom.group),
    dom.makeRadio("120", 56, 60, dom.group),
    dom.makeRadio("180", 120, 64, dom.group),
    dom.makeRadio("240", 188, 68, dom.group),
  ];
  dom.group.setRadios(rerendered);
  dom.input.value = "120";
  sandbox.RepForgeMotion.syncNativeControls(dom.host);

  assert.equal(rerendered[1].getAttribute("aria-checked"), "true");
  assert.equal(rerendered[1].tabIndex, 0);
  assert.equal(dom.thumb.style.left, "56px");
  assert.equal(dom.thumb.style.width, "60px");

  // Keyboard navigation on the new buttons must move to 180 and then wrap via End / Home.
  rerendered[1].focus();
  dom.group.dispatchEvent({ type: "keydown", key: "ArrowRight", target: rerendered[1] });
  assert.equal(dom.input.value, "180");
  assert.equal(changeEvents, 1);
  assert.equal(dom.getActive(), rerendered[2]);
  assert.equal(rerendered[2].getAttribute("aria-checked"), "true");
  assert.equal(dom.thumb.style.left, "120px");
  assert.equal(dom.thumb.style.width, "64px");

  dom.group.dispatchEvent({ type: "keydown", key: "End", target: rerendered[2] });
  assert.equal(dom.input.value, "240");
  assert.equal(dom.getActive(), rerendered[3]);
  assert.equal(dom.thumb.style.left, "188px");

  dom.group.dispatchEvent({ type: "keydown", key: "Home", target: rerendered[3] });
  assert.equal(dom.input.value, "60");
  assert.equal(dom.getActive(), rerendered[0]);
  assert.equal(dom.thumb.style.left, "4px");

  // ResizeObserver callback must place against the live re-rendered button geometry.
  rerendered[0].offsetLeft = 10;
  rerendered[0].offsetWidth = 72;
  dom.resizeObservers[0].cb();
  assert.equal(dom.thumb.style.left, "10px");
  assert.equal(dom.thumb.style.width, "72px");

  // Pointer drag across re-rendered buttons must select and focus the target new button.
  dom.group.dispatchEvent({ type: "pointerdown", button: 0, pointerId: 7, isTrusted: false, target: rerendered[0] });
  dom.group.dispatchEvent({ type: "pointermove", pointerId: 7, clientX: 150, clientY: 18 });
  assert.equal(dom.input.value, "180");
  dom.group.dispatchEvent({ type: "pointerup", pointerId: 7 });
  assert.equal(dom.getActive(), rerendered[2]);
  assert.equal(dom.thumb.style.left, "120px");
});

test("Finding #19: vendor/dnd-kit/dnd-kit.js does not prime eagerly on boot and loads on demand", async () => {
  execFileSync(process.execPath, [join(ROOT, "tools/build-vendor-runtimes.mjs"), "--check"], { stdio: "pipe" });

  for (const readyState of ["loading", "complete"]) {
    let domContentLoadedListeners = 0;
    let scheduledTimers = 0;
    const appendedScripts = [];

    const sandbox = {
      document: {
        readyState,
        addEventListener(type) { if (type === "DOMContentLoaded") domContentLoadedListeners++; },
        createElement(tag) {
          assert.equal(tag, "script");
          return { dataset: {} };
        },
        head: {
          append(el) { appendedScripts.push(el); },
        },
      },
      setTimeout() { scheduledTimers++; return 1; },
    };
    sandbox.window = sandbox;

    vm.runInNewContext(read("vendor/dnd-kit/dnd-kit.js"), sandbox, { filename: "vendor/dnd-kit/dnd-kit.js", timeout: 1000 });

    assert.equal(domContentLoadedListeners, 0, `no DOMContentLoaded prime when readyState=${readyState}`);
    assert.equal(scheduledTimers, 0, `no eager setTimeout prime when readyState=${readyState}`);
    assert.equal(appendedScripts.length, 0, "no script appended during boot");
    assert.equal(sandbox.RepForgeDndRuntime.available(), false);

    // On-demand load appends the heavy runtime once and resolves with window.DndKit.
    const p1 = sandbox.RepForgeDndRuntime.load();
    const p2 = sandbox.RepForgeDndRuntime.load();
    assert.equal(p1, p2);
    assert.equal(appendedScripts.length, 1);
    assert.equal(appendedScripts[0].src, "vendor/dnd-kit/dnd-kit.runtime.js");
    assert.equal(appendedScripts[0].async, true);
    assert.equal(appendedScripts[0].dataset.tauriferRuntime, "dnd-kit");

    sandbox.DndKit = { DragDropManager: function DragDropManager() {} };
    appendedScripts[0].onload();
    const loaded = await p1;
    assert.equal(loaded, sandbox.DndKit);
    assert.equal(sandbox.RepForgeDndRuntime.available(), true);

    const p3 = sandbox.RepForgeDndRuntime.load();
    assert.equal(await p3, sandbox.DndKit);
    assert.equal(appendedScripts.length, 1);
  }
});

function parseGlobalHeaders(file) {
  const text = read(file);
  const blockMatch = /^\/\*\r?\n((?:[ \t]+.+\r?\n?)*)/m.exec(text);
  assert.ok(blockMatch, `${file} must have a /* global header block`);
  const headers = new Map();
  for (const line of blockMatch[1].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const colon = line.indexOf(":");
    assert.ok(colon > 0, `malformed header line in ${file}: ${line}`);
    headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return headers;
}

function parseCsp(csp) {
  const directives = new Map();
  for (const rawPart of csp.split(";")) {
    const part = rawPart.trim();
    if (!part) continue;
    const [name, ...values] = part.split(/\s+/);
    directives.set(name.toLowerCase(), values);
  }
  return directives;
}

test("Finding #20: _headers and studio/_headers define valid X-Frame-Options, Permissions-Policy, and CSP", () => {
  const indexHtml = read("index.html");
  const inlineScripts = [...indexHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .filter((body) => body.trim().length > 0);
  assert.equal(inlineScripts.length, 1, "index.html has exactly one inline script");
  const inlineHash = `'sha256-${createHash("sha256").update(inlineScripts[0], "utf8").digest("base64")}'`;

  const mainHeaders = parseGlobalHeaders("_headers");
  assert.equal(mainHeaders.get("x-frame-options"), "DENY");
  assert.equal(mainHeaders.get("x-content-type-options"), "nosniff");
  assert.equal(mainHeaders.get("referrer-policy"), "strict-origin-when-cross-origin");

  const mainPerms = mainHeaders.get("permissions-policy") || "";
  for (const expected of ["camera=()", "microphone=(self)", "geolocation=()", "payment=()", "usb=()", "screen-wake-lock=(self)", "clipboard-read=(self)", "clipboard-write=(self)"]) {
    assert.ok(mainPerms.includes(expected), `_headers Permissions-Policy includes ${expected}`);
  }

  const mainCsp = parseCsp(mainHeaders.get("content-security-policy") || "");
  assert.deepEqual(mainCsp.get("default-src"), ["'self'"]);
  assert.deepEqual(mainCsp.get("object-src"), ["'none'"]);
  assert.deepEqual(mainCsp.get("base-uri"), ["'self'"]);
  assert.deepEqual(mainCsp.get("frame-ancestors"), ["'none'"]);
  assert.deepEqual(mainCsp.get("form-action"), ["'self'"]);
  assert.deepEqual(mainCsp.get("worker-src"), ["'self'"]);
  assert.deepEqual(mainCsp.get("font-src"), ["'self'"]);
  assert.deepEqual(mainCsp.get("manifest-src"), ["'self'"]);
  assert.ok(mainCsp.get("script-src")?.includes("'self'"));
  assert.ok(mainCsp.get("script-src")?.includes(inlineHash), `_headers script-src matches index.html inline script hash ${inlineHash}`);
  assert.ok(mainCsp.get("script-src")?.includes("https://challenges.cloudflare.com"));
  assert.ok(mainCsp.get("script-src")?.includes("https://e.taurifer.com"));
  assert.equal(mainCsp.get("script-src")?.includes("'unsafe-inline'"), false);
  assert.equal(mainCsp.get("script-src")?.includes("'unsafe-eval'"), false);
  assert.ok(mainCsp.get("style-src")?.includes("'self'") && mainCsp.get("style-src")?.includes("'unsafe-inline'"));
  for (const src of ["'self'", "data:", "blob:"]) assert.ok(mainCsp.get("img-src")?.includes(src));
  for (const src of ["'self'", "https://relay.taurifer.com", "https://e.taurifer.com"]) assert.ok(mainCsp.get("connect-src")?.includes(src));
  assert.ok(mainCsp.get("frame-src")?.includes("https://challenges.cloudflare.com"));

  const studioHeaders = parseGlobalHeaders("studio/_headers");
  assert.equal(studioHeaders.get("x-frame-options"), "DENY");
  assert.equal(studioHeaders.get("x-robots-tag"), "noindex");
  assert.equal(studioHeaders.get("x-content-type-options"), "nosniff");
  assert.equal(studioHeaders.get("referrer-policy"), "no-referrer");

  const studioPerms = studioHeaders.get("permissions-policy") || "";
  for (const expected of ["camera=(self)", "microphone=()", "geolocation=()", "payment=()", "usb=()", "clipboard-write=(self)"]) {
    assert.ok(studioPerms.includes(expected), `studio/_headers Permissions-Policy includes ${expected}`);
  }

  const studioCsp = parseCsp(studioHeaders.get("content-security-policy") || "");
  assert.deepEqual(studioCsp.get("default-src"), ["'self'"]);
  assert.deepEqual(studioCsp.get("object-src"), ["'none'"]);
  assert.deepEqual(studioCsp.get("base-uri"), ["'self'"]);
  assert.deepEqual(studioCsp.get("frame-ancestors"), ["'none'"]);
  assert.deepEqual(studioCsp.get("form-action"), ["'self'"]);
  assert.deepEqual(studioCsp.get("script-src"), ["'self'"]);
  assert.deepEqual(studioCsp.get("worker-src"), ["'self'"]);
  assert.deepEqual(studioCsp.get("font-src"), ["'self'"]);
  assert.ok(studioCsp.get("style-src")?.includes("'self'") && studioCsp.get("style-src")?.includes("'unsafe-inline'"));
  for (const src of ["'self'", "data:", "blob:"]) assert.ok(studioCsp.get("img-src")?.includes(src));
  for (const src of ["'self'", "https://relay.taurifer.com"]) assert.ok(studioCsp.get("connect-src")?.includes(src));
});
