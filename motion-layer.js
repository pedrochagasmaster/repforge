/* ============================================================
   Taurifer — Motion integration layer
   Runtime: vendor/motion/motion.js (pinned Motion, window.Motion)

   Gesture-driven movement lives here so release velocity, interruption and
   momentum projection have one implementation. The runtime remains optional:
   when it is absent the application keeps its existing CSS/controller paths.
   ============================================================ */
(function (global) {
  "use strict";

  const runtime = global.Motion || null;
  const animate = runtime && typeof runtime.animate === "function" ? runtime.animate : null;
  const motionValue = runtime && typeof runtime.motionValue === "function" ? runtime.motionValue : null;
  const available = !!(animate && motionValue);

  const VOCABULARY = {
    gestureSettle: { type: "spring", stiffness: 600, damping: 40, mass: 1, restDelta: 0.5, restSpeed: 10 },
    gestureExit: { type: "spring", stiffness: 700, damping: 53, mass: 1, restDelta: 1, restSpeed: 40 },
    layoutShift: { type: "spring", stiffness: 600, damping: 48, mass: 1, restDelta: 0.5, restSpeed: 20 },
    /* A tapped or swiped page push. gestureExit's constants on purpose: critically
       damped, so a page lands without overshoot and a retarget mid-flight (an
       interrupted push, a back swipe committed from a release velocity) carries
       its speed. Its own name because no gesture drives a tapped push. */
    navPush: { type: "spring", stiffness: 700, damping: 53, mass: 1, restDelta: 1, restSpeed: 40 },
    /* A pressed control returning to rest (ADR 0023). Never handed to Motion:
       the press module samples it into a CSS linear() curve, so a release costs
       no JavaScript per frame. ζ≈0.7 on purpose; its overshoot on a 3% scale is
       a fifth of a pixel on a 54px button. Its rest thresholds are in the
       curve's 0–1 units. */
    pressRelease: { type: "spring", stiffness: 900, damping: 42, mass: 1, restDelta: 0.001, restSpeed: 0.01 },
    profileFill: { duration: 0.5, ease: "linear" },
    revealIn: { duration: 0.2, ease: [0.2, 0.7, 0.2, 1] },
    revealOut: { duration: 0.15, ease: [0.4, 0, 0.8, 0.2] },
    /* The rest clock's second (rest timer redesign, owner 2026-10-23): the new figures settle up into place, quietly. */
    restRoll: { duration: 0.15, ease: [0.2, 0.7, 0.2, 1] },
    /* The bell's one soft light flick. On the dial: the glow brightens and widens once (`ease`). Along the shelf's edge
       (the rest-glow prototype, owner 2026-10-28): the light sweeps out from the clock along both halves over `sweep`
       (ease-out cubic), its envelope rises over `rise` (ease-out cubic) and decays as ^`decay`, and from `settle` it
       eases into the steady `rim` that stands after the bell. Times in seconds. */
    restFlick: { duration: 0.6, ease: [0.16, 0.84, 0.3, 1], sweep: 0.26, rise: 0.14, decay: 2.2, settle: 0.3, rim: 0.2 },
  };

  const reduceQuery = typeof global.matchMedia === "function"
    ? global.matchMedia("(prefers-reduced-motion: reduce)")
    : null;
  const reducedMotion = () => !!reduceQuery?.matches;
  const perSecond = vPerMs => (Number.isFinite(vPerMs) ? vPerMs * 1000 : 0);
  const settled = Promise.resolve(false);
  /* Motion's playback `then` discards what its callbacks return, and a stopped
     or replaced run may never settle at all. So "did this run arrive, or was it
     superseded" is resolved here: from `current()` when the animation finishes,
     or false at once when the owner calls `abandon()`. */
  const arrival = (animation, current) => {
    let abandon = () => {};
    const promise = new Promise(resolve => {
      abandon = () => resolve(false);
      Promise.resolve(animation.then(() => resolve(!!current()), () => resolve(false))).catch(() => resolve(false));
    });
    promise.abandon = abandon;
    return promise;
  };

  function hint(el, value) {
    if (!el) return;
    if (value) el.style.willChange = value;
    else el.style.removeProperty("will-change");
  }

  /* Apple's exponential projection from Designing Fluid Interfaces. Pointer
     velocity is kept in px/ms by app.js, so the original /1000 px/s conversion
     cancels and the projected distance is velocity * rate / (1-rate). */
  const PROJECTION_DECELERATION = 0.998;
  function projectMomentum(position, velocityPerMs, decelerationRate = PROJECTION_DECELERATION) {
    const positionNow = Number.isFinite(position) ? position : 0;
    const velocity = Number.isFinite(velocityPerMs) ? velocityPerMs : 0;
    const rate = Math.min(0.9999, Math.max(0, Number(decelerationRate) || 0));
    if (!rate || !velocity) return positionNow;
    return positionNow + velocity * rate / (1 - rate);
  }
  function nearestSnap(projected, candidates) {
    const points = (Array.isArray(candidates) ? candidates : []).filter(point => Number.isFinite(point?.position));
    if (!points.length) return null;
    return points.reduce((best, point) =>
      Math.abs(point.position - projected) < Math.abs(best.position - projected) ? point : best);
  }
  function rubberband(overshoot, dimension, constant = 0.55) {
    const distance = Math.abs(Number(overshoot) || 0);
    const size = Math.max(1, Number(dimension) || 1);
    const resisted = distance * size * constant / (size + constant * distance);
    return Math.sign(overshoot || 1) * resisted;
  }

  /* A sheet under the thumb. `rest` is its lowest detent (where the scrim is
     full), `top` its highest; a pull past `top` rubber-bands (ADR 0023). A
     sheet with one rest has both at zero. `resist` (Plan 075 phase 2B: the
     Program editor's guarded page sheet) rubber-bands a pull toward dismissal
     from the very first pixel, the whole way down, instead of following the
     thumb 1:1 until release — iOS's isModalInPresentation feel for a sheet
     that cannot be dismissed right now. */
  function trackSheetGesture(sheet, scrim, { from = 0, rest = 0, top = 0, resist = false } = {}) {
    if (!available || !sheet) return null;
    const height = sheet.offsetHeight || 1;
    const lowest = Math.max(0, Number(rest) || 0);
    const highest = Math.min(lowest, Math.max(0, Number(top) || 0));
    const origin = Number.isFinite(Number(from)) ? Number(from) : lowest;
    const y = motionValue(origin);
    const paint = value => {
      sheet.style.transform = `translate3d(0,${value}px,0)`;
      if (scrim) scrim.style.opacity = String(Math.min(1, Math.max(0, 1 - (value - lowest) / Math.max(1, height - lowest))));
    };
    const stopPaint = y.on("change", paint);
    paint(origin);
    hint(sheet, "transform");

    let disposed = false;
    let exitArrival = null;
    const handOff = () => {
      sheet.style.transform = "";
      if (scrim) scrim.style.opacity = "";
      hint(sheet, null);
    };
    const dispose = ({ preserve = false } = {}) => {
      if (disposed) return;
      disposed = true;
      exitArrival?.abandon();
      y.stop();
      stopPaint();
      if (!preserve) handOff();
    };

    return {
      follow(dy) {
        if (disposed) return;
        const value = origin + (Number(dy) || 0);
        if (resist && value > highest) { y.set(highest + rubberband(value - highest, height)); return; }
        y.set(value < highest ? highest - rubberband(highest - value, height) : value);
      },
      current: () => y.get(),
      takeover() {
        const value = y.get();
        dispose({ preserve: true });
        return value;
      },
      /* `to` is the detent it settles on; the caller has already made it the
         stylesheet's rest, so the hand-off at the end doesn't move it. */
      settle({ velocity = 0, to = lowest } = {}) {
        if (disposed) return settled;
        if (reducedMotion()) { dispose(); return settled; }
        return animate(y, to, { ...VOCABULARY.gestureSettle, velocity: perSecond(velocity) })
          .then(() => { dispose(); return true; }, () => false);
      },
      dismiss({ velocity = 0 } = {}) {
        if (disposed) return settled;
        if (reducedMotion()) { dispose(); return Promise.resolve(true); }
        // The host closes the modal *after* the throw finishes. Keep the final
        // transform and linked scrim until that close, or the sheet jumps back
        // to rest before the host can remove its open class.
        // Motion's playback .then() does not return the callback value. The
        // shared arrival helper converts it into a real Promise<boolean> and
        // resolves false when a second grab abandons this run.
        exitArrival = arrival(
          animate(y, height, { ...VOCABULARY.gestureExit, velocity: perSecond(velocity) }),
          () => !disposed,
        );
        return exitArrival.then(arrived => {
          if (arrived) dispose({ preserve: true });
          return arrived;
        });
      },
      release: handOff,
      cancel: dispose,
    };
  }

  /* The presentation value of a pushed page being pulled back by its left edge.
     Same shape as the sheet tracker: the page follows the thumb, a release
     either settles it home on `gestureSettle` or commits it off the right edge
     on `navPush`, seeded with the release velocity. `takeover()` hands the live
     offset to the next grab without clearing it. */
  const EDGE_SWIPING = "is-edge-swiping";
  function trackEdgeSwipe(page, { from = 0 } = {}) {
    if (!available || !page) return null;
    const origin = Math.max(0, Number(from) || 0);
    const width = page.offsetWidth || global.innerWidth || 1;
    const x = motionValue(origin);
    let underPages = queryPushUnder();
    const paint = value => {
      const clamped = Math.max(0, value);
      page.style.transform = `translate3d(${clamped}px,0,0)`;
      paintCover(clamped, width, underPages);
    };
    const stopPaint = x.on("change", paint);
    page.classList.add(EDGE_SWIPING);
    paint(origin);
    hint(page, "transform");

    let disposed = false;
    let commitRun = null;
    // app.js mounts `.is-push-under` from a MutationObserver on `is-edge-swiping`,
    // which runs in the microtask queued by `classList.add` above. Refresh once after it.
    if (!underPages.length) {
      Promise.resolve().then(() => {
        if (disposed) return;
        underPages = queryPushUnder();
        paintCover(Math.max(0, x.get()), width, underPages);
      });
    }
    const handOff = () => {
      page.style.transform = "";
      page.classList.remove(EDGE_SWIPING);
      clearCover(underPages);
      underPages = [];
      hint(page, null);
    };
    const dispose = ({ preserve = false } = {}) => {
      if (disposed) return;
      disposed = true;
      commitRun?.abandon();
      x.stop();
      stopPaint();
      if (!preserve) handOff();
    };

    return {
      width,
      follow(dx) {
        if (disposed) return;
        x.set(Math.max(0, origin + (Number(dx) || 0)));
      },
      current: () => Math.max(0, x.get()),
      takeover() {
        const value = Math.max(0, x.get());
        dispose({ preserve: true });
        return value;
      },
      settle({ velocity = 0 } = {}) {
        if (disposed) return settled;
        if (reducedMotion()) { dispose(); return settled; }
        return animate(x, 0, { ...VOCABULARY.gestureSettle, velocity: perSecond(velocity) })
          .then(() => { dispose(); return true; }, () => false);
      },
      /* Resolves true only if the page reached the edge: a takeover or a cancel
         that stops the spring first resolves false, and the caller then does
         not navigate. */
      commit({ velocity = 0 } = {}) {
        if (disposed) return settled;
        if (reducedMotion()) { x.set(width); return Promise.resolve(true); }
        commitRun = arrival(
          animate(x, width, { ...VOCABULARY.navPush, velocity: perSecond(velocity) }),
          () => !disposed
        );
        return commitRun;
      },
      cancel: dispose,
    };
  }

  function settleFocusDeck(track, { from = 0, velocity = 0 } = {}) {
    if (!available || !track) return null;
    if (reducedMotion()) {
      track.style.transform = "";
      track.style.removeProperty("transition");
      hint(track, null);
      return settled;
    }
    const x = motionValue(from);
    const stopPaint = x.on("change", value => {
      track.style.transform = `translate3d(${value}px,0,0)`;
    });
    track.style.transition = "none";
    hint(track, "transform");
    return animate(x, 0, { ...VOCABULARY.gestureSettle, velocity: perSecond(velocity) })
      .then(() => true, () => false)
      .finally(() => {
        stopPaint();
        x.stop();
        track.style.removeProperty("transition");
        track.style.transform = "";
        hint(track, null);
      });
  }

  /* One spring per row. A reorder that lands while a row is still springing from
     the last one stops that run first, so the row's new place is measured without
     the old offset, and the superseded run's clean-up cannot clear the new one's. */
  const reorderRuns = new WeakMap();
  function animateExerciseReorder(rows, before) {
    if (!available || !rows?.length || !before?.size) return false;
    if (reducedMotion()) return false;
    let moved = false;
    for (const row of rows) {
      const previous = before.get(row.dataset.id);
      if (!previous) continue;
      reorderRuns.get(row)?.stop();
      const delta = previous.top - row.getBoundingClientRect().top;
      if (Math.abs(delta) < 1) continue;
      moved = true;
      const y = motionValue(delta);
      const stopPaint = y.on("change", value => {
        row.style.transform = value ? `translate3d(0,${value}px,0)` : "";
      });
      hint(row, "transform");
      const run = { stop() {
        if (reorderRuns.get(row) === run) reorderRuns.delete(row);
        stopPaint();
        y.stop();
        row.style.transform = "";
        hint(row, null);
      } };
      reorderRuns.set(row, run);
      animate(y, 0, VOCABULARY.layoutShift).then(() => true, () => false).finally(() => {
        if (reorderRuns.get(row) === run) run.stop();
      });
    }
    return moved;
  }

  /* One element that travels between two places: the field outline, the ledger
     open-row outline, the dock lens, the Progress tab underline, the chart
     marker. The caller moves the element to its new place, then hands over the
     rect it measured before moving it. A single motion value counts the
     distance down in pixels, so `layoutShift`'s pixel-scale rest threshold
     applies, and the transform is derived from it. That makes the run
     retargetable: a second call while one is in flight starts from where the
     element is on screen now, not from where the first call began. */
  const indicatorRuns = new WeakMap();
  /* Runs asked for before the same frame start together on it, on one clock,
     so a pair that travels as one (the chart's dot and cursor line) stays in
     step. A run superseded before then never starts. */
  let frameStarts = null;
  function startOnNextFrame(start) {
    if (!frameStarts) {
      frameStarts = [];
      requestAnimationFrame(() => {
        const due = frameStarts;
        frameStarts = null;
        for (const fn of due) fn();
      });
    }
    frameStarts.push(start);
  }
  function indicatorRect(run) {
    const progress = run.distance ? Math.min(1, Math.max(0, run.y.get() / run.distance)) : 0;
    const mix = key => run.to[key] + (run.from[key] - run.to[key]) * progress;
    return { left: mix("left"), top: mix("top"), width: mix("width"), height: mix("height") };
  }
  function animateIndicator(el, fromRect) {
    if (!el) return settled;
    const live = indicatorRuns.get(el);
    const start = live ? indicatorRect(live) : fromRect;
    if (live) { indicatorRuns.delete(el); live.y.stop(); live.stopPaint(); live.arrived?.abandon(); }
    el.style.transform = "";
    if (!available || reducedMotion()) {
      el.style.removeProperty("transform-origin");
      hint(el, null);
      return settled;
    }
    const to = el.getBoundingClientRect();
    const measured = rect => !!rect && ["left", "top", "width", "height"].every(key => Number.isFinite(rect[key]));
    if (!measured(start) || !measured(to)) { hint(el, null); return settled; }
    const dx = start.left - to.left, dy = start.top - to.top;
    const sx = to.width > 0 ? start.width / to.width : 1;
    const sy = to.height > 0 ? start.height / to.height : 1;
    const distance = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(start.width - to.width), Math.abs(start.height - to.height));
    if (distance < 1) {
      el.style.removeProperty("transform-origin");
      hint(el, null);
      return settled;
    }

    const y = motionValue(distance);
    const run = {
      y, distance, from: { left: start.left, top: start.top, width: start.width, height: start.height },
      to: { left: to.left, top: to.top, width: to.width, height: to.height },
    };
    indicatorRuns.set(el, run);
    const paint = value => {
      const progress = Math.min(1, Math.max(0, value / distance));
      el.style.transform = progress
        ? `translate3d(${dx * progress}px,${dy * progress}px,0) scale(${1 + (sx - 1) * progress},${1 + (sy - 1) * progress})`
        : "";
    };
    const stopPaint = y.on("change", paint);
    run.stopPaint = stopPaint;
    el.style.transformOrigin = "0 0";
    paint(distance);
    hint(el, "transform");
    /* The spring's clock starts on the next animation frame, not now. Work the
       caller still does before that frame (a tab change renders its view) would
       otherwise be spent as travel, and on a slow phone the first frame painted
       would show the element most of the way there (#404). */
    const started = new Promise(resolve => {
      startOnNextFrame(() => {
        if (indicatorRuns.get(el) === run) resolve({ animation: animate(y, 0, VOCABULARY.layoutShift) });
      });
    });
    run.arrived = arrival(
      { then: (onArrive, onFail) => started.then(({ animation }) => animation.then(onArrive, onFail)) },
      () => indicatorRuns.get(el) === run
    );
    return run.arrived.finally(() => {
      stopPaint();
      if (indicatorRuns.get(el) !== run) return;
      indicatorRuns.delete(el);
      el.style.transform = "";
      el.style.removeProperty("transform-origin");
      hint(el, null);
    });
  }

  /* Chart coordinate travel (C2): a set of coordinates moving from one layout to
     another, painted by the caller. The caller owns the drawing (the Progress
     chart rebuilds its step path from the interpolated points on every frame),
     this owns the clock. One motion value counts the largest displacement down in
     pixels, so `layoutShift`'s pixel-scale rest threshold applies, and every
     coordinate moves by the same eased fraction of its own distance. `host` is
     the persistent element the run belongs to: a second call while one is in
     flight supersedes it, and the caller starts the new run from the coordinates
     it last painted. `paint(values, progress)` is called with the start layout
     before this returns, on every frame, and with the end layout on arrival; a
     run that is superseded is never painted again. Without the runtime, or under
     reduced motion, nothing is painted and the caller's end state stands. */
  const coordinateRuns = new WeakMap();
  function animateCoordinates(host, from, to, paint) {
    const live = host ? coordinateRuns.get(host) : null;
    if (live) { coordinateRuns.delete(host); live.y.stop(); live.stopPaint(); live.arrived?.abandon(); }
    if (!available || !host || reducedMotion()) return settled;
    const numbers = list => Array.isArray(list) && list.every(Number.isFinite);
    if (!numbers(from) || !numbers(to) || !from.length || from.length !== to.length || typeof paint !== "function") return settled;
    const distance = from.reduce((far, value, index) => Math.max(far, Math.abs(to[index] - value)), 0);
    if (!(distance >= 1)) return settled;

    const y = motionValue(distance);
    const run = { y };
    coordinateRuns.set(host, run);
    const frame = value => {
      const progress = Math.min(1, Math.max(0, 1 - value / distance));
      paint(from.map((start, index) => start + (to[index] - start) * progress), progress);
    };
    run.stopPaint = y.on("change", frame);
    frame(distance);
    run.arrived = arrival(animate(y, 0, VOCABULARY.layoutShift), () => coordinateRuns.get(host) === run);
    return run.arrived.finally(() => {
      run.stopPaint();
      if (coordinateRuns.get(host) !== run) return;
      coordinateRuns.delete(host);
      paint(to.slice(), 1);
    });
  }

  /* A tapped page push (N4 drill-downs, N5 Today to Focus) and its reverse. The
     page is the one that moves: "in" brings it from the right edge to rest, "out"
     carries it back off. One motion value is the page's offset in pixels, so
     `navPush`'s pixel-scale rest threshold applies, and a second call on the same
     page starts from where that page is on screen now: an interrupted push
     reverses without a jump, and `velocity` (px/ms) seeds the spring. The caller
     owns what sits underneath and keeps both pages mounted for the run. The
     promise resolves true when the page arrived (including at once, under reduced
     motion or without the runtime, where the page jumps and no transform is ever
     set) and false when the run was superseded or cancelled. The transform is
     cleared on arrival either way, before the caller's continuation runs. */
  const pushRuns = new WeakMap();
  const trueNow = Promise.resolve(true);
  /* The page under a push or a back swipe sits 30% to the left and dimmed while
     the page above covers it (ADR 0023). Both owners write how much it is
     covered, 0–1, to the page under itself (`.is-push-under`, which app.js
     mounts), so only that page restyles each frame and it follows whichever
     spring or thumb is moving. */
  const paintedCoverEls = new Set();
  function queryPushUnder() {
    return typeof document.querySelectorAll === "function"
      ? [...document.querySelectorAll(".is-push-under")]
      : [];
  }
  function paintCover(x, width, targets) {
    const list = targets ?? queryPushUnder();
    if (!list.length) return;
    const cover = String(Math.round(Math.min(1, Math.max(0, 1 - x / Math.max(1, width))) * 1000) / 1000);
    for (const under of list) {
      if (!under.isConnected) continue;
      under.style.setProperty("--push-cover", cover);
      paintedCoverEls.add(under);
    }
  }
  function clearCover(targets) {
    if (targets) {
      for (const under of targets) {
        under.style.removeProperty("--push-cover");
        paintedCoverEls.delete(under);
      }
    }
    for (const under of paintedCoverEls) under.style.removeProperty("--push-cover");
    paintedCoverEls.clear();
  }
  /* Under reduced motion a push doesn't travel: the arriving page cross-fades
     in over 170ms (ADR 0023, audit F-18). Web Animations, so the stylesheet's
     global reduced-motion kill doesn't cancel it. */
  const PUSH_FADE_MS = 170;
  function crossFadeIn(el) {
    if (!el?.animate) return trueNow;
    try {
      return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: PUSH_FADE_MS, easing: "linear" })
        .finished.then(() => true, () => false);
    } catch { return trueNow; }
  }
  function animatePush(page, { direction = "in", velocity = 0 } = {}) {
    if (!page) return trueNow;
    const live = pushRuns.get(page);
    const start = live ? Math.max(0, live.x.get()) : null;
    if (live) { pushRuns.delete(page); live.x.stop(); live.stopPaint(); live.arrived?.abandon(); }
    if (!available || reducedMotion()) {
      page.style.transform = "";
      hint(page, null);
      return trueNow;
    }
    const out = direction === "out";
    const width = page.offsetWidth || global.innerWidth || 1;
    const from = start != null ? Math.min(start, width) : (out ? 0 : width);
    const to = out ? width : 0;
    const x = motionValue(from);
    const run = { x };
    pushRuns.set(page, run);
    const underPages = queryPushUnder();
    const paint = value => {
      page.style.transform = value > 0.01 ? `translate3d(${value}px,0,0)` : "";
      paintCover(value, width, underPages);
    };
    run.stopPaint = x.on("change", paint);
    paint(from);
    hint(page, "transform");
    run.arrived = arrival(animate(x, to, { ...VOCABULARY.navPush, velocity: perSecond(velocity) }), () => pushRuns.get(page) === run);
    const done = run.arrived.finally(() => {
      run.stopPaint();
      if (pushRuns.get(page) !== run) return;
      pushRuns.delete(page);
      page.style.transform = "";
      clearCover(underPages);
      hint(page, null);
    });
    done.cancel = () => {
      if (pushRuns.get(page) !== run) return;
      pushRuns.delete(page);
      run.arrived.abandon();
      x.stop();
      run.stopPaint();
      page.style.transform = "";
      clearCover(underPages);
      hint(page, null);
    };
    return done;
  }

  /* The app, pushed back under the Program editor's page sheet (Plan 075
     phase 2B, ADR 0023). One motion value (`--editor-push`, 0 at rest, 1 fully
     receded) drives the copy's scale, lift and corner radius from
     `styles.css`; opening and closing run the same `navPush` spring as a
     tapped page push. Without the runtime, or under reduced motion, the
     variable jumps straight to its target and no transform is ever
     interpolated. */
  const pushBackRuns = new WeakMap();
  function animateSheetPushBack(el, { open, velocity = 0 } = {}) {
    if (!el) return trueNow;
    const target = open ? 1 : 0;
    const live = pushBackRuns.get(el);
    const start = live ? live.x.get() : (open ? 0 : 1);
    if (live) { pushBackRuns.delete(el); live.x.stop(); live.stopPaint(); live.arrived?.abandon(); }
    if (!available || reducedMotion()) {
      el.style.setProperty("--editor-push", String(target));
      return trueNow;
    }
    const x = motionValue(start);
    const run = { x };
    pushBackRuns.set(el, run);
    const paint = value => el.style.setProperty("--editor-push", String(value));
    run.stopPaint = x.on("change", paint);
    paint(start);
    hint(el, "transform");
    run.arrived = arrival(animate(x, target, { ...VOCABULARY.navPush, velocity: perSecond(velocity) }), () => pushBackRuns.get(el) === run);
    const done = run.arrived.finally(() => {
      run.stopPaint();
      if (pushBackRuns.get(el) !== run) return;
      pushBackRuns.delete(el);
      paint(target);
      hint(el, null);
    });
    return done;
  }

  /* The Program editor's page sheet (Plan 075 phase 2B) cross-fading under
     reduced motion. The generic .sheet/.sheet-scrim CSS transition the other
     sheets use is a class-toggle diff the engine times against its own
     previous paint; on this one element (a route page with its own render history,
     turned into a sheet only for the edit) that diff is not reliable enough to
     promise 170ms of travel-free fade. An explicit Web Animations keyframe
     plays the same curve deterministically instead, every time. Only reduced
     motion calls this; the normal open/close keeps the CSS transition. */
  const SHEET_FADE_DURATION = 170;
  const sheetFades = new WeakMap();
  function fadeSheetReducedMotion(el, open) {
    if (!el || !reducedMotion()) return trueNow;
    // fill:"forwards" holds its last frame indefinitely, so the previous
    // direction's animation has to be cancelled — not just superseded — or it
    // keeps pinning opacity against whatever this new one tries to do.
    sheetFades.get(el)?.cancel();
    try {
      const anim = el.animate(
        [{ opacity: open ? 0 : 1 }, { opacity: open ? 1 : 0 }],
        { duration: SHEET_FADE_DURATION, easing: "linear", fill: "forwards" }
      );
      sheetFades.set(el, anim);
      return anim.finished.then(() => true, () => false);
    } catch {
      el.style.opacity = open ? "1" : "0";
      return trueNow;
    }
  }
  /* Releases a fadeSheetReducedMotion run once the sheet is fully gone — its
     fill:"forwards" would otherwise hold opacity at 0 on #program forever,
     including the next time it is an ordinary page, not a sheet. */
  function clearSheetFade(el) {
    sheetFades.get(el)?.cancel();
    sheetFades.delete(el);
  }

  const disclosureRuns = new WeakMap();
  const COLLAPSING = "is-collapsing";
  /* The measured-height run shared by a disclosure opening or closing and a slot
     swapping one content for another. A superseded run must not clear the
     replacement's inline height, so each run holds a token. */
  function runMeasuredHeight(panel, from, to, tween) {
    disclosureRuns.get(panel)?.abandon?.();
    const token = {};
    disclosureRuns.set(panel, token);
    panel.style.overflow = "hidden";
    // Hold the measured start while Motion schedules its first keyframe.
    panel.style.height = `${from}px`;
    hint(panel, "height");
    const arrived = arrival(
      animate(panel, { height: [`${from}px`, `${to}px`] }, tween),
      () => disclosureRuns.get(panel) === token
    );
    token.abandon = arrived.abandon;
    return arrived.finally(() => {
      if (disclosureRuns.get(panel) !== token) return;
      disclosureRuns.delete(panel);
      panel.classList.remove(COLLAPSING);
      panel.style.height = "";
      panel.style.overflow = "";
      hint(panel, null);
    });
  }
  function animateDisclosure(panel, open, applyVisualState) {
    const apply = typeof applyVisualState === "function" ? applyVisualState : () => {};
    if (!available || !panel) {
      if (panel) {
        disclosureRuns.get(panel)?.abandon?.();
        disclosureRuns.delete(panel);
        panel.classList.remove(COLLAPSING);
        panel.style.height = "";
        panel.style.overflow = "";
        hint(panel, null);
      }
      apply();
      return null;
    }
    if (reducedMotion()) {
      disclosureRuns.get(panel)?.abandon?.();
      disclosureRuns.delete(panel);
      apply();
      panel.classList.remove(COLLAPSING);
      panel.style.height = "";
      panel.style.overflow = "";
      hint(panel, null);
      return settled;
    }

    const from = panel.getBoundingClientRect().height;
    apply();
    panel.classList.toggle(COLLAPSING, !open);
    panel.style.height = "";
    const to = open ? panel.getBoundingClientRect().height : 0;
    if (Math.abs(to - from) < 1) {
      disclosureRuns.get(panel)?.abandon?.();
      disclosureRuns.delete(panel);
      panel.classList.remove(COLLAPSING);
      panel.style.height = "";
      panel.style.overflow = "";
      hint(panel, null);
      return settled;
    }
    return runMeasuredHeight(panel, from, to, open ? VOCABULARY.revealIn : VOCABULARY.revealOut);
  }
  /* A measured slot whose content is swapped for other content, rather than
     opened or closed: the inline rest block replacing the cue, then the cue
     replacing it. `swap` runs exactly once, on every path, and the slot grows on
     `revealIn` and shrinks on `revealOut`. Called again mid-run it measures the
     live height, so the height reverses from where it is. The slot's own
     minimum height and the crossfade of the content are the caller's CSS. */
  function animateSlot(slot, swap) {
    const apply = typeof swap === "function" ? swap : () => {};
    if (!available || !slot) {
      if (slot) {
        disclosureRuns.get(slot)?.abandon?.();
        disclosureRuns.delete(slot);
        slot.style.height = "";
        slot.style.overflow = "";
        hint(slot, null);
      }
      apply();
      return null;
    }
    if (reducedMotion()) {
      disclosureRuns.get(slot)?.abandon?.();
      disclosureRuns.delete(slot);
      apply();
      slot.style.height = "";
      slot.style.overflow = "";
      hint(slot, null);
      return settled;
    }

    const from = slot.getBoundingClientRect().height;
    apply();
    slot.style.height = "";
    const to = slot.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) {
      disclosureRuns.get(slot)?.abandon?.();
      disclosureRuns.delete(slot);
      slot.style.overflow = "";
      slot.style.height = "";
      hint(slot, null);
      return settled;
    }
    return runMeasuredHeight(slot, from, to, to > from ? VOCABULARY.revealIn : VOCABULARY.revealOut);
  }

  /* Independent accessibility signals. They are CSS media queries rather than
     JS preferences so a system change takes effect live without another state
     store or a reload. */
  const PREFERENCE_STYLE_ID = "taurifer-apple-accessibility";
  function installPreferenceStyles() {
    if (document.getElementById(PREFERENCE_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = PREFERENCE_STYLE_ID;
    style.textContent = `
@media (prefers-reduced-transparency: reduce) {
  nav {
    --dock-glass: var(--dock-glass-opaque);
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  nav::before { display: none; }
  :root { --bar-glass: var(--bg); }
  .topbar__bg {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
}
@media (prefers-contrast: more) {
  :root {
    --rule: var(--ink-faint);
    --rule-strong: var(--ink-soft);
    --dock-edge: var(--ink-soft);
    --dock-glass: var(--dock-glass-opaque);
  }
  nav { border-color: var(--dock-edge); }
  nav button { color: var(--ink); }
}`;
    document.head.append(style);
  }

  /* Once app.js has installed its fallback gesture listeners, replace only the
     two physical surfaces that need presentation-value interruption. The app's
     logical state functions remain authoritative. */
  const SHEET_LOCK = 8;
  const FOCUS_LOCK = 10;
  const FOCUS_STALE_MS = 100; // a stationary thumb no longer has fling velocity
  const FOCUS_SLIDE_MS = 210;
  const FOCUS_QUEUE_MAX = 3;
  const sheetRuns = new Map();
  let sheetGesture = null;
  /* A guarded sheet (Plan 075 phase 2B, ADR 0023: the Program editor's page
     sheet) cannot always be dismissed by a drag. `canDismiss()` is asked at
     the start of a pull and again when the thumb is released; while it says
     no the pull rubber-bands from the first pixel and a release always
     springs back to rest, then calls `onBlocked()` — the host's guarded-leave
     prompt. A plain sheet never registers one and is unaffected. */
  const sheetGuards = new Map();
  function registerSheetGuard(sheet, guard) {
    if (sheet) sheetGuards.set(sheet, guard || null);
  }
  function unregisterSheetGuard(sheet) {
    sheetGuards.delete(sheet);
  }
  function sheetGuardBlocked(sheet) {
    const guard = sheetGuards.get(sheet);
    return !!(guard && typeof guard.canDismiss === "function" && guard.canDismiss() === false);
  }
  let focusGesture = null;
  let focusSlide = null;

  function visibleSheetFrom(target) {
    const sheet = target?.closest?.(".sheet.is-open");
    // A page pushed inside a sheet leaves by Back, sideways; only the sheet itself is dragged away.
    return sheet && !sheet.hidden && !sheet.hasAttribute("data-sheet-page") ? sheet : null;
  }
  function currentScrim() {
    const scrims = [...document.querySelectorAll("[id$='Scrim'].is-open")];
    return scrims[scrims.length - 1] || null;
  }
  function sheetScrollHeld(target, sheet) {
    // The sheet counts too: with enlarged text a setup sheet scrolls as one column.
    for (let node = target; node instanceof Element; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight + 1 && node.scrollTop > 0) return true;
      if (node === sheet) break;
    }
    return false;
  }
  function clearSheetGesture({ clearRun = false } = {}) {
    if (!sheetGesture) return;
    const active = sheetGesture;
    sheetGesture = null;
    active.sheet.classList.remove("is-dragging");
    active.scrim?.classList.remove("is-dragging");
    try { active.sheet.releasePointerCapture?.(active.id); } catch {}
    if (clearRun) {
      active.motion?.cancel();
      if (sheetRuns.get(active.sheet) === active.motion) sheetRuns.delete(active.sheet);
    }
  }
  /* Detents (ADR 0023, Plan 075 phase 2). A sheet that lists `medium` in
     `data-detents` rests at medium, with about half the screen showing, unless
     `data-detent="large"`; the stylesheet draws both. Its offsets are read from
     the same rule: medium is the sheet's height less 52% of the visible band,
     never below zero, so a sheet whose content is shorter than that has one
     rest. Every sheet rubber-bands above its highest detent. */
  const SHEET_MEDIUM_SHARE = 0.52;
  const SHEET_FLICK = 1.1; // px/ms: a flick this fast from the lowest detent dismisses
  const SHEET_STALE_MS = 100; // a stationary thumb has no remaining release velocity
  function sheetDetents(sheet) {
    const names = (sheet.dataset.detents || "").split(/\s+/).filter(Boolean);
    if (!names.includes("medium")) return [{ name: "", position: 0 }];
    const root = getComputedStyle(document.documentElement);
    const band = parseFloat(root.getPropertyValue("--vvh")) || global.innerHeight || 0;
    const medium = Math.max(0, Math.round((sheet.offsetHeight || 0) - band * SHEET_MEDIUM_SHARE));
    if (!medium || !names.includes("large")) return [{ name: "", position: medium }];
    return [{ name: "large", position: 0 }, { name: "", position: medium }];
  }
  function sheetRestingAt(sheet) {
    const stops = sheetDetents(sheet);
    return stops.find(stop => stop.name === (sheet.dataset.detent || "")) || stops[stops.length - 1];
  }
  function onSheetRail(target, sheet) {
    return !!target.closest(".sheet__grab,.sheet__head,.sheetband,[data-sheet-rail]") ||
      (sheetDetents(sheet).length > 1 && sheetRestingAt(sheet).name !== "large");
  }
  function sheetPointerDown(event) {
    if (sheetGesture) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    const sheet = visibleSheetFrom(target);
    if (!target || !sheet) return;
    if (event.pointerType === "mouse" && (target.closest("input,select,textarea,[contenteditable]") || global.isNativeTextSelectionTarget?.(target))) return;
    if (sheetScrollHeld(target, sheet)) return;
    // Interactive controls keep their presses and drags. Text areas remain
    // swipeable by touch where the note-sheet contract explicitly allows it.
    if (target.closest("[data-sheet-hold],button,a[href],select,summary,[role='button'],[role='slider'],[role='switch'],[role='radio'],[role='checkbox'],[role='tab']")) return;
    sheetGesture = {
      id: event.pointerId, sheet, scrim: currentScrim(), target, x: event.clientX, y: event.clientY,
      anchorY: event.clientY, dy: 0, live: false, claimed: false, velocity: 0, upward: onSheetRail(target, sheet),
      lastY: event.clientY, lastT: event.timeStamp || performance.now(), motion: null,
    };
  }
  /* Non-passive touchmove partner for sheet drags (mirrors focusTouchMove): once
     a downward drag crosses SHEET_LOCK with the sheet's scrollers at scrollTop 0
     (or an upward drag on the rail/medium detent), claim the touch so native
     vertical overscroll cannot hijack the drag via pointercancel. */
  function sheetTouchMove(event) {
    const gesture = sheetGesture;
    if (!gesture || !event.cancelable || event.touches.length !== 1) return;
    if (!gesture.sheet.isConnected || gesture.sheet.hidden || !gesture.sheet.classList.contains("is-open")) return;
    if (!gesture.claimed && !gesture.live) {
      const point = event.touches[0];
      const dy = point.clientY - gesture.y;
      const dx = point.clientX - gesture.x;
      if (Math.abs(dx) >= SHEET_LOCK && Math.abs(dx) > Math.abs(dy)) return;
      if (dy <= -SHEET_LOCK && !gesture.upward) return;
      if (Math.abs(dy) < SHEET_LOCK || Math.abs(dx) > Math.abs(dy)) return;
      if (dy > 0 && sheetScrollHeld(gesture.target, gesture.sheet)) return;
    }
    gesture.claimed = true;
    event.preventDefault();
  }
  function sheetPointerMove(event) {
    const gesture = sheetGesture;
    if (!gesture || event.pointerId !== gesture.id) return;
    if (!gesture.sheet.isConnected || gesture.sheet.hidden || !gesture.sheet.classList.contains("is-open")) {
      clearSheetGesture({ clearRun: true }); return;
    }
    const dy = event.clientY - gesture.y;
    const dx = event.clientX - gesture.x;
    if (!gesture.live) {
      // Sideways is somebody else's gesture. Upward belongs to the sheet only on
      // its rail, or below its highest detent; elsewhere it is the content's.
      if ((dy <= -SHEET_LOCK && !gesture.upward) || (Math.abs(dx) >= SHEET_LOCK && Math.abs(dx) > Math.abs(dy))) {
        sheetGesture = null; return;
      }
      if (Math.abs(dy) < SHEET_LOCK) return;
      gesture.live = true;
      gesture.sheet.classList.add("is-dragging");
      gesture.scrim?.classList.add("is-dragging");
      try { gesture.sheet.setPointerCapture?.(gesture.id); } catch {}
      const stops = sheetDetents(gesture.sheet);
      gesture.stops = stops;
      const previous = sheetRuns.get(gesture.sheet);
      const from = previous ? previous.takeover() : sheetRestingAt(gesture.sheet).position;
      if (previous) sheetRuns.delete(gesture.sheet);
      gesture.guardBlocked = sheetGuardBlocked(gesture.sheet);
      gesture.motion = trackSheetGesture(gesture.sheet, gesture.scrim, {
        from, rest: stops[stops.length - 1].position, top: stops[0].position, resist: gesture.guardBlocked,
      });
      if (gesture.motion) sheetRuns.set(gesture.sheet, gesture.motion);
      gesture.anchorY = event.clientY - Math.sign(dy) * SHEET_LOCK;
    }
    const now = event.timeStamp || performance.now();
    const dt = now - gesture.lastT;
    if (dt > 0) {
      gesture.velocity = (event.clientY - gesture.lastY) / dt;
      gesture.lastY = event.clientY;
      gesture.lastT = now;
    }
    gesture.dy = event.clientY - gesture.anchorY;
    gesture.motion?.follow(gesture.dy);
  }
  function dismissSheetByExistingPath(sheet) {
    sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  }
  function sheetPointerEnd(event) {
    const gesture = sheetGesture;
    if (!gesture || (event?.pointerId != null && event.pointerId !== gesture.id)) return;
    sheetGesture = null;
    if (!gesture.live) return;
    gesture.sheet.classList.remove("is-dragging");
    gesture.scrim?.classList.remove("is-dragging");
    try { gesture.sheet.releasePointerCapture?.(gesture.id); } catch {}
    if (Math.abs(gesture.dy) > SHEET_LOCK) global.swallowNextClick?.();

    const motion = gesture.motion;
    if (!motion || gesture.sheet.hidden || !gesture.sheet.classList.contains("is-open")) {
      motion?.cancel();
      if (sheetRuns.get(gesture.sheet) === motion) sheetRuns.delete(gesture.sheet);
      return;
    }
    // `pointercancel` is the browser taking the gesture away — a native scroll
    // or pan claimed it — not the lifter letting go. Nothing was committed, so
    // the sheet goes back to rest, and the velocity it had when it was taken is
    // not evidence of intent: projecting it can throw a 40px push past the
    // commitment distance and dismiss a sheet nobody released.
    const released = event?.type !== "pointercancel";
    const stalled = (event?.timeStamp || performance.now()) - gesture.lastT > SHEET_STALE_MS;
    const velocity = released && !stalled ? gesture.velocity : 0;
    const current = motion.current();
    const stops = gesture.stops || [{ name: "", position: 0 }];
    const resting = sheetRestingAt(gesture.sheet);
    const lowest = stops[stops.length - 1].position;
    const projected = released ? projectMomentum(current, velocity) : resting.position;
    const threshold = Math.min(160, Math.max(64, ((gesture.sheet.offsetHeight || 0) - lowest) * 0.32));
    const flick = released && velocity >= SHEET_FLICK && current > lowest - 20;
    const choice = flick ? { dismiss: true } : nearestSnap(projected, [
      ...stops.map(stop => ({ ...stop, dismiss: false })),
      { position: lowest + threshold * 2, dismiss: true },
    ]);
    if (gesture.guardBlocked) {
      // Guarded and blocked: a release never dismisses, however far the resisted
      // pull travelled — it always springs back to rest. A real attempt (past the
      // raw, unresisted commitment distance, or a flick) then opens the host's
      // guarded-leave prompt the way Cancel would; a small jiggle on the rail does
      // not. `gesture.dy` is the thumb's own unresisted travel (sheetPointerMove),
      // never the rubber-banded `current` the choice above was built from.
      const rawAttempt = (released && velocity >= SHEET_FLICK) || gesture.dy > threshold;
      if (resting.name) gesture.sheet.dataset.detent = resting.name; else delete gesture.sheet.dataset.detent;
      motion.settle({ velocity, to: resting.position }).finally(() => {
        if (sheetRuns.get(gesture.sheet) === motion) sheetRuns.delete(gesture.sheet);
      });
      if (rawAttempt) sheetGuards.get(gesture.sheet)?.onBlocked?.();
    } else if (choice?.dismiss) {
      const sheet = gesture.sheet;
      motion.dismiss({ velocity }).then(arrived => {
        // A second finger can catch and reverse the exit. It has taken over
        // this tracker and must not be closed by the old release.
        if (!arrived || sheetRuns.get(sheet) !== motion || sheet.hidden || !sheet.classList.contains("is-open")) return;
        // The sheet is already offscreen, so the modal's ordinary delay-hide
        // would keep an invisible focus trap for another 280ms.
        sheet.dataset.gestureDismissed = "";
        try { dismissSheetByExistingPath(sheet); }
        finally {
          delete sheet.dataset.gestureDismissed;
          motion.release();
          if (sheetRuns.get(sheet) === motion) sheetRuns.delete(sheet);
        }
      }).catch(() => {
        if (sheetRuns.get(sheet) === motion) { motion.cancel(); sheetRuns.delete(sheet); }
      });
    } else {
      const stop = released ? choice : resting;
      if (stop.name) gesture.sheet.dataset.detent = stop.name;
      else delete gesture.sheet.dataset.detent;
      motion.settle({ velocity, to: stop.position }).finally(() => {
        if (sheetRuns.get(gesture.sheet) === motion) sheetRuns.delete(gesture.sheet);
      });
    }
  }

  function matrixTranslateX(el) {
    if (!el) return 0;
    const value = getComputedStyle(el).transform;
    if (!value || value === "none") return 0;
    try {
      if (typeof global.DOMMatrixReadOnly === "function") return new global.DOMMatrixReadOnly(value).m41 || 0;
    } catch {}
    const match = value.match(/^matrix(3d)?\(([^)]+)\)$/);
    if (!match) return 0;
    const numbers = match[2].split(",").map(Number);
    return match[1] ? numbers[12] || 0 : numbers[4] || 0;
  }
  function focusActive() {
    return !!document.querySelector("#workout.is-focus") && document.body.classList.contains("is-focus-wo");
  }
  function focusTrack() { return global.focusTrack?.() || document.querySelector("#focusTrack"); }
  function focusCard() { return global.focusCard?.() || document.querySelector("#workout.is-focus .exercise.is-current"); }
  function focusStep() {
    const step = global.focusStep?.();
    return Number.isFinite(step) && step > 0 ? step : (focusCard()?.offsetWidth || 320) + 14;
  }
  function focusCanGo(dir) { return !!global.focusCanGo?.(dir); }
  function setFocusTrack(track, value) {
    if (global.focusSetTrack) global.focusSetTrack(track, value);
    else if (track) track.style.transform = `translate3d(${value}px,0,0)`;
  }
  function freezeFocusPresentation(track) {
    const current = matrixTranslateX(track);
    track.style.transition = "none";
    track.classList.remove("is-settling");
    setFocusTrack(track, current);
    track.getBoundingClientRect();
    track.style.removeProperty("transition");
    hint(track, "transform");
    return current;
  }
  function stopFocusSlideMotion(run) {
    if (!run) return;
    clearTimeout(run.timer);
    run.timer = null;
    if (run.motion) {
      const active = run.motion;
      run.motion = null;
      active.arrived?.abandon();
      active.stopPaint();
      active.x.stop();
    }
  }
  function cleanupFocusSlide(run, { clearTransform = true } = {}) {
    if (!run) return;
    stopFocusSlideMotion(run);
    run.track.classList.remove("is-settling");
    run.deck?.classList.remove("is-swiping");
    run.track.style.removeProperty("transition");
    if (clearTransform) run.track.style.transform = "";
    hint(run.track, null);
    if (focusSlide === run) focusSlide = null;
  }
  function finishFocusSlide(run) {
    if (!run || focusSlide !== run) return;
    const commit = run.commitDir;
    const queuedSteps = run.queuedSteps;
    cleanupFocusSlide(run);
    if (commit) global.focusGo?.(commit);
    const owner = activeGestureController;
    if (commit && queuedSteps) {
      const nextDir = Math.sign(queuedSteps);
      const remaining = queuedSteps - nextDir;
      requestAnimationFrame(() => {
        if (!owner || activeGestureController !== owner) return;
        if (owner.navigate(nextDir) && focusSlide && remaining && focusSlide.commitDir === nextDir) {
          focusSlide.queuedSteps = Math.max(-FOCUS_QUEUE_MAX, Math.min(FOCUS_QUEUE_MAX, focusSlide.queuedSteps + remaining));
        }
      });
    }
  }
  function retargetFocusSlide(run, target, { from = null, velocity = 0, spring = false } = {}) {
    const liveX = run.motion ? run.motion.x.get() : null;
    const liveVel = run.motion && typeof run.motion.x.getVelocity === "function"
      ? run.motion.x.getVelocity() / 1000
      : velocity;
    stopFocusSlideMotion(run);
    if (spring && available && !reducedMotion()) {
      const start = liveX != null ? liveX : (from != null ? Number(from) || 0 : matrixTranslateX(run.track));
      run.track.style.transition = "none";
      run.track.classList.add("is-settling");
      run.deck?.classList.add("is-swiping");
      hint(run.track, "transform");
      const x = motionValue(start);
      const stopPaint = x.on("change", value => {
        setFocusTrack(run.track, value);
      });
      setFocusTrack(run.track, start);
      const motion = { x, stopPaint, arrived: null };
      run.motion = motion;
      motion.arrived = arrival(
        animate(x, target, { ...VOCABULARY.gestureExit, velocity: perSecond(liveVel) }),
        () => focusSlide === run && run.motion === motion
      );
      motion.arrived.then(arrived => {
        if (arrived && focusSlide === run && run.motion === motion) finishFocusSlide(run);
      });
      return;
    }
    freezeFocusPresentation(run.track);
    run.track.classList.add("is-settling");
    run.deck?.classList.add("is-swiping");
    run.track.getBoundingClientRect();
    setFocusTrack(run.track, target);
    run.timer = setTimeout(() => finishFocusSlide(run), FOCUS_SLIDE_MS);
  }
  function fluidFocusAnimateTo(dir, { from = null, velocity = 0, spring = false } = {}) {
    dir = Math.sign(Number(dir) || 0);
    if (!dir || !focusActive()) return false;
    if (reducedMotion()) {
      if (focusSlide) cleanupFocusSlide(focusSlide);
      return focusCanGo(dir) ? !!global.focusGo?.(dir) : false;
    }
    const track = focusTrack();
    const deck = document.querySelector("#focusDeck");
    if (!track) return false;

    if (focusSlide && focusSlide.track !== track) cleanupFocusSlide(focusSlide);
    if (focusSlide) {
      const run = focusSlide;
      if (run.commitDir === dir) {
        run.queuedSteps = Math.max(-FOCUS_QUEUE_MAX, Math.min(FOCUS_QUEUE_MAX, run.queuedSteps + dir));
        return true;
      }
      /* An opposite input is reversal, not navigation to a logical previous
         item. Return the live presentation to this card first, even at index 0
         where focusCanGo(-1) is correctly false. */
      if (run.commitDir) {
        run.commitDir = 0;
        run.queuedSteps = 0;
        retargetFocusSlide(run, 0, { spring: !!run.motion });
        return true;
      }
      /* The transition is already returning to this card. A valid direction
         can reverse that return again without waiting for it to finish. */
      if (!focusCanGo(dir)) return false;
      run.commitDir = dir;
      run.queuedSteps = 0;
      retargetFocusSlide(run, -dir * focusStep(), { spring: !!run.motion });
      return true;
    }

    if (!focusCanGo(dir)) return false;
    const useSpring = spring && available && !reducedMotion();
    if (from != null && !useSpring) {
      track.style.transition = "none";
      setFocusTrack(track, Number(from) || 0);
      track.getBoundingClientRect();
      track.style.removeProperty("transition");
    }
    const run = { track, deck, commitDir: dir, queuedSteps: 0, timer: null, motion: null };
    focusSlide = run;
    retargetFocusSlide(run, -dir * focusStep(), { from, velocity, spring: useSpring });
    return true;
  }
  function cancelFocusSlideForDrag() {
    const run = focusSlide;
    if (!run) return 0;
    const current = run.motion ? run.motion.x.get() : freezeFocusPresentation(run.track);
    stopFocusSlideMotion(run);
    run.track.style.transition = "none";
    run.track.classList.remove("is-settling");
    setFocusTrack(run.track, current);
    run.track.style.removeProperty("transition");
    hint(run.track, "transform");
    run.deck?.classList.add("is-swiping");
    focusSlide = null;
    return current;
  }
  function focusPointerDown(event) {
    if (!focusActive() || focusGesture) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest("#focusDeck")) return;
    if (target.closest("input,select,textarea,[contenteditable]")) return;
    if (event.pointerType === "mouse" && global.isNativeTextSelectionTarget?.(target)) return;
    const card = focusCard(), track = focusTrack(), deck = document.querySelector("#focusDeck");
    if (!card || !track || !deck) return;
    const ledger = card.querySelector(".fcard__ledger");
    focusGesture = {
      id: event.pointerId, x: event.clientX, y: event.clientY, anchorX: event.clientX,
      dx: 0, axis: null, card, track, deck, baseX: 0,
      scrolls: [ledger, card.querySelector(".fcard__context")].some(el => el && el.scrollHeight > el.clientHeight + 1),
      velocity: 0, lastX: event.clientX, lastT: event.timeStamp || performance.now(), claimed: false,
    };
  }
  /* The card's content is a vertical scroller with `touch-action: pan-y`. That only stops the browser panning
     sideways; it may still start a vertical pan whenever the touch has a vertical component, and starting one cancels
     the pointer. On iOS that happened partway through a sideways drag that wandered off level, so the card followed
     the thumb and then sprang back unless the swipe ran dead straight. When the deck takes the drag (the same lock as
     `focusPointerMove`, judged here from the touch itself so the order of pointer and touch events doesn't matter) it
     takes the touch too: from then on every touchmove is prevented, so no native pan can start, wherever the swipe
     began. A tap's wobble is under the lock, and a drag that leads vertically is never claimed and stays the
     scroller's. */
  function focusTouchMove(event) {
    const gesture = focusGesture;
    if (!gesture || !event.cancelable || event.touches.length !== 1) return;
    if (!gesture.claimed && !gesture.axis) {
      const point = event.touches[0];
      const mx = point.clientX - gesture.x, my = point.clientY - gesture.y;
      if (Math.abs(mx) < FOCUS_LOCK || Math.abs(mx) <= Math.abs(my)) return;
    }
    gesture.claimed = true;
    event.preventDefault();
  }
  function focusPointerMove(event) {
    const gesture = focusGesture;
    if (!gesture || event.pointerId !== gesture.id) return;
    if (!gesture.track.isConnected) { focusGesture = null; return; }
    const mx = event.clientX - gesture.x;
    const my = event.clientY - gesture.y;
    if (!gesture.axis) {
      if (gesture.scrolls && Math.abs(my) >= 18 && Math.abs(my) > Math.abs(mx) * 2) {
        focusGesture = null; return;
      }
      if (Math.abs(mx) < FOCUS_LOCK || Math.abs(mx) <= Math.abs(my)) return;
      gesture.axis = "x";
      gesture.baseX = cancelFocusSlideForDrag();
      gesture.card.classList.add("is-dragging");
      gesture.deck.classList.add("is-swiping");
      try { gesture.deck.setPointerCapture?.(gesture.id); } catch {}
      gesture.anchorX = event.clientX - Math.sign(mx) * FOCUS_LOCK;
    }
    const now = event.timeStamp || performance.now();
    const dt = now - gesture.lastT;
    if (dt > 0) {
      gesture.velocity = (event.clientX - gesture.lastX) / dt;
      gesture.lastX = event.clientX;
      gesture.lastT = now;
    }
    const raw = gesture.baseX + event.clientX - gesture.anchorX;
    const step = focusStep();
    if (raw > 0 && !focusCanGo(-1)) gesture.dx = rubberband(raw, step);
    else if (raw < 0 && !focusCanGo(1)) gesture.dx = rubberband(raw, step);
    else gesture.dx = raw;
    setFocusTrack(gesture.track, gesture.dx);
  }
  function focusPointerEnd(event) {
    const gesture = focusGesture;
    if (!gesture || (event?.pointerId != null && event.pointerId !== gesture.id)) return;
    focusGesture = null;
    if (gesture.axis !== "x") return;
    gesture.card.classList.remove("is-dragging");
    try { gesture.deck.releasePointerCapture?.(gesture.id); } catch {}
    if (Math.abs(gesture.dx) > 8) global.swallowNextClick?.();

    // A cancelled pointer is not a release: the card returns to the one it was
    // on rather than advancing on momentum the lifter never committed.
    const released = event?.type !== "pointercancel";
    const stalled = (event?.timeStamp || performance.now()) - gesture.lastT > FOCUS_STALE_MS;
    const velocity = released && !stalled ? gesture.velocity : 0;
    const step = focusStep();
    const projected = released ? projectMomentum(gesture.dx, velocity) : 0;
    const snaps = [{ position: 0, dir: 0 }];
    if (focusCanGo(-1)) snaps.push({ position: step, dir: -1 });
    if (focusCanGo(1)) snaps.push({ position: -step, dir: 1 });
    const choice = nearestSnap(projected, snaps) || snaps[0];
    if (!choice.dir) {
      gesture.track.classList.add("is-settling");
      const run = settleFocusDeck(gesture.track, { from: gesture.dx, velocity });
      if (run) run.finally(() => {
        gesture.track.classList.remove("is-settling");
        gesture.deck.classList.remove("is-swiping");
      });
      else {
        setFocusTrack(gesture.track, 0);
        setTimeout(() => {
          gesture.track.classList.remove("is-settling");
          gesture.deck.classList.remove("is-swiping");
        }, 220);
      }
      return;
    }
    fluidFocusAnimateTo(choice.dir, { from: gesture.dx, velocity, spring: true });
  }

  /* The third gesture owner: an interactive edge swipe back on a pushed page.
     It is inert until a page registers itself, so no view is affected by it
     existing. It never starts in Focus, whose horizontal axis belongs to the
     deck. In the Home Screen app it starts at the left edge; in a Safari tab,
     where that edge is the browser's own history swipe, it starts anywhere
     right of it (Auto, below). The visible back control stays the primary
     route everywhere. */
  const EDGE_ZONE = 24;
  /* In the Home Screen app a thumb that starts "at the edge" lands several pixels in: the start zone there is
     wider than the browser's own edge zone in a tab (owner, iPhone, 2026-10-23). */
  const EDGE_ZONE_STANDALONE = 32;
  /* When a released back swipe goes through (iOS-like): past this share of the width, or at this release speed,
     or when it would coast past halfway (within EDGE_PROJECT_MS, or on its projected momentum). A clear reversal
     always goes home. */
  const EDGE_COMMIT_SHARE = 0.35;
  const EDGE_COMMIT_VELOCITY = 0.3;
  const EDGE_PROJECT_MS = 150;
  const EDGE_REVERSE_VELOCITY = -0.1;
  /* Release velocity is read over the last stretch of the drag, not its last two samples. */
  const EDGE_VELOCITY_WINDOW_MS = 80;
  const EDGE_LOCK = 10;
  const EDGE_STALE_MS = 100;
  let edgeTarget = null;
  let edgeGesture = null;
  let edgeRun = null;

  function standaloneDisplay() {
    try { return !!global.matchMedia?.("(display-mode: standalone)")?.matches; } catch { return false; }
  }
  function edgeBlockedByOverlay() {
    return document.body.classList.contains("is-sheet-open") || !!document.querySelector("dialog[open]");
  }
  function cancelEdgeSwipe() {
    const gesture = edgeGesture;
    edgeGesture = null;
    if (gesture) {
      try { gesture.page.releasePointerCapture?.(gesture.id); } catch {}
      gesture.motion?.cancel();
    }
    const run = edgeRun;
    edgeRun = null;
    run?.cancel();
  }
  function registerEdgeSwipeBack({ page, onCommit } = {}) {
    if (!available || !(page instanceof Element) || typeof onCommit !== "function") return null;
    cancelEdgeSwipe();
    const registration = { page, onCommit };
    edgeTarget = registration;
    return {
      dispose() {
        if (edgeTarget !== registration) return;
        cancelEdgeSwipe();
        edgeTarget = null;
      },
    };
  }
  /* The edge zone is 24px wide but a page sits inside <main>'s own padding, so a
     finger at x=4 lands on <main>, not on the page. A press counts when it lands
     on the page, or on something that wraps it, at a height the page occupies
     (R7 J-11). The dock, a sheet or a sibling page are never ancestors of the
     page, so none of them can start a swipe this way. */
  function edgeHitsPage(page, event) {
    const hit = event.target;
    if (!(hit instanceof Element)) return false;
    if (page.contains(hit)) return true;
    if (!hit.contains(page)) return false;
    const rect = page.getBoundingClientRect();
    return event.clientY >= rect.top && event.clientY <= rect.bottom;
  }
  /* Auto (ADR 0023 choice 2): in the Home Screen app nobody else owns the left
     edge, so the swipe starts there, as before. In a Safari tab the edge is the
     browser's history swipe, so the app's own swipe starts anywhere right of it
     and claims only a drag that is clearly sideways; a text field, a slider, a
     chart that scrubs or a sideways scroller keeps its own drag. */
  const EDGE_OPT_OUT = "input,textarea,select,[contenteditable],[role='slider'],[data-hscroll],.exchart__plot";
  function sidewaysScroller(from, page) {
    for (let node = from; node && node !== page.parentElement; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
    }
    return false;
  }
  function edgePointerDown(event) {
    const target = edgeTarget;
    if (!target || edgeGesture) return;
    if (event.pointerType === "mouse") return;
    const fullWidth = !standaloneDisplay();
    if (fullWidth ? !(event.clientX > EDGE_ZONE) : !(event.clientX <= EDGE_ZONE_STANDALONE)) return;
    if (focusActive() || edgeBlockedByOverlay()) return;
    const { page } = target;
    if (!page.isConnected || page.hidden) return;
    if (!edgeHitsPage(page, event)) return;
    const hit = event.target instanceof Element ? event.target : null;
    if (fullWidth && (!hit || hit.closest(EDGE_OPT_OUT) || sidewaysScroller(hit, page))) return;
    edgeGesture = {
      id: event.pointerId, page, target, x: event.clientX, y: event.clientY, dx: 0, live: false,
      velocity: 0, lastX: event.clientX, lastT: event.timeStamp || performance.now(), motion: null,
      samples: [{ x: event.clientX, t: event.timeStamp || performance.now() }],
    };
  }
  function edgePointerMove(event) {
    const gesture = edgeGesture;
    if (!gesture || event.pointerId !== gesture.id) return;
    if (!gesture.page.isConnected || gesture.page.hidden || focusActive()) { cancelEdgeSwipe(); return; }
    let dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.live) {
      if (dx <= -EDGE_LOCK || (Math.abs(dy) >= EDGE_LOCK && Math.abs(dy) * 1.2 >= Math.abs(dx))) {
        edgeGesture = null; return;
      }
      if (dx < EDGE_LOCK) return;
      gesture.live = true;
      gesture.x = event.clientX;
      dx = 0;
      try { gesture.page.setPointerCapture?.(gesture.id); } catch {}
      const previous = edgeRun;
      const from = previous?.takeover?.() || 0;
      edgeRun = null;
      gesture.motion = trackEdgeSwipe(gesture.page, { from });
      if (!gesture.motion) { edgeGesture = null; return; }
    }
    const now = event.timeStamp || performance.now();
    if (now > gesture.lastT) {
      gesture.samples.push({ x: event.clientX, t: now });
      while (gesture.samples.length > 2 && now - gesture.samples[0].t > EDGE_VELOCITY_WINDOW_MS) gesture.samples.shift();
      const first = gesture.samples[0];
      gesture.velocity = now > first.t ? (event.clientX - first.x) / (now - first.t) : 0;
      gesture.lastX = event.clientX;
      gesture.lastT = now;
    }
    gesture.dx = Math.max(0, dx);
    gesture.motion.follow(gesture.dx);
  }
  function edgePointerEnd(event) {
    const gesture = edgeGesture;
    if (!gesture || (event?.pointerId != null && event.pointerId !== gesture.id)) return;
    edgeGesture = null;
    if (!gesture.live) return;
    try { gesture.page.releasePointerCapture?.(gesture.id); } catch {}
    if (gesture.dx > 8) global.swallowNextClick?.();

    const motion = gesture.motion;
    if (!motion || !gesture.page.isConnected || gesture.page.hidden) { motion?.cancel(); return; }
    // `pointercancel` is the browser taking the gesture away, not the lifter
    // letting go. Nothing was committed, so the page goes home and the velocity
    // it had is not evidence of intent.
    const released = event?.type !== "pointercancel";
    // A thumb that stopped before lifting has no velocity worth carrying: the
    // last sample is how fast it was going, not how fast it left.
    const stalled = (event?.timeStamp || performance.now()) - gesture.lastT > EDGE_STALE_MS;
    const velocity = released && !stalled ? gesture.velocity : 0;
    const at = motion.current(), width = motion.width;
    const commit = released && velocity > EDGE_REVERSE_VELOCITY && (
      at >= width * EDGE_COMMIT_SHARE || velocity >= EDGE_COMMIT_VELOCITY
      || Math.max(at + velocity * EDGE_PROJECT_MS, projectMomentum(at, velocity)) >= width / 2);
    edgeRun = motion;
    if (commit) {
      motion.commit({ velocity }).then(arrived => {
        if (!arrived || edgeRun !== motion) return;
        edgeRun = null;
        try { gesture.target.onCommit(); } finally { motion.cancel(); }
      });
    } else {
      motion.settle({ velocity }).finally(() => {
        if (edgeRun === motion) edgeRun = null;
      });
    }
  }

  function cancelSheetRunsThatClosed() {
    for (const [sheet, motion] of sheetRuns) {
      if (sheet.hidden || !sheet.classList.contains("is-open")) {
        motion?.cancel();
        sheetRuns.delete(sheet);
      }
    }
    if (sheetGesture && (sheetGesture.sheet.hidden || !sheetGesture.sheet.classList.contains("is-open")))
      clearSheetGesture({ clearRun: true });
    if (edgeGesture && (!edgeGesture.page.isConnected || edgeGesture.page.hidden)) cancelEdgeSwipe();
  }
  function normalizeInstallBannerSemantics() {
    const banner = document.getElementById("installBanner");
    if (banner?.getAttribute("role") === "dialog") banner.setAttribute("role", "region");
  }
  let activeGestureController = null;

  function mountGestureController() {
    if (activeGestureController && activeGestureController.state !== "disposed") {
      return activeGestureController;
    }

    if (!available) {
      const fallback = global.mountFallbackGestures();
      let state = "mounted-fallback";
      const controller = {
        get state() { return state; },
        isFluid: false,
        navigate(dir) {
          if (state !== "mounted-fallback" || activeGestureController !== controller) return false;
          return global.fallbackFocusAnimateTo?.(dir) || false;
        },
        dispose() {
          if (state === "disposed") return;
          state = "disposed";
          fallback?.dispose?.();
          if (activeGestureController === controller) {
            activeGestureController = null;
          }
        }
      };
      activeGestureController = controller;
      return controller;
    }
    const useFluid = available;
    const workout = document.getElementById("workout");

    function onKeyDown(event) {
      if (event.key !== "Escape") return;
      if (focusSlide) cleanupFocusSlide(focusSlide);
      if (focusGesture) focusPointerEnd({pointerId:focusGesture.id,type:"pointercancel"});
      if (sheetGesture) clearSheetGesture({ clearRun: true });
      cancelEdgeSwipe();
      for (const [sheet, motion] of sheetRuns) {
        if (!sheet.hidden && sheet.classList.contains("is-open")) {
          motion?.cancel();
          sheetRuns.delete(sheet);
        }
      }
    }

    let observer = null;
    if (useFluid && typeof MutationObserver === "function" && document.body) {
      observer = new MutationObserver(cancelSheetRunsThatClosed);
      observer.observe(document.body, {
        subtree: true, attributes: true, attributeFilter: ["class", "hidden"],
      });
    }

    const sDown = useFluid ? sheetPointerDown : global.sheetDragStart;
    const sMove = useFluid ? sheetPointerMove : global.sheetDragMove;
    const sEnd = useFluid ? sheetPointerEnd : global.sheetDragEnd;

    const fDown = useFluid ? focusPointerDown : global.focusDragStart;
    const fMove = useFluid ? focusPointerMove : global.focusDragMove;
    const fEnd = useFluid ? focusPointerEnd : global.focusDragEnd;

    if (sDown) document.addEventListener("pointerdown", sDown);
    if (useFluid) document.addEventListener("touchmove", sheetTouchMove, { passive: false });
    if (sMove) global.addEventListener("pointermove", sMove, { passive: true });
    if (sEnd) {
      global.addEventListener("pointerup", sEnd);
      global.addEventListener("pointercancel", sEnd);
    }

    if (fDown && workout) workout.addEventListener("pointerdown", fDown);
    if (useFluid && workout) workout.addEventListener("touchmove", focusTouchMove, { passive: false });
    if (fMove) global.addEventListener("pointermove", fMove, { passive: true });
    if (fEnd) {
      global.addEventListener("pointerup", fEnd);
      global.addEventListener("pointercancel", fEnd);
    }

    if (useFluid) {
      document.addEventListener("pointerdown", edgePointerDown);
      global.addEventListener("pointermove", edgePointerMove, { passive: true });
      global.addEventListener("pointerup", edgePointerEnd);
      global.addEventListener("pointercancel", edgePointerEnd);
      document.addEventListener("keydown", onKeyDown, true);
      global.__tauriferFluidControllersInstalled = true;
    }

    let state = "mounted-motion";
    const controller = {
      get state() { return state; },
      isFluid: useFluid,
      navigate(dir) {
        if (state !== "mounted-motion" || activeGestureController !== controller) return false;
        return fluidFocusAnimateTo(dir);
      },
      dispose() {
        if (state === "disposed") return;
        state = "disposed";

        if (focusSlide) cleanupFocusSlide(focusSlide);
        if (sheetGesture) clearSheetGesture({ clearRun: true });
        cancelEdgeSwipe();
        if (focusGesture) {
          const g = focusGesture;
          focusGesture = null;
          g.card?.classList.remove("is-dragging");
          try { g.deck?.releasePointerCapture?.(g.id); } catch {}
          setFocusTrack(g.track, 0);
          g.track?.classList.remove("is-settling");
          g.deck?.classList.remove("is-swiping");
        }
        for (const [sheet, motion] of sheetRuns) {
          motion?.cancel();
        }
        sheetRuns.clear();

        if (observer) observer.disconnect();

        if (sDown) document.removeEventListener("pointerdown", sDown);
        if (useFluid) document.removeEventListener("touchmove", sheetTouchMove, { passive: false });
        if (sMove) global.removeEventListener("pointermove", sMove);
        if (sEnd) {
          global.removeEventListener("pointerup", sEnd);
          global.removeEventListener("pointercancel", sEnd);
        }

        if (fDown && workout) workout.removeEventListener("pointerdown", fDown);
        if (useFluid && workout) workout.removeEventListener("touchmove", focusTouchMove, { passive: false });
        if (fMove) global.removeEventListener("pointermove", fMove);
        if (fEnd) {
          global.removeEventListener("pointerup", fEnd);
          global.removeEventListener("pointercancel", fEnd);
        }

        if (useFluid) {
          document.removeEventListener("pointerdown", edgePointerDown);
          global.removeEventListener("pointermove", edgePointerMove);
          global.removeEventListener("pointerup", edgePointerEnd);
          global.removeEventListener("pointercancel", edgePointerEnd);
          document.removeEventListener("keydown", onKeyDown, true);
          global.__tauriferFluidControllersInstalled = false;
        }

        if (activeGestureController === controller) {
          activeGestureController = null;
        }
      }
    };

    activeGestureController = controller;
    return controller;
  }

  function installFluidControllers() {
    return mountGestureController();
  }

  /* Press feedback (ADR 0023, audit F-3). One delegated owner for every press:
     the stylesheets style `.is-pressed`, not `:active`, so a press shows on
     touch-down and is taken back when the finger slides off, which `:active`
     can't do. A touch in a scroller waits PRESS_SCROLL_DELAY first (iOS's
     delaysContentTouches, shortened) so a scroll that starts on a row doesn't
     flash it, and `.is-press-pending` marks that wait. A control in a fixed or
     sticky layer (a bar, the dock, the shelf, a floating action) doesn't travel
     under a scroll and is pressed at once. The release is the stylesheets'
     transition on the pressRelease curve. Needs no runtime; installs once. */
  const PRESSABLE = "button,a[href],summary,label,[role='button'],[role='switch'],[role='tab'],[role='radio'],[role='checkbox'],[role='menuitem'],[role='menuitemradio'],[role='option']";
  const PRESS_SLOP = 10;
  const PRESS_SCROLL_DELAY = 60;
  const PRESS_STYLE_ID = "taurifer-press-release";
  let press = null;

  function pressable(target) {
    const el = target instanceof Element ? target.closest(PRESSABLE) : null;
    if (!el || el.matches(":disabled") || el.getAttribute("aria-disabled") === "true") return null;
    return el;
  }
  function pressInScroller(el) {
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.position === "fixed" || style.position === "sticky") return false;
      if (node !== el && /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return true;
    }
    const root = document.scrollingElement || document.documentElement;
    return root.scrollHeight > root.clientHeight;
  }
  function pressInside(el, x, y) {
    const r = el.getBoundingClientRect();
    return x > r.left - PRESS_SLOP && x < r.right + PRESS_SLOP && y > r.top - PRESS_SLOP && y < r.bottom + PRESS_SLOP;
  }
  function clearPress() {
    const current = press;
    if (!current) return;
    press = null;
    clearTimeout(current.timer);
    current.el.classList.remove("is-pressed", "is-press-pending");
  }
  function pressDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearPress();
    const el = pressable(event.target);
    if (!el) return;
    const current = { el, id: event.pointerId, x: event.clientX, y: event.clientY, timer: 0,
      scroller: event.pointerType !== "mouse" && pressInScroller(el) };
    press = current;
    if (!current.scroller) {
      el.classList.add("is-pressed");
      return;
    }
    el.classList.add("is-press-pending");
    current.timer = setTimeout(() => {
      if (press !== current) return;
      el.classList.remove("is-press-pending");
      el.classList.add("is-pressed");
    }, PRESS_SCROLL_DELAY);
  }
  function pressMove(event) {
    const current = press;
    if (!current || event.pointerId !== current.id) return;
    if (current.scroller && Math.hypot(event.clientX - current.x, event.clientY - current.y) > PRESS_SLOP) {
      clearPress();
      return;
    }
    if (!current.el.classList.contains("is-press-pending"))
      current.el.classList.toggle("is-pressed", pressInside(current.el, event.clientX, event.clientY));
  }
  function pressEnd(event) {
    if (press && event.pointerId === press.id) clearPress();
  }
  function pressKeyDown(event) {
    if (event.repeat || (event.key !== " " && event.key !== "Enter")) return;
    const el = pressable(event.target);
    if (el && el === event.target) el.classList.add("is-pressed");
  }
  function pressKeyUp(event) {
    if (!press && event.target instanceof Element) event.target.classList.remove("is-pressed");
  }

  /* The release curve: the pressRelease spring's unit step response, sampled
     every 25ms until it rests, as a CSS linear() and its duration. */
  function pressReleaseCurve() {
    const spring = VOCABULARY.pressRelease;
    const h = 1 / 1000;
    const points = [0];
    let x = 0, v = 0, ms = 0;
    while (ms < 1000) {
      for (let i = 0; i < 25; i++) {
        v += (-spring.stiffness * (x - 1) - spring.damping * v) / spring.mass * h;
        x += v * h;
      }
      ms += 25;
      points.push(+x.toFixed(4));
      if (Math.abs(1 - x) < spring.restDelta && Math.abs(v) < spring.restSpeed) break;
    }
    points[points.length - 1] = 1;
    return { ease: `linear(${points.join(",")})`, ms };
  }

  function installPressFeedback() {
    if (document.getElementById(PRESS_STYLE_ID)) return;
    const curve = pressReleaseCurve();
    const style = document.createElement("style");
    style.id = PRESS_STYLE_ID;
    style.textContent = `
:root { --press-release-duration: ${curve.ms}ms; }
@supports (transition-timing-function: linear(0, 1)) {
  :root { --ease-press-release: ${curve.ease}; }
}`;
    document.head.append(style);
    document.addEventListener("pointerdown", pressDown, true);
    document.addEventListener("pointermove", pressMove, { capture: true, passive: true });
    document.addEventListener("pointerup", pressEnd, true);
    document.addEventListener("pointercancel", pressEnd, true);
    document.addEventListener("scroll", clearPress, { capture: true, passive: true });
    document.addEventListener("visibilitychange", clearPress);
    document.addEventListener("keydown", pressKeyDown, true);
    document.addEventListener("keyup", pressKeyUp, true);
  }

  const actionSheetRuns = new WeakMap();
  async function animateActionSheet(sheet, open) {
    if (!available || reducedMotion() || sheet.hidden) return false;
    actionSheetRuns.get(sheet)?.stop();
    const transition = sheet.style.transition;
    const height = sheet.offsetHeight;
    const from = open ? height * 1.01 : new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;
    const y = motionValue(from);
    const draw = value => { sheet.style.transform = `translateY(${value}px)`; };
    sheet.style.transition = "none";
    draw(from);
    const unbind = y.on("change", draw);
    const animation = animate(y, open ? 0 : height * 1.01, VOCABULARY.navPush);
    const arrived = arrival(animation, () => actionSheetRuns.get(sheet) === run);
    const run = { stop() {
      arrived.abandon(); y.stop(); unbind();
      sheet.style.transition = transition;
      actionSheetRuns.delete(sheet);
    } };
    actionSheetRuns.set(sheet, run);
    const complete = await arrived;
    if (actionSheetRuns.get(sheet) !== run) return false;
    run.stop();
    sheet.style.transform = open ? "" : "translateY(101%)";
    return complete;
  }

  /* A close that lands while the open is still springing stops it and starts
     from what is on screen; only the latest run writes the panel's resting
     opacity, so a superseded open cannot show a menu that is closing. */
  const contextMenuRuns = new WeakMap();
  function animateContextMenu(panel, preview, open = true) {
    if (!available || reducedMotion()) return settled;
    const panelNow = getComputedStyle(panel), previewNow = getComputedStyle(preview);
    const panelTransform = panelNow.transform, panelOpacity = Number(panelNow.opacity), previewTransform = previewNow.transform;
    contextMenuRuns.get(panel)?.stop();
    const spring = open ? VOCABULARY.gestureSettle : VOCABULARY.gestureExit;
    panel.style.opacity = open ? "0" : String(panelOpacity);
    const animations = [
      animate(panel, { transform: open ? ["scale(.9)", "scale(1)"] : [panelTransform, "scale(.9)"],
        opacity: open ? [0, 1] : [panelOpacity, 0] }, spring),
      animate(preview, { transform: open ? ["scale(1)", "scale(1.03)"] : [previewTransform, "scale(1)"] }, spring)
    ];
    const arrivals = animations.map(animation => arrival(animation, () => contextMenuRuns.get(panel) === run));
    const run = { stop() {
      if (contextMenuRuns.get(panel) === run) contextMenuRuns.delete(panel);
      arrivals.forEach(arrived => arrived.abandon());
      animations.forEach(animation => animation?.stop?.());
    } };
    contextMenuRuns.set(panel, run);
    return Promise.all(arrivals).then(results => {
      if (contextMenuRuns.get(panel) !== run) return false;
      contextMenuRuns.delete(panel);
      panel.style.opacity = open ? "1" : "0";
      return results.every(Boolean);
    });
  }

  const segmentedMounts = new WeakSet();
  function syncNativeControls(root = document) {
    const groups = [
      ...(root.matches?.("[data-segment-input]") ? [root] : []),
      ...(root.querySelectorAll?.("[data-segment-input]") || []),
    ];
    groups.forEach(group => {
      const getInput = () => group.dataset?.segmentInput ? document.getElementById(group.dataset.segmentInput) : null;
      const getOptions = () => [...group.querySelectorAll('[role="radio"]')];
      const getThumb = () => group.querySelector(".native-segments__thumb");
      const place = (animate = false) => {
        const input = getInput();
        const options = getOptions();
        const thumb = getThumb();
        if (!input) return;
        const selected = options.find(option => option.dataset.value === input.value);
        if (!selected) return;
        const from = thumb ? thumb.getBoundingClientRect() : null;
        options.forEach(option => { const on = option === selected; option.setAttribute("aria-checked", String(on)); option.tabIndex = on ? 0 : -1; });
        if (!thumb) return;
        thumb.style.left = `${selected.offsetLeft}px`;
        thumb.style.width = `${selected.offsetWidth}px`;
        if (animate) animateIndicator(thumb, from);
      };
      place();
      if (segmentedMounts.has(group)) return;
      segmentedMounts.add(group);
      const choose = (option, focus = false) => {
        const input = getInput();
        if (!input || !option || !group.contains(option)) return;
        input.value = option.dataset.value; place(true);
        if (focus) option.focus({ preventScroll: true });
        input.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const SEGMENT_DRAG_GRACE = 48;
      let dragging = false, moved = false, pressedOption = null, dragPointerId = null, originalValue = null;
      group.addEventListener("click", event => {
        if (moved && event.detail !== 0) { moved = false; event.preventDefault(); return; }
        choose(event.target?.closest?.('[role="radio"]'));
      });
      group.addEventListener("keydown", event => {
        const options = getOptions();
        if (!options.length) return;
        const index = options.indexOf(document.activeElement);
        if (index < 0) return;
        const delta = /^(ArrowRight|ArrowDown)$/.test(event.key) ? 1 : /^(ArrowLeft|ArrowUp)$/.test(event.key) ? -1 : 0;
        if (!delta && event.key !== "Home" && event.key !== "End") return;
        event.preventDefault();
        choose(options[event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (index + delta + options.length) % options.length], true);
      });
      group.addEventListener("pointerdown", event => {
        if (dragging) return;
        moved = false;
        pressedOption = event.target?.closest?.('[role="radio"]') || null;
        const input = getInput();
        dragging = event.button === 0 && !!input && pressedOption?.getAttribute("aria-checked") === "true";
        if (dragging) {
          dragPointerId = event.pointerId;
          originalValue = input.value;
          if (event.isTrusted) {
            try { group.setPointerCapture?.(event.pointerId); } catch {}
          }
        }
      });
      group.addEventListener("pointermove", event => {
        if (!dragging || event.pointerId !== dragPointerId) return;
        const input = getInput();
        const options = getOptions();
        if (!input || !options.length) return;
        const groupRect = group.getBoundingClientRect();
        if (event.clientY < groupRect.top - SEGMENT_DRAG_GRACE || event.clientY > groupRect.bottom + SEGMENT_DRAG_GRACE) return;
        let option = options.find(opt => {
          const r = opt.getBoundingClientRect();
          return event.clientX >= r.left && event.clientX <= r.right;
        });
        if (!option && event.clientX >= groupRect.left && event.clientX <= groupRect.right) {
          option = options.reduce((best, opt) => {
            const r = opt.getBoundingClientRect();
            const dist = Math.abs(event.clientX - (r.left + r.right) / 2);
            return !best || dist < best.dist ? { opt, dist } : best;
          }, null)?.opt || null;
        }
        if (option && group.contains(option) && option.dataset.value !== input.value) { moved = true; choose(option); }
      });
      const stop = event => {
        if (!dragging || event.pointerId !== dragPointerId) return;
        try { group.releasePointerCapture?.(dragPointerId); } catch {}
        const input = getInput();
        const options = getOptions();
        if (event.type === "pointerup") {
          if (!moved) choose(pressedOption);
          else if (input) options.find(option => option.dataset.value === input.value)?.focus({ preventScroll: true });
        } else if (event.type === "pointercancel") {
          if (moved && originalValue != null && input && input.value !== originalValue) {
            const originalOption = options.find(option => option.dataset.value === originalValue);
            if (originalOption) choose(originalOption);
          }
          moved = false;
        }
        dragging = false;
        pressedOption = null;
        dragPointerId = null;
        originalValue = null;
      };
      group.addEventListener("pointerup", stop);
      group.addEventListener("pointercancel", stop);
      if (typeof ResizeObserver === "function") new ResizeObserver(() => place()).observe(group);
    });
    [...(root.matches?.(".native-stepper") ? [root] : []), ...root.querySelectorAll(".native-stepper")].forEach(stepper => {
      const input = stepper.querySelector("input");
      if (!input) return;
      const value = Number(input.value.replace(",", "."));
      stepper.querySelectorAll("[data-step-delta]").forEach(button => {
        button.disabled = Number.isFinite(value) && (Number(button.dataset.stepDelta) < 0 ? value <= Number(input.dataset.stepMin) : value >= Number(input.dataset.stepMax));
      });
    });
  }

  /* Focus moved by script after a touch or a click carries no ring: a ring is the keyboard's cue, and iOS draws
     one for any script focus. The mark lasts until the next key press, so a keyboard user sees the ring at once. */
  /* Keys typed into a text field are entry, not navigation: an on-screen keyboard sends them after a tap, and a ring
     drawn on the control focus returns to afterwards would be a keyboard cue nobody used. Tab out of the field is
     navigation, and so are the keys of a date, time or select field. The modality is mirrored on <html> so a
     stylesheet can hold a ring back after touch. */
  let modality = "pointer";
  const setModality = next => { const root = document.documentElement; if (root?.dataset && root.dataset.inputModality !== next) root.dataset.inputModality = next; modality = next; };
  const clearQuiet = () => document.querySelectorAll("[data-quiet-focus]").forEach(node => node.removeAttribute("data-quiet-focus"));
  const typingTarget = node => node instanceof Element && (node.isContentEditable ||
    node.matches("textarea,input:not([type]),input:is([type=text],[type=search],[type=tel],[type=url],[type=email],[type=password],[type=number])"));
  document.addEventListener("keydown", event => {
    if (event.metaKey || event.ctrlKey || ["Shift", "Alt", "Meta", "Control"].includes(event.key)) return;
    if (event.key !== "Tab" && typingTarget(event.target)) return;
    setModality("keyboard"); clearQuiet();
  }, true);
  for (const type of ["pointerdown", "touchstart"]) document.addEventListener(type, () => { setModality("pointer"); }, { capture: true, passive: true });
  setModality("pointer");
  // A date, time or select field a finger or a click opens is quiet too: it opens a picker, not a caret, and the
  // keyboard's ring is not a tap's cue (iOS draws it). Text fields keep their focus treatment while being typed in.
  document.addEventListener("focusin", event => {
    const node = event.target;
    if (modality === "keyboard" || !(node instanceof Element) || !node.matches("input[type=date],input[type=time],select") || node.hasAttribute("data-quiet-focus")) return;
    node.setAttribute("data-quiet-focus", "");
    node.addEventListener("blur", () => node.removeAttribute("data-quiet-focus"), { once: true });
  }, true);
  function focusQuietly(node) {
    if (!node?.focus) return;
    const quiet = modality !== "keyboard";
    if (quiet) {
      node.setAttribute("data-quiet-focus", "");
      node.addEventListener("blur", () => node.removeAttribute("data-quiet-focus"), { once: true });
    }
    try { node.focus({ preventScroll: true, focusVisible: !quiet }); } catch { node.focus(); }
  }

  /* Slide-to-select: after a long press opens a context menu, the same finger can
     slide onto an item and lift to choose it. The menu's owner hands over its panel
     and hears only the chosen item. */
  const CONTEXT_MENU_ITEM = '[role="menuitem"],[role="menuitemradio"]';
  const CONTEXT_SLIDE_GRACE = 48;
  const STEPPER_HOLD_SLOP = 12;
  let contextSlide = null;
  function trackContextSlide(panel, choose) {
    const menuItems = () => [...panel.querySelectorAll(CONTEXT_MENU_ITEM)];
    const clearPressed = () => {
      menuItems().forEach(el => el.classList.remove("is-pressed"));
    };
    const itemAt = (x, y) => {
      const hit = document.elementFromPoint(x, y)?.closest(CONTEXT_MENU_ITEM);
      if (hit && panel.contains(hit)) return !hit.disabled ? hit : null;
      const panelRect = panel.getBoundingClientRect();
      if (x < panelRect.left - CONTEXT_SLIDE_GRACE || x > panelRect.right + CONTEXT_SLIDE_GRACE) return null;
      if (y < panelRect.top || y > panelRect.bottom) return null;
      const projected = menuItems().find(el => {
        const r = el.getBoundingClientRect();
        return y >= r.top && y <= r.bottom;
      });
      return projected && !projected.disabled ? projected : null;
    };
    const run = {
      move(x, y, up) {
        const item = itemAt(x, y);
        menuItems().forEach(el => el.classList.toggle("is-pressed", el === item && !up));
        if (up && item) choose(item);
      },
      cancel() {
        clearPressed();
        if (contextSlide === run) contextSlide = null;
      },
    };
    contextSlide = run;
    return () => {
      clearPressed();
      if (contextSlide === run) contextSlide = null;
    };
  }

  function installNativeControls() {
    let repeat = null, repeatedButton = null, hold = null, contextTouch = null, suppressedRow = null;
    const step = button => {
      const stepper = button.closest(".native-stepper"), input = stepper?.querySelector("input");
      if (!input || button.disabled || !button.isConnected) return false;
      const current = Number(input.value.replace(",", "."));
      if (!Number.isFinite(current)) return false;
      const delta = Number(button.dataset.stepDelta);
      const candidate = Math.round((current + delta * Number(input.dataset.stepSize)) * 1000) / 1000;
      const next = delta < 0 ? Math.max(Number(input.dataset.stepMin), candidate) : Math.min(Number(input.dataset.stepMax), candidate);
      if (next === current) return false;
      input.value = String(next);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      const output = stepper.querySelector("output"); if (output) output.textContent = input.value;
      syncNativeControls(stepper);
      return true;
    };
    const stopRepeat = () => {
      clearTimeout(repeat);
      repeat = null;
      const active = hold;
      hold = null;
      if (active) {
        try { active.button.releasePointerCapture?.(active.pointerId); } catch {}
      }
    };
    const endRepeat = event => {
      if (!hold || event.pointerId !== hold.pointerId) return;
      stopRepeat();
    };
    document.addEventListener("pointerdown", event => {
      suppressedRow = null;
      const button = event.target.closest?.("[data-step-delta]");
      if (!button || button.disabled || event.button !== 0) return;
      stopRepeat(); repeatedButton = null; hold = { button, pointerId: event.pointerId, steps: 0 };
      try { button.setPointerCapture?.(event.pointerId); } catch {}
      const tick = () => {
        if (!hold) return;
        repeatedButton = button;
        if (!step(button)) { stopRepeat(); return; }
        repeat = setTimeout(tick, ++hold.steps >= 12 ? 45 : 90);
      };
      repeat = setTimeout(tick, 400);
    });
    document.addEventListener("pointermove", event => {
      if (!hold || hold.pointerId !== event.pointerId) return;
      const r = hold.button.getBoundingClientRect();
      if (event.clientX < r.left - STEPPER_HOLD_SLOP || event.clientX > r.right + STEPPER_HOLD_SLOP ||
          event.clientY < r.top - STEPPER_HOLD_SLOP || event.clientY > r.bottom + STEPPER_HOLD_SLOP) stopRepeat();
    }, { passive: true });
    document.addEventListener("pointerup", endRepeat);
    document.addEventListener("pointercancel", endRepeat);
    document.addEventListener("scroll", stopRepeat, { capture: true, passive: true });
    global.addEventListener("blur", stopRepeat);
    document.addEventListener("visibilitychange", stopRepeat);
    document.addEventListener("click", event => {
      const button = event.target.closest?.("[data-step-delta]");
      if (button) { if (event.detail === 0 || repeatedButton !== button) step(button); repeatedButton = null; }
    });
    const contextRow = target => target.closest?.("[data-context-row]");
    const request = (row, point) => row.dispatchEvent(new CustomEvent("rowcontext", { bubbles: true, detail: point }));
    const cancelHold = () => { clearTimeout(contextTouch?.timer); contextTouch = null; };
    document.addEventListener("touchstart", event => {
      cancelHold(); suppressedRow = null;
      const row = contextRow(event.target);
      if (!row || event.touches.length !== 1 || event.target.closest("input,textarea,select,[data-row-menu]")) return;
      const p = event.touches[0];
      const run = contextTouch = { row, x: p.clientX, y: p.clientY, fired: false };
      run.timer = setTimeout(() => {
        if (!row.isConnected) return cancelHold();
        run.fired = true; suppressedRow = row; clearPress();
        request(row, { x: run.x, y: run.y });
      }, 450);
    }, { passive: true });
    document.addEventListener("touchmove", event => {
      const run = contextTouch; if (!run) return;
      if (event.touches.length !== 1) { if (run.fired) contextSlide?.cancel?.(); cancelHold(); return; }
      const p = event.touches[0];
      if (!run.fired) { if (Math.hypot(p.clientX - run.x, p.clientY - run.y) > 10) cancelHold(); return; }
      if (event.cancelable) event.preventDefault();
      contextSlide?.move(p.clientX, p.clientY, false);
    }, { passive: false });
    document.addEventListener("touchend", event => {
      const run = contextTouch; cancelHold(); if (!run?.fired) return;
      if (event.cancelable) event.preventDefault();
      const p = event.changedTouches[0];
      contextSlide?.move(p.clientX, p.clientY, true);
    }, { passive: false });
    document.addEventListener("touchcancel", () => {
      cancelHold();
      contextSlide?.cancel?.();
    });
    document.addEventListener("scroll", () => { if (!contextTouch?.fired) cancelHold(); }, { capture: true, passive: true });
    document.addEventListener("click", event => {
      if (event.detail !== 0 && suppressedRow?.contains(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); suppressedRow = null; }
    }, true);
    document.addEventListener("contextmenu", event => {
      const row = contextRow(event.target); if (!row) return;
      event.preventDefault();
      if (!contextTouch?.fired) request(row, { x: event.clientX, y: event.clientY });
    });
    document.addEventListener("keydown", event => {
      if (!(event.key === "ContextMenu" || event.key === "F10" && event.shiftKey)) return;
      const row = contextRow(event.target); if (!row) return;
      event.preventDefault(); request(row);
    });
  }

  /* ---- The load and reps wheel as a physical object (owner, 2026-10-23: "like the MX Master's scroll wheel") ----
     The column does not scroll. Pointer Events drive one number, `pos` (px; row i sits on the band at i·itemH),
     and each frame recomputes the nearby rows' transform and opacity from it alone: no layout reads, no scrollTop.
     - A drag tracks the finger from where it took the wheel, through a ratchet: each value is a notch where the
       wheel runs a little slower than the finger and between two it runs a little faster, so a slow drag ticks
       value by value; the notches fade out as the finger speeds up (free spin). At value centres the two agree.
     - A release is projected (`projectMomentum`), snapped to the value nearest the projected point, and coasts
       there critically damped, its frequency matched to the release so the motion is the projection's own decay,
       seeded with the finger's velocity (no seam). After a real flick the last half row is caught on
       `gestureSettle` (ζ≈0.82); every other settle (a slow release, a tap, a key) runs on `layoutShift`.
     - A touch on a moving wheel stops it where it is drawn; past either end it rubber-bands and springs back.
     - The centred value is announced as it changes (`onCentre`), and `onRest` names it once the wheel is still.
       A key move announces only where it lands. Reduced motion: no momentum, no spring and no tilt; a release
       steps straight to the nearest value, and scale and fade stay as static hierarchy.
     The springs are integrated here in closed form, so the wheel needs only this layer, not the Motion runtime. */
  const WHEEL_NOTCH = 0.16;     // the ratchet's depth: at a notch the wheel moves at 1−0.16 of the finger's speed
  const WHEEL_FREE_SPIN = 0.6;  // px/ms of finger speed at which the notches have faded out
  const WHEEL_FLICK = 0.25;     // px/ms: a release this fast is a flick, with momentum and the catch
  const WHEEL_TILT = 18;        // degrees of tilt per row from the band, as the prototype draws it
  const WHEEL_SPAN = 4;         // rows drawn on either side of the band
  /* A vocabulary spring as the wheel integrates it: its natural frequency (rad/s), its ratio ζ, and how near
     (px) and how still (px/s) counts as at rest. */
  function wheelSpring(spring) {
    const mass = spring.mass || 1, w = Math.sqrt(spring.stiffness / mass);
    return { w, z: spring.damping / (2 * mass * w), near: spring.restDelta, still: spring.restSpeed };
  }
  /* A spring's offset from its target and its velocity (px/s), t seconds after it left e0 at v0. */
  function wheelSpringAt(e0, v0, w, z, t) {
    if (z < 1) {
      const wd = w * Math.sqrt(1 - z * z), a = Math.exp(-z * w * t), b = (v0 + z * w * e0) / wd;
      const c = Math.cos(wd * t), s = Math.sin(wd * t), e = a * (e0 * c + b * s);
      return [e, -z * w * e + a * wd * (b * c - e0 * s)];
    }
    const a = Math.exp(-w * t), b = v0 + w * e0;
    return [(e0 + b * t) * a, (b - w * (e0 + b * t)) * a];
  }
  function mountWheel(col, { count, index = 0, itemH = 44, onCentre = () => {}, onRest = () => {} } = {}) {
    const items = [...col.querySelectorAll(".wheel__item")];
    const H = itemH, n = count, viewH = col.clientHeight || 5 * H, max = (n - 1) * H;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const st = { pos: clamp(index, 0, n - 1) * H, vel: 0, lo: 0, hi: -1, centre: clamp(index, 0, n - 1), announce: true,
      reduced: reducedMotion(), run: null, raf: 0, pointer: null, aim: null, release: null };
    const unrubber = shown => shown * viewH / (0.55 * (viewH - Math.min(Math.abs(shown), viewH - 1)));
    // The finger's travel (`raw`) to the wheel's position: the ratchet inside the rail, the rubber band past it.
    const shownFrom = (raw, notch) => raw < 0 ? rubberband(raw, viewH) : raw > max ? max + rubberband(raw - max, viewH)
      : raw - notch * H / (2 * Math.PI) * Math.sin(2 * Math.PI * raw / H);
    const rawFrom = (shown, notch) => {
      if (shown < 0) return -unrubber(-shown);
      if (shown > max) return max + unrubber(shown - max);
      let x = shown;
      for (let k = 0; k < 6; k++) {
        const a = 2 * Math.PI * x / H;
        x -= (x - notch * H / (2 * Math.PI) * Math.sin(a) - shown) / (1 - notch * Math.cos(a));
      }
      return x;
    };
    function paint() {
      const c = st.pos / H, lo = Math.max(0, Math.floor(c) - WHEEL_SPAN), hi = Math.min(n - 1, Math.ceil(c) + WHEEL_SPAN);
      for (let i = st.lo; i <= st.hi; i++) if (i < lo || i > hi) items[i].style.visibility = "";
      for (let i = lo; i <= hi; i++) {
        const off = i - c, far = Math.abs(off), el = items[i];
        el.style.transform = `translateY(${(i * H - st.pos).toFixed(3)}px)${st.reduced ? "" : ` rotateX(${(-WHEEL_TILT * off).toFixed(3)}deg)`} scale(${(1 - Math.min(far, 3) * 0.07).toFixed(4)})`;
        el.style.opacity = Math.max(0.2, 1 - far * 0.22).toFixed(4);
        el.style.visibility = "visible";
      }
      st.lo = lo; st.hi = hi;
      const centre = clamp(Math.round(c), 0, n - 1);
      if (centre !== st.centre) { st.centre = centre; if (st.announce) onCentre(centre); }
    }
    function halt() {
      if (st.raf) global.cancelAnimationFrame(st.raf);
      st.raf = 0; st.run = null;
    }
    function rest() {
      st.vel = 0; st.aim = null; st.announce = true;
      onRest(clamp(Math.round(st.pos / H), 0, n - 1));
    }
    /* Move to row `to`, carrying `v` (px/ms). A flick coasts, then the notch catches it for its last half row. */
    function moveTo(to, v = 0, { flick = false } = {}) {
      halt();
      const target = clamp(to, 0, n - 1) * H;
      if (st.reduced || (Math.abs(target - st.pos) < 0.25 && Math.abs(v) < 0.02)) { st.pos = target; paint(); rest(); return; }
      const e0 = st.pos - target, v0 = v * 1000, settle = wheelSpring(VOCABULARY.layoutShift);
      const coast = flick && Math.abs(e0) > H / 2 && Math.sign(v0) === Math.sign(-e0);
      const spring = coast ? { ...settle, w: clamp(Math.abs(v0 / e0), 1.5, settle.w), z: 1 } : settle;
      st.run = { to: target, e0, v0, spring, t0: performance.now(), coast };
      const frame = () => {
        const run = st.run; if (!run) return;
        let [e, ve] = wheelSpringAt(run.e0, run.v0, run.spring.w, run.spring.z, (performance.now() - run.t0) / 1000);
        if (run.coast && Math.abs(e) < H / 2)
          Object.assign(run, { e0: e, v0: ve, spring: wheelSpring(VOCABULARY.gestureSettle), t0: performance.now(), coast: false });
        if (Math.abs(e) < run.spring.near && Math.abs(ve) < run.spring.still) {
          st.pos = run.to; st.run = null; st.raf = 0; paint(); rest(); return;
        }
        st.pos = run.to + e; st.vel = ve / 1000;
        paint();
        st.raf = global.requestAnimationFrame(frame);
      };
      st.raf = global.requestAnimationFrame(frame);
    }
    col.onpointerdown = (event) => {
      if (st.pointer || (event.pointerType === "mouse" && event.button !== 0)) return;
      // The wheel's drag is the wheel's: the sheet's own drag-to-dismiss never starts from it.
      event.stopPropagation();
      const caught = !!st.run, t = event.timeStamp || performance.now();
      halt(); st.vel = 0; st.reduced = reducedMotion(); st.announce = true;
      try { col.setPointerCapture(event.pointerId); } catch {}
      st.pointer = { id: event.pointerId, y0: event.clientY, raw: rawFrom(st.pos, WHEEL_NOTCH), caught, t0: t,
        band: col.getBoundingClientRect().top + viewH / 2, hist: [{ t, p: st.pos }] };
    };
    col.onpointermove = (event) => {
      const g = st.pointer; if (!g || event.pointerId !== g.id) return;
      const t = event.timeStamp || performance.now();
      while (g.hist.length > 1 && t - g.hist[0].t > 60) g.hist.shift();
      const first = g.hist[0], speed = t > first.t ? Math.abs(st.pos - first.p) / (t - first.t) : 0;
      st.pos = shownFrom(g.raw - (event.clientY - g.y0), WHEEL_NOTCH * Math.max(0, 1 - speed / WHEEL_FREE_SPIN));
      g.hist.push({ t, p: st.pos });
      paint();
    };
    col.onpointerup = col.onpointercancel = (event) => {
      const g = st.pointer; if (!g || event.pointerId !== g.id) return;
      st.pointer = null;
      try { col.releasePointerCapture(event.pointerId); } catch {}
      const t = event.timeStamp || performance.now();
      // A short press that barely moved is a tap: on the band it stays, on a row above or below it brings it in.
      if (event.type === "pointerup" && !g.caught && Math.abs(event.clientY - g.y0) < 6 && t - g.t0 < 350) {
        const to = clamp(Math.round(st.pos / H + (event.clientY - g.band) / H), 0, n - 1);
        st.release = { pos: st.pos, velocity: 0, projected: st.pos, target: to, flick: false };
        moveTo(to); return;
      }
      // The release velocity: the finger's last 60ms, and none if it had come to rest before it lifted.
      const recent = g.hist.filter(h => t - h.t <= 60), a = recent[0], b = recent[recent.length - 1];
      const velocity = event.type === "pointerup" && recent.length > 1 && b.t > a.t ? (b.p - a.p) / (b.t - a.t) : 0;
      const inside = st.pos >= 0 && st.pos <= max;
      const projected = st.reduced || !inside ? st.pos : projectMomentum(st.pos, velocity);
      const target = clamp(Math.round(clamp(projected, 0, max) / H), 0, n - 1);
      const flick = !st.reduced && inside && Math.abs(velocity) >= WHEEL_FLICK;
      st.release = { pos: st.pos, velocity, projected, target, flick };
      moveTo(target, st.reduced ? 0 : velocity, { flick });
    };
    // A mouse wheel or trackpad aims the wheel by its deltas, a row per itemH, and the spring follows the aim.
    col.onwheel = (event) => {
      if (st.pointer) return;
      event.preventDefault();
      st.reduced = reducedMotion(); st.announce = true;
      const dy = event.deltaMode === 1 ? event.deltaY * H : event.deltaMode === 2 ? event.deltaY * viewH : event.deltaY;
      st.aim = clamp((st.aim ?? st.pos) + dy, 0, max);
      moveTo(Math.round(st.aim / H), st.vel);
    };
    paint();
    return {
      /** A key or an assistive step: it moves to `to` and announces only where it lands. */
      step(to) { st.reduced = reducedMotion(); st.announce = false; moveTo(to, st.vel); },
      halt,
      destroy() { halt(); st.pointer = null; col.onpointerdown = col.onpointermove = col.onpointerup = col.onpointercancel = col.onwheel = null; },
      state() {
        const drawn = [];
        for (let i = st.lo; i <= st.hi; i++) drawn.push({ i, transform: items[i].style.transform, opacity: items[i].style.opacity });
        return { pos: st.pos, index: st.centre, itemH: H, count: n, moving: !!st.run, now: performance.now(),
          release: st.release && { ...st.release }, drawn };
      },
    };
  }

  const cubic = ease => `cubic-bezier(${ease.join(",")})`;
  /** A clock figure that just changed rolls up into place (a few pixels and a fade). Nothing under reduced motion. */
  function rollValue(el) {
    if (!el || reducedMotion() || typeof el.animate !== "function") return null;
    const { duration, ease } = VOCABULARY.restRoll;
    return el.animate([{ transform: "translateY(35%)", opacity: 0.25 }, { transform: "none", opacity: 1 }],
      { duration: duration * 1000, easing: cubic(ease) });
  }
  /** The rest's zero flick along the contour: `lit` is the light's group, `halves` the two mask strokes that run out
   *  from the clock, `length` a half's length. One run of restFlick, sampled into linear keyframes, over the steady rim
   *  the caller has already drawn (the animations fill nothing, so the rim stands when they end). Nothing under reduced
   *  motion. Returns the light's animation (its id is "rest-flick"; the sweeps are "rest-flick-sweep"). */
  function flickRestLight(lit, halves, length) {
    if (!lit || reducedMotion() || typeof lit.animate !== "function") return null;
    const { duration, sweep, rise, decay, settle, rim } = VOCABULARY.restFlick;
    const out = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
    const envelope = (t) => (t < rise ? out(t / rise) : Math.pow(Math.max(0, 1 - (t - rise) / (duration - rise)), decay));
    const steps = 36, times = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * duration);
    const light = times.map((t) => ({ opacity: Math.min(1, Math.max(envelope(t) * 1.15, t > settle ? rim * Math.min(1, (t - settle) / (duration - settle)) : 0)) }));
    const reach = times.map((t) => ({ strokeDasharray: `0 0 ${(length * out(t / sweep)).toFixed(2)} 99999` }));
    const timing = { duration: duration * 1000, easing: "linear" };
    for (const half of halves || []) half.animate(reach, timing).id = "rest-flick-sweep";
    const run = lit.animate(light, timing);
    run.id = "rest-flick";
    return run;
  }

  /** One saved-evidence change, over the final arc already present in markup. Cancellation reveals that final arc. */
  function fillSavedProfile(arc, from, to) {
    if (!arc || reducedMotion() || document.hidden || !(to > from) || typeof arc.animate !== "function") return null;
    const { duration, ease } = VOCABULARY.profileFill;
    const run = arc.animate([{ strokeDasharray: `${from * 100} 100` }, { strokeDasharray: `${to * 100} 100` }],
      { duration: duration * 1000, easing: ease });
    run.id = "profile-fill";
    return run;
  }

  global.RepForgeMotion = {
    fillSavedProfile,
    rollValue,
    flickRestLight,
    syncNativeControls,
    animateContextMenu,
    trackContextSlide,
    focusQuietly,
    inputModality: () => modality,
    animateActionSheet,
    available: () => available,
    reducedMotion,
    vocabulary: VOCABULARY,
    projectMomentum,
    nearestSnap,
    rubberband,
    trackSheetGesture,
    registerSheetGuard,
    unregisterSheetGuard,
    animateSheetPushBack,
    fadeSheetReducedMotion,
    clearSheetFade,
    settleFocusDeck,
    animateExerciseReorder,
    animateIndicator,
    animateCoordinates,
    animateDisclosure,
    animateSlot,
    animatePush,
    crossFadeIn,
    registerEdgeSwipeBack,
    mountGestureController,
    gestureControllerState: () => (activeGestureController ? activeGestureController.state : "unmounted"),
    mountWheel,
  };

  installPreferenceStyles();
  installPressFeedback();
  installNativeControls();

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", normalizeInstallBannerSemantics, { once: true });
  else normalizeInstallBannerSemantics();
})(typeof window !== "undefined" ? window : this);
