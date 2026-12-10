/* The program engine (#353): generation and block regeneration off the main
   thread. This one file is both halves. In a page it defines
   RepForgeProgramEngine, whose engines start a dedicated worker from this
   same URL; in that worker it loads the page's exact compiler, transition and
   catalog scripts and answers requests. The worker reads the catalog itself,
   through the same integrity-pinned loader the page uses, so no catalog is
   copied across threads. When a worker cannot run (no Worker, the script or
   the catalog fails to load, the worker dies), the same compiler runs on the
   main thread, so the output never depends on where it ran. */
(function attachProgramEngine(root) {
  "use strict";

  const globalObj = /** @type {Record<string, any>} */ (root);
  const WorkerScope = globalObj.WorkerGlobalScope;
  const inWorker = Boolean(WorkerScope && globalObj instanceof WorkerScope);

  if (inWorker) {
    /** @type {Promise<unknown> | null} */
    let ready = null;
    /** @param {string[]} scripts @param {string} catalogSha256 @param {string} catalogIdentity */
    const init = (scripts, catalogSha256, catalogIdentity) => {
      if (!ready) {
        ready = Promise.resolve().then(() => {
          // exercise-catalog.js reads its integrity pin from the search index,
          // which this worker never loads.
          globalObj.RepForgeExercises = { library: [], catalogSha256, catalogIdentity };
          globalObj.importScripts(...scripts);
          return globalObj.RepForgeExerciseCatalog.load();
        });
      }
      return ready;
    };
    /** @param {Record<string, any>} message */
    const run = (message) => {
      if (message.type === "generate") {
        return globalObj.RepForgeProgramCompiler.generateProgram(message.request, globalObj.RepForgeExerciseCatalog.snapshot(), message.generationOptions);
      }
      // Without a catalogSnapshot the transition domain reads this worker's catalog.
      return globalObj.RepForgeProgramTransition.deriveSuccessor(message.input);
    };
    globalObj.onmessage = async (/** @type {{ data?: Record<string, any> }} */ event) => {
      const message = event.data || {};
      if (message.type === "init") {
        try {
          await init(message.scripts, message.catalogSha256, message.catalogIdentity);
          globalObj.postMessage({ type: "ready" });
        } catch (error) {
          const err = /** @type {{ message?: unknown } | null} */ (error);
          globalObj.postMessage({ type: "failed", message: String(err?.message || error) });
        }
        return;
      }
      try {
        globalObj.postMessage({ id: message.id, ok: true, value: run(message) });
      } catch (error) {
        const err = /** @type {{ message?: unknown } | null} */ (error);
        globalObj.postMessage({ id: message.id, ok: false, message: String(err?.message || error) });
      }
    };
    return;
  }

  const currentScript = typeof document !== "undefined" ? /** @type {HTMLScriptElement | null} */ (document.currentScript) : null;
  const ownUrl = currentScript?.src || null;
  const WORKER_TIMEOUT_MS = 60_000;

  /** @returns {Error} */
  function abortError() {
    return typeof DOMException === "function" ? new DOMException("The generation request was superseded", "AbortError")
      : Object.assign(new Error("The generation request was superseded"), { name: "AbortError" });
  }

  /** @returns {Error & { code: string }} */
  function workerUnavailable() {
    return Object.assign(new Error("The program worker is unavailable."), {
      name: "WorkerUnavailableError", code: "worker_unavailable",
    });
  }

  /** @param {Record<string, any>} state */
  function clearWatchdogs(state) {
    if (state.startupTimer !== null) state.timers.clearTimeout(state.startupTimer);
    if (state.activeTimer !== null) state.timers.clearTimeout(state.activeTimer);
    state.startupTimer = null;
    state.activeTimer = null;
  }

  /** @param {Record<string, any>} state */
  function terminateWorker(state) {
    if (!state.worker) return;
    try { state.worker.terminate(); }
    catch { /* A failed worker is discarded even if termination throws. */ }
    state.worker = null;
  }

  /** @param {Record<string, any>} job @param {() => unknown} compute */
  function settleJob(job, compute) {
    if (job.signal?.aborted) { job.reject(abortError()); return; }
    try { job.resolve(compute()); } catch (error) { job.reject(error); }
  }

  /** @param {Record<string, any>} state @param {Record<string, any>} job */
  function runOnMain(state, job) {
    state.counts.main++;
    if (job.type === "generate") return state.opts.compiler.generateProgram(job.request, state.opts.catalog(), job.generationOptions);
    return state.opts.transition.deriveSuccessor({ ...job.input, catalogSnapshot: state.opts.catalog() });
  }

  /** @param {Record<string, any>} state */
  function fallBack(state) {
    if (state.mode === "disposed") return;
    clearWatchdogs(state);
    terminateWorker(state);
    state.mode = state.opts.allowMainThreadFallback === false ? "failed" : "main";
    state.settleStart(state.mode);
    const pending = state.active ? [state.active, ...state.queue] : [...state.queue];
    state.active = null;
    state.queue.length = 0;
    for (const job of pending) {
      if (state.mode === "failed") job.reject(workerUnavailable());
      else settleJob(job, () => runOnMain(state, job));
    }
  }

  /** @param {Record<string, any>} state */
  function pumpQueue(state) {
    if (state.mode === "disposed") return;
    while (!state.active && state.queue.length) {
      const job = state.queue.shift();
      if (job.signal?.aborted) { job.reject(abortError()); continue; }
      if (state.mode === "main") { settleJob(job, () => runOnMain(state, job)); continue; }
      state.active = job;
      const instance = state.worker;
      state.activeTimer = state.timers.setTimeout(() => {
        state.activeTimer = null;
        if (state.mode === "worker" && state.worker === instance && state.active === job) fallBack(state);
      }, WORKER_TIMEOUT_MS);
      const { resolve, reject, signal, ...message } = job;
      try { state.worker.postMessage(message); } catch { fallBack(state); }
    }
  }

  /** @param {Record<string, any>} state @returns {Promise<ProgramEngineMode>} */
  function startEngine(state) {
    if (state.started) return state.started;
    if (state.mode === "disposed") return Promise.resolve("disposed");
    state.started = new Promise((resolve) => { state.settleStart = resolve; });
    if (state.mode === "main" || state.mode === "failed") { state.settleStart(state.mode); return state.started; }
    try { state.worker = new globalObj.Worker(state.opts.worker.url); }
    catch { fallBack(state); return state.started; }
    const instance = state.worker;
    instance.onerror = (/** @type {{ preventDefault?: () => void } | null} */ event) => { event?.preventDefault?.(); fallBack(state); };
    instance.onmessageerror = () => fallBack(state);
    instance.onmessage = (/** @type {{ data?: Record<string, any> }} */ event) => {
      if (state.mode === "disposed" || state.mode === "failed" || state.mode === "main") return;
      const message = event.data || {};
      if (message.type === "ready") {
        if (state.mode !== "pending") return;
        if (state.startupTimer !== null) state.timers.clearTimeout(state.startupTimer);
        state.startupTimer = null;
        state.mode = "worker"; state.settleStart("worker"); pumpQueue(state); return;
      }
      if (message.type === "failed") { fallBack(state); return; }
      const job = state.active;
      if (!job || message.id !== job.id) return;
      if (state.activeTimer !== null) state.timers.clearTimeout(state.activeTimer);
      state.activeTimer = null; state.active = null; state.counts.worker++;
      if (job.signal?.aborted) job.reject(abortError());
      else if (message.ok) job.resolve(message.value);
      else job.reject(new Error(message.message));
      pumpQueue(state);
    };
    state.startupTimer = state.timers.setTimeout(() => {
      state.startupTimer = null;
      if (state.mode === "pending" && state.worker === instance) fallBack(state);
    }, WORKER_TIMEOUT_MS);
    try {
      instance.postMessage({
        type: "init", scripts: state.opts.worker.scripts,
        catalogSha256: state.opts.worker.catalogSha256, catalogIdentity: state.opts.worker.catalogIdentity,
      });
    } catch { fallBack(state); }
    return state.started;
  }

  /** @param {Record<string, any>} [options] */
  function create(options) {
    const opts = options || {};
    /** @type {ProgramEngineMode} */
    const initialMode = opts.worker && typeof globalObj.Worker === "function" ? "pending"
      : opts.allowMainThreadFallback === false ? "failed" : "main";
    /** @type {Record<string, any>} */
    const state = {
      opts, counts: { worker: 0, main: 0 }, queue: [], timers: opts.timers || globalObj,
      mode: initialMode, worker: null, started: null, active: null,
      startupTimer: null, activeTimer: null,
      settleStart: (/** @type {ProgramEngineMode} */ _mode) => {},
      nextId: 0,
    };

    /** @param {Record<string, any>} job @param {AbortSignal | undefined} signal */
    function submit(job, signal) {
      return new Promise((resolve, reject) => {
        if (state.mode === "disposed" || signal?.aborted) { reject(abortError()); return; }
        if (state.mode === "failed") { reject(workerUnavailable()); return; }
        const entry = { ...job, id: ++state.nextId, signal, resolve, reject };
        signal?.addEventListener?.("abort", () => {
          const at = state.queue.indexOf(entry);
          if (at >= 0) state.queue.splice(at, 1);
          reject(abortError());
        }, { once: true });
        state.queue.push(entry);
        if (state.mode === "pending") startEngine(state);
        if (state.mode === "main") Promise.resolve().then(() => pumpQueue(state));
        else if (state.mode === "worker") pumpQueue(state);
      });
    }

    function dispose() {
      if (state.mode === "disposed") return;
      clearWatchdogs(state);
      const pending = state.active ? [state.active, ...state.queue] : [...state.queue];
      state.active = null; state.queue.length = 0;
      terminateWorker(state);
      state.mode = "disposed";
      state.settleStart("disposed");
      const error = abortError();
      for (const job of pending) job.reject(error);
    }

    return Object.freeze({
      /** @param {unknown} request @param {{ signal?: AbortSignal, enginePolicy?: unknown, diagnostics?: string }} [args] */
      generate: (request, { signal, enginePolicy, diagnostics } = {}) => {
        if (state.mode === "disposed" || signal?.aborted) return Promise.reject(abortError());
        if (state.mode === "failed") return Promise.reject(workerUnavailable());
        if (diagnostics !== undefined && diagnostics !== "allocation-lineage@1") {
          return Promise.resolve({
            ok: false, value: null,
            conflicts: [{ field: "diagnostics", code: "invalid_diagnostics", message: "Choose allocation-lineage@1 or omit diagnostics." }],
            explanations: [],
          });
        }
        /** @type {EnginePolicyApi} */
        const Policy = globalObj.RepForgeEnginePolicy || (typeof require === "function" ? /** @type {EnginePolicyApi} */ (require("./engine-policy.js")) : null);
        const normalized = Policy.normalizeEnginePolicy(enginePolicy);
        if (!normalized.ok) {
          /** @type {Record<string, any>} */
          const invalid = {
            ok: false, value: null,
            conflicts: [{ field: "enginePolicy", code: "invalid_engine_policy", issues: normalized.issues }],
            explanations: [],
          };
          if (diagnostics === "allocation-lineage@1") {
            invalid.diagnostics = { kind: "taurifer-generation-diagnostics", schemaVersion: 1, version: diagnostics, terminalStage: "validation", slots: [] };
          }
          return Promise.resolve(invalid);
        }
        /** @type {Record<string, any>} */
        const generationOptions = { enginePolicy: normalized.value };
        if (diagnostics !== undefined) generationOptions.diagnostics = diagnostics;
        return submit({ type: "generate", request, generationOptions }, signal);
      },
      /** @param {Record<string, any>} [input] @param {{ signal?: AbortSignal }} [args] */
      derive: (input, { signal } = {}) => {
        const { catalogSnapshot, ...rest } = input || {};
        void catalogSnapshot;
        return submit({ type: "derive", input: rest }, signal);
      },
      ready: () => startEngine(state),
      stats: () => ({ mode: state.mode, ...state.counts }),
      dispose,
    });
  }

  /** @param {string} src @returns {{ ok: true, pathname: string } | { ok: false, error: unknown }} */
  function parseScriptPathname(src) {
    try { return { ok: true, pathname: new URL(src).pathname }; }
    catch (error) { return { ok: false, error }; }
  }

  /** @param {string} name @returns {string | null} */
  function pageScript(name) {
    if (typeof document === "undefined") return null;
    const script = [...document.scripts].find((item) => {
      const parsed = parseScriptPathname(item.src);
      return parsed.ok && parsed.pathname.endsWith(`/${name}`);
    });
    return script ? script.src : null;
  }

  const api = Object.freeze({ create, pageScript, url: ownUrl });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalObj.RepForgeProgramEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
