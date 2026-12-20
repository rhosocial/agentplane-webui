// src/rhosocial/webui/static/js/select-menu.js
// Progressive enhancement of a native <select> into a styled dropdown
// (trigger + listbox), keeping the select as the source of truth: choosing an
// item sets its value and dispatches its change event, so the code that owns
// the select never changes.
//
// Usage:
//   new WebUISelectMenu(document.getElementById("theme-select"));
//   WebUISelectMenu.enhanceAll(document, "#theme-select, #font-select");

export class WebUISelectMenu {
  static enhanceAll(root = document, selector = "select[data-select-menu]") {
    return Array.from(root.querySelectorAll(selector), (select) => new WebUISelectMenu(select));
  }

  constructor(select) {
    if (!select) throw new Error("WebUISelectMenu: a select element is required");
    this.select = select;
    this.wrapper = document.createElement("span");
    this.wrapper.className = "select-menu";
    this.trigger = document.createElement("button");
    this.trigger.type = "button";
    this.trigger.className = "select-menu__trigger";
    this.trigger.setAttribute("aria-haspopup", "listbox");
    this.trigger.setAttribute("aria-expanded", "false");
    this.value = document.createElement("span");
    this.value.className = "select-menu__value";
    this.caret = document.createElement("span");
    this.caret.className = "select-menu__caret";
    this.caret.setAttribute("aria-hidden", "true");
    this.caret.textContent = "▾";
    this.trigger.append(this.value, this.caret);
    this.menu = document.createElement("div");
    this.menu.className = "select-menu__menu";
    this.menu.setAttribute("role", "listbox");
    this.menu.hidden = true;
    this.wrapper.append(this.trigger, this.menu);

    const holder = select.closest("label");
    if (holder) holder.after(this.wrapper);
    else select.after(this.wrapper);
    select.hidden = true;

    this.onTriggerKeyDown = this.onTriggerKeyDown.bind(this);
    this.onMenuKeyDown = this.onMenuKeyDown.bind(this);
    this.onDocumentPointer = this.onDocumentPointer.bind(this);
    this.trigger.addEventListener("click", () => (this.isOpen ? this.close() : this.open()));
    this.trigger.addEventListener("keydown", this.onTriggerKeyDown);
    this.menu.addEventListener("keydown", this.onMenuKeyDown);
    document.addEventListener("pointerdown", this.onDocumentPointer);
    select.addEventListener("change", () => this.render());
    this.observer = new MutationObserver(() => this.render());
    this.observer.observe(select, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["disabled", "selected", "value", "label"],
    });
    // The page's axis code changes the select programmatically without an
    // event; the document attributes it sets are the observable side effect.
    this.rootObserver = new MutationObserver(() => this.render());
    this.rootObserver.observe(document.documentElement, { attributes: true });
    this.render();
  }

  get isOpen() {
    return this.trigger.getAttribute("aria-expanded") === "true";
  }

  get options() {
    return Array.from(this.menu.querySelectorAll("[role='option']:not([disabled])"));
  }

  label() {
    const holder = this.select.closest("label");
    const hidden = holder ? holder.querySelector(".sr-only") : null;
    return (
      (hidden && hidden.textContent.trim()) ||
      this.select.getAttribute("aria-label") ||
      ""
    );
  }

  render() {
    const options = Array.from(this.select.options);
    this.menu.replaceChildren(
      ...options.map((option) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "select-menu__option";
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(option.selected));
        item.disabled = option.disabled;
        item.dataset.value = option.value;
        item.textContent = option.textContent;
        item.addEventListener("click", () => this.choose(option.value));
        return item;
      })
    );
    const selected = this.select.selectedOptions[0];
    const text = selected ? selected.textContent.trim() : "";
    this.value.textContent = text;
    const label = this.label();
    this.trigger.setAttribute("aria-label", label ? `${label}: ${text}` : text);
  }

  open() {
    this.menu.hidden = false;
    this.trigger.setAttribute("aria-expanded", "true");
    const current =
      this.menu.querySelector("[role='option'][aria-selected='true']:not([disabled])") ||
      this.options[0];
    if (current) current.focus();
    return this;
  }

  close({ focus = false } = {}) {
    this.menu.hidden = true;
    this.trigger.setAttribute("aria-expanded", "false");
    if (focus) this.trigger.focus();
    return this;
  }

  choose(value) {
    this.select.value = value;
    this.select.dispatchEvent(new Event("change", { bubbles: true }));
    this.render();
    this.close({ focus: true });
  }

  move(current, delta) {
    const options = this.options;
    if (!options.length) return;
    const position = options.indexOf(current);
    options[(position + delta + options.length) % options.length].focus();
  }

  onTriggerKeyDown(event) {
    if (!["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) return;
    event.preventDefault();
    this.open();
  }

  onMenuKeyDown(event) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this.move(document.activeElement, 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        this.move(document.activeElement, -1);
        break;
      case "Home":
        event.preventDefault();
        if (this.options[0]) this.options[0].focus();
        break;
      case "End":
        event.preventDefault();
        if (this.options.length) this.options[this.options.length - 1].focus();
        break;
      case "Escape":
        event.preventDefault();
        this.close({ focus: true });
        break;
      case "Tab":
        this.close();
        break;
      default:
        break;
    }
  }

  onDocumentPointer(event) {
    if (!this.isOpen) return;
    if (this.wrapper.contains(event.target)) return;
    this.close();
  }

  destroy() {
    this.observer.disconnect();
    this.rootObserver.disconnect();
    this.wrapper.remove();
    this.select.hidden = false;
    document.removeEventListener("pointerdown", this.onDocumentPointer);
  }
}
