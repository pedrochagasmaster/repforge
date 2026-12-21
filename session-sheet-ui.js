/* Session sheet rendering and exercise reorder (Plan 088 W1). */
(function (root, create) {
  root.TauriferSessionSheetUi = Object.freeze({ create });
})(window, /** @param {SessionSheetHost} host */ function create(host) {
  "use strict";
  const {
    $, $$, t, esc, exerciseDisplayName, unitLabel, canonicalPrescriptionSlot,
    materialBodyweightCoefficient, slotLoadingProjection, today, displayDraftText, dayLabel,
    hydrateDraftCollections, renderWorkout, quietFocus, announce, openRowContextMenu,
    closeSessionSheet, openExActionsSheet, closeAbandonPrompt, focusRoute,
  } = host;

  /* ---- Session sheet (Focus workout) ---- */

  /** Move one exercise of the open session to `to` (0-based) through the draft, then redraw and say where it went. */
  /** @param {string} exId @param {number} to */
  async function moveSessionExercise(exId, to, { focus = "row" } = {}) {
    const order = (host.activeWorkoutDraft?.exerciseOrder || []).slice(), from = order.indexOf(exId);
    if (from < 0 || to < 0 || to >= order.length) return false;
    if (from === to) { renderSessionSheet(); return false; }
    order.splice(to, 0, ...order.splice(from, 1));
    const res = await host.WorkoutSession.dispatch("reorderExercises", { exerciseOrder: order });
    if (res.status !== "applied") { renderSessionSheet(); return false; }
    hydrateDraftCollections(host.WorkoutSession.projection(), { restoreSelection: true });
    renderWorkout();
    renderSessionSheet();
    const now = host.activeWorkoutDraft?.exerciseOrder || [], exercise = host.activeWorkoutDraft?.exercises?.[exId];
    const mapEl = /** @type {HTMLElement | null} */ ($("#sessionMap")), target = focus === "grip"
      ? mapEl?.querySelector(`[data-session-drag="${CSS.escape(exId)}"]`)
      : mapEl?.querySelector(`[data-session-row-menu="${CSS.escape(exId)}"]`);
    if (target) quietFocus(target);
    if (exercise) announce(t("session.sheet.reorder_announcement", { name: exerciseDisplayName(exercise), index: now.indexOf(exId) + 1, count: now.length }), { placement: "top" });
    return true;
  }
  /** The long-press (or keyboard) menu on a session map row: Move up and Move down, as the editor's row menu. */
  /** @param {HTMLElement | null} row @param {Element | null} opener */
  async function sessionRowContext(row, opener = row) {
    const exId = row?.dataset.contextRow; if (!exId) return;
    const order = host.activeWorkoutDraft?.exerciseOrder || [], index = order.indexOf(exId);
    if (index < 0) return;
    const action = await openRowContextMenu({ anchor: /** @type {HTMLElement} */ (row), opener, items: [
      { label: t("program.editor.move_up"), value: "up", disabled: index <= 0, icon: "chev-up" },
      { label: t("program.editor.move_down"), value: "down", disabled: index >= order.length - 1, icon: "chev-down" }] });
    if (action === "up" || action === "down") await moveSessionExercise(exId, index + (action === "up" ? -1 : 1));
  }
  /* The session map's drag, on @dnd-kit/dom as the program editor's (same 90ms pickup and 10px slop on touch, none for a
     mouse on the grip, the library's keyboard drag and live announcements). Without the runtime the grip does not drag
     and the row menu carries the reorder. */
  /** @type {{manager: SessionDragManager, sortables: SessionSortable[]} | null} */
  let sessionSorting = null;
  function teardownSessionSorting() {
    const current = sessionSorting; sessionSorting = null;
    if (!current) return;
    for (const sortable of current.sortables) { try { sortable.destroy(); } catch { /* already gone */ } }
    try { current.manager.destroy(); } catch { /* already gone */ }
  }
  /** @param {HTMLElement | null} mapEl */
  function mountSessionSorting(mapEl) {
    teardownSessionSorting();
    const Dnd = /** @type {Window & { DndKit?: SessionDndKit }} */ (window).DndKit;
    if (!mapEl) return;
    if (!Dnd) {
      const runtime = /** @type {Window & { RepForgeDndRuntime?: { available(): boolean, load(): Promise<unknown> } }} */ (window).RepForgeDndRuntime;
      if (runtime && !runtime.available())
        runtime.load().then(() => { const live = /** @type {HTMLElement | null} */ ($("#sessionMap")); if (!sessionSorting && live?.isConnected && live.children.length) mountSessionSorting(live); }, () => {});
      return;
    }
    const rows = [.../** @type {NodeListOf<HTMLElement>} */ (mapEl.querySelectorAll("[data-session-map-ex]"))];
    if (rows.length < 2) return;
    const glide = (/** @type {Window & { RepForgeMotion?: { reducedMotion?(): boolean } }} */ (window)).RepForgeMotion?.reducedMotion?.() ? null : { duration: 200, easing: "cubic-bezier(.2,.7,.2,1)" };
    /** @param {SessionDragOperation | undefined} operation */
    const place = operation => {
      const source = operation?.source, sortable = source?.sortable || source;
      const exercise = host.activeWorkoutDraft?.exercises?.[/** @type {string} */ (source?.id)];
      return { name: exercise ? exerciseDisplayName(exercise) : "", index: (sortable?.index ?? 0) + 1, count: rows.length };
    };
    const manager = new Dnd.DragDropManager({
      plugins: defaults => defaults.map(plugin =>
        plugin === Dnd.Accessibility
          ? Dnd.Accessibility.configure({
              announcements: {
                dragstart: ({ operation }) => t("session.sheet.drag.picked_up", place(operation)),
                dragover: ({ operation }) => t("session.sheet.drag.over", place(operation)),
                dragend: ({ operation, canceled }) => canceled
                  ? t("program.editor.drag.cancelled", { name: place(operation).name })
                  : t("session.sheet.drag.dropped", place(operation)),
              },
              screenReaderInstructions: { draggable: t("program.editor.drag.instructions") },
            })
          : plugin === Dnd.Feedback ? Dnd.Feedback.configure({ dropAnimation: glide, keyboardTransition: glide }) : plugin),
      sensors: defaults => defaults.map(sensor =>
        sensor === Dnd.PointerSensor
          ? Dnd.PointerSensor.configure({
              activationConstraints: (event, source) =>
                event.pointerType === "mouse" && (source.handle === event.target || source.handle?.contains(/** @type {Node | null} */ (event.target)))
                  ? undefined
                  : [new Dnd.PointerActivationConstraints.Delay({ value: 90, tolerance: 10 })],
            })
          : sensor),
    });
    const sortables = rows.map((row, index) => new Dnd.Sortable({
      id: row.dataset.sessionMapEx, index, group: "session", type: "session-exercise", accept: ["session-exercise"],
      element: row, handle: row.querySelector("[data-session-drag]"), transition: glide,
    }, manager));
    sessionSorting = { manager, sortables };
    // The row lifting off the list is felt as well as seen.
    manager.monitor.addEventListener("dragstart", () => { navigator.vibrate?.(6); });
    manager.monitor.addEventListener("dragend", event => {
      if (event.canceled) return;
      const source = event.operation?.source, sortable = source?.sortable || source;
      if (!source?.id || typeof sortable?.index !== "number") return;
      // The library has already drawn the row in its new place; the draft follows, and the redraw starts from there.
      moveSessionExercise(source.id, sortable.index, { focus: "grip" });
    });
  }

  /** The lifts in this session whose load counts the lifter's bodyweight. */
  /** @param {SessionSheetDraft | null} draft */
  function sessionBodyweightLifts(draft){
    const definition = host.state.programMeta?.programDefinition;
    return (draft?.exerciseOrder || []).map(id => {
      // canonicalPrescriptionSlot answers {day, slot}: the slot is what carries the loading model.
      const ex = /** @type {SessionSheetDraft} */ (draft).exercises[id], base = ex && host.prog.find(id), slot = base && definition ? canonicalPrescriptionSlot(base, definition)?.slot : null;
      // Only where bodyweight is a material share of the load (owner rule, 2026-11-05).
      return slot && materialBodyweightCoefficient(slot.loadingModel?.bodyweightCoefficient, slotLoadingProjection(slot).loadingConvention) > 0
        ? exerciseDisplayName(ex) : null;
    }).filter(Boolean);
  }
  /** The bodyweight row shows its unit once it has a value; empty, it reads Optional. */
  function syncSessionBodyweightUnit(){
    const input = /** @type {HTMLInputElement | null} */ ($("#sessionBodyweight")), unit = $("#sessionBodyweightUnit");
    if (unit) unit.textContent = input?.value.trim() ? unitLabel() : "";
  }
  /** The notes row grows with what it holds, one line when empty. */
  /** @param {HTMLElement | null} area */
  function fitSessionNotes(area){
    if (!area) return;
    // A hidden sheet measures nothing: leave the natural one-line height and fit again once it is open.
    if (!area.getClientRects().length) { area.style.height = ""; return; }
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }

  function renderSessionSheet(){
    const sheet = $("#sessionSheet");
    if (!sheet) return;
    const draft = host.activeWorkoutDraft;
    const dateInput = /** @type {HTMLInputElement | null} */ ($("#sessionDate"));
    if (dateInput) dateInput.value = draft?.program?.scheduleDate ?? today();
    const bwInput = /** @type {HTMLInputElement | null} */ ($("#sessionBodyweight"));
    if (bwInput) {
      bwInput.value = displayDraftText("bodyweight", draft?.session?.bodyweight) || "";
      bwInput.placeholder = t("session.sheet.optional");
      bwInput.setAttribute("aria-label", t("log.bodyweight_unit", { unit: unitLabel() }));
    }
    syncSessionBodyweightUnit();
    const notesInput = /** @type {HTMLTextAreaElement | null} */ ($("#sessionNotes"));
    if (notesInput) { notesInput.value = draft?.session?.notes || ""; fitSessionNotes(notesInput); }
    // The head says where the session stands (#522, direction A): the day, the sets logged of the sets planned and the
    // exercises done, in place of a generic subtitle.
    const sub = $("#sessionSheetSub");
    if (sub && draft) {
      const ids = draft.exerciseOrder || [];
      let sets = 0, total = 0, exDone = 0;
      for (const id of ids) {
        const ex = draft.exercises[id]; if (!ex) continue;
        const done = ex.setOrder.filter(sid => ex.sets[sid]?.completion !== "pending").length;
        sets += done; total += ex.setOrder.length;
        if (ex.status !== "skipped" && ex.setOrder.length && done === ex.setOrder.length) exDone++;
      }
      sub.innerHTML = esc(t("session.sheet.summary", { day: dayLabel(draft.program?.dayLabel || ""), sets: "\u0001", n: exDone, m: ids.length }))
        .replace("\u0001", `<span class="session-sheet__sets">${esc(`${sets}/${total}`)}</span>`);
    }
    // Bodyweight is optional, but the lifts that count it say so beside the field rather than behind a disclosure.
    const bwNote = $("#sessionBodyweightNote");
    if (bwNote) {
      const names = sessionBodyweightLifts(draft);
      // Plain text: the note is set as text, so the names are listed in words, not as the Program view's markup.
      bwNote.textContent = names.length ? t("session.sheet.bodyweight_note", { names: host.WhyUi.whyList(names) }) : "";
      bwNote.classList.toggle("hidden", !names.length);
    }

    // Render Session map
    const mapEl = /** @type {HTMLElement | null} */ ($("#sessionMap"));
    if (mapEl && draft) {
      const order = draft.exerciseOrder || [];
      // The lift Focus is on wears the ink rule, so the map reads against the page behind the sheet.
      const currentId = draft.session?.selectedExerciseId || "";
      const rows = order.map((exId, idx) => {
        const ex = draft.exercises[exId];
        if (!ex) return "";
        const doneCount = ex.setOrder.filter(sid => ex.sets[sid]?.completion !== "pending").length;
        const totalCount = ex.setOrder.length;
        const isSkipped = ex.status === "skipped";
        const isComplete = doneCount === totalCount && totalCount > 0 && !isSkipped;
        const isCurrent = exId === currentId;
        const statusText = `${doneCount}/${totalCount}`;
        // The state is a mark and, for the lift Focus is on and a skipped one, a word: never colour alone (#522).
        const state = isSkipped ? "skipped" : isComplete ? "complete" : isCurrent ? "current" : "pending";
        const note = isSkipped ? t(ex.skipReason === "trim" ? "log.trimmed" : "log.skipped") : isCurrent ? t("session.sheet.now") : "";
        // Reorder as the editor does (UI kit, owner 2026-10-24): drag the grip, or long-press the row (or its menu, the
        // keyboard path) for Move up and Move down. The ↑ ↓ buttons are gone.
        const name = exerciseDisplayName(ex);
        return `<div class="session-map__row${isCurrent ? " is-current" : ""}" data-session-map-ex="${esc(exId)}" data-context-row="${esc(exId)}"${isCurrent ? ' aria-current="true"' : ""}>` +
          `<button type="button" class="session-map__jump" data-session-map-jump="${esc(exId)}">` +
          `<span class="session-map__mark is-${state}" aria-hidden="true"></span>` +
          `<span class="session-map__name">${esc(name)}${note ? `<span class="session-map__note">${esc(note)}</span>` : ""}</span>` +
          `<span class="session-map__status ${isComplete ? "is-complete" : isSkipped ? "is-skipped" : ""}">${esc(statusText)}</span>` +
          `</button>` +
          `<button type="button" class="native-row-menu visually-hidden" data-row-menu="${esc(exId)}" data-session-row-menu="${esc(exId)}" aria-haspopup="menu" aria-label="${esc(t("program.editor.more"))}: ${esc(name)}"><span class="icon-mask icon-mask--overflow" aria-hidden="true"></span></button>` +
          `<button type="button" class="session-map__grip" data-session-drag="${esc(exId)}" data-sheet-hold aria-label="${esc(t("session.sheet.drag_aria", { name }))}"${order.length < 2 ? " disabled" : ""}>` +
          `<span class="icon-mask icon-mask--grip" aria-hidden="true"></span></button>` +
          `</div>`;
      }).filter(Boolean);
      mapEl.innerHTML = rows.join("");
      (/** @type {HTMLElement[]} */ ($$("#sessionMap [data-session-map-ex]"))).forEach(b => b.onclick = (e) => {
        if ((/** @type {Element} */ (e.target)).closest("[data-session-drag], [data-row-menu]")) return;
        const exId = /** @type {string} */ (b.dataset.sessionMapEx);
        closeSessionSheet().then(() => {
          if (host.activeWorkoutDraft?.exercises[exId]?.status === "skipped") { openExActionsSheet(exId); return; }
          const focusWindow = /** @type {Window & { __repforgeFocus?: { list(): { id: string }[] | null, to(index: number): void } }} */ (window);
          if (focusWindow.__repforgeFocus) {
            const list = focusWindow.__repforgeFocus.list() || [];
            const idx = list.findIndex(item => item.id === exId);
            if (idx >= 0) focusWindow.__repforgeFocus.to(idx);
          }
        });
      });
      (/** @type {HTMLButtonElement[]} */ ($$("#sessionMap [data-session-row-menu]"))).forEach(button => button.onclick = (e) => {
        e.stopPropagation();
        sessionRowContext(/** @type {HTMLElement | null} */ (button.closest("[data-context-row]")), button);
      });
      mountSessionSorting(mapEl);
    }

    // Reopening or repainting the sheet cancels an unconfirmed early finish.
    host.WorkoutSession.cancelEarlyFinish();
    const earlyPrompt = $("#sessionEarlyPrompt");
    if (earlyPrompt) earlyPrompt.classList.add("hidden");
    $("#sessionEarlyReason")?.classList.add("hidden");
    const earlyBtn = $("#sessionEarlyFinish");
    if (earlyBtn) earlyBtn.classList.remove("hidden");
    const earlyMsg = $("#sessionEarlyMsg");
    if (earlyMsg) {
      earlyMsg.classList.remove("is-error");
      earlyMsg.textContent = t("session.sheet.early_prompt");
    }
    closeAbandonPrompt();
  }

  /** @param {SessionSheetDraft | null} draft @param {readonly SessionEarlyFinishRow[] | null} rows */
  function renderEarlyFinishOmissions(draft,rows){
    const host=$("#sessionEarlyOmissions");
    if(!host)return;
    if(!draft||!rows){host.textContent=t("session.sheet.early_invalid");return}
    const included=new Set(rows.map(row=>`${row.exerciseId}_${row.set}`));
    // The set numbers ride in the sentence as a token so they can be set in Mono.
    host.innerHTML=draft.exerciseOrder.map(id=>{
      const exercise=draft.exercises[id];
      const omitted=exercise.setOrder.filter(setId=>!included.has(`${id}_${exercise.sets[setId].ordinal}`));
      if(!omitted.length)return"";
      const sets=omitted.map(setId=>exercise.sets[setId].ordinal).join(", ");
      return `<li>${esc(t("session.sheet.omitted",{name:exerciseDisplayName(exercise),sets:"\u0000"})).replace("\u0000",`<span class="session-early-sets">${esc(sets)}</span>`)}</li>`;
    }).join("");
  }

  /** @param {Element} earlyBtn @param {boolean} restReason */
  function showEarlyFinishPrompt(earlyBtn,restReason){
    $("#sessionEarlyReason")?.classList.toggle("hidden",!restReason);
    const earlyMsg=$("#sessionEarlyMsg");
    if(earlyMsg){earlyMsg.classList.remove("is-error");earlyMsg.textContent=t("session.sheet.early_prompt")}
    const earlyPrompt=$("#sessionEarlyPrompt");if(earlyPrompt)earlyPrompt.classList.remove("hidden");
    earlyBtn.classList.add("hidden");
    $("#sessionAbandon")?.classList.add("hidden");
    // The pressed control is now hidden: the lifter lands on the choice it asks for, with the whole question in view
    // (it opens at the end of the scroll, #522).
    earlyPrompt?.scrollIntoView({block:"nearest"});
    focusRoute("#sessionEarlyConfirm");
  }

  function hideEarlyFinishPrompt(){
    $("#sessionEarlyReason")?.classList.add("hidden");
    const earlyPrompt=$("#sessionEarlyPrompt");if(earlyPrompt)earlyPrompt.classList.add("hidden");
    const earlyBtn=$("#sessionEarlyFinish");if(earlyBtn)earlyBtn.classList.remove("hidden");
    $("#sessionAbandon")?.classList.remove("hidden");
    focusRoute("#sessionEarlyFinish");
  }

  function showEarlyFinishStaleMessage(){
    const earlyMsg=$("#sessionEarlyMsg");
    if(earlyMsg){earlyMsg.classList.add("is-error");earlyMsg.textContent=t("session.sheet.stale_error")}
  }

  const ABANDON_REASONS=Object.freeze(/** @type {const} */ (["time","recovery","pain","equipment","schedule","other"]));
  const ABANDON_REASON_LABELS=Object.freeze({time:"session.abandon.reason.time",recovery:"session.abandon.reason.recovery",
    pain:"session.abandon.reason.pain",equipment:"session.abandon.reason.equipment",schedule:"session.abandon.reason.schedule",
    other:"session.abandon.reason.other"});

  /** @param {string | null | undefined} selected @param {AbandonReasonSelection} selectReason */
  function renderAbandonReasons(selected, selectReason) {
    const host = $("#sessionAbandonReasons");
    if (!host) return;
    host.innerHTML = ABANDON_REASONS.map(reason => {
      const on = selected === reason;
      return `<button type="button" class="pchip${on?" is-active":""}" data-abandon-reason="${reason}" aria-pressed="${on}">${esc(t(ABANDON_REASON_LABELS[reason]))}</button>`;
    }).join("");
    (/** @type {NodeListOf<HTMLButtonElement>} */ (host.querySelectorAll("[data-abandon-reason]"))).forEach(button => button.onclick = () => {
      const reason = button.dataset.abandonReason;
      renderAbandonReasons(selectReason(reason), selectReason);
      (/** @type {HTMLButtonElement | null} */ (host.querySelector(`[data-abandon-reason="${reason}"]`)))?.focus();
    });
  }

  /** @param {string} from @param {string | null | undefined} selected @param {AbandonReasonSelection} selectReason */
  function showAbandonPrompt(from, selected, selectReason) {
    renderAbandonReasons(selected, selectReason);
    $("#sessionEarlyFinish")?.classList.add("hidden");
    $("#sessionEarlyPrompt")?.classList.add("hidden");
    $("#sessionAbandon")?.classList.add("hidden");
    const prompt = /** @type {HTMLElement | null} */ ($("#sessionAbandonPrompt"));
    if (prompt) {
      prompt.dataset.from = from;
      prompt.classList.remove("hidden");
      prompt.scrollIntoView({block:"nearest"});
    }
    // Keep training takes focus, so a stray Enter or Space cannot end a live workout.
    focusRoute("#sessionAbandonCancel");
  }

  function hideAbandonPrompt() {
    const prompt = /** @type {HTMLElement | null} */ ($("#sessionAbandonPrompt"));
    if (prompt) {
      prompt.classList.add("hidden");
      delete prompt.dataset.from;
    }
    $("#sessionAbandon")?.classList.remove("hidden");
  }

  function abandonPromptFromActions() {
    const prompt = /** @type {HTMLElement | null} */ ($("#sessionAbandonPrompt"));
    return prompt?.dataset.from === "actions";
  }

  function restoreAbandonOpener() {
    $("#sessionEarlyFinish")?.classList.remove("hidden");
    focusRoute("#sessionAbandon");
  }

  return Object.freeze({
    renderSessionSheet, syncSessionBodyweightUnit, fitSessionNotes, teardownSessionSorting, sessionRowContext,
    showAbandonPrompt, hideAbandonPrompt, abandonPromptFromActions, restoreAbandonOpener,
    renderEarlyFinishOmissions, showEarlyFinishPrompt, hideEarlyFinishPrompt, showEarlyFinishStaleMessage,
  });
});
