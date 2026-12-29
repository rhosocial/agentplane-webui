// demo/chat/scenarios/slides/slides.js
// Bootstrap of the slides Copilot demo: the presentation axes, the deck
// model and view, the scripted conversation, the composer, the confirmation
// dialog and the shell toggles. The deck loads from and saves to the scenario
// mock service when it is running, and every action goes through DeckModel so
// undo always works; without the service the page keeps its local fixture.

import { LANGUAGES } from "../../../languages.js";
import { WebUIComposer } from "../../../../src/rhosocial/webui/static/js/composer.js";
import { WebUIDialog } from "../../../../src/rhosocial/webui/static/js/dialog.js";
import { WebUII18n } from "../../../../src/rhosocial/webui/static/js/i18n.js";
import { WebUIMenu } from "../../../../src/rhosocial/webui/static/js/menu.js";
import { WebUIProjectPicker } from "../../../../src/rhosocial/webui/static/js/project-picker.js";
import { WebUISplit } from "../../../../src/rhosocial/webui/static/js/split.js";
import { WebUITabs } from "../../../../src/rhosocial/webui/static/js/tabs.js";
import { WebUITooltip } from "../../../../src/rhosocial/webui/static/js/tooltip.js";
import { SlidesApi } from "./api.js";
import { ChatTimeline } from "./chat.js";
import { DeckModel, DeckView } from "./deck.js";

class SlidesApp {
  constructor({ i18n }) {
    this.i18n = i18n;
    this.api = new SlidesApi();
    this.backend = true;
    this.savedAt = null;
    this.shell = document.getElementById("deck-main");
    this.saveTimer = 0;
    this.saveToken = 0;
    this.saveChain = Promise.resolve();
    this.pendingDeleteId = null;
    this.project = "components";
    this.projectRequest = 0;
    this.model = new DeckModel({ deck: this.buildDeck() });
    this.restructure = {
      moves: [{ id: "s4", toIndex: 1 }],
      retitles: [
        { id: "s2", key: "slide.s2.title.new" },
        { id: "s3", key: "slide.s3.title.new" },
      ],
    };
    this.buildView();
    this.buildChat();
    this.buildComposer();
    this.buildCommands();
    this.buildDialog();
    this.buildTopbar();
    this.model.subscribe((reason) => this.onModelChange(reason));
    this.i18n.subscribe(() => this.onLanguage());
    this.applyRole(document.getElementById("role-select").value);
  }

  get t() {
    return (key, params = {}) => this.i18n.t(key, params);
  }

  get deck() {
    return this.model.deck;
  }

  // ---- initial deck -------------------------------------------------------
  buildDeck() {
    const t = this.t;
    return {
      id: "deck-q4",
      title: t("deck.title"),
      subtitle: t("deck.subtitle"),
      version: 3,
      locale: this.i18n.current,
      dir: "ltr",
      theme: "aurora",
      selectedId: "s2",
      slides: [
        {
          id: "s1",
          layout: "title",
          title: t("slide.s1.title"),
          subtitle: t("slide.s1.subtitle"),
          body: "",
          notes: "",
          dir: "ltr",
        },
        {
          id: "s2",
          layout: "bullets",
          title: t("slide.s2.title"),
          subtitle: "",
          body: [t("slide.s2.b1"), t("slide.s2.b2"), t("slide.s2.b3")].join("\n"),
          notes: t("slide.s2.notes"),
          dir: "ltr",
        },
        {
          id: "s3",
          layout: "split",
          title: t("slide.s3.title"),
          subtitle: "",
          body: [t("slide.s3.b1"), t("slide.s3.b2")].join("\n"),
          notes: t("slide.s3.notes"),
          dir: "ltr",
        },
        {
          id: "s4",
          layout: "quote",
          title: t("slide.s4.quote"),
          subtitle: t("slide.s4.attribution"),
          body: "",
          notes: "",
          dir: "ltr",
        },
        {
          id: "s5",
          layout: "closing",
          title: t("slide.s5.title"),
          subtitle: t("slide.s5.subtitle"),
          body: "",
          notes: "",
          dir: "ltr",
        },
      ],
    };
  }

  // ---- view ---------------------------------------------------------------
  buildView() {
    const byId = (id) => document.getElementById(id);
    this.tabs = new WebUITabs(document.querySelector("[data-tabs]"));
    this.view = new DeckView({
      model: this.model,
      i18n: this.i18n,
      shell: this.shell,
      elements: {
        title: byId("deck-title"),
        version: byId("deck-version"),
        save: byId("deck-save"),
        undo: byId("deck-undo"),
        redo: byId("deck-redo"),
        count: byId("filmstrip-count"),
        filmstrip: byId("filmstrip"),
        frame: byId("slide-frame"),
        meta: byId("stage-meta"),
        notesInput: byId("notes-input"),
        notesToggle: byId("notes-toggle"),
        inspNotes: byId("insp-notes"),
        inspTitle: byId("insp-title"),
        inspSubtitle: byId("insp-subtitle"),
        inspBody: byId("insp-body"),
        inspImage: byId("insp-image"),
        titleLabel: byId("insp-title-label"),
        subtitleLabel: byId("insp-subtitle-label"),
        contentFields: Array.from(document.querySelectorAll("#panel-content .field")),
        layoutRadios: Array.from(document.querySelectorAll('input[name="slide-layout"]')),
        dirButtons: Array.from(document.querySelectorAll("[data-dir]")),
        themeRadios: Array.from(document.querySelectorAll('input[name="deck-theme"]')),
        order: byId("deck-order"),
        contrast: byId("deck-contrast"),
        lang: byId("deck-lang"),
        live: byId("deck-live"),
        inspector: byId("deck-inspector"),
        chatToggle: byId("chat-toggle"),
        inspectorToggle: byId("inspector-toggle"),
        add: byId("slide-add"),
        duplicate: byId("slide-duplicate"),
        up: byId("slide-up"),
        down: byId("slide-down"),
        delete: byId("slide-delete"),
      },
      actions: {
        select: (id) => this.model.select(id),
        selectByIndex: (index) => this.selectByIndex(index),
        editField: (field, value) => this.editField(field, value),
        editNotes: (value) => this.editNotes(value),
        setLayout: (layout) => this.setLayout(layout),
        setDir: (dir) => this.setDir(dir),
        setTheme: (theme) => this.model.setTheme(theme),
        move: (index, delta) => this.move(index, delta),
        moveTo: (id, index) => this.moveTo(id, index),
        revealField: (field) => this.revealField(field),
        focusStage: () => this.focusStage(),
        requestDelete: () => this.requestDelete(),
        undo: () => this.model.undo(),
        redo: () => this.model.redo(),
        save: () => this.save(),
      },
    });
    byId("slide-add").addEventListener("click", () => this.addSlide());
    byId("slide-duplicate").addEventListener("click", () => this.duplicateSlide());
    byId("slide-up").addEventListener("click", () => this.move(this.model.selectedIndex, -1));
    byId("slide-down").addEventListener("click", () => this.move(this.model.selectedIndex, 1));
    byId("slide-delete").addEventListener("click", () => this.requestDelete());
    byId("deck-undo").addEventListener("click", () => this.model.undo());
    byId("deck-redo").addEventListener("click", () => this.model.redo());
  }

  // ---- chat ---------------------------------------------------------------
  buildChat() {
    this.chat = new ChatTimeline({
      i18n: this.i18n,
      list: document.getElementById("chat-messages"),
      model: this.model,
      restructure: this.restructure,
      deleteTargetId: "s5",
      actions: {
        propose: () => this.propose(),
        applyProposal: (proposal) => this.applyProposal(proposal),
        rejectProposal: (proposal) => this.rejectProposal(proposal),
        deleteSlide: (id) => this.deleteSlide(id),
        announce: (key, params) => this.view.announce(key, params),
      },
    });
  }

  buildComposer() {
    this.composer = new WebUIComposer(document.getElementById("composer-input"), {
      form: document.getElementById("composer"),
      sendButton: document.getElementById("send-button"),
      references: document.getElementById("references"),
      i18n: this.i18n,
      onSend: (text) => {
        this.chat.send(text);
        window.setTimeout(() => this.syncReferences(), 0);
      },
    });
    document.getElementById("scope-select").addEventListener("change", () => {
      this.syncReferences();
    });
    this.syncReferences();
  }

  syncReferences() {
    if (!this.composer) return;
    const scope = document.getElementById("scope-select").value;
    this.composer.clearReferences();
    this.composer.addReference({
      kind: "deck",
      id: this.deck.id,
      title: this.deck.title,
      version: this.deck.version,
    });
    const slide = this.model.selected;
    if (slide && scope !== "deck") {
      this.composer.addReference({
        kind: "slide",
        id: slide.id,
        title: slide.title,
        version: this.deck.version,
      });
    }
  }

  buildCommands() {
    this.commandChips = document.getElementById("command-chips");
    const commands = [
      { label: "chat.cmd.restructure", prompt: "chat.prefill.restructure" },
      { label: "chat.cmd.rewrite", prompt: "chat.prefill.rewrite" },
      { label: "chat.cmd.theme", prompt: "chat.prefill.theme" },
      { label: "chat.cmd.visual", prompt: "chat.prefill.visual" },
    ];
    this.commandChips.replaceChildren(
      ...commands.map(({ label, prompt }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "command-chip";
        button.dataset.prompt = prompt;
        button.textContent = this.t(label);
        button.addEventListener("click", () => {
          this.composer.value = this.t(button.dataset.prompt);
          this.composer.textarea.focus();
        });
        return button;
      })
    );
  }

  // ---- dialog -------------------------------------------------------------
  buildDialog() {
    this.dialog = new WebUIDialog(document.getElementById("confirm-delete"));
    this.dialogBody = document.getElementById("confirm-delete-body");
    document.getElementById("confirm-cancel").addEventListener("click", () => this.dialog.close());
    document.getElementById("confirm-close").addEventListener("click", () => this.dialog.close());
    document.getElementById("confirm-ok").addEventListener("click", () => {
      const id = this.pendingDeleteId;
      this.pendingDeleteId = null;
      this.dialog.close();
      if (id) this.deleteSlide(id);
    });
  }

  requestDelete() {
    const slide = this.model.selected;
    if (!slide || this.shell.dataset.role === "viewer") return;
    this.pendingDeleteId = slide.id;
    this.dialogBody.textContent = this.t("dialog.delete.body", {
      index: this.i18n.number(this.model.selectedIndex + 1),
      title: slide.title,
    });
    this.dialog.open(document.activeElement);
  }

  // ---- topbar and shell ---------------------------------------------------
  buildTopbar() {
    const root = document.documentElement;
    const langSelect = document.getElementById("lang-select");
    LANGUAGES.forEach(({ tag, dir, name }) => {
      const option = document.createElement("option");
      option.value = tag;
      option.dir = dir;
      option.textContent = name;
      langSelect.append(option);
    });
    const toggleLinks = (prefix, selected) => {
      document.querySelectorAll(`link[id^="${prefix}-"]`).forEach((link) => {
        link.disabled = link.id !== `${prefix}-${selected}`;
      });
    };
    const schemeSelect = document.getElementById("scheme-select");
    const themeSelect = document.getElementById("theme-select");
    const syncSchemes = () => {
      const option = themeSelect.selectedOptions[0];
      const supported = (option && option.dataset.schemes ? option.dataset.schemes : "light dark")
        .split(" ");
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
      const known = Array.from(control.options).some((option) => option.value === stored);
      if (stored !== null && known) {
        control.value = stored;
      }
      const apply = () => {
        root.setAttribute(attribute, control.value);
        if (links) toggleLinks(links, control.value);
        if (id === "theme-select") {
          const before = schemeSelect.value;
          syncSchemes();
          if (schemeSelect.value !== before) schemeSelect.dispatchEvent(new Event("change"));
        }
        if (id === "lang-select") {
          const option = control.selectedOptions[0];
          root.setAttribute("dir", option && option.dir ? option.dir : "ltr");
          void this.applyLanguage(control.value);
        }
        window.localStorage.setItem(key, control.value);
      };
      control.addEventListener("change", apply);
      apply();
    });

    document.getElementById("role-select").addEventListener("change", (event) => {
      this.applyRole(event.target.value);
    });
    document.getElementById("chat-toggle").addEventListener("click", () => {
      this.shell.dataset.chat = this.shell.dataset.chat === "open" ? "closed" : "open";
      this.view.renderChrome();
    });
    document.getElementById("inspector-toggle").addEventListener("click", () => {
      this.shell.dataset.inspector =
        this.shell.dataset.inspector === "open" ? "closed" : "open";
      this.view.renderChrome();
    });
    const present = document.getElementById("deck-present");
    present.setAttribute("aria-pressed", "false");
    present.addEventListener("click", () => this.togglePresent());
    document.getElementById("deck-export").addEventListener("click", () => {
      this.note("deck.exportNote");
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.shell.dataset.present === "true") {
        this.togglePresent(false);
      }
    });

    this.buildProjects();
    WebUIMenu.enhanceAll();
    document.querySelectorAll("[data-tooltip-key]").forEach((target) => {
      new WebUITooltip(target, { i18n: this.i18n });
    });
    new WebUISplit({
      root: this.shell,
      handle: document.getElementById("deck-resizer"),
      storageKey: "slidesdemo-chat-width",
      min: 300,
      max: 640,
      initial: 384,
    });
    this.toasts = document.getElementById("deck-toasts");
  }

  togglePresent(force = null) {
    const active = force === null ? this.shell.dataset.present !== "true" : force;
    this.shell.dataset.present = String(active);
    const button = document.getElementById("deck-present");
    button.setAttribute("aria-pressed", String(active));
    button.textContent = this.t(active ? "deck.exitPresent" : "deck.present");
    if (active) this.focusStage();
  }

  // ---- projects -----------------------------------------------------------
  buildProjects() {
    this.projectSelect = document.getElementById("project-select");
    this.projectPicker = new WebUIProjectPicker(this.projectSelect, {
      projects: this.projectList(),
      badge: document.getElementById("project-meta"),
      onChange: (project) => {
        if (project) void this.switchProject(project.id);
      },
    });
    const stored = window.localStorage.getItem("slidesdemo-project");
    const known = this.projectList().some((project) => project.id === stored);
    if (stored && known) {
      this.projectSelect.value = stored;
      this.project = stored;
      // The select menu is a separate control: a change event syncs its label
      // (switchProject returns early because the project is already set).
      this.projectSelect.dispatchEvent(new Event("change"));
    }
    this.project = this.projectSelect.value || "components";
    this.projectPicker.renderBadge();
  }

  projectList() {
    return [
      {
        id: "components",
        label: this.t("project.components"),
        meta: this.t("project.components.meta"),
      },
      { id: "oval-floor", label: this.t("project.oval"), meta: this.t("project.oval.meta") },
      {
        id: "three-storey",
        label: this.t("project.threeStorey"),
        meta: this.t("project.threeStorey.meta"),
      },
      {
        id: "three-bedroom",
        label: this.t("project.threeBedroom"),
        meta: this.t("project.threeBedroom.meta"),
      },
    ];
  }

  async switchProject(id) {
    if (!id || id === this.project) return;
    const request = ++this.projectRequest;
    const data = await this.api.loadDeck(this.i18n.current, id);
    if (request !== this.projectRequest) return;
    if (!data) {
      this.note("deck.loadFailed");
      this.projectSelect.value = this.project;
      this.projectPicker.renderBadge();
      return;
    }
    this.project = id;
    window.localStorage.setItem("slidesdemo-project", id);
    // A pending save belongs to the previous project: drop it.
    this.saveToken += 1;
    window.clearTimeout(this.saveTimer);
    this.backend = true;
    this.savedAt = typeof data.savedAt === "string" ? data.savedAt : null;
    this.model.reset(data.deck);
    this.updateRestructure(data.deck);
    this.view.setSaveState("saved", this.savedAt);
    this.chat.resetForDeck(data.deck);
  }

  // The proposal fixture follows the deck: the component demo keeps its
  // hand-written diff, other projects retitle the first selected slides.
  updateRestructure(deck) {
    const ids = deck.slides.map((slide) => slide.id);
    if (deck.id === "deck-q4" && ["s2", "s3", "s4"].every((id) => ids.includes(id))) {
      this.restructure.moves = [{ id: "s4", toIndex: 1 }];
      this.restructure.retitles = [
        { id: "s2", key: "slide.s2.title.new" },
        { id: "s3", key: "slide.s3.title.new" },
      ];
      return;
    }
    const suffix = this.t("chat.proposal.retitleSuffix");
    this.restructure.moves = ids.length > 3 ? [{ id: ids[3], toIndex: 1 }] : [];
    this.restructure.retitles = ids.slice(1, 3).map((id) => {
      const slide = this.model.slide(id);
      return { id, title: `${slide ? slide.title : id}${suffix}` };
    });
  }

  note(key) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = this.t(key);
    this.toasts.append(toast);
    window.setTimeout(() => toast.remove(), 2600);
  }

  applyRole(role) {
    this.shell.dataset.role = role;
    const locked = role === "viewer";
    this.view.setLocked(locked);
    this.chat.setLocked(locked);
  }

  // ---- deck actions -------------------------------------------------------
  selectByIndex(index) {
    const slide = this.model.slides[index];
    if (slide) this.model.select(slide.id);
  }

  editField(field, value) {
    const slide = this.model.selected;
    if (!slide) return;
    if (field === "image" && value && !DeckView.safeImageSource(value)) return;
    this.model.setField(slide.id, field, value);
  }

  editNotes(value) {
    const slide = this.model.selected;
    if (slide) this.model.setNotes(slide.id, value);
  }

  setLayout(layout) {
    const slide = this.model.selected;
    if (slide) this.model.setLayout(slide.id, layout);
  }

  setDir(dir) {
    const slide = this.model.selected;
    if (slide) this.model.setDir(slide.id, dir);
  }

  move(index, delta) {
    const slide = this.model.slides[index];
    if (!slide) return;
    const from = this.model.indexOf(slide.id);
    const to = this.model.moveSlide(slide.id, delta);
    if (to !== from) this.view.announce("live.moved", { to: this.i18n.number(to + 1) });
  }

  moveTo(id, index) {
    const to = this.model.moveTo(id, index);
    this.view.announce("live.moved", { to: this.i18n.number(to + 1) });
  }

  addSlide() {
    if (this.shell.dataset.role === "viewer") return;
    const slide = {
      id: this.model.newId(),
      layout: "bullets",
      title: this.t("slide.new.title"),
      subtitle: "",
      body: this.t("slide.new.body"),
      notes: "",
      dir: this.model.deck.dir,
    };
    const at = this.model.addSlide(slide, this.model.deck.selectedId);
    this.view.announce("live.added", { index: this.i18n.number(at + 1) });
  }

  duplicateSlide() {
    const slide = this.model.selected;
    if (!slide) return;
    const at = this.model.duplicateSlide(slide.id, this.t("slide.copySuffix"));
    if (at !== null) this.view.announce("live.duplicated", { index: this.i18n.number(at + 1) });
  }

  // The proposal is the service's when it answers; the local fixture is the
  // fallback, so the card and its diff work with or without the demo server.
  propose() {
    if (!this.backend) return Promise.resolve(null);
    const ids = [
      ...new Set([
        ...this.restructure.moves.map((move) => move.id),
        ...this.restructure.retitles.map((item) => item.id),
      ]),
    ].filter((id) => this.model.slide(id));
    if (!ids.length) return Promise.resolve(null);
    return this.api.propose({ project: this.project, slideIds: ids, intent: "restructure" });
  }

  async applyProposal(proposal) {
    const before = this.view.captureFilmstrip();
    if (proposal && proposal.id && this.backend) {
      const saved = await this.flushPendingSave();
      if (saved) {
        const result = await this.api.apply(this.project, proposal.id);
        if (result) {
          this.model.adopt(result.deck);
          this.savedAt = typeof result.savedAt === "string" ? result.savedAt : this.savedAt;
          this.view.animateFilmstrip(before);
          this.view.setSaveState("saved", this.savedAt);
          return { changed: this.affectedCount(proposal), version: this.model.deck.version };
        }
      }
    }
    const changed = this.model.applyRestructure(proposal || this.restructure, (key) =>
      this.t(key)
    );
    this.view.animateFilmstrip(before);
    return { changed, version: this.model.deck.version };
  }

  rejectProposal(proposal) {
    const spec = proposal || this.restructure;
    const ids = [
      ...(spec.moves || []).map((move) => move.id),
      ...(spec.retitles || []).map((item) => item.id),
    ];
    this.view.flashRejected([...new Set(ids)]);
  }

  affectedCount(proposal) {
    return new Set([
      ...(proposal.moves || []).map((move) => move.id),
      ...(proposal.retitles || []).map((item) => item.id),
    ]).size;
  }

  deleteSlide(id) {
    return new Promise((resolve) => {
      const slide = this.model.slide(id);
      if (!slide) {
        resolve(null);
        return;
      }
      const index = this.model.indexOf(id);
      const title = slide.title;
      this.view.animateRemoval(id, () => {
        this.model.deleteSlide(id);
        if (document.activeElement === document.body) {
          const option = this.view.el.filmstrip.querySelector(
            `[data-slide-id="${this.model.deck.selectedId}"]`
          );
          if (option) option.focus();
        }
        resolve({ index: index + 1, title, version: this.model.deck.version });
      });
    });
  }

  revealField(field) {
    this.tabs.activate(0);
    const target =
      field === "body"
        ? document.getElementById("insp-body")
        : field === "image"
          ? document.getElementById("insp-image")
          : field === "subtitle"
            ? document.getElementById("insp-subtitle")
            : document.getElementById("insp-title");
    target.focus();
  }

  focusStage() {
    const target = document.querySelector(".slide [data-field]");
    if (target) target.focus();
  }

  save() {
    window.clearTimeout(this.saveTimer);
    this.saveToken += 1;
    void this.queueSave(this.saveToken);
  }

  scheduleSave() {
    window.clearTimeout(this.saveTimer);
    this.saveToken += 1;
    const token = this.saveToken;
    this.saveTimer = window.setTimeout(() => {
      this.view.setSaveState("saving");
      void this.queueSave(token);
    }, 700);
  }

  // Saves are serialized so an older response can never overwrite a newer one.
  queueSave(token) {
    const run = () => this.flushSave(token);
    this.saveChain = this.saveChain.then(run, run).catch(() => false);
    return this.saveChain;
  }

  async flushPendingSave() {
    if (!this.backend) return false;
    if (!this.model.dirty) return true;
    window.clearTimeout(this.saveTimer);
    this.saveToken += 1;
    return this.queueSave(this.saveToken);
  }

  async flushSave(token) {
    const project = this.project;
    this.view.setSaveState("saving");
    if (!this.backend) {
      window.setTimeout(() => {
        if (token !== this.saveToken) return;
        this.model.markSaved();
        this.view.setSaveState("local");
      }, 250);
      return false;
    }
    const snapshot = JSON.parse(JSON.stringify(this.model.deck));
    const result = await this.api.saveDeck(snapshot, project);
    if (token !== this.saveToken || project !== this.project) return false;
    if (!result) {
      this.backend = false;
      this.model.markSaved();
      this.view.setSaveState("local");
      this.note("deck.saveFailed");
      return false;
    }
    if (Number.isInteger(result.version)) this.model.deck.version = result.version;
    this.savedAt = typeof result.savedAt === "string" ? result.savedAt : null;
    this.model.markSaved();
    this.view.setSaveState("saved", this.savedAt);
    return true;
  }

  async loadDeck() {
    const request = ++this.projectRequest;
    const project = this.project;
    const data = await this.api.loadDeck(this.i18n.current, project);
    if (request !== this.projectRequest) return;
    if (!data) {
      this.backend = false;
      this.project = "components";
      if (this.projectSelect) {
        this.projectSelect.value = this.project;
        this.projectPicker.renderBadge();
      }
      this.view.setSaveState("local");
      this.note("deck.loadFailed");
    } else {
      this.model.reset(data.deck);
      this.updateRestructure(data.deck);
      this.savedAt = typeof data.savedAt === "string" ? data.savedAt : null;
      this.view.setSaveState("saved", this.savedAt);
    }
    if (this.project === "components") {
      this.chat.loadProposals();
    } else {
      this.chat.resetForDeck(this.model.deck);
    }
  }

  // ---- reactions ----------------------------------------------------------
  onModelChange(reason) {
    if (reason === "saved") return;
    if (reason !== "notes") this.syncReferences();
    if (reason === "load" || reason === "applied") return;
    this.view.setSaveState("unsaved");
    this.scheduleSave();
    if (reason === "undo") this.view.announce("live.undo");
    if (reason === "redo") this.view.announce("live.redo");
  }

  onLanguage() {
    this.view.renderAll();
    this.chat.render();
    this.buildCommands();
    if (this.projectPicker) this.projectPicker.setProjects(this.projectList());
    this.syncReferences();
  }

  // ---- catalogues ---------------------------------------------------------
  static async loadCatalogues(i18n, language) {
    if (i18n.hasCatalog(language)) return;
    const read = async (url) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        return response.ok ? await response.json() : {};
      } catch {
        return {};
      }
    };
    const [shared, chat, scenario] = await Promise.all([
      read(`/demo/locales/${language}.json`),
      read(`/demo/chat/locales/${language}.json`),
      read(`/demo/chat/scenarios/slides/locales/${language}.json`),
    ]);
    i18n.setCatalog(language, { ...shared, ...chat, ...scenario });
  }

  async applyLanguage(language) {
    await Promise.all([
      SlidesApp.loadCatalogues(this.i18n, this.i18n.defaultLanguage),
      SlidesApp.loadCatalogues(this.i18n, language),
    ]);
    this.i18n.apply(language);
  }
}

(() => {
  "use strict";
  const i18n = new WebUII18n({
    languages: LANGUAGES.map((language) => language.tag),
    defaultLanguage: "zh-CN",
  });
  const start = async () => {
    // Load the source catalogue and the stored language before the first
    // render: the deck content is fixed from the catalogue at boot.
    const stored = window.localStorage.getItem("chatdemo-lang") || "zh-CN";
    await Promise.all([
      SlidesApp.loadCatalogues(i18n, i18n.defaultLanguage),
      SlidesApp.loadCatalogues(i18n, stored),
    ]);
    i18n.apply(stored);
    const app = new SlidesApp({ i18n });
    await app.loadDeck();
  };
  void start();
})();
