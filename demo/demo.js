import { WebUiI18n } from "../src/rhosocial/webui/static/js/i18n.js";

// demo/demo.js
// Scenario gallery behaviour: tabs, presentation switchers and the chat
// stream. The demo server streams a scripted answer over SSE; without it the
// page falls back to a local timer over the same script. No model call.
(() => {
  "use strict";

  // ---- scenario tabs ------------------------------------------------------
  const tabs = Array.from(document.querySelectorAll(".demo-tabs [role='tab']"));
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")));

  const activate = (index) => {
    tabs.forEach((tab, position) => {
      const selected = position === index;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panels[position].hidden = !selected;
    });
    if (tabs[index].id === "tab-chat") startChat();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => activate(index));
    tab.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") activate((index + 1) % tabs.length);
      if (event.key === "ArrowLeft") activate((index - 1 + tabs.length) % tabs.length);
    });
  });

  // ---- language catalogs --------------------------------------------------
  const i18n = new WebUiI18n({
    languages: [
      "zh-CN", "en", "ja", "de", "fr", "ko", "pt", "nl", "it", "ru", "es", "tr",
      "el", "ar", "hi", "id", "vi", "pl", "th", "uk", "fa", "bn", "ro", "cs",
    ],
    defaultLanguage: "zh-CN",
  });
  i18n.collect();

  const applyLanguage = async (lang) => {
    if (lang !== "zh-CN" && !i18n.hasCatalog(lang)) {
      await i18n.load(lang, `locales/${lang}.json`);
    }
    i18n.apply(lang);
  };

  // ---- presentation axes --------------------------------------------------
  const root = document.documentElement;
  const toggleLinks = (prefix, selected) => {
    document.querySelectorAll(`link[id^="${prefix}-"]`).forEach((link) => {
      link.disabled = link.id !== `${prefix}-${selected}`;
    });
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

  // ---- pagination with a busy state ---------------------------------------
  const pageState = { page: 1, pages: 14, size: 3, total: 42 };
  const pageStatus = document.getElementById("page-status");
  const prevPage = document.getElementById("prev-page");
  const nextPage = document.getElementById("next-page");

  const renderPage = () => {
    if (!pageStatus || !prevPage || !nextPage) return;
    const first = (pageState.page - 1) * pageState.size + 1;
    const last = Math.min(pageState.page * pageState.size, pageState.total);
    pageStatus.textContent = `显示 ${first}–${last} / 共 ${pageState.total} 条`;
    prevPage.disabled = pageState.page === 1;
    nextPage.disabled = pageState.page === pageState.pages;
  };

  const turnPage = (button, delta) => {
    if (!button || button.classList.contains("is-busy")) return;
    button.classList.add("is-busy");
    button.setAttribute("aria-busy", "true");
    if (prevPage) prevPage.disabled = true;
    if (nextPage) nextPage.disabled = true;
    if (pageStatus) pageStatus.textContent = "正在加载…";
    window.setTimeout(() => {
      pageState.page = Math.min(Math.max(1, pageState.page + delta), pageState.pages);
      button.classList.remove("is-busy");
      button.removeAttribute("aria-busy");
      renderPage();
    }, 800);
  };

  if (nextPage) nextPage.addEventListener("click", () => turnPage(nextPage, 1));
  if (prevPage) prevPage.addEventListener("click", () => turnPage(prevPage, -1));
  renderPage();

  // ---- scripted chat stream ----------------------------------------------
  const ANSWER = `合并重叠区间的做法是：先按起点排序，再依次扫描，当前区间的起点不超过已合并区间的终点时就合并，否则追加新区间。

def merge_intervals(intervals):
    if not intervals:
        return []
    intervals.sort(key=lambda item: item[0])
    merged = [list(intervals[0])]
    for start, end in intervals[1:]:
        if start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return merged

时间复杂度 O(n log n)，主要来自排序；空间 O(n)。`;

  const VERSIONS = {
    v1: "# 初版：未处理空输入\nmerged = [intervals[0]]",
    v2: "# 加入空输入保护\nif not intervals:\n    return []",
    v3: ANSWER.slice(ANSWER.indexOf("def merge_intervals")),
  };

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

  const renderArtifact = () => {
    if (!artifactBody) return;
    const key = versionSelect ? versionSelect.value.split(" ")[0] : "v3";
    artifactBody.textContent = VERSIONS[key] || VERSIONS.v3;
  };

  const setStatus = (text) => {
    if (chatStatus) chatStatus.textContent = text;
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
    textNode.textContent = ANSWER.slice(0, position);
    if (position >= ANSWER.length) {
      textNode.textContent = ANSWER;
      stop();
    }
  };

  const startSimulation = () => {
    if (timer !== null || !textNode) return;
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
    source = new EventSource("stream");
    source.addEventListener("delta", (event) => {
      received = true;
      if (textNode) textNode.textContent += JSON.parse(event.data).delta;
    });
    source.addEventListener("artifact", (event) => {
      VERSIONS.v3 = JSON.parse(event.data).code;
      if (versionSelect) versionSelect.value = "v3（最新）";
      renderArtifact();
    });
    source.addEventListener("done", () => stop());
    source.onerror = () => {
      const hadData = received;
      stop();
      if (!hadData) {
        setStatus("演示后端未运行：使用本地模拟");
        startSimulation();
      }
    };
    return true;
  };

  const startChat = async () => {
    if (timer !== null || source !== null || !textNode) return;
    position = 0;
    textNode.textContent = "";
    if (stopButton) stopButton.hidden = false;
    if (sendButton) sendButton.hidden = true;
    renderArtifact();
    if (await connectStream()) {
      setStatus("演示后端已连接：SSE 流式输出");
      return;
    }
    setStatus("演示后端未运行：使用本地模拟");
    startSimulation();
  };

  if (sendButton) {
    sendButton.addEventListener("click", () => {
      stop();
      startChat();
    });
  }
  if (stopButton) stopButton.addEventListener("click", stop);
  if (versionSelect) versionSelect.addEventListener("change", renderArtifact);
  if (artifact) {
    const close = document.getElementById("artifact-close");
    if (close) close.addEventListener("click", () => { artifact.hidden = true; });
  }

  if (!tabs[0]) activate(0);
})();
