import { WebUiCopy } from "../src/rhosocial/webui/static/js/copy.js";
import { WebUiDialog } from "../src/rhosocial/webui/static/js/dialog.js";
import { WebUiDisclosure } from "../src/rhosocial/webui/static/js/disclosure.js";
import { WebUiI18n } from "../src/rhosocial/webui/static/js/i18n.js";
import { WebUiMenu } from "../src/rhosocial/webui/static/js/menu.js";
import { WebUiPagination } from "../src/rhosocial/webui/static/js/pagination.js";
import { WebUiShortcut } from "../src/rhosocial/webui/static/js/shortcut.js";
import { WebUiTabs } from "../src/rhosocial/webui/static/js/tabs.js";
import { WebUiToast } from "../src/rhosocial/webui/static/js/toast.js";
import { WebUiTooltip } from "../src/rhosocial/webui/static/js/tooltip.js";

// demo/demo.js
// Scenario gallery behaviour. Every user-visible string is named by a key in
// the markup and translated by WebUiI18n; the conversation demo is configured
// by chat-script.json (message keys) and the locale catalogues (text), so its
// content changes without touching this module. The demo server streams the
// same configured answer over SSE; without it the page replays it locally.
(() => {
  "use strict";

  // Endonyms are data: a language names itself the same way in every locale.
  const LANGUAGES = [
    { tag: "zh-CN", dir: "ltr", name: "简体中文" },
    { tag: "en", dir: "ltr", name: "English" },
    { tag: "ja", dir: "ltr", name: "日本語" },
    { tag: "de", dir: "ltr", name: "Deutsch" },
    { tag: "fr", dir: "ltr", name: "Français" },
    { tag: "ko", dir: "ltr", name: "한국어" },
    { tag: "pt", dir: "ltr", name: "Português" },
    { tag: "nl", dir: "ltr", name: "Nederlands" },
    { tag: "it", dir: "ltr", name: "Italiano" },
    { tag: "ru", dir: "ltr", name: "Русский" },
    { tag: "es", dir: "ltr", name: "Español" },
    { tag: "tr", dir: "ltr", name: "Türkçe" },
    { tag: "el", dir: "ltr", name: "Ελληνικά" },
    { tag: "ar", dir: "rtl", name: "العربية" },
    { tag: "hi", dir: "ltr", name: "हिन्दी" },
    { tag: "id", dir: "ltr", name: "Bahasa Indonesia" },
    { tag: "vi", dir: "ltr", name: "Tiếng Việt" },
    { tag: "pl", dir: "ltr", name: "Polski" },
    { tag: "th", dir: "ltr", name: "ไทย" },
    { tag: "uk", dir: "ltr", name: "Українська" },
    { tag: "fa", dir: "rtl", name: "فارسی" },
    { tag: "bn", dir: "ltr", name: "বাংলা" },
    { tag: "ro", dir: "ltr", name: "Română" },
    { tag: "cs", dir: "ltr", name: "Čeština" },
  ];

  // ---- i18n ---------------------------------------------------------------
  const i18n = new WebUiI18n({
    languages: LANGUAGES.map((language) => language.tag),
    defaultLanguage: "zh-CN",
  });

  const langSelect = document.getElementById("lang-select");
  LANGUAGES.forEach(({ tag, dir, name }) => {
    if (!langSelect) return;
    const option = document.createElement("option");
    option.value = tag;
    option.dir = dir;
    option.textContent = name;
    langSelect.append(option);
  });

  const applyLanguage = async (language) => {
    if (!i18n.hasCatalog(language)) {
      await i18n.load(language, `locales/${language}.json`);
    }
    i18n.apply(language);
  };

  // ---- configurable conversation demo -------------------------------------
  // chat-script.json names the keys; the locale catalogues hold the text.
  let script = { message: { answer: [] }, artifact: { versions: [] } };
  const scriptReady = fetch("chat-script.json")
    .then((response) => (response.ok ? response.json() : script))
    .then((value) => {
      script = value;
      renderVersionOptions();
      return script;
    })
    .catch(() => script);

  const answerText = () =>
    (script.message && script.message.answer ? script.message.answer : [])
      .map((key) => i18n.t(key))
      .join("\n\n");

  const versions = () => (script.artifact && script.artifact.versions ? script.artifact.versions : []);

  // ---- presentation axes --------------------------------------------------
  const root = document.documentElement;
  const themeSelect = document.getElementById("theme-select");
  const schemeSelect = document.getElementById("scheme-select");

  const toggleLinks = (prefix, selected) => {
    document.querySelectorAll(`link[id^="${prefix}-"]`).forEach((link) => {
      link.disabled = link.id !== `${prefix}-${selected}`;
    });
  };

  // A dark-only theme must not offer light: disable unsupported schemes and
  // fall back to auto, mirroring what WebUiPreferences.resolve does server side.
  const syncSchemes = () => {
    if (!schemeSelect) return;
    const option = themeSelect ? themeSelect.selectedOptions[0] : null;
    const supported = (option && option.dataset.schemes ? option.dataset.schemes : "light dark").split(" ");
    Array.from(schemeSelect.options).forEach((item) => {
      item.disabled = item.value !== "auto" && !supported.includes(item.value);
    });
    const current = schemeSelect.selectedOptions[0];
    if (current && current.disabled) schemeSelect.value = "auto";
  };

  const axes = [
    { id: "theme-select", attribute: "data-theme", key: "webui-demo-theme", links: "theme" },
    { id: "scheme-select", attribute: "data-scheme", key: "webui-demo-scheme" },
    { id: "font-select", attribute: "data-font", key: "webui-demo-font", links: "font" },
    { id: "lang-select", attribute: "lang", key: "webui-demo-lang" },
  ];

  axes.forEach(({ id, attribute, key, links }) => {
    const control = document.getElementById(id);
    if (!control) return;
    const stored = window.localStorage.getItem(key);
    const known = Array.from(control.options).some((option) => option.value === stored);
    if (stored !== null && known) control.value = stored;
    const apply = () => {
      root.setAttribute(attribute, control.value);
      if (links) toggleLinks(links, control.value);
      if (id === "theme-select" && schemeSelect) {
        const before = schemeSelect.value;
        syncSchemes();
        if (schemeSelect.value !== before) schemeSelect.dispatchEvent(new Event("change"));
      }
      if (id === "lang-select") {
        const option = control.selectedOptions[0];
        root.setAttribute("dir", option && option.dir ? option.dir : "ltr");
        void applyLanguage(control.value);
      }
      window.localStorage.setItem(key, control.value);
    };
    control.addEventListener("change", apply);
    apply();
  });

  // ---- pagination ---------------------------------------------------------
  const paginationRoot = document.getElementById("executions-pagination");
  if (paginationRoot) {
    new WebUiPagination({
      root: paginationRoot,
      i18n,
      total: 42,
      pageSize: 3,
      pages: 14,
      beforeChange: (page, control) => {
        control.setBusy(true);
        window.setTimeout(() => {
          control.setBusy(false);
          control.setPage(page);
        }, 800);
      },
    });
  }

  // ---- chat stream --------------------------------------------------------
  const textNode = document.getElementById("assistant-text");
  const artifactBody = document.getElementById("artifact-body");
  const artifact = document.getElementById("artifact");
  const versionSelect = document.getElementById("artifact-version");
  const sendButton = document.getElementById("send-button");
  const stopButton = document.getElementById("stop-button");
  const chatStatus = document.getElementById("chat-status");
  let timer = null;
  let source = null;
  let position = 0;
  let streamed = "";
  let statusKey = "";

  const setStatus = (key) => {
    statusKey = key;
    if (chatStatus) chatStatus.textContent = key ? i18n.t(key) : "";
  };

  const renderVersionOptions = () => {
    if (!versionSelect) return;
    const current = versionSelect.value;
    versionSelect.replaceChildren(
      ...versions().map(({ id, label }) => {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = i18n.t(label);
        return option;
      })
    );
    const known = Array.from(versionSelect.options).some((option) => option.value === current);
    if (known) versionSelect.value = current;
  };

  const renderArtifact = () => {
    if (!artifactBody) return;
    const list = versions();
    const selected =
      list.find(({ id }) => id === (versionSelect ? versionSelect.value : "")) || list[0];
    artifactBody.textContent = selected
      ? i18n.t(selected.content)
      : i18n.t("chat.artifact.generating");
  };

  const stop = () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    if (source !== null) {
      source.close();
      source = null;
    }
    if (stopButton) stopButton.hidden = true;
    if (sendButton) sendButton.hidden = false;
  };

  const tick = () => {
    if (!textNode) return;
    position += 3;
    textNode.textContent = streamed.slice(0, position);
    if (position >= streamed.length) {
      textNode.textContent = streamed;
      stop();
    }
  };

  const startSimulation = () => {
    if (timer !== null || !textNode) return;
    streamed = answerText();
    position = 0;
    timer = window.setInterval(tick, 24);
  };

  // The SSE backend is optional: the demo server serves /demo/stream, a plain
  // static server does not, and the page falls back to the local simulation.
  const backendAvailable = async () => {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 800);
      const response = await fetch("health", { signal: controller.signal });
      window.clearTimeout(timeout);
      return response.ok;
    } catch {
      return false;
    }
  };

  const connectStream = async () => {
    if (!window.EventSource || !(await backendAvailable())) return false;
    let received = false;
    source = new EventSource(`stream?lang=${encodeURIComponent(i18n.current)}`);
    source.addEventListener("delta", (event) => {
      received = true;
      if (textNode) textNode.textContent += JSON.parse(event.data).delta;
    });
    source.addEventListener("artifact", (event) => {
      const data = JSON.parse(event.data);
      if (versionSelect && data.version) versionSelect.value = data.version;
      renderArtifact();
    });
    source.addEventListener("done", () => stop());
    source.onerror = () => {
      const hadData = received;
      stop();
      if (!hadData) {
        setStatus("chat.status.local");
        startSimulation();
      }
    };
    return true;
  };

  const startChat = async () => {
    if (timer !== null || source !== null || !textNode) return;
    await scriptReady;
    position = 0;
    textNode.textContent = "";
    if (stopButton) stopButton.hidden = false;
    if (sendButton) sendButton.hidden = true;
    renderVersionOptions();
    renderArtifact();
    if (await connectStream()) {
      setStatus("chat.status.backend");
      return;
    }
    setStatus("chat.status.local");
    startSimulation();
  };

  if (sendButton) {
    sendButton.addEventListener("click", () => {
      stop();
      void startChat();
    });
  }
  if (stopButton) stopButton.addEventListener("click", stop);
  if (versionSelect) versionSelect.addEventListener("change", renderArtifact);
  if (artifact) {
    const close = document.getElementById("artifact-close");
    if (close) close.addEventListener("click", () => { artifact.hidden = true; });
  }
  if (artifactBody) artifactBody.textContent = i18n.t("chat.artifact.generating");

  // A language change re-renders everything this module generated.
  i18n.subscribe(() => {
    if (statusKey) setStatus(statusKey);
    renderVersionOptions();
    renderArtifact();
    if (textNode && textNode.textContent && timer === null && source === null) {
      textNode.textContent = answerText();
    }
  });

  // ---- native form controls ----------------------------------------------
  const colour = document.getElementById("demo-color");
  const hex = document.getElementById("demo-hex");
  if (colour && hex) {
    colour.addEventListener("input", () => { hex.value = colour.value; });
    hex.addEventListener("input", () => {
      if (/^#[0-9a-f]{6}$/i.test(hex.value)) colour.value = hex.value;
    });
  }

  const range = document.getElementById("demo-range");
  const rangeValue = document.getElementById("demo-range-value");
  if (range && rangeValue) {
    range.addEventListener("input", () => {
      rangeValue.textContent = i18n.number(Number(range.value));
    });
  }

  // ---- shared interactive components --------------------------------------
  WebUiDisclosure.enhanceAll();
  WebUiTooltip.enhanceAll(document, { i18n });
  WebUiMenu.enhanceAll();
  WebUiDialog.enhanceAll();
  WebUiCopy.enhanceAll();
  WebUiTabs.enhanceAll();
  WebUiShortcut.enhanceAll();

  const toasts = new WebUiToast(null, { i18n });
  const toastButton = document.getElementById("demo-toast");
  if (toastButton) {
    toastButton.addEventListener("click", () => {
      toasts.show(i18n.t("components.toast.dynamic"), { variant: "ok" });
    });
  }

  // The scenario switcher is the same tab pattern, with a side effect.
  const scenario = document.querySelector(".demo-tabs");
  const scenarioTabs = scenario ? Array.from(scenario.querySelectorAll("[role='tab']")) : [];
  if (scenario && scenarioTabs.length) {
    new WebUiTabs(scenario, {
      onActivate: (index) => {
        if (scenarioTabs[index].id === "tab-chat") void startChat();
      },
    });
  }
})();
