/* Exercise Actions sheet presentation (Plan 088 W9). */
(function (root, create) {
  root.TauriferExerciseActionsUi = Object.freeze({ create });
})(window, /** @param {ExerciseActionsHost} host */ function create(host) {
  "use strict";
  const {
    $, t, tp, exerciseDisplayName, sessionExercise, muscleListLabel,
    last, previousSetsLine, focusCanAddSet, exerciseActionIcon,
  } = host;

  /** @param {string} exId @param {ExerciseActionsDraftExercise} draftEx @param {ExerciseActionsProgramExercise | null | undefined} progEx */
  function renderHeader(exId, draftEx, progEx) {
    // A substituted exercise is named for what is being performed; the original rides in the line under it.
    const shownName = draftEx.substitution?.replacement
      ? exerciseDisplayName(draftEx.substitution.replacement)
      : draftEx.displayName ? exerciseDisplayName(draftEx)
        : progEx ? exerciseDisplayName(sessionExercise(progEx)) : exId;
    const movement=draftEx.substitution?.replacement || draftEx;
    const movementId=movement.libraryId || movement.movementId || movement.programmed?.movementId || movement.sourceExerciseId;
    const hasMark=(draftEx.discomfort || []).some(observation=>observation.exerciseId===movementId);
    $("#exActionDiscomfortStatus")?.classList.toggle("hidden",!hasMark);
    $("#exActionDiscomfortBtn")?.setAttribute("aria-pressed",String(hasMark));
    const nameEl = $("#exActionsName");
    if (nameEl) nameEl.textContent = shownName;

    // Under the name: what it stands in for when substituted, then the muscles and the set count.
    const subEl = $("#exActionsSub");
    if (subEl) {
      const primary = draftEx.programmed?.primary || progEx?.primary || "";
      const setsTotal = draftEx.setOrder.length;
      const lines = [];
      const original = draftEx.substitution?.original ? exerciseDisplayName(draftEx.substitution.original) : "";
      if (original) lines.push(t("log.substitute_for", { name: original }));
      lines.push((primary ? muscleListLabel(primary) + " · " : "") + `${setsTotal} ${tp(setsTotal, "set")}`);
      subEl.replaceChildren(...lines.map(line => {
        const row = document.createElement("span");
        row.className = "exactions__sub-line";
        row.textContent = line;
        return row;
      }));
    }

    // Setup notes
    const setupTextEl = $("#exActionsSetupText");
    const setupText = draftEx.programmed?.notes || progEx?.notes || "";
    if (setupTextEl) {
      setupTextEl.textContent = setupText;
    }

    /** @type {HTMLElement} */ ($("#exActionsSetupSection")).hidden=!setupText;

    // Repeat last session
    const repeatBtn = /** @type {HTMLButtonElement | null} */ ($("#exActionRepeatBtn"));
    const repeatHint = $("#exActionRepeatHint");
    const prevSets = progEx ? last(sessionExercise(progEx)) : [];
    if (repeatBtn) {
      if (prevSets.length > 0) {
        repeatBtn.disabled = false;
        if (repeatHint) repeatHint.textContent = t("today.sub.before", { sets: previousSetsLine(prevSets) });
      } else {
        repeatBtn.disabled = true;
        if (repeatHint) repeatHint.textContent = t("ex.actions.no_history");
      }
    }

    // One more working set, while the lift is in today's session and under the cap.
    const addSetBtn = /** @type {HTMLButtonElement | null} */ ($("#exActionAddSet"));
    if (addSetBtn) addSetBtn.disabled = !focusCanAddSet(exId);

    // Substitution
    const substBtn = $("#exActionSubstBtn");
    const restoreOrigBtn = $("#exActionRestoreOrigBtn");
    const isSubstituted = !!draftEx.substitution;
    const substLabel = substBtn?.querySelector(".exactions__act-text > span");
    if (substLabel) substLabel.textContent = t(isSubstituted ? "ex.actions.change_substitution" : "ex.actions.substitute");
    if (restoreOrigBtn) restoreOrigBtn.classList.toggle("hidden", !isSubstituted);

    $("#exActionDiscomfortBtn .icon-mask")?.remove();
    /** @type {HTMLElement} */ ($("#exActionDiscomfortBtn")).insertAdjacentHTML("afterbegin",exerciseActionIcon("alert"));
  }

  /** @param {Pick<ExerciseActionsDraftExercise, "status" | "skipReason">} draftEx */
  function renderStatus(draftEx) {
    // Skip / restore exercise
    const skipLabel = $("#exActionSkipLabel");
    const isSkipped = draftEx.status === "skipped";
    if (skipLabel) skipLabel.textContent = t(isSkipped ? "ex.actions.restore" : "ex.actions.skip");
    // A skipped exercise says so in its status group, not only in the changed button label.
    const statusEl = $("#exActionsStatus");
    if (statusEl) {
      statusEl.classList.toggle("hidden", !isSkipped);
      // A lift Trim set aside says Trimmed here too, as the hidden bar and Session details do (owner, 2026-11-04).
      statusEl.textContent = t(isSkipped && draftEx.skipReason === "trim" ? "log.trimmed" : "log.skipped");
    }
  }

  return Object.freeze({ renderHeader, renderStatus });
});
