// demo/demo.js
// Scenario gallery behaviour: tabs, presentation switchers and a scripted
// chat stream. No backend and no model call -- the stream is a timer over a
// fixed script so the demo stays deterministic and offline.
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

  // ---- presentation axes --------------------------------------------------
  const root = document.documentElement;
  const axes = [
    { id: "theme-select", attribute: "data-theme", key: "webui-demo-theme" },
    { id: "font-select", attribute: "data-font", key: "webui-demo-font" },
    { id: "lang-select", attribute: "lang", key: "webui-demo-lang" },
  ];

  axes.forEach(({ id, attribute, key }) => {
    const control = document.getElementById(id);
    if (!control) return;
    const stored = window.localStorage.getItem(key);
    if (stored !== null) control.value = stored;
    const apply = () => {
      root.setAttribute(attribute, control.value);
      if (id === "lang-select") {
        const option = control.selectedOptions[0];
        root.setAttribute("dir", option && option.dir ? option.dir : "ltr");
      }
      window.localStorage.setItem(key, control.value);
    };
    control.addEventListener("change", apply);
    apply();
  });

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
  let timer = null;
  let position = 0;

  const renderArtifact = () => {
    if (!artifactBody) return;
    const key = versionSelect ? versionSelect.value.split(" ")[0] : "v3";
    artifactBody.textContent = VERSIONS[key] || VERSIONS.v3;
  };

  const stop = () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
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

  function startChat() {
    if (timer !== null || !textNode) return;
    position = 0;
    textNode.textContent = "";
    if (stopButton) stopButton.hidden = false;
    if (sendButton) sendButton.hidden = true;
    timer = window.setInterval(tick, 24);
    renderArtifact();
  }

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
