import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const Notify = require("../notify.js");

function withNotifyGlobals({ notification, navigatorValue, adapter } = {}, fn) {
  const hadNotification = Object.getOwnPropertyDescriptor(globalThis, "Notification");
  const hadNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const hadAdapter = Object.getOwnPropertyDescriptor(globalThis, "__repforgeNotifyAdapter");
  const originalWarn = console.warn;

  const setGlobal = (key, descriptorOrUndefined, value) => {
    if (value === undefined) delete globalThis[key];
    else Object.defineProperty(globalThis, key, { value, writable: true, configurable: true, enumerable: true });
  };

  setGlobal("Notification", hadNotification, notification);
  setGlobal("navigator", hadNavigator, navigatorValue);
  setGlobal("__repforgeNotifyAdapter", hadAdapter, adapter);

  const warnings = [];
  console.warn = (...args) => warnings.push(args);

  const restore = () => {
    console.warn = originalWarn;
    const restoreProp = (key, desc) => {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    };
    restoreProp("Notification", hadNotification);
    restoreProp("navigator", hadNavigator);
    restoreProp("__repforgeNotifyAdapter", hadAdapter);
  };

  try {
    const result = fn({ warnings });
    if (result && typeof result.then === "function") return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

test("canUse, permission, and request handle unsupported, native, adapter, and throwing environments", async () => {
  await withNotifyGlobals({ notification: undefined, adapter: undefined }, async () => {
    assert.equal(Notify.canUse(), false);
    assert.equal(Notify.permission(), "unsupported");
    assert.equal(await Notify.request(), "unsupported");
  });

  await withNotifyGlobals({
    notification: {
      permission: "default",
      async requestPermission() {
        this.permission = "granted";
        return "granted";
      },
    },
  }, async () => {
    assert.equal(Notify.canUse(), true);
    assert.equal(Notify.permission(), "default");
    assert.equal(await Notify.request(), "granted");
    assert.equal(Notify.permission(), "granted");
  });

  await withNotifyGlobals({
    notification: {
      permission: "denied",
      async requestPermission() { throw new Error("gesture required"); },
    },
  }, async () => {
    assert.equal(await Notify.request(), "denied", "request() falls back to permission() when requestPermission throws");
  });

  await withNotifyGlobals({
    notification: undefined,
    adapter: {
      canUse: () => true,
      permission: () => "",
      request: async () => { throw new Error("adapter error"); },
    },
  }, async () => {
    assert.equal(Notify.canUse(), true);
    assert.equal(Notify.permission(), "unsupported", "empty adapter permission maps to unsupported");
    assert.equal(await Notify.request(), "unsupported", "adapter request error falls back to permission()");
  });

  await withNotifyGlobals({
    notification: undefined,
    adapter: {
      canUse: () => true,
      permission: () => "granted",
      request: async () => "granted",
    },
  }, async () => {
    assert.equal(Notify.permission(), "granted");
    assert.equal(await Notify.request(), "granted");
  });
});

test("enabledFor checks master toggle, known notification types, and per-type opt-outs", () => {
  assert.equal(Notify.enabledFor(null, "timer"), false);
  assert.equal(Notify.enabledFor({}, "timer"), false);
  assert.equal(Notify.enabledFor({ notify: { enabled: false, timer: true } }, "timer"), false);
  assert.equal(Notify.enabledFor({ notify: { enabled: true } }, "unknown"), false);

  for (const type of ["timer", "session", "unfinished", "missed"]) {
    assert.equal(Notify.enabledFor({ notify: { enabled: true } }, type), true, `${type} defaults enabled`);
    assert.equal(Notify.enabledFor({ notify: { enabled: true, [type]: true } }, type), true);
    assert.equal(Notify.enabledFor({ notify: { enabled: true, [type]: false } }, type), false);
  }
});

test("fireOS uses ServiceWorkerRegistration.showNotification when available and passes defaults", async () => {
  const swCalls = [];
  const ctorCalls = [];
  function FakeNotification(title, opts) {
    ctorCalls.push({ title, opts });
  }
  FakeNotification.permission = "granted";

  await withNotifyGlobals({
    notification: FakeNotification,
    navigatorValue: {
      serviceWorker: {
        async getRegistration() {
          return {
            async showNotification(title, opts) {
              swCalls.push({ title, opts });
            },
          };
        },
      },
    },
  }, async () => {
    const ok = await Notify.fireOS({ title: "Rest done", body: "Start set 2", tag: "rest-1", url: "./?view=log" });
    assert.equal(ok, true);
    assert.equal(ctorCalls.length, 0, "does not fall back to Notification constructor when showNotification succeeds");
    assert.deepEqual(swCalls, [{
      title: "Rest done",
      opts: {
        body: "Start set 2",
        tag: "rest-1",
        renotify: true,
        data: { url: "./?view=log" },
        icon: "./icons/icon-192.png",
        badge: "./icons/icon-192.png",
      },
    }]);

    const defaulted = await Notify.fireOS({});
    assert.equal(defaulted, true);
    assert.equal(swCalls[1].title, "Taurifer");
    assert.equal(swCalls[1].opts.body, "");
    assert.equal(swCalls[1].opts.tag, "repforge");
    assert.deepEqual(swCalls[1].opts.data, { url: "./" });
  });
});

test("fireOS falls back to Notification constructor when ServiceWorker is absent, unregistered, or throws", async () => {
  const ctorCalls = [];
  function FakeNotification(title, opts) {
    ctorCalls.push({ title, opts });
  }
  FakeNotification.permission = "granted";

  // 1. No serviceWorker in navigator
  await withNotifyGlobals({
    notification: FakeNotification,
    navigatorValue: {},
  }, async () => {
    assert.equal(await Notify.fireOS({ title: "Fallback A", body: "No SW" }), true);
    assert.equal(ctorCalls.length, 1);
    assert.equal(ctorCalls[0].title, "Fallback A");
  });

  // 2. getRegistration() rejects
  ctorCalls.length = 0;
  await withNotifyGlobals({
    notification: FakeNotification,
    navigatorValue: {
      serviceWorker: {
        async getRegistration() { throw new Error("SW blocked"); },
      },
    },
  }, async () => {
    assert.equal(await Notify.fireOS({ title: "Fallback B" }), true);
    assert.equal(ctorCalls.length, 1);
    assert.equal(ctorCalls[0].title, "Fallback B");
  });

  // 3. showNotification() rejects -> warns and falls back to Notification constructor
  ctorCalls.length = 0;
  await withNotifyGlobals({
    notification: FakeNotification,
    navigatorValue: {
      serviceWorker: {
        async getRegistration() {
          return {
            async showNotification() { throw new Error("showNotification failed"); },
          };
        },
      },
    },
  }, async ({ warnings }) => {
    assert.equal(await Notify.fireOS({ title: "Fallback C" }), true);
    assert.equal(warnings.length, 1);
    assert.equal(ctorCalls.length, 1);
    assert.equal(ctorCalls[0].title, "Fallback C");
  });
});

test("fireOS returns false when permission is denied, unsupported, or all delivery paths fail", async () => {
  let ctorCalled = false;
  function DeniedNotification() { ctorCalled = true; }
  DeniedNotification.permission = "denied";

  await withNotifyGlobals({
    notification: DeniedNotification,
    navigatorValue: {
      serviceWorker: {
        async getRegistration() { throw new Error("should not be reached"); },
      },
    },
  }, async () => {
    assert.equal(await Notify.fireOS({ title: "Blocked" }), false);
    assert.equal(ctorCalled, false);
  });

  await withNotifyGlobals({ notification: undefined, navigatorValue: {} }, async () => {
    assert.equal(await Notify.fireOS({ title: "Unsupported" }), false);
  });

  function ThrowingNotification() {
    throw new Error("Illegal constructor");
  }
  ThrowingNotification.permission = "granted";

  await withNotifyGlobals({
    notification: ThrowingNotification,
    navigatorValue: {
      serviceWorker: {
        async getRegistration() {
          return {
            async showNotification() { throw new Error("SW rejected"); },
          };
        },
      },
    },
  }, async ({ warnings }) => {
    assert.equal(await Notify.fireOS({ title: "Both fail" }), false);
    assert.equal(warnings.length, 2);
  });
});

test("closeTag closes matching ServiceWorker notifications and ignores missing or failing registrations", async () => {
  const closed = [];
  await withNotifyGlobals({
    navigatorValue: {
      serviceWorker: {
        async getRegistration() {
          return {
            async getNotifications(filter) {
              assert.deepEqual(filter, { tag: "timer-1" });
              return [{ close() { closed.push("a"); } }, { close() { closed.push("b"); } }];
            },
          };
        },
      },
    },
  }, async () => {
    await Notify.closeTag("timer-1");
    assert.deepEqual(closed, ["a", "b"]);
  });

  await withNotifyGlobals({ navigatorValue: {} }, async () => {
    await Notify.closeTag("timer-1");
  });

  await withNotifyGlobals({
    navigatorValue: {
      serviceWorker: {
        async getRegistration() { throw new Error("closed"); },
      },
    },
  }, async () => {
    await Notify.closeTag("timer-1");
  });
});
