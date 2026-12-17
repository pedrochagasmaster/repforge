(/** @param {{ RepForgeNotify?: unknown }} root */ function (root) {
  const TYPES = ["timer", "session", "unfinished", "missed"];

  /**
   * @typedef {{
   *   canUse?: () => boolean;
   *   permission?: () => NotificationPermission | "unsupported" | string;
   *   request?: () => Promise<NotificationPermission | "unsupported" | string> | NotificationPermission | "unsupported" | string;
   * }} NotifyAdapter
   * @typedef {{
   *   enabled?: boolean;
   *   timer?: boolean;
   *   session?: boolean;
   *   unfinished?: boolean;
   *   missed?: boolean;
   *   [key: string]: unknown;
   * }} NotifySettings
   */

  /** @returns {NotifyAdapter | null} */
  function adapter() {
    try {
      return (typeof globalThis !== "undefined" &&
        /** @type {{ __repforgeNotifyAdapter?: NotifyAdapter | null }} */ (/** @type {unknown} */ (globalThis)).__repforgeNotifyAdapter) || null;
    }
    catch { return null; }
  }

  function canUse() {
    const a = adapter();
    if (a && typeof a.canUse === "function") return !!a.canUse();
    return typeof Notification !== "undefined";
  }

  function permission() {
    const a = adapter();
    if (a && typeof a.permission === "function") {
      const p = a.permission();
      return p || "unsupported";
    }
    if (!canUse()) return "unsupported";
    return Notification.permission;
  }

  async function request() {
    const a = adapter();
    if (a && typeof a.request === "function") {
      try { return await a.request(); }
      catch { return permission(); }
    }
    if (!canUse()) return "unsupported";
    try { return await Notification.requestPermission(); }
    catch { return permission(); }
  }

  /**
   * @param {{ notify?: NotifySettings | null } | null | undefined} settings
   * @param {string} type
   * @returns {boolean}
   */
  function enabledFor(settings, type) {
    const n = settings && settings.notify;
    if (!n || !n.enabled) return false;
    if (!TYPES.includes(type)) return false;
    return n[type] !== false;
  }

  // IMPORTANT: never await navigator.serviceWorker.ready here — it NEVER
  // settles when registration failed (app.js registers with .catch(()=>{})),
  // which would hang fireOS forever and make the fallback dead code.
  // getRegistration() resolves undefined when there is no registration.
  async function swRegistration() {
    try {
      if (!("serviceWorker" in navigator)) return null;
      return (await navigator.serviceWorker.getRegistration()) || null;
    } catch { return null; }
  }

  /**
   * @param {{ title?: string; body?: string; tag?: string; url?: string }} options
   * @returns {Promise<boolean>}
   */
  async function fireOS({ title, body, tag, url }) {
    if (!canUse() || Notification.permission !== "granted") return false;
    const opts = {
      body: body || "",
      tag: tag || "repforge",
      renotify: true,
      data: { url: url || "./" },
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png"
    };
    const reg = await swRegistration();
    if (reg && reg.showNotification) {
      try {
        await reg.showNotification(title || "Taurifer", opts);
        return true;
      } catch (e) { console.warn("showNotification failed", e); }
    }
    try {
      new Notification(title || "Taurifer", opts);
      return true;
    } catch (e) {
      console.warn("Notification constructor failed", e);
      return false;
    }
  }

  /**
   * @param {string} tag
   * @returns {Promise<void>}
   */
  async function closeTag(tag) {
    try {
      const reg = await swRegistration();
      if (!reg || !reg.getNotifications) return;
      const list = await reg.getNotifications({ tag });
      list.forEach(n => n.close());
    } catch {}
  }

  const api = { canUse, permission, request, enabledFor, fireOS, closeTag };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.RepForgeNotify = api;
})(/** @type {{ RepForgeNotify?: unknown }} */ (/** @type {unknown} */ (typeof globalThis !== "undefined" ? globalThis : this)));
