/* Trainer site, before the first paint: the theme the trainer chose (or the system's), so the page never flashes
 * the other one. Reads only the site's own preference; writes nothing. */
(function trainerSiteTheme(root) {
  "use strict";
  let theme = "system";
  try {
    const prefs = JSON.parse(root.localStorage.getItem("taurifer_studio_prefs_v1") || "null");
    if (prefs && ["light", "dark", "system"].includes(prefs.theme)) theme = prefs.theme;
  } catch { /* no preference */ }
  let dark = theme === "dark";
  if (theme === "system") { try { dark = root.matchMedia("(prefers-color-scheme: dark)").matches; } catch { dark = false; } }
  root.document.documentElement.dataset.theme = dark ? "dark" : "light";
  root.document.documentElement.classList.add("ts");
})(window);
