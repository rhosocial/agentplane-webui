// demo/chat/scenarios/article/article.js
// Entry of the article-editing Copilot demo: loads the shared, chat-shell and
// scenario locale catalogues, wires the presentation axes and the role, and
// composes the editor work surface with the conversation timeline.

import { LANGUAGES } from "../../../languages.js";
import { WebUiI18n } from "../../../../src/rhosocial/webui/static/js/i18n.js";
import { WebUiMenu } from "../../../../src/rhosocial/webui/static/js/menu.js";
import { WebUiShortcut } from "../../../../src/rhosocial/webui/static/js/shortcut.js";
import { WebUiSplit } from "../../../../src/rhosocial/webui/static/js/split.js";
import { WebUiTabs } from "../../../../src/rhosocial/webui/static/js/tabs.js";
import { ArticleChat } from "./article-chat.js";
import { ArticleEditor } from "./article-editor.js";

class ArticleDemo {
  static CATALOGS = {
    shared: (tag) => `/demo/locales/${tag}.json`,
    chat: (tag) => `/demo/chat/locales/${tag}.json`,
    article: (tag) => `/demo/chat/scenarios/article/locales/${tag}.json`,
  };

  constructor() {
    this.i18n = new WebUiI18n({
      languages: LANGUAGES.map((language) => language.tag),
      defaultLanguage: "zh-CN",
    });
    this.root = document.documentElement;
    this.catalogs = new Map();
    this.language = this.root.lang || "zh-CN";
    this.role = "author";
    this.editor = null;
    this.chat = null;
  }

  async start() {
    this.buildLanguageOptions();
    const stored = window.localStorage.getItem("chatdemo-lang");
    if (stored) this.language = stored;
    await this.setLanguage(this.language, { persist: false });
    this.createSurfaces();
    this.bindAxes();
    this.bindRole();
    this.enhance();
    this.bindShortcuts();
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
  createSurfaces() {
    const byId = (id) => document.getElementById(id);
    this.editor = new ArticleEditor({
      i18n: this.i18n,
      live: byId("status-live"),
      onAction: (action, selection) => {
        if (action === "discuss") this.chat.discuss(selection);
        else this.chat.act(action, selection);
      },
      elements: {
        doc: byId("doc"),
        canvas: byId("editor-canvas"),
        outline: byId("outline-list"),
        menu: byId("selection-menu"),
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
    WebUiMenu.enhanceAll();
    WebUiTabs.enhanceAll();
    WebUiShortcut.enhanceAll();
    const shell = document.getElementById("article-main");
    const handle = document.getElementById("rail-resizer");
    if (!shell || !handle) return;
    new WebUiSplit({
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
      if (!mod || event.key.toLowerCase() !== "j" || !this.editor || !this.chat) return;
      const selection = this.editor.menu.capture();
      if (!selection) return;
      event.preventDefault();
      this.chat.discuss(selection);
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
