(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  const target = /** @type {{ document?: unknown; RepForgePostHog?: typeof api } | null | undefined} */ (/** @type {unknown} */ (root));
  if (target && target.document) target.RepForgePostHog = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SDK_VERSION = "1.400.0";
  /**
   * @typedef {{
   *   capture: (eventName: string, properties?: Record<string, unknown>, options?: Record<string, unknown>) => unknown;
   *   has_opted_out_capturing?: () => boolean;
   *   opt_in_capturing: () => unknown;
   *   opt_out_capturing: () => unknown;
   *   startSessionRecording?: () => unknown;
   *   stopSessionRecording?: () => unknown;
   *   _requestQueue?: { clear?: () => unknown };
   *   init?: (token: string, config: Record<string, unknown>) => unknown;
   * }} PostHogSdkClient
   * @typedef {{
   *   properties?: Record<string, unknown> | null;
   *   [key: string]: unknown;
   * }} PostHogEnvelope
   * @typedef {{
   *   host: string;
   *   installationId: string;
   *   enabled: boolean;
   *   safeLocation: { origin: string; pathname: string };
   *   beforeSend: (envelope: PostHogEnvelope | null | undefined) => PostHogEnvelope | null | undefined;
   *   token: string;
   * }} PostHogCreateConfigInput
   * @typedef {{
   *   appVersion?: string;
   *   projectToken?: string;
   *   host?: string;
   *   releaseChannel?: string;
   *   sdkVersion?: string;
   * }} PostHogRuntimeConfig
   * @typedef {{
   *   installationId?: string;
   *   enabled: boolean;
   *   safeLocation: { origin: string; pathname: string };
   *   beforeSend: (envelope: PostHogEnvelope | null | undefined) => PostHogEnvelope | null | undefined;
   * }} PostHogTelemetryStatus
   * @typedef {{
   *   boot: (options: Record<string, unknown>) => PostHogTelemetryStatus | null | undefined;
   * }} PostHogTelemetryApi
   * @typedef {{
   *   __POSTHOG_CONFIG__?: PostHogRuntimeConfig;
   *   RepForgeTelemetry?: PostHogTelemetryApi;
   *   crypto?: Crypto;
   *   location?: Location;
   *   navigator?: Navigator;
   *   localStorage?: Storage;
   *   posthog?: PostHogSdkClient;
   *   addEventListener?: (type: string, listener: () => void, options?: { once?: boolean }) => void;
   *   document?: {
   *     createElement?: (tagName: "script") => HTMLScriptElement;
   *     head?: { appendChild?: (node: Node) => Node };
   *   };
   * }} PostHogBrowser
   */

  /** @type {WeakMap<object, { state: "offline" | "loading" | "loaded" | "failed" }>} */
  const runtimeByBrowser = new WeakMap();

  /** @param {PostHogSdkClient} posthog */
  function createAdapter(posthog) {
    return Object.freeze({
      /**
       * @param {string} eventName
       * @param {Record<string, unknown>} [properties]
       * @param {Record<string, unknown>} [options]
       */
      capture(eventName, properties, options) {
        try { posthog.capture(eventName, properties, options); } catch {}
      },
      /** @param {boolean} enabled */
      setEnabled(enabled) {
        try {
          if (enabled) {
            if (posthog.has_opted_out_capturing?.()) posthog.opt_in_capturing();
            posthog.startSessionRecording?.();
          }
          else {
            posthog.stopSessionRecording?.();
            posthog.opt_out_capturing();
            posthog._requestQueue?.clear?.();
          }
        } catch {}
      },
    });
  }

  /** @param {PostHogCreateConfigInput} input */
  function createConfig({ host, installationId, enabled, safeLocation, beforeSend, token }) {
    const guardedBeforeSend = (/** @type {PostHogEnvelope | null | undefined} */ envelope) => {
      const filtered = beforeSend(envelope);
      if (!filtered || !filtered.properties || typeof filtered.properties !== "object") return filtered;
      // `token` is a reserved PostHog transport property. The pinned SDK
      // requires it after before_send; re-assert the configured value while
      // retaining the boundary's decision to drop or redact everything else.
      return {
        ...filtered,
        properties: {
          ...filtered.properties,
          token,
        },
      };
    };
    return {
      advanced_disable_flags: true,
      api_host: host,
      autocapture: {
        dom_event_allowlist: ["click"],
        element_allowlist: ["button"],
        css_selector_allowlist: ["[data-telemetry-action]"],
      },
      before_send: guardedBeforeSend,
      bootstrap: { distinctID: installationId, isIdentifiedID: false },
      capture_dead_clicks: false,
      capture_exceptions: false,
      capture_heatmaps: false,
      capture_pageleave: false,
      capture_pageview: false,
      capture_performance: false,
      cross_subdomain_cookie: false,
      defaults: "2026-05-30",
      disable_capture_url_hashes: true,
      disable_session_recording: false,
      disable_surveys: true,
      get_current_url: () => `${safeLocation.origin}${safeLocation.pathname}`,
      loaded(/** @type {PostHogSdkClient} */ posthog) {
        try {
          if (!enabled) posthog.opt_out_capturing();
        } catch {}
      },
      logs: { captureConsoleLogs: false },
      mask_all_element_attributes: true,
      mask_all_text: true,
      opt_out_capturing_by_default: !enabled,
      opt_out_capturing_persistence_type: "local_storage",
      person_profiles: "never",
      persistence: "memory",
      rageclick: false,
      rate_limiting: { events_per_second: 4, events_burst_limit: 12 },
      session_recording: {
        blockSelector: ".ph-no-capture",
        maskAllInputs: true,
        maskTextSelector: "*",
        recordCanvas: false,
        recordCrossOriginIframes: false,
        recordHeaders: false,
        recordBody: false,
        streamNetworkBody: false,
        maskCapturedNetworkRequestFn(/** @type {Record<string, unknown> | null | undefined} */ request) {
          if (!request || typeof request !== "object") return null;
          return {
            ...request,
            name: `${safeLocation.origin}${safeLocation.pathname}`,
            requestBody: undefined,
            responseBody: undefined,
            requestHeaders: undefined,
            responseHeaders: undefined,
          };
        },
      },
      strict_script_versioning: true,
      tracing_headers: [],
      ui_host: "https://us.posthog.com",
    };
  }

  /** @param {PostHogBrowser | null | undefined} browser @returns {boolean} */
  function start(browser) {
    if (!browser || (typeof browser !== "object" && typeof browser !== "function")) return false;
    const config = browser.__POSTHOG_CONFIG__ || {};
    const telemetry = browser.RepForgeTelemetry;
    if (!telemetry || typeof telemetry.boot !== "function") return false;
    const token = config?.projectToken;
    const host = config?.host;
    let status;
    try {
      status = telemetry.boot({
      appVersion: config.appVersion || "dev",
      crypto: browser.crypto,
      location: browser.location,
      navigator: browser.navigator,
      ...(typeof token === "string" ? { projectToken: token } : {}),
      releaseChannel: config.releaseChannel || "preview",
      storage: browser.localStorage,
      });
    } catch { return false; }
    if (!status?.installationId) return false;
    const bootStatus = status, installationId = status.installationId;
    // The core identity exists even in an unconfigured development build. SDK
    // validation and loading are optional after that durable boot succeeds.
    if (!token || !host || config.sdkVersion !== SDK_VERSION) return true;
    const current = runtimeByBrowser.get(browser);
    if (current?.state === "loading") return true;
    if (current?.state === "loaded") {
      try {
        if (browser.posthog) telemetry.boot({ adapter: createAdapter(browser.posthog) });
      } catch {}
      return true;
    }
    if (browser.navigator?.onLine === false) {
      if (current?.state !== "offline") {
        runtimeByBrowser.set(browser, { state: "offline" });
        try { telemetry.boot({ sdkPending: false }); } catch {}
        if (typeof browser.addEventListener === "function") {
          browser.addEventListener("online", () => {
            if (runtimeByBrowser.get(browser)?.state === "offline") start(browser);
          }, { once: true });
        }
      }
      return true;
    }
    const document = browser.document;
    if (!document?.createElement || !document.head?.appendChild) return true;
    let script;
    const fail = () => {
      runtimeByBrowser.set(browser, { state: "failed" });
      try { telemetry.boot({ sdkPending: false }); } catch {}
    };
    try {
      script = document.createElement("script");
      script.async = true;
      script.crossOrigin = "anonymous";
      script.src = `${host}/static/${SDK_VERSION}/array.js`;
      runtimeByBrowser.set(browser, { state: "loading" });
      script.onload = function () {
        try {
          const posthog = browser.posthog;
          if (!posthog?.init) throw new Error("posthog-sdk-unavailable");
          posthog.init(token, createConfig({ ...bootStatus, installationId, host, token }));
          telemetry.boot({ adapter: createAdapter(posthog) });
          runtimeByBrowser.set(browser, { state: "loaded" });
        } catch {
          fail();
        }
      };
      script.onerror = fail;
      telemetry.boot({ sdkPending: true });
      document.head.appendChild(script);
    } catch {
      fail();
    }
    return true;
  }

  return Object.freeze({ SDK_VERSION, createAdapter, createConfig, start });
});
