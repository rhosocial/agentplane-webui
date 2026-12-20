// src/rhosocial/webui/static/js/tag-input.js
// Editable tag group: the chips plus the text field that creates them. The
// values live in a hidden input, so a plain form submits them, and every
// change emits "tag:add" or "tag:remove" on the root with the tag and the
// current values in event.detail. The layout half is
// 40-composites/tag-input.css.
//
// Usage:
//   const tags = new WebUITagInput(document.querySelector("[data-tag-input]"));
//   tags.add("css");
//   tags.remove("css");
//   tags.values;                        // ["html", "css"]
//   tags.setDisabled(true);
//   tags.clear();
//   // the root emits "tag:add" / "tag:remove" with { value, values }
//
//   WebUITagInput.enhanceAll(document);

export class WebUITagInput {
  static SELECTOR = "[data-tag-input]";

  static LIST_SELECTOR = "[data-tag-input-list]";

  static FIELD_SELECTOR = "[data-tag-input-field]";

  static VALUE_SELECTOR = "[data-tag-input-value]";

  static MESSAGES = {
    remove: "tagInput.remove",
  };

  static enhanceAll(root = document, options = {}) {
    return Array.from(root.querySelectorAll(WebUITagInput.SELECTOR), (element) =>
      new WebUITagInput(element, options)
    );
  }

  constructor(
    root,
    {
      max = null,
      dedupe = true,
      caseSensitive = false,
      disabled = false,
      values = null,
      i18n = null,
      removeLabel = null,
    } = {}
  ) {
    if (!root) throw new Error("WebUITagInput: a root element is required");
    this.root = root;
    this.field = root.querySelector(WebUITagInput.FIELD_SELECTOR);
    if (!this.field) {
      throw new Error("WebUITagInput: the root needs [data-tag-input-field]");
    }
    this.list = root.querySelector(WebUITagInput.LIST_SELECTOR);
    if (!this.list) {
      this.list = document.createElement("ul");
      this.list.className = "tag-input__list";
      this.list.setAttribute("role", "list");
      this.field.before(this.list);
    }
    this.hidden =
      root.querySelector(WebUITagInput.VALUE_SELECTOR) ||
      root.querySelector("input[type='hidden']");
    if (!this.hidden) {
      this.hidden = document.createElement("input");
      this.hidden.type = "hidden";
      this.hidden.name = root.dataset.tagInputName || "";
      root.append(this.hidden);
    }
    const limit = Number(root.dataset.tagInputMax);
    const hasLimit = root.dataset.tagInputMax !== undefined && Number.isFinite(limit);
    this.max = max ?? (hasLimit ? limit : null);
    this.dedupe = dedupe;
    this.caseSensitive = caseSensitive;
    this.i18n = i18n;
    this.removeLabel = removeLabel;
    this.items = [];
    const initial = values === null ? this.hidden.value.split(",") : Array.from(values);
    initial.forEach((entry) => {
      this.pieces(entry).forEach((piece) => {
        if (this.accepts(piece)) this.items.push(piece);
      });
    });
    this.onFieldKeyDown = this.onFieldKeyDown.bind(this);
    this.onFieldPaste = this.onFieldPaste.bind(this);
    this.onRootClick = this.onRootClick.bind(this);
    this.field.addEventListener("keydown", this.onFieldKeyDown);
    this.field.addEventListener("paste", this.onFieldPaste);
    this.root.addEventListener("click", this.onRootClick);
    this.setDisabled(disabled || this.field.disabled);
  }

  // ---- state --------------------------------------------------------------
  get values() {
    return [...this.items];
  }

  get disabled() {
    return this.field.disabled;
  }

  get full() {
    return this.max !== null && this.items.length >= this.max;
  }

  key(value) {
    return this.caseSensitive ? value : value.toLowerCase();
  }

  pieces(value) {
    return String(value)
      .split(",")
      .map((part) => part.replace(/\s+/g, " ").trim())
      .filter(Boolean);
  }

  accepts(value) {
    if (this.full) return false;
    return !this.dedupe || !this.items.some((item) => this.key(item) === this.key(value));
  }

  indexOf(value) {
    const key = this.key(String(value).trim());
    return this.items.findIndex((item) => this.key(item) === key);
  }

  // ---- mutations ----------------------------------------------------------
  add(value) {
    if (this.disabled) return false;
    const added = [];
    this.pieces(value).forEach((piece) => {
      if (!this.accepts(piece)) return;
      this.items.push(piece);
      added.push(piece);
    });
    if (!added.length) return false;
    this.render();
    added.forEach((piece) => this.emit("tag:add", piece));
    return true;
  }

  remove(target, { focus = false } = {}) {
    if (this.disabled) return false;
    const index = typeof target === "number" ? target : this.indexOf(target);
    if (index < 0 || index >= this.items.length) return false;
    const [value] = this.items.splice(index, 1);
    this.render();
    if (focus) this.field.focus();
    this.emit("tag:remove", value);
    return true;
  }

  clear() {
    if (this.disabled) return this;
    const removed = this.values;
    this.items = [];
    this.render();
    removed.forEach((value) => this.emit("tag:remove", value));
    return this;
  }

  setDisabled(disabled) {
    this.field.disabled = disabled;
    this.root.toggleAttribute("data-disabled", disabled);
    this.render();
    return this;
  }

  // ---- rendering ----------------------------------------------------------
  label(value) {
    if (this.removeLabel) return this.removeLabel(value);
    const key = WebUITagInput.MESSAGES.remove;
    if (this.i18n) {
      const translated = this.i18n.t(key, { tag: value });
      if (translated !== key) return translated;
    }
    return `Remove ${value}`;
  }

  emit(type, value) {
    this.root.dispatchEvent(
      new CustomEvent(type, { detail: { value, values: this.values }, bubbles: true })
    );
  }

  render() {
    this.list.replaceChildren(
      ...this.items.map((value) => {
        const item = document.createElement("li");
        item.className = "tag-input__item";
        const chip = document.createElement("span");
        chip.className = "chip chip--accent";
        const text = document.createElement("span");
        text.className = "tag-input__tag";
        text.textContent = value;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "chip__remove";
        remove.disabled = this.disabled;
        remove.setAttribute("aria-label", this.label(value));
        remove.textContent = "✕";
        remove.addEventListener("click", () => this.remove(value, { focus: true }));
        chip.append(text, remove);
        item.append(chip);
        return item;
      })
    );
    this.hidden.value = this.items.join(",");
    this.root.toggleAttribute("data-full", this.full);
    return this;
  }

  // ---- events -------------------------------------------------------------
  onFieldKeyDown(event) {
    if (event.isComposing) return;
    if (event.key === "Enter" || event.key === ",") {
      if (!this.field.value.trim()) {
        if (event.key === ",") event.preventDefault();
        return;
      }
      event.preventDefault();
      if (this.add(this.field.value)) this.field.value = "";
      return;
    }
    if (event.key === "Backspace" && !this.field.value && this.items.length) {
      event.preventDefault();
      this.remove(this.items.length - 1);
    }
  }

  onFieldPaste(event) {
    const text = event.clipboardData ? event.clipboardData.getData("text") : "";
    if (!text.includes(",") && !text.includes("\n")) return;
    event.preventDefault();
    if (this.add(text.replace(/\n/g, ","))) this.field.value = "";
  }

  onRootClick(event) {
    if (this.disabled) return;
    if (event.target.closest("button, input")) return;
    this.field.focus();
  }

  destroy() {
    this.field.removeEventListener("keydown", this.onFieldKeyDown);
    this.field.removeEventListener("paste", this.onFieldPaste);
    this.root.removeEventListener("click", this.onRootClick);
    this.list.replaceChildren();
  }
}
