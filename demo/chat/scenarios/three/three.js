// demo/chat/scenarios/three/three.js
// Entry point of the 3D Copilot scenario: language catalogues, the four
// presentation axes, the editor shell (scene tree, viewport, inspector,
// timeline) and the scripted chat side panel. There is no backend: the chat
// timeline and every tool result are local.
//
// No three.js build exists on this machine, so the viewport is the Canvas 2D
// implementation in viewport.js; this file never loads an external library.

import { LANGUAGES } from "../../../languages.js";
import { WebUiComposer } from "../../../../src/rhosocial/webui/static/js/composer.js";
import { WebUiI18n } from "../../../../src/rhosocial/webui/static/js/i18n.js";
import { WebUiMenu } from "../../../../src/rhosocial/webui/static/js/menu.js";
import { ChatDemo } from "./chat-demo.js";
import { Inspector } from "./inspector.js";
import { SceneStore } from "./scene-store.js";
import { SceneTree } from "./scene-tree.js";
import { Timeline } from "./timeline.js";
import { Viewport } from "./viewport.js";

(() => {
  "use strict";

  // ---- i18n and presentation axes -----------------------------------------
  const i18n = new WebUiI18n({
    languages: LANGUAGES.map((language) => language.tag),
    defaultLanguage: "zh-CN",
  });
  const root = document.documentElement;
  const langSelect = document.getElementById("lang-select");
  const roleSelect = document.getElementById("role-select");
  const announcer = document.getElementById("editor-announcer");

  const announce = (text) => {
    announcer.textContent = "";
    window.setTimeout(() => {
      announcer.textContent = text;
    }, 30);
  };

  LANGUAGES.forEach(({ tag, dir, name }) => {
    const option = document.createElement("option");
    option.value = tag;
    option.dir = dir;
    option.textContent = name;
    langSelect.append(option);
  });

  const catalogs = new Map();

  const readCatalog = async (url) => {
    try {
      const response = await fetch(url, { cache: "no-store" });
      return response.ok ? await response.json() : {};
    } catch {
      return {};
    }
  };

  const loadCatalog = async (language) => {
    if (catalogs.has(language)) return catalogs.get(language);
    const [shared, chat, scenario] = await Promise.all([
      readCatalog(`/demo/locales/${language}.json`),
      readCatalog(`/demo/chat/locales/${language}.json`),
      readCatalog(`/demo/chat/scenarios/three/locales/${language}.json`),
    ]);
    const merged = { ...shared, ...chat, ...scenario };
    catalogs.set(language, merged);
    return merged;
  };

  const applyLanguage = async (language) => {
    if (!i18n.hasCatalog(i18n.defaultLanguage)) {
      i18n.setCatalog(i18n.defaultLanguage, await loadCatalog(i18n.defaultLanguage));
    }
    i18n.setCatalog(language, await loadCatalog(language));
    i18n.apply(language);
  };

  const toggleLinks = (prefix, selected) => {
    document.querySelectorAll(`link[id^="${prefix}-"]`).forEach((link) => {
      link.disabled = link.id !== `${prefix}-${selected}`;
    });
  };

  const syncSchemes = () => {
    const themeSelect = document.getElementById("theme-select");
    const schemeSelect = document.getElementById("scheme-select");
    const option = themeSelect.selectedOptions[0];
    const schemes = option && option.dataset.schemes ? option.dataset.schemes : "light dark";
    const supported = schemes.split(" ");
    Array.from(schemeSelect.options).forEach((item) => {
      item.disabled = item.value !== "auto" && !supported.includes(item.value);
    });
    if (schemeSelect.selectedOptions[0] && schemeSelect.selectedOptions[0].disabled) {
      schemeSelect.value = "auto";
    }
  };

  [
    { id: "theme-select", attribute: "data-theme", key: "chatdemo-theme", links: "theme" },
    { id: "scheme-select", attribute: "data-scheme", key: "chatdemo-scheme" },
    { id: "font-select", attribute: "data-font", key: "chatdemo-font", links: "font" },
    { id: "lang-select", attribute: "lang", key: "chatdemo-lang" },
  ].forEach(({ id, attribute, key, links }) => {
    const control = document.getElementById(id);
    if (!control) return;
    const stored = window.localStorage.getItem(key);
    if (stored !== null && Array.from(control.options).some((option) => option.value === stored)) {
      control.value = stored;
    }
    const apply = () => {
      root.setAttribute(attribute, control.value);
      if (links) toggleLinks(links, control.value);
      if (id === "theme-select") {
        const before = document.getElementById("scheme-select").value;
        syncSchemes();
        if (document.getElementById("scheme-select").value !== before) {
          document.getElementById("scheme-select").dispatchEvent(new Event("change"));
        }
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

  // ---- editor state -------------------------------------------------------
  const store = new SceneStore();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let viewport = null;
  let turntableAngle = 0;
  let turntableFrame = null;

  const timeline = new Timeline({
    root: document.getElementById("timeline"),
    store,
    i18n,
    announce,
    onChange: () => {
      if (viewport) viewport.render();
    },
  });

  viewport = new Viewport({
    canvas: document.getElementById("viewport-canvas"),
    store,
    getView: () => {
      const values = timeline.values();
      return { ...values, orbit: values.orbit + turntableAngle };
    },
  });

  new SceneTree({
    root: document.getElementById("scene-tree"),
    store,
    i18n,
  });
  new Inspector({
    root: document.getElementById("inspector"),
    store,
    i18n,
  });
  const chat = new ChatDemo({
    root: document.getElementById("chat-panel"),
    store,
    i18n,
    getRole: () => roleSelect.value,
    announce,
  });
  new WebUiComposer(document.getElementById("composer-input"), {
    form: document.getElementById("composer"),
    sendButton: document.getElementById("send-button"),
    references: document.getElementById("references"),
    i18n,
    onSend: (text) => chat.send(text),
  });

  // ---- version strip ------------------------------------------------------
  const versionBadge = document.getElementById("scene-version");
  const dirtyBadge = document.getElementById("scene-dirty");
  const commitButton = document.getElementById("commit-button");

  const renderVersion = () => {
    versionBadge.textContent = i18n.t("threejs.version", {
      version: i18n.number(store.version),
    });
    dirtyBadge.hidden = !store.dirty;
    commitButton.disabled = !store.dirty;
  };

  commitButton.addEventListener("click", () => {
    if (!store.dirty) return;
    const version = store.commit();
    announce(i18n.t("threejs.announce.commit", { version }));
  });

  // ---- text equivalents of the viewport -----------------------------------
  const description = document.getElementById("scene-description");
  const descriptionList = document.getElementById("scene-description-list");

  const renderDescription = () => {
    const summary = store.summary();
    const counts = i18n.t("threejs.description.counts", {
      objects: summary.objects,
      lights: summary.lights,
      fov: summary.fov,
    });
    const selected = summary.selected
      ? i18n.t("threejs.description.selected", { name: i18n.t(summary.selected.nameKey) })
      : "";
    description.textContent = [counts, selected].filter(Boolean).join(" ");
    descriptionList.replaceChildren(
      ...summary.entries.map((entry) => {
        const item = document.createElement("li");
        const kind = i18n.t(`threejs.kind.${entry.kind}`);
        item.textContent = entry.materialNameKey
          ? i18n.t("threejs.description.entryMaterial", {
              name: i18n.t(entry.nameKey),
              kind,
              material: i18n.t(entry.materialNameKey),
            })
          : i18n.t("threejs.description.entry", { name: i18n.t(entry.nameKey), kind });
        return item;
      })
    );
  };

  store.subscribe((current, reason) => {
    renderDescription();
    renderVersion();
    if (reason === "selection" && current.selectedNode()) {
      announce(
        i18n.t("threejs.announce.select", { name: i18n.t(current.selectedNode().nameKey) })
      );
    }
  });
  i18n.subscribe(() => {
    renderDescription();
    renderVersion();
  });
  renderDescription();
  renderVersion();

  // ---- viewport toolbar ---------------------------------------------------
  document.getElementById("focus-selected").addEventListener("click", () => {
    const item = document.querySelector(
      `[role="treeitem"][data-node="${store.selection.id}"]`
    );
    if (item) item.focus();
  });

  const snapshotButton = document.getElementById("snapshot-button");
  const snapshotFigure = document.getElementById("snapshot-figure");
  snapshotButton.addEventListener("click", () => {
    const url = viewport.snapshot();
    if (!url) return;
    const summary = store.summary();
    const image = document.getElementById("snapshot-image");
    image.src = url;
    image.alt = i18n.t("threejs.snapshot.alt", {
      objects: summary.objects,
      lights: summary.lights,
      fov: summary.fov,
    });
    document.getElementById("snapshot-download").href = url;
    snapshotFigure.hidden = false;
    announce(i18n.t("threejs.announce.snapshot"));
  });

  const turntable = document.getElementById("turntable-toggle");
  const spin = () => {
    turntableAngle = (turntableAngle + 0.5) % 360;
    viewport.render();
    turntableFrame = window.requestAnimationFrame(spin);
  };
  turntable.addEventListener("change", () => {
    if (turntable.checked && !reducedMotion.matches) {
      spin();
    } else if (turntableFrame !== null) {
      window.cancelAnimationFrame(turntableFrame);
      turntableFrame = null;
    }
  });
  if (reducedMotion.matches) {
    turntable.disabled = true;
  }

  // ---- editor shortcuts ---------------------------------------------------
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (
      target.closest &&
      target.closest("input, textarea, select, button, a, [contenteditable='true']")
    ) {
      return;
    }
    if (event.key === "[") {
      store.cycleSelection(-1);
      event.preventDefault();
    } else if (event.key === "]") {
      store.cycleSelection(1);
      event.preventDefault();
    } else if (event.key.toLowerCase() === "k") {
      timeline.addKeyframe();
      event.preventDefault();
    }
  });

  // ---- shared components --------------------------------------------------
  WebUiMenu.enhanceAll();
})();
