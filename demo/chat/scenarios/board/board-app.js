// demo/chat/scenarios/board/board-app.js
// Entry of the two three-column board pages. The page kind comes from
// <body data-board-page="a|b">: page A puts the conversation in the middle and
// the board on the right; page B swaps them. Everything else is shared: the
// topic rail, the store, the board view and the scripted conversation.

import { LANGUAGES } from "../../../languages.js";
import { WebUIDialog } from "../../../../src/rhosocial/webui/static/js/dialog.js";
import { WebUII18n } from "../../../../src/rhosocial/webui/static/js/i18n.js";
import { WebUIMenu } from "../../../../src/rhosocial/webui/static/js/menu.js";
import { WebUIShortcut } from "../../../../src/rhosocial/webui/static/js/shortcut.js";
import { WebUISplit } from "../../../../src/rhosocial/webui/static/js/split.js";
import { WebUITooltip } from "../../../../src/rhosocial/webui/static/js/tooltip.js";
import { enhanceSchemeToggle } from "../../scheme-toggle.js";
import { BoardStore } from "./board-store.js";
import { BoardChat } from "./board-chat.js";
import { BoardView, taskTitle, topicTitle } from "./board-view.js";
import {
  ArtifactEditor,
  ArtifactTree,
  artifactTitle,
  artifactType,
} from "./board-artifacts.js";
import { ContentSurfaces } from "./board-surfaces.js";

class BoardDemo {
  static BOARD_LANGUAGES = ["en", "zh-CN"];

  static CATALOGS = {
    shared: (tag) => `/demo/locales/${tag}.json`,
    chat: (tag) => `/demo/chat/locales/${tag}.json`,
    board: (tag) => `/demo/chat/scenarios/board/locales/${tag}.json`,
  };

  constructor() {
    this.i18n = new WebUII18n({
      languages: LANGUAGES.map((language) => language.tag),
      defaultLanguage: "zh-CN",
    });
    this.root = document.documentElement;
    this.catalogs = new Map();
    this.language = this.root.lang || "zh-CN";
    this.mode = document.body.dataset.boardPage === "b" ? "b" : "a";
    this.store = null;
    this.view = null;
    this.chat = null;
    this.surfaces = null;
    this.artifactTree = null;
    this.artifactEditor = null;
    this.search = null;
    this.searchIndex = 0;
    this.searchEntries = [];
    this.railCollapsed = false;
  }

  async start() {
    this.buildLanguageOptions();
    const stored = window.localStorage.getItem("chatdemo-lang");
    if (stored) this.language = stored;
    await this.setLanguage(this.language, { persist: false });
    this.createSurfaces();
    this.bindAxes();
    this.bindLanguage();
    this.bindOrg();
    this.bindRail();
    this.bindNewTopic();
    this.bindSearch();
    this.bindShortcuts();
    this.enhance();
    this.applyRail(this.railCollapsed, { persist: false });
  }

  // ---- language ------------------------------------------------------------
  buildLanguageOptions() {
    const select = document.getElementById("lang-select");
    if (!select) return;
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
    // The board scenario ships en and zh-CN only; other languages keep their
    // shared and chat catalogues and fall back to zh-CN for board strings.
    const hasBoard = BoardDemo.BOARD_LANGUAGES.includes(tag);
    const [shared, chat, board] = await Promise.all([
      read(BoardDemo.CATALOGS.shared(tag)),
      read(BoardDemo.CATALOGS.chat(tag)),
      hasBoard ? read(BoardDemo.CATALOGS.board(tag)) : Promise.resolve({}),
    ]);
    const merged = { ...shared, ...chat, ...board };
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
    if (this.view) this.view.refresh();
    if (this.surfaces) this.surfaces.refresh();
    if (this.artifactTree) this.artifactTree.refresh();
    if (this.artifactEditor) this.artifactEditor.refresh();
    if (this.chat) this.chat.refresh();
    if (this.railToggle) this.updateRailToggle();
    if (this.search && this.search.isOpen) this.renderSearch();
  }

  bindLanguage() {
    const select = document.getElementById("lang-select");
    if (!select) return;
    select.value = this.language;
    select.addEventListener("change", () => void this.setLanguage(select.value));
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
      if (id === "scheme-select" && control.selectedOptions[0] && control.selectedOptions[0].disabled) {
        control.value = "auto";
      }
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
    const supported = (option && option.dataset.schemes ? option.dataset.schemes : "light dark").split(" ");
    Array.from(scheme.options).forEach((item) => {
      item.disabled = item.value !== "auto" && !supported.includes(item.value);
    });
    if (scheme.selectedOptions[0] && scheme.selectedOptions[0].disabled) scheme.value = "auto";
  }

  // ---- surfaces ------------------------------------------------------------
  createSurfaces() {
    const byId = (id) => document.getElementById(id);
    this.statusLive = byId("status-live");
    this.store = new BoardStore();
    this.view = new BoardView({
      store: this.store,
      i18n: this.i18n,
      mode: this.mode,
      elements: {
        topicsPinned: byId("topic-list-pinned"),
        topicsRecent: byId("topic-list-recent"),
        pinnedSection: byId("pinned-section"),
        recentSection: byId("recent-section"),
        boardGroups: byId("board-groups"),
        boardEmpty: byId("board-empty"),
        selectHint: byId("board-select-hint"),
        addTaskForm: byId("add-task-form"),
        addTaskInput: byId("add-task-input"),
        addTaskToggle: byId("add-task-toggle"),
        addTaskCancel: byId("add-task-cancel"),
        scopeButtons: Array.from(document.querySelectorAll(".scope-button")),
        statusLive: this.statusLive,
      },
    });
    if (this.mode === "a") {
      this.surfaces = new ContentSurfaces({
        store: this.store,
        i18n: this.i18n,
        elements: {
          tabs: byId("surface-tabs"),
          title: byId("board-title"),
          meta: byId("board-meta"),
          eyebrow: byId("board-eyebrow"),
          addTaskToggle: byId("add-task-toggle"),
          panels: {
            board: byId("surface-board"),
            diff: byId("surface-diff"),
            chart: byId("surface-chart"),
            preview: byId("surface-preview"),
          },
        },
      });
    } else {
      this.artifactTree = new ArtifactTree({
        store: this.store,
        i18n: this.i18n,
        live: this.statusLive,
        elements: { root: byId("artifact-tree") },
      });
      this.artifactEditor = new ArtifactEditor({
        store: this.store,
        i18n: this.i18n,
        live: this.statusLive,
        elements: {
          panel: byId("board-panel"),
          eyebrow: byId("board-eyebrow"),
          title: byId("board-title"),
          meta: byId("board-meta"),
          workspace: byId("board-workspace"),
          surface: byId("artifact-surface"),
          addTaskToggle: byId("add-task-toggle"),
          deleteButton: byId("delete-artifact"),
        },
      });
    }
    this.chat = new BoardChat({
      i18n: this.i18n,
      store: this.store,
      mode: this.mode,
      live: this.statusLive,
      elements: {
        title: byId("conversation-title"),
        context: byId("chat-context"),
        messages: byId("messages"),
        empty: byId("chat-empty"),
        status: byId("run-status"),
        form: byId("composer"),
        input: byId("composer-input"),
        send: byId("send-button"),
        stop: byId("stop-button"),
        references: byId("references"),
        presets: byId("composer-presets"),
      },
    });
  }

  enhance() {
    enhanceSchemeToggle(this.i18n);
    WebUIMenu.enhanceAll();
    WebUIShortcut.enhanceAll();
    WebUITooltip.enhanceAll(document, { i18n: this.i18n });
    WebUIDialog.enhanceAll();
    const shell = document.querySelector(".board-shell");
    const resizer = document.getElementById("board-resizer");
    if (shell && resizer) {
      new WebUISplit({
        root: shell,
        handle: resizer,
        storageKey: `board-${this.mode}-width`,
        min: this.mode === "a" ? 320 : 300,
        max: this.mode === "a" ? 640 : 560,
        initial: this.mode === "a" ? 420 : 400,
      });
    }
  }

  // ---- rail, organisation and topics --------------------------------------
  bindOrg() {
    const select = document.getElementById("org-select");
    if (!select) return;
    select.value = this.store.orgId;
    select.addEventListener("change", () => {
      const org = select.value;
      this.store.setOrg(org);
      const option = select.selectedOptions[0];
      this.announce(this.i18n.t("board.announce.org", { org: option ? option.textContent : org }));
    });
  }

  bindRail() {
    this.app = document.getElementById("board-app");
    this.rail = document.getElementById("board-rail");
    this.railToggle = document.getElementById("rail-toggle");
    this.railCollapsed = window.localStorage.getItem("board-rail-collapsed") === "1";
    if (!this.railToggle) return;
    this.railToggle.removeAttribute("data-i18n-aria-label");
    this.railToggle.removeAttribute("data-i18n-title");
    this.railToggle.addEventListener("click", () => {
      this.applyRail(!this.railCollapsed);
    });
    this.updateRailToggle();
  }

  applyRail(collapsed, { persist = true } = {}) {
    this.railCollapsed = collapsed;
    if (this.app) this.app.dataset.rail = collapsed ? "collapsed" : "expanded";
    if (this.rail) {
      if (collapsed) this.rail.setAttribute("inert", "");
      else this.rail.removeAttribute("inert");
    }
    if (this.railToggle) {
      this.railToggle.setAttribute("aria-expanded", String(!collapsed));
      this.updateRailToggle();
    }
    if (persist) window.localStorage.setItem("board-rail-collapsed", collapsed ? "1" : "0");
  }

  updateRailToggle() {
    if (!this.railToggle) return;
    const key = this.railCollapsed ? "board.rail.expand" : "board.rail.collapse";
    const label = this.i18n.t(key);
    this.railToggle.setAttribute("aria-label", label);
    this.railToggle.title = label;
  }

  bindNewTopic() {
    const button = document.getElementById("new-topic");
    if (button) {
      button.addEventListener("click", () => {
        const topic = this.store.addTopic({ title: null });
        this.announce(
          this.i18n.t("board.announce.topic", { topic: topicTitle(topic, this.i18n) })
        );
        const input = document.getElementById("add-task-input");
        if (input) input.blur();
      });
    }
    const artifactButton = document.getElementById("new-artifact");
    if (!artifactButton) return;
    artifactButton.addEventListener("click", () => {
      const artifact = this.store.createArticle({ source: "board" });
      this.announce(
        this.i18n.t("board.announce.artifactCreated", {
          artifact: artifactTitle(artifact, this.i18n),
        })
      );
    });
  }

  // ---- topic search --------------------------------------------------------
  bindSearch() {
    const dialog = document.getElementById("topic-search-dialog");
    const input = document.getElementById("topic-search-input");
    const trigger = document.getElementById("topic-search-trigger");
    if (!dialog || !input) return;
    this.search = new WebUIDialog(dialog);
    this.searchInput = input;
    this.searchList = document.getElementById("topic-search-list");
    this.searchEmpty = document.getElementById("topic-search-empty");
    const open = () => {
      input.value = "";
      this.searchIndex = 0;
      this.renderSearch();
      input.setAttribute("aria-expanded", "true");
      this.search.open(trigger || document.activeElement);
    };
    if (trigger) trigger.addEventListener("click", open);
    input.addEventListener("input", () => {
      this.searchIndex = 0;
      this.renderSearch();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        this.moveSearch(1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        this.moveSearch(-1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        const entry = this.searchEntries[this.searchIndex];
        if (entry) this.chooseSearch(entry);
      }
    });
    dialog.addEventListener("close", () => {
      if (!this.searchInput) return;
      this.searchInput.setAttribute("aria-expanded", "false");
      this.searchInput.removeAttribute("aria-activedescendant");
    });
  }

  searchCandidates() {
    const query = (this.searchInput ? this.searchInput.value : "").trim().toLowerCase();
    const entries = [];
    if (this.mode === "b") {
      this.store.artifacts.forEach((artifact) => {
        const title = artifactTitle(artifact, this.i18n);
        const typeLabel = this.i18n.t(artifactType(artifact).labelKey);
        const haystack = `${title} ${typeLabel} ${artifact.status}`.toLowerCase();
        if (!query || haystack.includes(query)) {
          entries.push({
            kind: "artifact",
            id: artifact.id,
            title,
            meta: `${typeLabel} · v${artifact.version}`,
            current: artifact.id === this.store.activeArtifactId,
          });
        }
        if (!query || artifact.type !== "board") return;
        const topic = this.store.topics.find((item) => item.id === artifact.topicId);
        if (!topic) return;
        topic.tasks.forEach((task) => {
          const name = taskTitle(task, this.i18n);
          if (!name.toLowerCase().includes(query) && !`#${task.id}`.includes(query)) return;
          entries.push({
            kind: "task",
            id: String(task.id),
            artifactId: artifact.id,
            title: `#${task.id} ${name}`,
            meta: title,
            current:
              artifact.id === this.store.activeArtifactId &&
              task.id === this.store.selectedTaskId,
          });
        });
      });
      return entries;
    }
    this.store.topics.forEach((topic) => {
      const title = topicTitle(topic, this.i18n);
      if (!query || title.toLowerCase().includes(query)) {
        entries.push({
          kind: "topic",
          id: topic.id,
          title,
          meta: this.i18n.t("board.topic.meta", {
            count: this.store.scopedTasks(topic, "all").length,
          }),
          current: topic.id === this.store.activeTopicId,
        });
      }
      if (!query) return;
      topic.tasks.forEach((task) => {
        const name = taskTitle(task, this.i18n);
        if (!name.toLowerCase().includes(query) && !`#${task.id}`.includes(query)) return;
        entries.push({
          kind: "task",
          id: String(task.id),
          title: `#${task.id} ${name}`,
          meta: topicTitle(topic, this.i18n),
          current: task.id === this.store.selectedTaskId,
        });
      });
    });
    return entries;
  }

  renderSearch() {
    if (!this.searchList) return;
    this.searchEntries = this.searchCandidates();
    if (this.searchIndex >= this.searchEntries.length) {
      this.searchIndex = Math.max(0, this.searchEntries.length - 1);
    }
    this.searchList.replaceChildren(
      ...this.searchEntries.map((entry, index) => {
        const item = document.createElement("li");
        item.className = "search-option";
        item.id = `board-search-option-${index}`;
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(index === this.searchIndex));
        if (entry.current) item.setAttribute("aria-current", "true");
        item.dataset.kind = entry.kind;
        item.dataset.id = entry.id;
        const title = document.createElement("span");
        title.className = "search-option__title";
        title.textContent = entry.title;
        const meta = document.createElement("span");
        meta.className = "search-option__meta";
        meta.textContent = entry.meta;
        item.append(title, meta);
        if (entry.current) {
          const current = document.createElement("span");
          current.className = "search-option__current";
          current.textContent = this.i18n.t("board.search.current");
          item.append(current);
        }
        item.addEventListener("click", () => this.chooseSearch(entry));
        return item;
      })
    );
    if (this.searchEmpty) {
      this.searchEmpty.hidden = this.searchEntries.length > 0;
      this.searchEmpty.textContent = this.i18n.t(
        this.mode === "b" ? "board.search.artifacts.empty" : "board.search.empty"
      );
    }
    if (this.searchInput) {
      const active = this.searchList.querySelector('[aria-selected="true"]');
      if (active) {
        this.searchInput.setAttribute("aria-activedescendant", active.id);
        active.scrollIntoView({ block: "nearest" });
      } else {
        this.searchInput.removeAttribute("aria-activedescendant");
      }
    }
  }

  moveSearch(delta) {
    const count = this.searchEntries.length;
    if (!count) return;
    this.searchIndex = (this.searchIndex + delta + count) % count;
    this.renderSearch();
  }

  chooseSearch(entry) {
    if (!entry) return;
    if (entry.kind === "topic") {
      this.store.setTopic(entry.id);
      this.announce(
        this.i18n.t("board.announce.topic", { topic: topicTitle(this.store.activeTopic, this.i18n) })
      );
    } else if (entry.kind === "artifact") {
      this.store.setArtifact(entry.id);
      this.announce(
        this.i18n.t("board.announce.artifact", {
          artifact: artifactTitle(this.store.activeArtifact, this.i18n),
        })
      );
    } else {
      if (this.mode === "b" && entry.artifactId) this.store.setArtifact(entry.artifactId);
      this.store.focusTask(Number(entry.id));
    }
    if (this.search) this.search.close();
  }

  // ---- keyboard shortcuts --------------------------------------------------
  bindShortcuts() {
    document.addEventListener("keydown", (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        const trigger = document.getElementById("topic-search-trigger");
        if (trigger) trigger.click();
      } else if (key === "b") {
        event.preventDefault();
        this.applyRail(!this.railCollapsed);
      }
    });
  }

  announce(message) {
    if (!this.statusLive) return;
    this.statusLive.textContent = "";
    window.setTimeout(() => {
      this.statusLive.textContent = message;
    }, 30);
  }
}

new BoardDemo().start();
