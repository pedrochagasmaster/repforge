(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) /** @type {{ RepForgeUnsupportedWorkoutGrammar?: typeof api }} */ (/** @type {unknown} */ (root)).RepForgeUnsupportedWorkoutGrammar = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CATEGORIES = Object.freeze([
    "supersets",
    "rest_times",
    "rir_rpe",
    "tempo",
    "warmups",
    "cardio",
    "progression_rules",
    "deload",
  ]);
  const CATEGORY_SET = new Set(CATEGORIES);

  /**
   * @param {unknown} sidecar
   * @param {Iterable<string>} allowedCategories
   * @returns {string[]}
   */
  function recognized(sidecar, allowedCategories) {
    if (!Array.isArray(sidecar)) return [];
    const allowed = new Set(allowedCategories);
    return sidecar.filter(/** @returns {item is string} */ (item) => typeof item === "string" && allowed.has(item));
  }

  /**
   * @param {unknown} sidecar
   * @returns {string[]}
   */
  function normalize(sidecar) {
    const found = new Set(recognized(sidecar, CATEGORIES));
    return CATEGORIES.filter(category => found.has(category));
  }

  /**
   * @param {unknown} sidecar
   * @param {Iterable<string>} displayCategories
   * @returns {string[]}
   */
  function recognizedForDisplay(sidecar, displayCategories) {
    return recognized(sidecar, displayCategories);
  }

  return Object.freeze({ CATEGORIES, normalize, recognizedForDisplay });
});
