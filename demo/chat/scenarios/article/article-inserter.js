// demo/chat/scenarios/article/article-inserter.js
// The block inserter: a searchable panel that opens from a "+" between blocks
// (or at the end), lists the block types by group, and reports the chosen type
// to the editor. It is a non-modal dialog: Escape closes it and returns focus
// to the button that opened it.

import { BlockModel } from "./article-blocks.js";

export class BlockInserter {
  static sequence = 0;

  static GROUPS = [
    {
      id: "text",
      types: ["paragraph", "heading", "list", "quote", "alert", "code", "markdown", "latex"],
    },
    { id: "structure", types: ["table", "mermaid"] },
    { id: "media", types: ["image", "video", "audio", "pdf"] },
  ];

  constructor({ i18n, onInsert }) {
    this.i18n = i18n;
    this.onInsert = onInsert;
    this.panel = null;
    this.anchor = null;
    this.afterId = null;
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  el(tag, className = null, text = null) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== null) element.textContent = text;
    return element;
  }

  get isOpen() {
    return Boolean(this.panel);
  }

  // ---- open and close ------------------------------------------------------
  open(anchor, { afterId = null } = {}) {
    if (this.panel && this.anchor === anchor) {
      this.close();
      return;
    }
    this.close({ focus: false });
    this.anchor = anchor;
    this.afterId = afterId;
    this.panel = this.render();
    anchor.setAttribute("aria-expanded", "true");
    anchor.parentElement.append(this.panel);
    this.search.focus();
  }

  close({ focus = true } = {}) {
    const anchor = this.anchor;
    if (this.panel) this.panel.remove();
    this.panel = null;
    this.anchor = null;
    this.afterId = null;
    if (anchor) {
      anchor.setAttribute("aria-expanded", "false");
      if (focus) anchor.focus();
    }
  }

  // ---- markup --------------------------------------------------------------
  render() {
    const id = `inserter-${(BlockInserter.sequence += 1)}`;
    const panel = this.el("div", "inserter");
    panel.id = id;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", this.t("block.inserter.title"));
    this.anchor.setAttribute("aria-controls", id);

    const head = this.el("div", "inserter__head");
    const label = this.el("label", "sr-only", this.t("block.inserter.search"));
    const search = this.el("input", "input inserter__search");
    search.type = "search";
    search.autocomplete = "off";
    search.id = `${id}-search`;
    label.htmlFor = search.id;
    this.search = search;
    const close = this.el("button", "icon-button inserter__close", "✕");
    close.type = "button";
    close.setAttribute("aria-label", this.t("block.inserter.close"));
    close.addEventListener("click", () => this.close());
    head.append(label, search, close);

    const body = this.el("div", "inserter__body");
    BlockInserter.GROUPS.forEach((group) => body.append(this.group(group, id)));
    const empty = this.el("p", "inserter__empty muted", this.t("block.inserter.empty"));
    empty.hidden = true;
    this.empty = empty;

    panel.append(head, body, empty);
    search.addEventListener("input", () => this.filter(search.value));
    search.addEventListener("keydown", (event) => this.onSearchKeyDown(event));
    panel.addEventListener("keydown", (event) => this.onKeyDown(event));
    return panel;
  }

  group(group, id) {
    const section = this.el("section", "inserter__group");
    section.dataset.group = group.id;
    const titleId = `${id}-${group.id}`;
    const title = this.el(
      "h3",
      "inserter__group-title",
      this.t(`block.inserter.group.${group.id}`)
    );
    title.id = titleId;
    section.setAttribute("aria-labelledby", titleId);
    const grid = this.el("div", "inserter__grid");
    group.types.forEach((type) => grid.append(this.typeButton(type)));
    section.append(title, grid);
    return section;
  }

  typeButton(type) {
    const button = this.el("button", "inserter__type");
    button.type = "button";
    button.dataset.type = type;
    const icon = this.el("span", "inserter__icon", BlockModel.ICONS[type] || "+");
    icon.setAttribute("aria-hidden", "true");
    const label = this.el("span", "inserter__label", this.t(`block.type.${type}`));
    button.append(icon, label);
    button.addEventListener("click", () => this.insert(type));
    return button;
  }

  // ---- behaviour -----------------------------------------------------------
  insert(type) {
    const afterId = this.afterId;
    this.close({ focus: false });
    if (this.onInsert) this.onInsert(type, afterId);
  }

  visibleTypes() {
    if (!this.panel) return [];
    return Array.from(this.panel.querySelectorAll(".inserter__type")).filter(
      (button) => !button.closest("[hidden]")
    );
  }

  filter(query) {
    const needle = query.trim().toLowerCase();
    let visible = 0;
    this.panel.querySelectorAll(".inserter__type").forEach((button) => {
      const matches = !needle || button.textContent.toLowerCase().includes(needle);
      button.hidden = !matches;
      if (matches) visible += 1;
    });
    this.panel.querySelectorAll(".inserter__group").forEach((section) => {
      section.hidden = !section.querySelector(".inserter__type:not([hidden])");
    });
    this.empty.hidden = visible > 0;
  }

  onSearchKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "Enter") {
      const types = this.visibleTypes();
      if (!types.length) return;
      event.preventDefault();
      if (event.key === "Enter") types[0].click();
      else types[0].focus();
    }
  }

  onKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      this.close();
      return;
    }
    const types = this.visibleTypes();
    const current = types.indexOf(document.activeElement);
    if (current < 0) return;
    const columns = this.columnCount();
    let next = null;
    if (event.key === "ArrowDown") next = current + columns;
    else if (event.key === "ArrowUp") next = current - columns;
    else if (event.key === "ArrowRight") next = current + 1;
    else if (event.key === "ArrowLeft") next = current - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = types.length - 1;
    else return;
    event.preventDefault();
    if (next >= 0 && next < types.length) types[next].focus();
  }

  columnCount() {
    const grid = this.panel
      ? this.panel.querySelector(".inserter__group:not([hidden]) .inserter__grid")
      : null;
    if (!grid) return 1;
    return Math.max(1, window.getComputedStyle(grid).gridTemplateColumns.split(" ").length);
  }
}
