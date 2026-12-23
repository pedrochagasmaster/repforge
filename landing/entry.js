(() => {
  const template = document.querySelector("#app-shell");
  const params = new URLSearchParams(location.search);
  const intent = params.get("start");
  const language = params.get("lang");
  let started = false;

  function hasIncomingLink() {
    return location.hash.startsWith("#r=") || new URLSearchParams(location.hash.slice(1)).has("setup");
  }

  function hasLocalState() {
    try {
      for (let index = 0; index < localStorage.length; index++) {
        if (localStorage.key(index)?.startsWith("repforge_")) return true;
      }
      return document.cookie.split(";").some((cookie) =>
        /^repforge_(?:setup|transfer)_v1=/.test(cookie.trimStart()));
    } catch {
      return true;
    }
  }

  // The localStorage replica may be missing while IndexedDB still contains
  // recoverable state. Browsers that cannot enumerate databases boot the app.
  async function mightHaveReplica() {
    try {
      const databases = await indexedDB.databases();
      return databases.some(({ name }) => name === "repforge" || name === "repforge_transfer_credentials_v1");
    } catch {
      return true;
    }
  }

  function startApp() {
    if (started) return;
    started = true;
    window.removeEventListener("hashchange", handleHash);
    if ((intent === "build" || intent === "track") && !hasIncomingLink()) {
      document.documentElement.dataset.publicEntryIntent = intent;
      if (language === "pt" || language === "en") {
        document.documentElement.dataset.publicEntryLanguage = language;
      }
    }
    const app = template.content.cloneNode(true);
    const head = app.querySelector("#app-shell-head").content;
    app.querySelector("#app-shell-head").remove();
    const scripts = [...head.querySelectorAll("script"), ...app.querySelectorAll("script")];
    scripts.forEach((script) => script.remove());
    document.documentElement.dataset.theme = "light";
    document.querySelector('meta[name="theme-color"]').content = "#F4F2EF";
    document.body.classList.remove("public-landing");
    document.body.replaceChildren(app);
    document.head.append(head);
    for (const source of scripts) {
      const script = document.createElement("script");
      for (const attr of source.attributes) script.setAttribute(attr.name, attr.value);
      script.async = false;
      script.textContent = source.textContent;
      document.head.append(script);
    }
  }

  function handleHash() {
    if (hasIncomingLink()) startApp();
  }

  window.addEventListener("hashchange", handleHash);
  if (intent === "build" || intent === "track" || hasIncomingLink() ||
      navigator.standalone === true || matchMedia("(display-mode: standalone)").matches || hasLocalState()) {
    startApp();
  } else {
    void mightHaveReplica().then((hasReplica) => { if (hasReplica) startApp(); });
  }
})();
