// demo/chat/search-overlay.js
// The rail's conversation search: a modal command palette over the sessions
// already listed in the rail. DOM focus stays in the combobox input while
// aria-activedescendant tracks the active option, so the arrow keys never move
// focus out of the field. Recent picks are remembered per browser.

import { WebUIDialog } from "../../src/rhosocial/webui/static/js/dialog.js";

const RECENT_KEY = "chatdemo-recent-conversations";
const MAX_RECENT = 5;

export class ConversationSearch {
  constructor({
    trigger,
    dialog,
    input,
    listbox,
    heading,
    empty,
    clear,
    source,
    i18n,
    onSelect,
  }) {
    if (!trigger || !dialog || !input || !listbox || !source) {
      throw new Error(
        "ConversationSearch: trigger, dialog, input, listbox and source are required"
      );
    }
    this.trigger = trigger;
    this.element = dialog;
    this.input = input;
    this.listbox = listbox;
    this.heading = heading;
    this.empty = empty;
    this.clear = clear;
    this.source = source;
    this.i18n = i18n;
    this.onSelect = onSelect;
    this.dialog = new WebUIDialog(dialog);
    this.query = "";
    this.entries = [];
    this.activeIndex = -1;
    this.bind();
  }

  // ---- wiring -------------------------------------------------------------
  bind() {
    this.onTriggerClick = () => this.open();
    this.onDocumentKeyDown = (event) => this.shortcut(event);
    this.onInput = () => this.update(this.input.value);
    this.onInputKeyDown = (event) => this.key(event);
    this.onDialogKeyDown = (event) => this.cycle(event);
    this.onListPointerDown = (event) => event.preventDefault();
    this.onListClick = (event) => this.pick(event);
    this.onClearClick = () => this.reset();
    this.onDialogClose = () => this.closed();
    this.onLanguage = () => this.update(this.input.value);
    this.trigger.addEventListener("click", this.onTriggerClick);
    document.addEventListener("keydown", this.onDocumentKeyDown);
    this.input.addEventListener("input", this.onInput);
    this.input.addEventListener("keydown", this.onInputKeyDown);
    this.element.addEventListener("keydown", this.onDialogKeyDown);
    this.listbox.addEventListener("pointerdown", this.onListPointerDown);
    this.listbox.addEventListener("click", this.onListClick);
    if (this.clear) this.clear.addEventListener("click", this.onClearClick);
    this.element.addEventListener("close", this.onDialogClose);
    this.unsubscribe = this.i18n.subscribe(this.onLanguage);
  }

  destroy() {
    this.trigger.removeEventListener("click", this.onTriggerClick);
    document.removeEventListener("keydown", this.onDocumentKeyDown);
    this.input.removeEventListener("input", this.onInput);
    this.input.removeEventListener("keydown", this.onInputKeyDown);
    this.element.removeEventListener("keydown", this.onDialogKeyDown);
    this.listbox.removeEventListener("pointerdown", this.onListPointerDown);
    this.listbox.removeEventListener("click", this.onListClick);
    if (this.clear) this.clear.removeEventListener("click", this.onClearClick);
    this.element.removeEventListener("close", this.onDialogClose);
    this.unsubscribe();
  }

  // ---- open and close -----------------------------------------------------
  open() {
    if (this.element.open) return this;
    this.input.value = "";
    this.dialog.open(this.trigger);
    this.input.setAttribute("aria-expanded", "true");
    this.update("");
    return this;
  }

  close() {
    this.dialog.close();
    return this;
  }

  closed() {
    this.input.setAttribute("aria-expanded", "false");
    this.input.removeAttribute("aria-activedescendant");
    this.activeIndex = -1;
    if (this.clear) this.clear.hidden = true;
  }

  shortcut(event) {
    if (event.defaultPrevented || event.repeat) return;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
    if (event.key.toLowerCase() !== "k" && event.code !== "KeyK") return;
    event.preventDefault();
    if (this.element.open) this.close();
    else this.open();
  }

  // ---- keyboard -----------------------------------------------------------
  key(event) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this.move(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        this.move(-1);
        break;
      case "Enter":
        event.preventDefault();
        this.choose(this.activeEntry());
        break;
      case "Escape":
        event.preventDefault();
        this.close();
        break;
      default:
        break;
    }
  }

  // The native modal dialog already makes the page inert; this keeps Tab
  // cycling between the field and the clear button instead of leaving the
  // document for the browser chrome.
  cycle(event) {
    if (event.key !== "Tab") return;
    const stops = Array.from(
      this.element.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select, ' +
          'textarea, [tabindex]:not([tabindex="-1"])'
      )
    ).filter((item) => item.getClientRects().length > 0);
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  move(delta) {
    if (!this.entries.length) return;
    const count = this.entries.length;
    const start = this.activeIndex < 0 ? (delta > 0 ? -1 : 0) : this.activeIndex;
    this.activeIndex = (start + delta + count) % count;
    this.sync();
  }

  activeEntry() {
    return this.entries[this.activeIndex] || null;
  }

  // ---- candidates ---------------------------------------------------------
  items() {
    return Array.from(this.source.querySelectorAll("[data-session]"), (button) => {
      const title = button.querySelector(".conversation-item__title");
      const meta = button.querySelector(".conversation-item__meta");
      return {
        id: button.dataset.session || "",
        title: title ? title.textContent.trim() : button.textContent.trim(),
        meta: meta ? meta.textContent.trim() : "",
        current:
          button.getAttribute("aria-current") === "true" ||
          button.classList.contains("is-active"),
      };
    }).filter((item) => item.id);
  }

  candidates() {
    const items = this.items();
    const language = this.i18n.current;
    const query = this.query.toLocaleLowerCase(language);
    if (!query) {
      const recents = this.recents();
      const rank = (id) => {
        const index = recents.indexOf(id);
        if (index !== -1) return index;
        return recents.length + items.findIndex((item) => item.id === id);
      };
      return [...items].sort((left, right) => rank(left.id) - rank(right.id));
    }
    return items.filter((item) =>
      item.title.toLocaleLowerCase(language).includes(query)
    );
  }

  // ---- rendering ----------------------------------------------------------
  update(value) {
    this.query = value.trim();
    this.entries = this.candidates();
    this.activeIndex = this.entries.length ? 0 : -1;
    if (this.clear) this.clear.hidden = value.length === 0;
    this.render();
  }

  render() {
    const typed = this.input.value.trim();
    if (this.heading) {
      const key = this.query ? "chatdemo.search.results" : "chatdemo.search.recent";
      this.heading.textContent = this.i18n.t(key);
      this.heading.hidden = this.entries.length === 0;
    }
    if (this.empty) {
      this.empty.hidden = this.entries.length > 0 || !this.query;
      this.empty.textContent = this.i18n.t("chatdemo.search.empty", { query: typed });
    }
    this.listbox.replaceChildren(
      ...this.entries.map((entry, index) => this.option(entry, index))
    );
    this.sync();
  }

  option(entry, index) {
    const item = document.createElement("li");
    item.className = "search-option";
    item.id = this.optionId(entry);
    item.setAttribute("role", "option");
    item.dataset.session = entry.id;
    item.setAttribute("aria-selected", String(index === this.activeIndex));
    if (entry.current) item.setAttribute("aria-current", "true");
    const title = document.createElement("span");
    title.className = "search-option__title";
    this.highlight(title, entry.title);
    const meta = document.createElement("span");
    meta.className = "search-option__meta";
    meta.textContent = entry.meta;
    item.append(title, meta);
    if (entry.current) {
      const marker = document.createElement("span");
      marker.className = "search-option__current";
      marker.setAttribute("aria-hidden", "true");
      marker.textContent = "✓";
      item.append(marker);
    }
    return item;
  }

  optionId(entry) {
    return `search-option-${entry.id.replace(/[^\w-]/g, "-")}`;
  }

  highlight(element, text) {
    const language = this.i18n.current;
    const query = this.query.toLocaleLowerCase(language);
    if (!query) {
      element.textContent = text;
      return;
    }
    const lower = text.toLocaleLowerCase(language);
    const nodes = [];
    let start = 0;
    let index = lower.indexOf(query, start);
    while (index !== -1) {
      if (index > start) nodes.push(document.createTextNode(text.slice(start, index)));
      const mark = document.createElement("mark");
      mark.textContent = text.slice(index, index + query.length);
      nodes.push(mark);
      start = index + query.length;
      index = lower.indexOf(query, start);
    }
    if (start < text.length) nodes.push(document.createTextNode(text.slice(start)));
    element.replaceChildren(...nodes);
  }

  sync() {
    const options = Array.from(this.listbox.querySelectorAll('[role="option"]'));
    options.forEach((option, index) => {
      option.setAttribute("aria-selected", String(index === this.activeIndex));
    });
    const active = this.element.open ? options[this.activeIndex] : null;
    if (active) {
      this.input.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
    } else {
      this.input.removeAttribute("aria-activedescendant");
    }
  }

  // ---- picking ------------------------------------------------------------
  pick(event) {
    const option = event.target.closest('[role="option"]');
    if (!option) return;
    const entry = this.entries.find((item) => item.id === option.dataset.session);
    if (entry) this.choose(entry);
  }

  choose(entry) {
    if (!entry) return;
    this.remember(entry.id);
    this.close();
    if (this.onSelect) this.onSelect(entry.id);
  }

  reset() {
    this.input.value = "";
    this.update("");
    this.input.focus();
  }

  // ---- recent picks -------------------------------------------------------
  recents() {
    try {
      const value = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
      return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
    } catch {
      return [];
    }
  }

  remember(id) {
    const next = [id, ...this.recents().filter((item) => item !== id)].slice(0, MAX_RECENT);
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // A browser with storage disabled keeps recency for this page only.
    }
  }
}
