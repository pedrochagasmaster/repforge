import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Backup, Contract, Model, Review, fixture } from "./fixtures.mjs";

const require = createRequire(import.meta.url);
const Ui = require("../studio-ui.js");
const Strings = require("../studio-strings.js");

/** Drive Studio's delegated actions and render output without a browser. */
export function mountStudio(studio) {
  const element = () => ({
    attributes: [], dataset: {}, style: { setProperty() {} }, hidden: true,
    classList: { add() {}, toggle() {}, contains: () => false },
    listeners: {},
    addEventListener(type, listener) { this.listeners[type] = listener; },
    contains: () => false,
    querySelector(selector) { return selector === '[data-act="reload"]' ? element() : null; },
    querySelectorAll: () => [],
    toggleAttribute() {},
    setAttribute() {},
    removeAttribute() {},
  });
  const nodes = new Map(["#studio", "#studioDialog", "#studioImport", "#reviewSheetBody", "#reviewSheet",
    "#studioPicker", "body > nav"].map((key) => [key, element()]));
  const host = nodes.get("#studio");
  const document = {
    documentElement: element(), body: element(), querySelector: (selector) => nodes.get(selector),
    addEventListener() {}, querySelectorAll: () => [],
  };
  const window = {
    TauriferStudioStrings: Strings, TauriferStudioModel: Model, TauriferStudioBackup: Backup,
    RepForgeTrainerRelayContract: Contract, TauriferStudioReview: Review,
    RepForgeQrCode: require("../../qr-code.js"),
    RepForgeProgramTransition: require("../../program-transition.js"),
    navigator: { language: "en" }, location: {}, getComputedStyle: () => ({ fontSize: "16px" }),
    matchMedia: () => ({ matches: false }), MutationObserver: class { observe() {} },
  };
  Ui.mount({ document, window, context: { studio, setupOptions: fixture().options } });
  return {
    get html() { return host.innerHTML; },
    get screen() { return document.documentElement.dataset.studioScreen; },
    async click(action, data = {}) {
      assert.ok(host.innerHTML.includes(`data-act="${action}"`), `the screen offers ${action}`);
      const node = { dataset: { act: action, ...data }, closest: (selector) => selector === "[data-act]" ? node : null };
      await host.listeners.click({ target: node });
    },
    async clickLabel(label) {
      const row = [...host.innerHTML.matchAll(/<button\b[^>]*data-act="([^"]+)"[^>]*>([\s\S]*?)<\/button>/gu)]
        .find(([, , body]) => body.includes(label));
      assert.ok(row, `the screen offers ${label}`);
      await this.click(row[1]);
    },
  };
}
