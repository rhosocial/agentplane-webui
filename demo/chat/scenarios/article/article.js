// demo/chat/scenarios/article/article.js
// Entry of the article-editing Copilot demo: loads the shared, chat-shell and
// scenario locale catalogues, wires the presentation axes, the role and the
// project picker, loads one article per project from the mock backend (with
// the static seed as fallback), and composes the block editor with the
// conversation timeline.

import { LANGUAGES } from "../../../languages.js";
import { WebUII18n } from "../../../../src/rhosocial/webui/static/js/i18n.js";
import { WebUIMenu } from "../../../../src/rhosocial/webui/static/js/menu.js";
import { WebUIProjectPicker } from "../../../../src/rhosocial/webui/static/js/project-picker.js";
import { WebUIShortcut } from "../../../../src/rhosocial/webui/static/js/shortcut.js";
import { WebUISplit } from "../../../../src/rhosocial/webui/static/js/split.js";
import { WebUITabs } from "../../../../src/rhosocial/webui/static/js/tabs.js";
import { WebUITooltip } from "../../../../src/rhosocial/webui/static/js/tooltip.js";
import { ProjectCatalog } from "./article-data.js";
import { ArticleApi } from "./article-api.js";
import { ArticleChat } from "./article-chat.js";
import { ArticleEditor } from "./article-editor.js";

class ArticleDemo {
  static CATALOGS = {
    shared: (tag) => `/demo/locales/${tag}.json`,
    chat: (tag) => `/demo/chat/locales/${tag}.json`,
    article: (tag) => `/demo/chat/scenarios/article/locales/${tag}.json`,
  };

  constructor() {
    this.i18n = new WebUII18n({
      languages: LANGUAGES.map((language) => language.tag),
      defaultLanguage: "zh-CN",
    });
    this.root = document.documentElement;
    this.catalogs = new Map();
    this.language = this.root.lang || "zh-CN";
    this.role = "author";
    this.api = new ArticleApi();
    this.tabs = null;
    this.editor = null;
    this.chat = null;
    this.picker = null;
    this.projectId = "quiet-web";
    this.projectLocale = "en";
  }

  async start() {
    this.buildLanguageOptions();
    const stored = window.localStorage.getItem("chatdemo-lang");
    if (stored) this.language = stored;
    await this.setLanguage(this.language, { persist: false });
    const seed = await this.resolveSeed(this.projectId, this.projectLocale);
    this.createSurfaces(seed);
    this.createProjectPicker();
    this.bindAxes();
    this.bindRole();
    this.enhance();
    this.bindShortcuts();
    if (!seed) this.editor.raise(this.i18n.t("article.load.error"));
  }

  // ---- projects and documents ---------------------------------------------
  // The backend answers first; the checked-in seeds keep the page usable when
  // the demo server is not running.
  async resolveSeed(projectId, locale) {
    const project = ProjectCatalog.find(projectId) || ProjectCatalog.first();
    const target = locale || project.locale;
    const remote = await this.api.document(project.id, target);
    // A backend from an older process may ignore the project parameter; only
    // trust a response that names the project actually asked for.
    if (remote && remote.project === project.id) {
      return { ...remote, remote: true, project: project.id };
    }
    return this.staticSeed(project, target);
  }

  async staticSeed(project, locale) {
    const read = async (url) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        return response.ok ? await response.json() : null;
      } catch {
        return null;
      }
    };
    if (project.document) {
      const document = await read(project.document);
      return document ? { ...document, project: project.id } : null;
    }
    const order = [locale, project.locale, ...project.locales];
    const tried = new Set();
    for (const tag of order) {
      if (!tag || tried.has(tag) || !ProjectCatalog.supports(project, tag)) continue;
      tried.add(tag);
      const document = await read(ProjectCatalog.staticDocument(project, tag));
      if (document) return { ...document, project: project.id };
    }
    return null;
  }

  emptySeed(projectId = this.projectId, locale = this.projectLocale) {
    return {
      project: projectId,
      title: "",
      locale,
      version: 0,
      revision: 0,
      blocks: [],
      variants: {},
      translations: {},
    };
  }

  projectOptions() {
    return ProjectCatalog.ALL.map((project) => ({
      id: project.id,
      label: this.i18n.t(project.labelKey),
      meta: this.i18n.t(project.metaKey),
    }));
  }

  createProjectPicker() {
    const select = document.getElementById("project-select");
    const badge = document.getElementById("project-meta");
    if (!select) return;
    this.picker = new WebUIProjectPicker(select, {
      projects: this.projectOptions(),
      badge,
      onChange: (project) => {
        if (project) void this.switchProject(project.id);
      },
    });
    select.value = this.projectId;
    this.picker.renderBadge();
  }

  async switchProject(projectId) {
    const project = ProjectCatalog.find(projectId);
    if (!project) return;
    await this.loadProject(project.id, { locale: project.locale });
  }

  async loadProject(projectId, { locale = null, announce = true, fallback = true } = {}) {
    const project = ProjectCatalog.find(projectId) || ProjectCatalog.first();
    const target = locale || project.locale;
    // Flush a pending autosave before the document state is replaced, so a
    // project or language switch never silently drops the last edits.
    if (this.editor.saveState === "dirty") {
      window.clearTimeout(this.editor.saveTimer);
      this.editor.saveTimer = null;
      await this.editor.save();
    }
    const seed = await this.resolveSeed(project.id, target);
    if (!seed && !fallback) return false;
    this.projectId = project.id;
    this.projectLocale = target;
    if (this.picker) {
      this.picker.select.value = project.id;
      this.picker.renderBadge();
    }
    if (seed) {
      this.editor.load(seed);
    } else {
      this.editor.load(this.emptySeed(project.id, target));
      this.editor.raise(this.i18n.t("article.project.failed"));
    }
    this.chat.reset();
    if (announce) {
      this.announce(
        this.i18n.t("article.project.loaded", {
          project: this.i18n.t(project.labelKey),
        })
      );
    }
    return Boolean(seed);
  }

  async switchContentLanguage(language) {
    const project = ProjectCatalog.find(this.projectId);
    if (!project || !ProjectCatalog.supports(project, language)) return;
    if (language === this.editor.documentLocale) return;
    await this.loadProject(project.id, { locale: language, announce: false, fallback: false });
  }

  // ---- language ------------------------------------------------------------
  buildLanguageOptions() {
    const select = document.getElementById("lang-select");
    LANGUAGES.forEach(({ tag, dir, name }) => {
      const option = document.createElement("option");
      option.value = tag;
      option.dir = dir;
      option.textContent = name;
      select.append(option);
    });
  }

  async readCatalog(tag) {
    if (this.catalogs.has(tag)) return this.catalogs.get(tag);
    const read = async (url) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        return response.ok ? await response.json() : {};
      } catch {
        return {};
      }
    };
    const [shared, chat, article] = await Promise.all([
      read(ArticleDemo.CATALOGS.shared(tag)),
      read(ArticleDemo.CATALOGS.chat(tag)),
      read(ArticleDemo.CATALOGS.article(tag)),
    ]);
    const merged = { ...shared, ...chat, ...article };
    this.catalogs.set(tag, merged);
    return merged;
  }

  async setLanguage(language, { persist = true } = {}) {
    this.language = language;
    for (const tag of [this.i18n.defaultLanguage, language]) {
      if (!this.i18n.hasCatalog(tag)) this.i18n.setCatalog(tag, await this.readCatalog(tag));
    }
    this.i18n.apply(language);
    const select = document.getElementById("lang-select");
    if (select) select.value = language;
    if (persist) window.localStorage.setItem("chatdemo-lang", language);
    if (this.picker) this.picker.setProjects(this.projectOptions());
    if (this.editor) this.editor.refresh();
    if (this.chat) this.chat.refresh();
  }

  // ---- presentation axes ---------------------------------------------------
  bindAxes() {
    this.bindSelect({
      id: "theme-select",
      attribute: "data-theme",
      key: "chatdemo-theme",
      links: "theme",
    });
    this.bindSelect({ id: "scheme-select", attribute: "data-scheme", key: "chatdemo-scheme" });
    this.bindSelect({
      id: "font-select",
      attribute: "data-font",
      key: "chatdemo-font",
      links: "font",
    });
    const language = document.getElementById("lang-select");
    language.value = this.language;
    language.addEventListener("change", () => void this.setLanguage(language.value));
  }

  bindSelect({ id, attribute, key, links = null }) {
    const control = document.getElementById(id);
    if (!control) return;
    const stored = window.localStorage.getItem(key);
    if (stored !== null && Array.from(control.options).some((option) => option.value === stored)) {
      control.value = stored;
    }
    const apply = () => {
      this.root.setAttribute(attribute, control.value);
      if (links) {
        document.querySelectorAll(`link[id^="${links}-"]`).forEach((link) => {
          link.disabled = link.id !== `${links}-${control.value}`;
        });
      }
      if (id === "theme-select") this.syncSchemes();
      if (id === "scheme-select" && control.selectedOptions[0].disabled) control.value = "auto";
      window.localStorage.setItem(key, control.value);
    };
    control.addEventListener("change", apply);
    apply();
  }

  syncSchemes() {
    const theme = document.getElementById("theme-select");
    const scheme = document.getElementById("scheme-select");
    if (!theme || !scheme) return;
    const option = theme.selectedOptions[0];
    const supported = (option && option.dataset.schemes ? option.dataset.schemes : "light dark")
      .split(" ");
    Array.from(scheme.options).forEach((item) => {
      item.disabled = item.value !== "auto" && !supported.includes(item.value);
    });
    if (scheme.selectedOptions[0] && scheme.selectedOptions[0].disabled) scheme.value = "auto";
  }

  bindRole() {
    const select = document.getElementById("role-select");
    if (!select) return;
    select.value = this.role;
    select.addEventListener("change", () => {
      this.role = select.value;
      if (this.chat) this.chat.setRole(this.role);
      this.announce(
        this.i18n.t("article.announce.role", { role: this.i18n.t(`article.role.${this.role}`) })
      );
    });
  }

  // ---- surfaces ------------------------------------------------------------
  createSurfaces(seed) {
    const byId = (id) => document.getElementById(id);
    this.editor = new ArticleEditor({
      i18n: this.i18n,
      live: byId("status-live"),
      alert: byId("alert-live"),
      api: this.api,
      seed: seed || this.emptySeed(),
      onContentLanguage: (language) => void this.switchContentLanguage(language),
      onAction: (action, selection) => {
        if (action === "discuss") this.chat.discuss(selection);
        else this.chat.act(action, selection);
      },
      onInspect: () => {
        if (!this.tabs) return;
        this.tabs.activate(1);
        const panel = byId("panel-inspector");
        if (panel) panel.focus();
      },
      elements: {
        doc: byId("doc"),
        canvas: byId("editor-canvas"),
        blocks: byId("doc-blocks"),
        outline: byId("outline-list"),
        menu: byId("selection-menu"),
        inspector: byId("inspector-body"),
        docTitle: byId("doc-title"),
        docStatus: byId("doc-status"),
        docLocale: byId("doc-locale"),
        docVersion: byId("doc-version"),
        docUpdated: byId("doc-updated"),
        docWords: byId("doc-words"),
        statusSection: byId("status-section"),
        statusWords: byId("status-words"),
        statusVersion: byId("status-version"),
        statusSave: byId("status-save"),
        saveReload: byId("save-reload"),
        metaTitle: byId("meta-title"),
        metaSlug: byId("meta-slug"),
        metaSummary: byId("meta-summary"),
        metaLanguage: byId("meta-language"),
        metaTags: byId("meta-tags"),
        metadataForm: byId("metadata-form"),
        historyList: byId("history-list"),
      },
    });
    this.chat = new ArticleChat({
      i18n: this.i18n,
      editor: this.editor,
      live: byId("status-live"),
      elements: {
        messages: byId("messages"),
        empty: byId("chat-empty"),
        status: byId("run-status"),
        form: byId("composer"),
        input: byId("composer-input"),
        send: byId("send-button"),
        stop: byId("stop-button"),
        references: byId("references"),
      },
    });
  }

  enhance() {
    WebUIMenu.enhanceAll();
    this.tabs = new WebUITabs(document.querySelector(".editor-rail > .tabs"));
    WebUIShortcut.enhanceAll();
    WebUITooltip.enhanceAll(document, { i18n: this.i18n });
    const shell = document.getElementById("article-main");
    const handle = document.getElementById("rail-resizer");
    if (!shell || !handle) return;
    new WebUISplit({
      root: shell,
      handle,
      storageKey: "article-rail-width",
      min: 300,
      max: 560,
      initial: 380,
    });
  }

  bindShortcuts() {
    document.addEventListener("keydown", (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === "j") {
        if (!this.editor || !this.chat) return;
        const selection = this.editor.menu.capture();
        if (!selection) return;
        event.preventDefault();
        this.chat.discuss(selection);
      } else if (key === "s") {
        if (!this.editor) return;
        event.preventDefault();
        void this.editor.save({ announce: true });
      }
    });
  }

  announce(message) {
    const live = document.getElementById("status-live");
    if (!live) return;
    live.textContent = "";
    window.setTimeout(() => {
      live.textContent = message;
    }, 30);
  }
}

new ArticleDemo().start();
