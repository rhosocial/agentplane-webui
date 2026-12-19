// demo/chat/scenarios/cad/cad.js
// Entry point of the CAD Copilot demo: loads the scenario catalogues and the
// apartment plan, wires the presentation controls and composes the drawing
// model with the SVG viewport, the drawing rail and the conversation
// timeline. The drawing is the work surface; the conversation is the side
// timeline.

import { LANGUAGES } from "../../../languages.js";
import { WebUiI18n } from "../../../../src/rhosocial/webui/static/js/i18n.js";
import { WebUiMenu } from "../../../../src/rhosocial/webui/static/js/menu.js";
import {
  CadDrawing,
  CadEntityView,
  CadProposal,
  CadSelection,
  CadUnits,
} from "./drawing.js";
import { CadChat, CadContextBar } from "./chat.js";
import { CadViewport } from "./viewport.js";
import { CadWorkspace } from "./workspace.js";

class CadCatalog {
  static SOURCES = [
    "/demo/locales/{language}.json",
    "/demo/chat/locales/{language}.json",
    "/demo/chat/scenarios/cad/locales/{language}.json",
  ];

  constructor() {
    this.catalogs = new Map();
  }

  async ensure(language) {
    if (this.catalogs.has(language)) return this.catalogs.get(language);
    const parts = await Promise.all(
      CadCatalog.SOURCES.map((source) =>
        this.read(source.replace("{language}", language))
      )
    );
    const merged = Object.assign({}, ...parts);
    this.catalogs.set(language, merged);
    return merged;
  }

  async read(url) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      return response.ok ? await response.json() : {};
    } catch {
      return {};
    }
  }
}

class CadPlanSource {
  // plan.json is the single source of the apartment: the page draws it and
  // the scenario backend serves it from the same file.
  static URL = "chat/scenarios/cad/plan.json";

  static async load() {
    try {
      const response = await fetch(CadPlanSource.URL, { cache: "no-store" });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }
}

class CadApp {
  constructor() {
    this.i18n = new WebUiI18n({
      languages: LANGUAGES.map((language) => language.tag),
      defaultLanguage: "zh-CN",
    });
    this.catalog = new CadCatalog();
    this.units = new CadUnits("zh-CN");
    this.drawing = new CadDrawing(CadDrawing.empty());
    this.selection = new CadSelection();
    this.activeLayer = "walls";
    this.selectionDismissed = false;
    this.role = "drafter";
    this.proposalSequence = 0;
    this.proposals = [];
    this.proposal = null;
    this.componentsReady = false;
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  // ---- startup ------------------------------------------------------------
  async start() {
    this.langSelect = document.getElementById("lang-select");
    this.populateLanguages();
    this.bindPresentation();
    await this.applyLanguage(this.langSelect.value);
    this.captureElements();
    const plan = await CadPlanSource.load();
    if (plan) this.drawing = new CadDrawing(plan);
    this.createComponents();
    this.bindRole();
    this.bindUndo();
    WebUiMenu.enhanceAll();
    this.selection.subscribe(() => this.onSelection());
    this.viewport.mount();
    this.workspace.render();
    this.contextBar.render();
    if (plan) {
      this.chat.welcome();
      this.select(["door-entry-swing"], "replace");
    } else {
      this.chat.assistant("cad.chat.planUnavailable");
    }
    this.updateVersion();
    this.updateStatus();
    this.componentsReady = true;
  }

  populateLanguages() {
    LANGUAGES.forEach(({ tag, dir, name }) => {
      const option = document.createElement("option");
      option.value = tag;
      option.dir = dir;
      option.textContent = name;
      this.langSelect.append(option);
    });
  }

  captureElements() {
    this.roleSelect = document.getElementById("role-select");
    this.live = document.getElementById("cad-live");
    this.versionBadge = document.getElementById("version-badge");
    this.chatVersion = document.getElementById("chat-version");
    this.statusSelection = document.getElementById("status-selection");
    this.statusZoom = document.getElementById("status-zoom");
    this.hudZoom = document.getElementById("hud-zoom");
    this.undoButton = document.getElementById("cad-undo");
    this.role = this.roleSelect.value;
  }

  createComponents() {
    this.viewport = new CadViewport({
      app: this,
      host: document.getElementById("cad-viewport"),
      svg: document.getElementById("cad-canvas"),
      toolbar: document.getElementById("cad-view-tools"),
    });
    this.workspace = new CadWorkspace({
      app: this,
      tablist: document.getElementById("cad-tabs"),
      layerList: document.getElementById("layer-list"),
      entityList: document.getElementById("entity-list"),
      inspector: document.getElementById("inspector"),
    });
    this.chat = new CadChat({ app: this, root: document.getElementById("messages") });
    this.chat.mount(
      document.getElementById("composer-input"),
      document.getElementById("composer"),
      document.getElementById("send-button")
    );
    this.contextBar = new CadContextBar({
      app: this,
      chips: document.getElementById("context-chips"),
      quick: document.getElementById("cad-quick"),
    });
  }

  // ---- language and presentation ------------------------------------------
  async applyLanguage(language) {
    const fallback = await this.catalog.ensure(this.i18n.defaultLanguage);
    const current = await this.catalog.ensure(language);
    this.i18n.setCatalog(this.i18n.defaultLanguage, fallback);
    this.i18n.setCatalog(language, current);
    this.i18n.apply(language);
    this.units.setLanguage(language);
  }

  async changeLanguage(language) {
    await this.applyLanguage(language);
    if (!this.componentsReady) return;
    this.viewport.render();
    this.workspace.render();
    this.contextBar.render();
    this.chat.render();
    this.updateVersion();
    this.updateStatus();
  }

  toggleLinks(prefix, selected) {
    document.querySelectorAll(`link[id^="${prefix}-"]`).forEach((link) => {
      link.disabled = link.id !== `${prefix}-${selected}`;
    });
  }

  bindPresentation() {
    const controls = [
      { id: "theme-select", attribute: "data-theme", key: "chatdemo-theme", links: "theme" },
      { id: "scheme-select", attribute: "data-scheme", key: "chatdemo-scheme" },
      { id: "font-select", attribute: "data-font", key: "chatdemo-font", links: "font" },
      { id: "lang-select", attribute: "lang", key: "chatdemo-lang" },
    ];
    controls.forEach(({ id, attribute, key, links }) => {
      const control = document.getElementById(id);
      if (!control) return;
      const stored = window.localStorage.getItem(key);
      if (
        stored !== null &&
        Array.from(control.options).some((option) => option.value === stored)
      ) {
        control.value = stored;
      }
      const apply = ({ initial = false } = {}) => {
        document.documentElement.setAttribute(attribute, control.value);
        if (links) this.toggleLinks(links, control.value);
        if (id === "lang-select" && !initial) void this.changeLanguage(control.value);
        window.localStorage.setItem(key, control.value);
      };
      control.addEventListener("change", () => apply());
      apply({ initial: true });
    });
  }

  // ---- role, undo and announcements ---------------------------------------
  bindRole() {
    this.roleSelect.addEventListener("change", () => {
      this.role = this.roleSelect.value;
      this.refreshDrawing();
      this.chat.render();
      this.announce("cad.announce.role", { role: this.t(`cad.role.${this.role}`) });
    });
  }

  bindUndo() {
    this.undoButton.addEventListener("click", () => this.undoLast());
  }

  canEdit() {
    return this.role !== "reviewer";
  }

  announce(key, params = {}) {
    if (!this.live) return;
    this.live.textContent = "";
    window.requestAnimationFrame(() => {
      this.live.textContent = this.t(key, params);
    });
  }

  // ---- selection ----------------------------------------------------------
  select(ids, mode = "replace") {
    if (mode === "replace" && ids.length === 0) {
      this.selection.clear();
      return;
    }
    const selectable = ids.filter((id) => {
      const entity = this.drawing.entity(id);
      return entity && this.drawing.isSelectable(entity);
    });
    if (!selectable.length) return;
    this.selection.set(selectable, { mode });
  }

  onSelection() {
    this.selectionDismissed = false;
    this.drawing.endGesture();
    this.workspace.selectionChanged();
    this.workspace.renderInspector();
    this.viewport.render();
    this.contextBar.render();
    this.updateStatus();
    this.announce(
      this.selection.size ? "cad.announce.selection" : "cad.announce.selectionNone",
      { count: this.selection.size }
    );
  }

  dismissSelection() {
    this.selectionDismissed = true;
    this.contextBar.render();
  }

  setActiveLayer(id) {
    this.activeLayer = id;
    this.contextBar.render();
    this.workspace.renderLayers();
  }

  toggleLayer(id, property) {
    const layer = this.drawing.layer(id);
    if (!layer) return;
    this.drawing.updateLayer(id, { [property]: !layer[property] });
    const kept = this.selection.list().filter((entityId) => {
      const entity = this.drawing.entity(entityId);
      return entity && this.drawing.isSelectable(entity);
    });
    if (kept.length !== this.selection.size) {
      this.selection.set(kept, { anchorId: this.selection.anchorId });
    }
    this.refreshDrawing();
  }

  selectionKinds() {
    const labels = [];
    this.selection.list().forEach((id) => {
      const entity = this.drawing.entity(id);
      if (!entity) return;
      const label = this.t(`cad.entity.${entity.kind}`);
      if (!labels.includes(label)) labels.push(label);
    });
    return labels.length
      ? this.i18n.list(labels, { type: "unit", style: "narrow" })
      : "";
  }

  // ---- rendering ----------------------------------------------------------
  entityView(id) {
    const entity = this.drawing.entity(id);
    if (!entity) return null;
    return new CadEntityView(entity, this.drawing, this.units, this.i18n);
  }

  refreshDrawing() {
    this.units.setLanguage(this.i18n.current);
    this.viewport.render();
    this.workspace.render();
    this.contextBar.render();
    this.updateVersion();
    this.updateStatus();
    this.undoButton.disabled = !this.drawing.canUndo();
  }

  updateVersion() {
    const label = `v${this.drawing.version}`;
    if (this.versionBadge) this.versionBadge.textContent = label;
    if (this.chatVersion) this.chatVersion.textContent = label;
  }

  updateStatus() {
    if (!this.viewport) return;
    const count = this.selection.size;
    this.statusSelection.textContent = count
      ? this.t("cad.selection.count", { count })
      : this.t("cad.status.none");
    this.statusZoom.textContent = this.t("cad.status.zoom", {
      percent: this.units.percent(this.viewport.zoomRatio),
    });
  }

  viewportChanged() {
    if (this.hudZoom) {
      this.hudZoom.textContent = this.units.percent(this.viewport.zoomRatio);
    }
    this.updateStatus();
  }

  // ---- proposals and undo -------------------------------------------------
  hasPendingProposal() {
    return Boolean(this.proposal && this.proposal.pending);
  }

  propose() {
    const operations = CadProposal.demo(this.drawing);
    if (!operations.length) return null;
    this.proposalSequence += 1;
    const proposal = new CadProposal({
      id: this.proposalSequence,
      baseVersion: this.drawing.version,
      operations,
    });
    this.proposals.push(proposal);
    this.proposal = proposal;
    this.viewport.setGhost(operations);
    return proposal;
  }

  applyProposal(proposal) {
    if (!this.canEdit()) {
      this.chat.assistant("cad.chat.reviewOnly");
      return;
    }
    if (!proposal.pending) return;
    const version = this.drawing.apply(proposal.operations);
    proposal.state = "applied";
    proposal.appliedVersion = version;
    this.viewport.clearGhost();
    this.chat.assistant("cad.chat.proposal.applied", { version });
    this.refreshDrawing();
    this.chat.focusProposal(proposal.id);
    this.announce("cad.announce.version", { version });
  }

  rejectProposal(proposal) {
    if (!proposal.pending) return;
    proposal.state = "rejected";
    this.viewport.clearGhost();
    this.chat.assistant("cad.chat.proposal.rejected");
    this.refreshDrawing();
    this.chat.focusProposal(proposal.id);
  }

  undoProposal(proposal) {
    if (proposal.state !== "applied") return;
    if (proposal.appliedVersion !== this.drawing.version) {
      this.chat.assistant("cad.chat.proposal.undoStale");
      return;
    }
    const version = this.drawing.undo();
    if (version === null) return;
    proposal.state = "undone";
    this.chat.assistant("cad.chat.proposal.undone", { version });
    this.refreshDrawing();
    this.chat.focusProposal(proposal.id);
  }

  undoLast() {
    const version = this.drawing.undo();
    if (version === null) return;
    this.proposals.forEach((proposal) => {
      if (proposal.state === "applied" && proposal.appliedVersion > version) {
        proposal.state = "undone";
      }
    });
    this.chat.assistant("cad.chat.undo", { version });
    this.refreshDrawing();
    this.chat.render();
    this.announce("cad.announce.undo", { version });
  }

  // ---- composer helpers ---------------------------------------------------
  insertCommand(command) {
    if (!this.chat.composer) return;
    this.chat.composer.value = `${command} `;
    this.chat.composer.textarea.focus();
  }
}

void new CadApp().start();
