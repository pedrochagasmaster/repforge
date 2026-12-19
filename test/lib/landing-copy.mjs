// Mark each translation for one synchronous render and read the marks in the
// requested surface. This includes text inserted by shared rendering helpers.
export function readLandingCopy(page, selector, times = []) {
  return page.evaluate(({ selector, times }) => {
    const i18n = window.RepForgeI18n;
    const translate = i18n.t;
    const requests = [], observed = new Set();
    const sample = () => {
      const root = document.querySelector(selector);
      for (const match of root.outerHTML.matchAll(/\uE100(\d+)\uE101/g)) observed.add(requests[+match[1]]);
      return [...root.querySelectorAll("[data-i18n], [data-feature-fill]")]
        .map(node => node.dataset.i18n ?? node.dataset.featureFill);
    };
    i18n.t = (key, vars) => {
      const index = requests.push(key) - 1;
      return `${translate(key, vars)}\uE100${index}\uE101`;
    };
    try {
      window.openFirstRun();
      const marked = sample();
      for (const time of times) {
        window.__repforgeLandingSeek(time);
        sample();
      }
      return { rendered: [...observed], marked };
    } finally {
      i18n.t = translate;
      window.openFirstRun();
      if (times.length) window.__repforgeLandingSeek(null);
    }
  }, { selector, times });
}
