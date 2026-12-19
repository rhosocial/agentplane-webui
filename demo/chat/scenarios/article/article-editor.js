// demo/chat/scenarios/article/article-editor.js
// The block work surface of the article copilot: a Gutenberg-style block list
// with an inserter between blocks, a toolbar per block, a list view, drag and
// button reorder, and an inspector. It is a facade over a contenteditable
// reference adapter; a production CMS would swap ProseMirror or Tiptap in
// behind the same methods without touching the shell.

import { ARTICLE_DATA } from "./article-data.js";
import { BlockModel, BlockRenderer } from "./article-blocks.js";
import { BlockInserter } from "./article-inserter.js";
import { BlockInspector } from "./article-inspector.js";

export class ArticleEditor {
  constructor({
    elements,
    i18n,
    live,
    alert,
    onAction,
    onInspect,
    onContentLanguage = null,
    api,
    seed,
  }) {
    this.elements = elements;
    this.i18n = i18n;
    this.live = live;
    this.alertLive = alert;
    this.onAction = onAction;
    this.onInspect = onInspect;
    this.onContentLanguage = onContentLanguage;
    this.api = api;
    this.project = seed.project || "quiet-web";
    this.documentLocale = seed.locale || "en";
    this.contentLanguage = this.documentLocale;
    this.translationLocale = seed.translationLocale || ARTICLE_DATA.translationLocale;
    this.title = "";
    this.blocks = [];
    this.version = 1;
    this.revision = 0;
    this.remote = false;
    this.variants = {};
    this.translations = {};
    this.updatedAt = new Date();
    this.status = "draft";
    this.slug = "";
    this.summary = "";
    this.tags = [];
    this.history = [];
    this.saveState = "saved";
    this.saveToken = 0;
    this.saveTimer = null;
    this.saveQueued = false;
    this.wordTimer = null;
    this.sequence = 0;
    this.dragId = null;
    this.selectedId = null;

    this.doc = elements.doc;
    this.canvas = elements.canvas;
    this.container = elements.blocks;
    this.outline = elements.outline;
    this.outlineCurrentId = "doc-head";
    this.outlineFrame = null;
    if (this.canvas) {
      this.canvas.addEventListener("scroll", () => this.scheduleOutlineSync(), {
        passive: true,
      });
    }
    window.addEventListener("scroll", () => this.scheduleOutlineSync(), { passive: true });

    this.renderer = new BlockRenderer({
      i18n,
      onAnnounce: (message) => this.announce(message),
    });
    this.menu = new SelectionMenu({
      element: elements.menu,
      doc: this.doc,
      onAction: (action, selection) => {
        if (this.onAction) this.onAction(action, selection);
      },
    });
    this.inserter = new BlockInserter({
      i18n,
      onInsert: (type, afterId) => this.insertBlock(type, afterId),
    });
    this.inspector = new BlockInspector({
      i18n,
      panel: elements.inspector,
      onChange: (blockId, patch) => this.updateBlock(blockId, patch),
      onAction: (blockId, action) => this.tableAction(blockId, action),
    });

    this.bindTitle();
    this.bindContainer();
    this.bindMetadata();
    this.bindSaveReload();
    this.load(seed);
  }

  // ---- document loading ----------------------------------------------------
  // Replaces the whole document state. A project switch or a content-language
  // switch both go through here, so selection, version history and the
  // optimistic lock always start from the loaded document.
  load(seed) {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saveQueued = false;
    this.saveToken += 1;
    this.project = seed.project || this.project || "quiet-web";
    this.documentLocale = seed.locale || "en";
    this.contentLanguage = this.documentLocale;
    this.translationLocale = seed.translationLocale || ARTICLE_DATA.translationLocale;
    this.title = seed.title || "";
    this.blocks = (seed.blocks || []).map((block) => BlockModel.clone(block));
    this.version = Number(seed.version) || 1;
    this.revision = Number(seed.revision) || 0;
    this.remote = Boolean(seed.remote);
    this.variants = seed.variants || {};
    this.translations = seed.translations || {};
    this.updatedAt = new Date(seed.updatedAt || Date.now());
    this.status = seed.status || "draft";
    this.slug = seed.slug || ARTICLE_DATA.slug;
    this.summary = seed.summary || ARTICLE_DATA.summary;
    this.tags = Array.isArray(seed.tags) && seed.tags.length ? seed.tags : ARTICLE_DATA.tags;
    const history =
      Array.isArray(seed.history) && seed.history.length ? seed.history : ARTICLE_DATA.history;
    this.history = history.map((entry) => ({ ...entry }));
    this.saveState = "saved";
    this.sequence = 0;
    this.selectedId = this.blocks.length ? this.blocks[0].id : null;
    this.outlineCurrentId = "doc-head";
    this.doc.setAttribute("lang", this.contentLanguage);
    this.renderAll();
    this.renderMeta();
    this.renderMetadata();
    this.renderHistory();
    this.countWords();
    this.select(this.selectedId);
    this.renderSaveStatus();
  }

  // ---- small helpers -------------------------------------------------------
  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  el(tag, className = null, text = null) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== null) element.textContent = text;
    return element;
  }

  block(blockId) {
    return this.blocks.find((block) => block.id === blockId) || null;
  }

  indexOf(blockId) {
    return this.blocks.findIndex((block) => block.id === blockId);
  }

  nextId() {
    this.sequence += 1;
    return `block-${Date.now().toString(36)}-${this.sequence}`;
  }

  //: A heading shows its level (H2-H4) in the badge, every other block its type.
  blockTypeLabel(block) {
    if (block.type !== "heading") return this.renderer.typeLabel(block.type);
    const level = Math.min(4, Math.max(2, Number(block.level) || 2));
    return `H${level}`;
  }

  get reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  // ---- rendering -----------------------------------------------------------
  renderAll() {
    const fragment = document.createDocumentFragment();
    this.blocks.forEach((block, index) => {
      fragment.append(this.gap(index === 0 ? null : this.blocks[index - 1].id));
      fragment.append(this.blockElement(block));
    });
    const last = this.blocks.length ? this.blocks[this.blocks.length - 1].id : null;
    fragment.append(this.gap(last, true));
    this.container.replaceChildren(fragment);
    this.renderOutline();
  }

  gap(afterId, atEnd = false) {
    const gap = this.el("div", `block-gap${atEnd ? " block-gap--end" : ""}`);
    const button = this.el("button", "block-gap__button", "+");
    button.type = "button";
    button.setAttribute("aria-label", this.t("block.action.insert"));
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.dataset.insertAfter = afterId === null ? "" : afterId;
    gap.append(button);
    return gap;
  }

  blockElement(block) {
    const wrapper = this.el("article", "block");
    wrapper.dataset.blockId = block.id;
    wrapper.dataset.blockType = block.type;
    wrapper.tabIndex = -1;
    if (block.id === this.selectedId) wrapper.classList.add("is-selected");
    const label = this.t("article.doc.blockLabel", {
      type: this.blockTypeLabel(block),
      index: this.i18n.number(this.indexOf(block.id) + 1),
    });
    wrapper.setAttribute("aria-label", label);
    const gutter = this.el("div", "block__gutter");
    const handle = this.el("button", "block__handle", "⠿");
    handle.type = "button";
    handle.draggable = true;
    handle.dataset.dragBlock = block.id;
    handle.setAttribute("aria-label", this.t("block.action.drag"));
    handle.title = this.t("block.action.drag");
    gutter.append(handle);
    const main = this.el("div", "block__main");
    const body = this.el("div", "block__body");
    body.append(this.renderer.render(block));
    main.append(body, this.toolbar(block));
    wrapper.append(gutter, main);
    return wrapper;
  }

  toolbar(block) {
    const toolbar = this.el("div", "block__toolbar");
    toolbar.setAttribute("role", "toolbar");
    toolbar.setAttribute("aria-label", this.t("block.toolbar.label"));
    const badge = this.el("span", "badge block__type", this.blockTypeLabel(block));
    if (block.type === "heading") badge.title = this.renderer.typeLabel("heading");
    toolbar.append(badge);
    const actions = [
      ["inspect", "⚙", "block.action.inspect"],
      ["up", "↑", "block.action.up"],
      ["down", "↓", "block.action.down"],
      ["duplicate", "⧉", "block.action.duplicate"],
      ["remove", "✕", "block.action.remove"],
    ];
    actions.forEach(([action, glyph, key]) => {
      const button = this.el("button", "icon-button block__action");
      button.type = "button";
      button.dataset.blockAction = action;
      button.setAttribute("aria-label", this.t(key));
      button.title = this.t(key);
      const mark = this.el("span", null, glyph);
      mark.setAttribute("aria-hidden", "true");
      button.append(mark);
      toolbar.append(button);
    });
    return toolbar;
  }

  renderBlock(blockId) {
    const current = this.container.querySelector(`[data-block-id="${blockId}"]`);
    const block = this.block(blockId);
    if (!current || !block) return;
    const replacement = this.blockElement(block);
    current.replaceWith(replacement);
  }

  // ---- outline -------------------------------------------------------------
  // The outline is the article's section tree: the document title is the H1
  // root and every heading block nests under the last shallower one. Only
  // headings appear, as nested lists, so the level is both visible (H2, H3)
  // and announced by the list structure.
  outlineTree() {
    const root = { level: 0, id: null, title: "", children: [] };
    const title = {
      level: 1,
      id: "doc-head",
      title: this.title || this.t("article.doc.titleLabel"),
      children: [],
    };
    root.children.push(title);
    const stack = [root, title];
    this.blocks.forEach((block) => {
      if (block.type !== "heading") return;
      const level = Math.min(4, Math.max(1, Number(block.level) || 2));
      const node = {
        level,
        id: block.id,
        title: block.text || this.renderer.typeLabel("heading"),
        children: [],
      };
      while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    });
    return root;
  }

  renderOutline() {
    if (!this.outline) return;
    const tree = this.outlineTree();
    this.outline.replaceChildren(...tree.children.map((node) => this.outlineItem(node)));
    this.syncOutlineCurrent();
  }

  outlineItem(node) {
    const item = this.el("li", "outline-node");
    const button = this.el("button", `outline-item outline-item--h${node.level}`);
    button.type = "button";
    button.dataset.target = node.id;
    const type = this.el("span", "outline-item__type", `H${node.level}`);
    type.setAttribute("aria-hidden", "true");
    const text = this.el("span", "outline-item__text", node.title);
    button.append(type, text);
    button.addEventListener("click", () => this.jumpTo(node.id));
    item.append(button);
    if (node.children.length) item.append(this.outlineList(node));
    return item;
  }

  outlineList(node) {
    const list = this.el("ol", "outline-sublist");
    list.append(...node.children.map((child) => this.outlineItem(child)));
    return list;
  }

  jumpTo(target) {
    if (target === "doc-head") {
      const title = this.elements.docTitle;
      if (title) {
        title.scrollIntoView({
          block: "start",
          behavior: this.reducedMotion ? "auto" : "smooth",
        });
        title.focus({ preventScroll: true });
      }
      this.setOutlineCurrent(target);
      return;
    }
    this.focusBlock(target);
  }

  setOutlineCurrent(target) {
    this.outlineCurrentId = target;
    this.syncOutlineCurrent();
  }

  syncOutlineCurrent() {
    if (!this.outline) return;
    this.outline.querySelectorAll("[data-target]").forEach((button) => {
      if (button.dataset.target === this.outlineCurrentId) {
        button.setAttribute("aria-current", "location");
      } else {
        button.removeAttribute("aria-current");
      }
    });
  }

  sectionIdFor(blockId) {
    const index = this.indexOf(blockId);
    if (index < 0) return "doc-head";
    for (let cursor = index; cursor >= 0; cursor -= 1) {
      if (this.blocks[cursor].type === "heading") return this.blocks[cursor].id;
    }
    return "doc-head";
  }

  scheduleOutlineSync() {
    if (this.outlineFrame) return;
    this.outlineFrame = window.requestAnimationFrame(() => {
      this.outlineFrame = null;
      this.syncOutlineToScroll();
    });
  }

  syncOutlineToScroll() {
    if (!this.blocks.length) return;
    const scroller = this.scrollContainer();
    const line = scroller ? scroller.getBoundingClientRect().top + 96 : 96;
    let current = "doc-head";
    for (const block of this.blocks) {
      if (block.type !== "heading") continue;
      const element = this.container.querySelector(`[data-block-id="${block.id}"]`);
      if (!element) continue;
      if (element.getBoundingClientRect().top <= line) current = block.id;
      else break;
    }
    const atBottom = scroller
      ? scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 8
      : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8;
    if (atBottom) {
      const headings = this.blocks.filter((block) => block.type === "heading");
      if (headings.length) current = headings[headings.length - 1].id;
    }
    if (current !== this.outlineCurrentId) this.setOutlineCurrent(current);
  }

  //: Below 60rem the canvas stops scrolling and the page does instead; the
  //: outline follows whichever element owns the scroll.
  scrollContainer() {
    if (!this.canvas) return null;
    const overflow = window.getComputedStyle(this.canvas).overflowY;
    return overflow === "auto" || overflow === "scroll" ? this.canvas : null;
  }

  // ---- selection -----------------------------------------------------------
  select(blockId, { announce = false } = {}) {
    this.selectedId = blockId;
    this.container.querySelectorAll(".block").forEach((element) => {
      element.classList.toggle("is-selected", element.dataset.blockId === blockId);
    });
    this.setOutlineCurrent(this.sectionIdFor(blockId));
    const block = this.block(blockId);
    this.inspector.render(block ? BlockModel.clone(block) : null);
    this.updateStatusSection(blockId);
    if (announce && block) {
      this.announce(
        this.t("article.announce.blockSelected", {
          type: this.renderer.typeLabel(block.type),
        })
      );
    }
  }

  updateStatusSection(blockId) {
    if (!this.elements.statusSection) return;
    this.elements.statusSection.textContent = this.sectionTitle(blockId);
  }

  sectionTitle(blockId) {
    const index = this.indexOf(blockId);
    for (let cursor = index; cursor >= 0; cursor -= 1) {
      if (this.blocks[cursor].type === "heading") return this.blocks[cursor].text || this.title;
    }
    return this.title;
  }

  focusBlock(blockId) {
    const wrapper = this.container.querySelector(`[data-block-id="${blockId}"]`);
    if (!wrapper) return;
    wrapper.scrollIntoView({
      block: "nearest",
      behavior: this.reducedMotion ? "auto" : "smooth",
    });
    this.select(blockId);
    const target =
      wrapper.querySelector(
        ".block__body [data-field], .block__body button, .block__body a, " +
          ".block__body video, .block__body audio, .block__body iframe"
      ) || wrapper;
    target.focus({ preventScroll: true });
  }

  // ---- block operations ----------------------------------------------------
  insertBlock(type, afterId) {
    const block = BlockModel.create(type, this.nextId());
    const anchor = afterId ? this.indexOf(afterId) : -1;
    const index = anchor >= 0 ? anchor + 1 : afterId ? this.blocks.length : 0;
    this.blocks.splice(index, 0, block);
    this.renderAll();
    this.focusBlock(block.id);
    this.markDirty();
    this.announce(
      this.t("article.announce.inserted", { type: this.renderer.typeLabel(type) })
    );
  }

  moveBlock(blockId, delta) {
    const from = this.indexOf(blockId);
    if (from < 0) return;
    const to = Math.min(this.blocks.length - 1, Math.max(0, from + delta));
    if (to === from) return;
    const [block] = this.blocks.splice(from, 1);
    this.blocks.splice(to, 0, block);
    this.renderAll();
    this.focusBlock(block.id);
    this.markDirty();
    this.announce(
      this.t("article.announce.moved", { index: this.i18n.number(to + 1) })
    );
  }

  duplicateBlock(blockId) {
    const index = this.indexOf(blockId);
    if (index < 0) return;
    const copy = BlockModel.clone(this.blocks[index]);
    copy.id = this.nextId();
    this.blocks.splice(index + 1, 0, copy);
    this.renderAll();
    this.focusBlock(copy.id);
    this.markDirty();
    this.announce(
      this.t("article.announce.duplicated", {
        type: this.renderer.typeLabel(copy.type),
      })
    );
  }

  removeBlock(blockId) {
    const index = this.indexOf(blockId);
    if (index < 0) return;
    const [removed] = this.blocks.splice(index, 1);
    const next = this.blocks[Math.min(index, this.blocks.length - 1)];
    this.renderAll();
    if (next) this.focusBlock(next.id);
    else this.container.querySelector(".block-gap__button")?.focus();
    this.markDirty();
    this.announce(
      this.t("article.announce.removed", { type: this.renderer.typeLabel(removed.type) })
    );
  }

  updateBlock(blockId, patch, { refreshInspector = false } = {}) {
    const block = this.block(blockId);
    if (!block) return;
    Object.assign(block, patch);
    this.renderBlock(blockId);
    this.renderOutline();
    this.markDirty();
    this.scheduleWordCount();
    if (refreshInspector) this.inspector.render(BlockModel.clone(block));
  }

  tableAction(blockId, action) {
    const block = this.block(blockId);
    if (!block || block.type !== "table") return;
    if (action === "addRow") {
      block.rows = block.rows || [];
      block.rows.push((block.head || []).map(() => ""));
    } else if (action === "addColumn") {
      block.head = block.head || [];
      block.head.push("");
      (block.rows || []).forEach((row) => row.push(""));
    } else {
      return;
    }
    this.renderBlock(blockId);
    this.renderOutline();
    this.inspector.render(BlockModel.clone(block));
    this.markDirty();
    this.scheduleWordCount();
  }

  // ---- title and metadata --------------------------------------------------
  bindTitle() {
    const title = this.elements.docTitle;
    if (!title) return;
    title.addEventListener("input", () => {
      this.title = title.textContent.trim();
      if (this.elements.metaTitle) this.elements.metaTitle.value = this.title;
      this.renderOutline();
      this.markDirty();
    });
    title.addEventListener("keydown", (event) => {
      if (event.key === "Enter") event.preventDefault();
    });
    title.addEventListener("paste", (event) => {
      event.preventDefault();
      const text = event.clipboardData ? event.clipboardData.getData("text/plain") : "";
      ArticleEditor.insertPlainText(text.replace(/\s+/g, " "));
    });
  }

  bindMetadata() {
    const { metadataForm, metaLanguage, metaTitle, metaSummary } = this.elements;
    if (metadataForm) metadataForm.addEventListener("submit", (event) => event.preventDefault());
    if (metaLanguage) {
      metaLanguage.addEventListener("change", () => this.setContentLanguage(metaLanguage.value));
    }
    if (metaTitle) {
      metaTitle.addEventListener("input", () => {
        this.title = metaTitle.value;
        if (this.elements.docTitle) this.elements.docTitle.textContent = metaTitle.value;
        this.renderOutline();
        this.markDirty();
      });
    }
    if (metaSummary) metaSummary.addEventListener("input", () => this.markDirty());
  }

  renderMetadata() {
    const elements = this.elements;
    if (elements.metaTitle) elements.metaTitle.value = this.title;
    if (elements.metaSummary) elements.metaSummary.value = this.summary;
    if (elements.metaSlug) elements.metaSlug.value = this.slug;
    if (elements.metaLanguage) elements.metaLanguage.value = this.contentLanguage;
    if (elements.metaTags) {
      elements.metaTags.replaceChildren(
        ...this.tags.map((tag) => this.el("span", "chip", tag))
      );
    }
  }

  setContentLanguage(language) {
    this.contentLanguage = language;
    this.doc.setAttribute("lang", language);
    if (this.elements.docLocale) this.elements.docLocale.textContent = language;
    if (this.elements.metaLanguage) this.elements.metaLanguage.value = language;
    this.countWords();
    this.announce(this.t("article.announce.language", { language }));
    if (this.onContentLanguage) this.onContentLanguage(language);
  }

  // ---- saving --------------------------------------------------------------
  bindSaveReload() {
    if (this.elements.saveReload) {
      this.elements.saveReload.addEventListener("click", () => void this.reload());
    }
  }

  markDirty() {
    this.saveState = "dirty";
    this.renderSaveStatus();
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.save(), 900);
  }

  renderSaveStatus() {
    if (!this.elements.statusSave) return;
    const keys = {
      saved: "article.saved",
      dirty: "article.unsaved",
      saving: "article.saving",
      conflict: "article.conflict",
      error: "article.save.error",
    };
    this.elements.statusSave.textContent = this.t(keys[this.saveState] || "article.saved");
    if (this.elements.saveReload) {
      this.elements.saveReload.hidden = this.saveState !== "conflict";
    }
  }

  async save({ announce = false } = {}) {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.saveState === "saving") {
      this.saveQueued = true;
      return;
    }
    this.saveState = "saving";
    this.renderSaveStatus();
    const token = this.saveToken;
    const result = await this.api.save({
      project: this.project,
      locale: this.documentLocale,
      revision: this.revision,
      version: this.version,
      title: this.title,
      blocks: this.blocks,
    });
    if (token !== this.saveToken) return;
    if (result.ok) {
      this.revision = Number(result.data.revision) || this.revision;
      this.saveState = "saved";
      this.updatedAt = new Date();
      this.renderUpdated();
      this.renderSaveStatus();
      if (announce) {
        this.announce(this.t("article.announce.saved", { version: this.version }));
      }
    } else if (result.status === 409) {
      this.saveState = "conflict";
      this.renderSaveStatus();
      this.announce(this.t("article.announce.conflict"));
    } else if (result.status === 0 || result.status === 404) {
      // No scenario backend in this server process: the demo stays local.
      this.saveState = "saved";
      this.updatedAt = new Date();
      this.renderUpdated();
      this.renderSaveStatus();
    } else {
      this.saveState = "error";
      this.renderSaveStatus();
      this.raise(this.t("article.save.error"));
    }
    if (this.saveQueued) {
      this.saveQueued = false;
      window.setTimeout(() => void this.save(), 0);
    }
  }

  async reload() {
    const snapshot = await this.api.document(this.project, this.documentLocale);
    if (!snapshot) {
      this.raise(this.t("article.save.reloadFailed"));
      return;
    }
    this.load({ ...snapshot, project: this.project, remote: true });
    this.announce(this.t("article.announce.reloaded", { version: this.version }));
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
    const text = this.blocks
      .flatMap((block) => BlockModel.texts(block))
      .join(" ");
    this.wordCount = ArticleEditor.countWords(text, this.contentLanguage);
    const label = this.t("article.words", { count: this.wordCount });
    if (this.elements.docWords) this.elements.docWords.textContent = label;
    if (this.elements.statusWords) this.elements.statusWords.textContent = label;
  }

  // ---- versions ------------------------------------------------------------
  renderMeta() {
    if (this.elements.docTitle) this.elements.docTitle.textContent = this.title;
    if (this.elements.metaTitle) this.elements.metaTitle.value = this.title;
    const badge = this.t("article.versionBadge", { version: this.version });
    if (this.elements.docVersion) this.elements.docVersion.textContent = badge;
    if (this.elements.statusVersion) this.elements.statusVersion.textContent = badge;
    if (this.elements.docLocale) this.elements.docLocale.textContent = this.contentLanguage;
    if (this.elements.docStatus) {
      this.elements.docStatus.textContent = this.t(`article.status.${this.status}`);
    }
    this.renderUpdated();
  }

  renderUpdated() {
    if (!this.elements.docUpdated) return;
    this.elements.docUpdated.textContent = this.t("article.meta.updated", {
      time: this.i18n.date(this.updatedAt, { dateStyle: "medium", timeStyle: "short" }),
    });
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
    const units = [
      ["day", 86400],
      ["hour", 3600],
      ["minute", 60],
      ["second", 1],
    ];
    const [unit, size] = units.find(([, size]) => Math.abs(seconds) >= size) || ["second", 1];
    return i18n.relative(Math.round(seconds / size), unit);
  }

  renderHistory() {
    const list = this.elements.historyList;
    if (!list) return;
    list.replaceChildren(
      ...this.history.map((entry) => {
        const item = this.el("li", "history-item");
        if (entry.version === this.version) item.setAttribute("aria-current", "true");
        const badge = this.el("span", "badge numeric", `v${entry.version}`);
        const body = this.el("div", "history-item__body");
        body.append(this.el("p", "history-item__summary", this.historySummary(entry)));
        body.append(
          this.el("p", "history-item__time", ArticleEditor.relative(entry.at, this.i18n))
        );
        if (entry.version === this.version) {
          body.append(this.el("span", "badge badge--ok", this.t("article.history.current")));
        }
        item.append(badge, body);
        return item;
      })
    );
  }

  // ---- fields and suggestions ---------------------------------------------
  fieldElement(blockId, field) {
    const wrapper = this.container.querySelector(`[data-block-id="${blockId}"]`);
    if (!wrapper) return null;
    return Array.from(wrapper.querySelectorAll("[data-field]")).find(
      (element) => element.dataset.field === field
    ) || null;
  }

  fieldText(blockId, field) {
    const block = this.block(blockId);
    return block ? BlockModel.fieldValue(block, field) : "";
  }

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

  focusField(blockId, field, start, end) {
    const element = this.fieldElement(blockId, field);
    if (!element) return;
    element.focus();
    if (element.tagName === "TEXTAREA" || element.tagName === "INPUT") {
      element.setSelectionRange(start, end);
      return;
    }
    const range = ArticleEditor.rangeAt(element, start, end);
    if (!range) return;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  apply(suggestion) {
    const block = this.block(suggestion.blockId);
    if (!block) return { ok: false, reason: "stale" };
    const field = suggestion.field || "text";
    const current = BlockModel.fieldValue(block, field);
    if (current.slice(suggestion.start, suggestion.end) !== suggestion.before) {
      return { ok: false, reason: "conflict" };
    }
    const value = current.slice(0, suggestion.start) + suggestion.after +
      current.slice(suggestion.end);
    BlockModel.setFieldValue(block, field, value);
    this.renderBlock(block.id);
    this.focusField(block.id, field, suggestion.start, suggestion.start + suggestion.after.length);
    const version = this.bumpVersion({
      action: suggestion.action,
      section: this.sectionTitle(block.id),
    });
    this.markDirty();
    this.countWords();
    return { ok: true, version };
  }

  returnToAnchor(suggestion) {
    this.focusField(
      suggestion.blockId,
      suggestion.field || "text",
      suggestion.start,
      suggestion.end
    );
  }

  async suggestRemote(payload) {
    if (!this.remote) return null;
    return this.api.suggest({
      ...payload,
      project: this.project,
      locale: this.documentLocale,
    });
  }

  suggestionData() {
    return {
      variants: this.variants,
      translations: this.translations,
      translationLocale: this.translationLocale,
    };
  }

  // ---- events --------------------------------------------------------------
  bindContainer() {
    this.container.addEventListener("input", (event) => this.onInput(event));
    this.container.addEventListener("paste", (event) => this.onPaste(event));
    this.container.addEventListener("focusin", (event) => this.onFocusIn(event));
    this.container.addEventListener("click", (event) => this.onClick(event));
    this.container.addEventListener("keydown", (event) => this.onKeyDown(event));
    this.container.addEventListener("dragstart", (event) => this.onDragStart(event));
    this.container.addEventListener("dragover", (event) => this.onDragOver(event));
    this.container.addEventListener("dragleave", (event) => this.onDragLeave(event));
    this.container.addEventListener("drop", (event) => this.onDrop(event));
    this.container.addEventListener("dragend", () => this.clearDropMarks());
  }

  onInput(event) {
    const field = event.target.closest("[data-field]");
    if (!field) return;
    const wrapper = field.closest("[data-block-id]");
    const block = wrapper ? this.block(wrapper.dataset.blockId) : null;
    if (!block) return;
    const value =
      field.tagName === "TEXTAREA" ? field.value : field.textContent;
    BlockModel.setFieldValue(block, field.dataset.field, value);
    if (block.type === "heading" && field.dataset.field === "text") this.renderOutline();
    this.markDirty();
    this.scheduleWordCount();
  }

  onPaste(event) {
    const field = event.target.closest("[contenteditable]");
    if (!field || field.tagName === "TEXTAREA") return;
    event.preventDefault();
    const text = event.clipboardData ? event.clipboardData.getData("text/plain") : "";
    ArticleEditor.insertPlainText(text);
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

  onFocusIn(event) {
    const wrapper = event.target.closest("[data-block-id]");
    if (!wrapper) return;
    if (wrapper.dataset.blockId !== this.selectedId) this.select(wrapper.dataset.blockId);
  }

  onClick(event) {
    const action = event.target.closest("[data-block-action]");
    if (action) {
      const wrapper = action.closest("[data-block-id]");
      if (!wrapper) return;
      this.handleAction(wrapper.dataset.blockId, action.dataset.blockAction);
      return;
    }
    const insert = event.target.closest(".block-gap__button");
    if (insert) {
      this.inserter.open(insert, { afterId: insert.dataset.insertAfter || null });
      return;
    }
    const wrapper = event.target.closest("[data-block-id]");
    if (wrapper && wrapper.dataset.blockId !== this.selectedId) {
      this.select(wrapper.dataset.blockId);
    }
  }

  handleAction(blockId, action) {
    switch (action) {
      case "up":
        this.moveBlock(blockId, -1);
        break;
      case "down":
        this.moveBlock(blockId, 1);
        break;
      case "duplicate":
        this.duplicateBlock(blockId);
        break;
      case "remove":
        this.removeBlock(blockId);
        break;
      case "inspect":
        this.select(blockId);
        if (this.onInspect) this.onInspect(blockId);
        break;
      default:
        break;
    }
  }

  onKeyDown(event) {
    if (event.defaultPrevented) return;
    const wrapper = event.target.closest("[data-block-id]");
    if (!wrapper) return;
    if (event.altKey && event.key === "F10") {
      const first = wrapper.querySelector(".block__toolbar button");
      if (first) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      this.moveBlock(wrapper.dataset.blockId, event.key === "ArrowUp" ? -1 : 1);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && event.target.matches(".doc-heading")) {
      event.preventDefault();
      this.insertBlock("paragraph", wrapper.dataset.blockId);
    }
  }

  // ---- drag and drop -------------------------------------------------------
  onDragStart(event) {
    const handle = event.target.closest("[data-drag-block]");
    if (!handle) return;
    this.dragId = handle.dataset.dragBlock;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", this.dragId);
  }

  onDragOver(event) {
    if (!this.dragId) return;
    const wrapper = event.target.closest("[data-block-id]");
    if (!wrapper || wrapper.dataset.blockId === this.dragId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    this.clearDropMarks();
    const rect = wrapper.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    wrapper.classList.add(after ? "block--drop-after" : "block--drop-before");
  }

  onDragLeave(event) {
    const wrapper = event.target.closest("[data-block-id]");
    if (wrapper) wrapper.classList.remove("block--drop-before", "block--drop-after");
  }

  onDrop(event) {
    if (!this.dragId) return;
    const wrapper = event.target.closest("[data-block-id]");
    if (!wrapper) return;
    event.preventDefault();
    const after = wrapper.classList.contains("block--drop-after");
    this.dropOn(this.dragId, wrapper.dataset.blockId, after);
    this.dragId = null;
    this.clearDropMarks();
  }

  clearDropMarks() {
    this.container.querySelectorAll(".block").forEach((element) => {
      element.classList.remove("block--drop-before", "block--drop-after");
    });
  }

  dropOn(dragId, targetId, after) {
    const from = this.indexOf(dragId);
    const target = this.indexOf(targetId);
    if (from < 0 || target < 0 || from === target) return;
    let to = target + (after ? 1 : 0);
    const [block] = this.blocks.splice(from, 1);
    if (from < to) to -= 1;
    this.blocks.splice(to, 0, block);
    this.renderAll();
    this.focusBlock(block.id);
    this.markDirty();
    this.announce(this.t("article.announce.moved", { index: this.i18n.number(to + 1) }));
  }

  // ---- refresh and announcements -----------------------------------------
  refresh() {
    this.renderAll();
    this.renderMeta();
    this.renderHistory();
    this.countWords();
    this.renderSaveStatus();
    this.select(this.selectedId);
    if (this.elements.docTitle) this.elements.docTitle.textContent = this.title;
  }

  announce(message) {
    if (!this.live) return;
    this.live.textContent = "";
    window.setTimeout(() => {
      this.live.textContent = message;
    }, 30);
  }

  raise(message) {
    if (!this.alertLive) return;
    this.alertLive.textContent = "";
    window.setTimeout(() => {
      this.alertLive.textContent = message;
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
    this.textarea = null;
    this.suppressed = false;
    element.hidden = true;
    element.addEventListener("pointerdown", (event) => event.preventDefault());
    this.buttons.forEach((button) => {
      button.addEventListener("click", () => this.activate(button));
    });
    element.addEventListener("keydown", (event) => this.onKeyDown(event));
    document.addEventListener("selectionchange", () => this.onSelectionChange());
    doc.addEventListener("select", (event) => this.onControlChange(event), true);
    doc.addEventListener("keyup", (event) => this.onControlChange(event));
    doc.addEventListener("pointerup", (event) => this.onControlChange(event));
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

  fieldOf(node) {
    const element = node && node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    return element ? element.closest("[data-field]") : null;
  }

  capture() {
    const active = document.activeElement;
    if (active && active.matches("textarea[data-field]")) return this.captureTextarea(active);
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const field = this.fieldOf(range.startContainer);
    if (!field || field !== this.fieldOf(range.endContainer)) return null;
    if (!this.doc.contains(field)) return null;
    const quote = range.toString();
    if (!quote.trim()) return null;
    const prefix = range.cloneRange();
    prefix.selectNodeContents(field);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    const wrapper = field.closest("[data-block-id]");
    if (!wrapper) return null;
    return {
      blockId: wrapper.dataset.blockId,
      field: field.dataset.field,
      start,
      end: start + quote.length,
      quote,
    };
  }

  captureTextarea(textarea) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    if (start === end) return null;
    const quote = textarea.value.slice(start, end);
    if (!quote.trim()) return null;
    const wrapper = textarea.closest("[data-block-id]");
    if (!wrapper) return null;
    return {
      blockId: wrapper.dataset.blockId,
      field: textarea.dataset.field,
      start,
      end,
      quote,
    };
  }

  onControlChange(event) {
    if (!event.target.matches("textarea[data-field]")) return;
    this.onSelectionChange();
  }

  onSelectionChange() {
    if (this.suppressed || this.element.contains(document.activeElement)) return;
    const selection = this.capture();
    if (!selection) {
      this.hide();
      return;
    }
    this.selection = selection;
    const active = document.activeElement;
    if (active && active.matches("textarea[data-field]")) {
      this.textarea = active;
      this.range = null;
    } else {
      this.textarea = null;
      this.range = window.getSelection().getRangeAt(0).cloneRange();
    }
    this.show();
  }

  show() {
    this.element.hidden = false;
    this.resetTabStops();
    this.position();
  }

  position() {
    let anchor = null;
    if (this.textarea) anchor = this.textarea.getBoundingClientRect();
    else if (this.range) anchor = this.range.getBoundingClientRect();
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
    this.textarea = null;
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
    const selection = this.selection;
    const range = this.range;
    const textarea = this.textarea;
    this.hide();
    if (textarea && selection) {
      textarea.focus();
      textarea.setSelectionRange(selection.start, selection.end);
      return;
    }
    if (!range) return;
    const field = this.fieldOf(range.startContainer);
    if (field) field.focus();
    this.suppressed = true;
    const active = window.getSelection();
    active.removeAllRanges();
    active.addRange(range);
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
