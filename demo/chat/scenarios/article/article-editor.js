// demo/chat/scenarios/article/article-editor.js
// The document work surface: editable article blocks, the outline, word and
// version indicators, metadata, and the selection-aware action toolbar. The
// editing engine here is a contenteditable facade; a production CMS would swap
// ProseMirror or Tiptap in behind the same methods without touching the shell.

import { ARTICLE_DATA } from "./article-data.js";

export class ArticleEditor {
  constructor({ elements, i18n, live, onAction }) {
    this.elements = elements;
    this.i18n = i18n;
    this.live = live;
    this.onAction = onAction;
    this.doc = elements.doc;
    this.canvas = elements.canvas;
    this.outline = elements.outline;
    this.version = ARTICLE_DATA.version;
    this.history = ARTICLE_DATA.history.map((entry) => ({ ...entry }));
    this.contentLanguage = ARTICLE_DATA.locale;
    this.blocks = Array.from(this.doc.querySelectorAll(".doc-block"));
    this.sections = Array.from(this.doc.querySelectorAll("[data-section-id]"));
    this.activeSection = this.sections.length ? this.sections[0].id : null;
    this.saveTimer = null;
    this.wordTimer = null;
    this.saveState = "saved";
    this.updatedAt = new Date(ARTICLE_DATA.updatedAt);
    this.menu = new SelectionMenu({
      element: elements.menu,
      doc: this.doc,
      onAction: (action, selection) => {
        if (this.onAction) this.onAction(action, selection);
      },
    });
    this.bindTitle();
    this.bindBlocks();
    this.bindOutline();
    this.bindMetadata();
    this.observeSections();
    this.renderMeta();
    this.renderHistory();
    this.labelBlocks();
    this.countWords();
    this.setActiveSection(this.activeSection);
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  node(tag, className = null, text = null) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== null) element.textContent = text;
    return element;
  }

  // ---- lookups -------------------------------------------------------------
  section(sectionId) {
    return this.doc.querySelector(`[data-section-id="${sectionId}"]`);
  }

  sectionTitle(sectionId) {
    const section = this.section(sectionId);
    const heading = section ? section.querySelector(".doc-heading") : null;
    return heading ? heading.textContent.trim() : "";
  }

  block(blockId) {
    return this.doc.querySelector(`[data-block-id="${blockId}"]`);
  }

  // ---- editable blocks -----------------------------------------------------
  bindTitle() {
    this.elements.docTitle.addEventListener("input", () => {
      this.elements.metaTitle.value = this.elements.docTitle.textContent.trim();
      this.markDirty();
    });
    this.elements.docTitle.addEventListener("keydown", (event) => {
      if (event.key === "Enter") event.preventDefault();
    });
    this.elements.docTitle.addEventListener("paste", (event) => {
      event.preventDefault();
      const text = event.clipboardData ? event.clipboardData.getData("text/plain") : "";
      ArticleEditor.insertPlainText(text.replace(/\s+/g, " "));
    });
  }

  static insertPlainText(text) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const inserted = document.createTextNode(text);
    range.insertNode(inserted);
    range.setStart(inserted, inserted.length);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  bindBlocks() {
    this.blocks.forEach((block) => {
      block.addEventListener("input", () => {
        this.markDirty();
        this.scheduleWordCount();
      });
      block.addEventListener("focus", () => {
        const section = block.closest("[data-section-id]");
        if (section) this.setActiveSection(section.id);
      });
      // The document is data, not markup: pasting keeps plain text only.
      block.addEventListener("paste", (event) => {
        event.preventDefault();
        const text = event.clipboardData ? event.clipboardData.getData("text/plain") : "";
        ArticleEditor.insertPlainText(text);
      });
    });
    this.doc.addEventListener("keydown", (event) => {
      if (event.altKey && event.key === "F10" && this.menu.focus()) event.preventDefault();
    });
  }

  labelBlocks() {
    this.blocks.forEach((block) => {
      const section = block.closest("[data-section-id]");
      const siblings = section ? Array.from(section.querySelectorAll(".doc-block")) : [];
      block.setAttribute(
        "aria-label",
        this.t("article.doc.blockLabel", {
          section: this.sectionTitle(section ? section.dataset.sectionId : ""),
          index: this.i18n.number(siblings.indexOf(block) + 1),
        })
      );
    });
  }

  // ---- outline -------------------------------------------------------------
  bindOutline() {
    this.outlineButtons = Array.from(this.outline.querySelectorAll("[data-outline]"));
    this.outlineButtons.forEach((button) => {
      button.addEventListener("click", () => this.goToSection(button.dataset.outline));
    });
  }

  goToSection(sectionId) {
    const section = this.section(sectionId);
    if (!section) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    this.setActiveSection(sectionId);
  }

  observeSections() {
    this.observer = new IntersectionObserver(() => this.syncActiveSection(), {
      root: this.canvas,
      rootMargin: "0px 0px -55% 0px",
      threshold: 0,
    });
    this.sections.forEach((section) => this.observer.observe(section));
  }

  syncActiveSection() {
    const edge = this.canvas.getBoundingClientRect().top + 72;
    let active = this.sections.length ? this.sections[0].id : null;
    this.sections.forEach((section) => {
      if (section.getBoundingClientRect().top <= edge) active = section.id;
    });
    if (active) this.setActiveSection(active);
  }

  setActiveSection(sectionId) {
    this.activeSection = sectionId;
    this.outlineButtons.forEach((button) => {
      if (button.dataset.outline === sectionId) button.setAttribute("aria-current", "location");
      else button.removeAttribute("aria-current");
    });
    if (this.elements.statusSection) {
      this.elements.statusSection.textContent = this.sectionTitle(sectionId);
    }
  }

  // ---- metadata ------------------------------------------------------------
  bindMetadata() {
    if (this.elements.metadataForm) {
      this.elements.metadataForm.addEventListener("submit", (event) => event.preventDefault());
    }
    this.elements.metaLanguage.value = this.contentLanguage;
    this.elements.metaLanguage.addEventListener("change", () => {
      this.setContentLanguage(this.elements.metaLanguage.value);
    });
    this.elements.metaTitle.addEventListener("input", () => {
      this.elements.docTitle.textContent = this.elements.metaTitle.value;
      this.markDirty();
    });
    this.elements.metaSummary.addEventListener("input", () => this.markDirty());
    this.elements.metaTags.replaceChildren(
      ...ARTICLE_DATA.tags.map((tag) => this.node("span", "chip", tag))
    );
  }

  setContentLanguage(language) {
    this.contentLanguage = language;
    this.doc.setAttribute("lang", language);
    this.elements.docLocale.textContent = language;
    this.elements.metaLanguage.value = language;
    this.countWords();
    this.announce(this.t("article.announce.language", { language }));
  }

  // ---- word count ----------------------------------------------------------
  static countWords(text, language = "en") {
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
      const segmenter = new Intl.Segmenter(language, { granularity: "word" });
      let count = 0;
      for (const segment of segmenter.segment(text)) if (segment.isWordLike) count += 1;
      return count;
    }
    return (text.match(/[\p{L}\p{N}]+/gu) || []).length;
  }

  scheduleWordCount() {
    window.clearTimeout(this.wordTimer);
    this.wordTimer = window.setTimeout(() => this.countWords(), 200);
  }

  countWords() {
    const text = this.blocks.map((block) => block.textContent).join(" ");
    this.wordCount = ArticleEditor.countWords(text, this.contentLanguage);
    const label = this.t("article.words", { count: this.wordCount });
    if (this.elements.docWords) this.elements.docWords.textContent = label;
    if (this.elements.statusWords) this.elements.statusWords.textContent = label;
  }

  // ---- save state ----------------------------------------------------------
  markDirty() {
    this.saveState = "dirty";
    if (this.elements.statusSave) this.elements.statusSave.textContent = this.t("article.unsaved");
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.markSaved(), 900);
  }

  markSaved() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saveState = "saved";
    this.updatedAt = new Date();
    if (this.elements.statusSave) this.elements.statusSave.textContent = this.t("article.saved");
    this.renderUpdated();
  }

  renderUpdated() {
    if (!this.elements.docUpdated) return;
    this.elements.docUpdated.textContent = this.t("article.meta.updated", {
      time: this.i18n.date(this.updatedAt, { dateStyle: "medium", timeStyle: "short" }),
    });
  }

  // ---- versions ------------------------------------------------------------
  renderMeta() {
    const badge = this.t("article.versionBadge", { version: this.version });
    if (this.elements.docVersion) this.elements.docVersion.textContent = badge;
    if (this.elements.statusVersion) this.elements.statusVersion.textContent = badge;
    if (this.elements.docLocale) this.elements.docLocale.textContent = this.contentLanguage;
    this.renderUpdated();
  }

  bumpVersion({ action, section }) {
    this.version += 1;
    this.history.unshift({
      version: this.version,
      key: "article.history.accepted",
      action,
      section,
      at: new Date().toISOString(),
    });
    this.renderMeta();
    this.renderHistory();
    return this.version;
  }

  historySummary(entry) {
    if (entry.key === "article.history.accepted") {
      return this.t(entry.key, {
        action: this.t(`article.action.${entry.action}`),
        section: entry.section,
      });
    }
    return this.t(entry.key);
  }

  static relative(value, i18n) {
    const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
    const units = [["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];
    const [unit, size] = units.find(([, size]) => Math.abs(seconds) >= size) || ["second", 1];
    return i18n.relative(Math.round(seconds / size), unit);
  }

  renderHistory() {
    const list = this.elements.historyList;
    if (!list) return;
    list.replaceChildren(
      ...this.history.map((entry) => {
        const item = this.node("li", "history-item");
        if (entry.version === this.version) item.setAttribute("aria-current", "true");
        const badge = this.node("span", "badge numeric", `v${entry.version}`);
        const body = this.node("div", "history-item__body");
        body.append(this.node("p", "history-item__summary", this.historySummary(entry)));
        body.append(
          this.node("p", "history-item__time", ArticleEditor.relative(entry.at, this.i18n))
        );
        if (entry.version === this.version) {
          body.append(this.node("span", "badge badge--ok", this.t("article.history.current")));
        }
        item.append(badge, body);
        return item;
      })
    );
  }

  // ---- selection and suggestions ------------------------------------------
  static rangeAt(root, start, end) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let offset = 0;
    let started = false;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const length = node.data.length;
      if (!started && start <= offset + length) {
        range.setStart(node, start - offset);
        started = true;
      }
      if (started && end <= offset + length) {
        range.setEnd(node, end - offset);
        return range;
      }
      offset += length;
    }
    return null;
  }

  apply(suggestion) {
    const block = this.block(suggestion.blockId);
    if (!block) return { ok: false, reason: "stale" };
    const text = block.textContent;
    if (text.slice(suggestion.start, suggestion.end) !== suggestion.before) {
      return { ok: false, reason: "conflict" };
    }
    const range = ArticleEditor.rangeAt(block, suggestion.start, suggestion.end);
    if (!range) return { ok: false, reason: "stale" };
    range.deleteContents();
    const inserted = document.createTextNode(suggestion.after);
    range.insertNode(inserted);
    block.focus();
    const caret = document.createRange();
    caret.setStart(inserted, inserted.length);
    caret.collapse(true);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(caret);
    const version = this.bumpVersion({
      action: suggestion.action,
      section: suggestion.sectionTitle,
    });
    this.markSaved();
    this.countWords();
    return { ok: true, version };
  }

  returnToAnchor(suggestion) {
    const block = this.block(suggestion.blockId);
    if (!block) return;
    block.focus();
    const end = Math.min(suggestion.end, block.textContent.length);
    const range = ArticleEditor.rangeAt(block, Math.min(suggestion.start, end), end);
    if (!range) return;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  // ---- role, refresh, announcements ---------------------------------------
  refresh() {
    this.labelBlocks();
    this.renderMeta();
    this.renderHistory();
    this.countWords();
    this.setActiveSection(this.activeSection);
    if (this.elements.statusSave) {
      this.elements.statusSave.textContent = this.t(
        this.saveState === "dirty" ? "article.unsaved" : "article.saved"
      );
    }
  }

  announce(message) {
    if (!this.live) return;
    this.live.textContent = "";
    window.setTimeout(() => {
      this.live.textContent = message;
    }, 30);
  }
}

export class SelectionMenu {
  constructor({ element, doc, onAction }) {
    this.element = element;
    this.doc = doc;
    this.onAction = onAction;
    this.buttons = Array.from(element.querySelectorAll("button[data-action]"));
    this.selection = null;
    this.range = null;
    this.suppressed = false;
    element.hidden = true;
    element.addEventListener("pointerdown", (event) => event.preventDefault());
    this.buttons.forEach((button) => {
      button.addEventListener("click", () => this.activate(button));
    });
    element.addEventListener("keydown", (event) => this.onKeyDown(event));
    document.addEventListener("selectionchange", () => this.onSelectionChange());
    window.addEventListener(
      "scroll",
      () => {
        if (!this.element.contains(document.activeElement)) this.hide();
      },
      true
    );
    this.resetTabStops();
  }

  resetTabStops() {
    this.buttons.forEach((button, index) => {
      button.tabIndex = index === 0 ? 0 : -1;
    });
  }

  blockOf(node) {
    const element = node && node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return element ? element.closest(".doc-block") : null;
  }

  capture() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const block = this.blockOf(range.startContainer);
    if (!block || block !== this.blockOf(range.endContainer)) return null;
    if (!this.doc.contains(block)) return null;
    const quote = range.toString();
    if (!quote.trim()) return null;
    const prefix = range.cloneRange();
    prefix.selectNodeContents(block);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    const section = block.closest("[data-section-id]");
    return {
      blockId: block.dataset.blockId,
      sectionId: section ? section.dataset.sectionId : null,
      start,
      end: start + quote.length,
      quote,
    };
  }

  onSelectionChange() {
    if (this.suppressed || this.element.contains(document.activeElement)) return;
    const selection = this.capture();
    if (!selection) {
      this.hide();
      return;
    }
    this.selection = selection;
    this.range = window.getSelection().getRangeAt(0).cloneRange();
    this.show();
  }

  show() {
    this.element.hidden = false;
    this.resetTabStops();
    this.position();
  }

  position() {
    if (!this.range) return;
    const anchor = this.range.getBoundingClientRect();
    if (!anchor || (anchor.width === 0 && anchor.height === 0)) {
      this.hide();
      return;
    }
    const box = this.element.getBoundingClientRect();
    let top = anchor.top - box.height - 8;
    if (top < 8) top = anchor.bottom + 8;
    const left = Math.max(
      8,
      Math.min(anchor.left + anchor.width / 2 - box.width / 2, window.innerWidth - box.width - 8)
    );
    this.element.style.top = `${top}px`;
    this.element.style.left = `${left}px`;
  }

  hide() {
    this.element.hidden = true;
    this.selection = null;
    this.range = null;
  }

  focus() {
    if (this.element.hidden || !this.selection) return false;
    const button = this.buttons.find((item) => item.tabIndex === 0) || this.buttons[0];
    if (!button) return false;
    button.focus();
    return true;
  }

  activate(button) {
    const { action } = button.dataset;
    const selection = this.selection;
    if (!action || !selection) return;
    this.hide();
    if (this.onAction) this.onAction(action, selection);
  }

  returnToSelection() {
    const range = this.range;
    const block = range ? this.blockOf(range.startContainer) : null;
    this.hide();
    if (block) block.focus();
    if (!range) return;
    this.suppressed = true;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    window.setTimeout(() => {
      this.suppressed = false;
    }, 0);
  }

  onKeyDown(event) {
    const current = this.buttons.indexOf(document.activeElement);
    if (current < 0) return;
    const rtl = window.getComputedStyle(this.element).direction === "rtl";
    const forward = rtl ? -1 : 1;
    const length = this.buttons.length;
    let next = null;
    switch (event.key) {
      case "ArrowRight":
        next = (current + forward + length) % length;
        break;
      case "ArrowLeft":
        next = (current - forward + length) % length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = length - 1;
        break;
      case "Escape":
        event.preventDefault();
        this.returnToSelection();
        return;
      default:
        return;
    }
    event.preventDefault();
    this.buttons[next].focus();
  }
}
