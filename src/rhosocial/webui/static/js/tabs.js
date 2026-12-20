// src/rhosocial/webui/static/js/tabs.js
// APG tabs: one tab in the page tab sequence, arrow keys move between tabs,
// Home/End jump to the edges, and the matching panel is shown. Arrow keys
// follow the visual direction, so they swap under dir="rtl".
//
// Usage:
//   new WebUITabs(document.querySelector("#settings-tabs"));
//   WebUITabs.enhanceAll();             // every [data-tabs] tablist

export class WebUITabs {
  constructor(tablist, { onActivate = null } = {}) {
    if (!tablist) throw new Error("WebUITabs: a tablist element is required");
    this.tablist = tablist;
    this.onActivate = onActivate;
    this.tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    this.panels = this.tabs.map((tab) => {
      const controls = tab.getAttribute("aria-controls");
      return controls ? document.getElementById(controls) : null;
    });
    this.onKeyDown = this.onKeyDown.bind(this);
    tablist.addEventListener("keydown", this.onKeyDown);
    this.tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => this.activate(index));
    });
    const selected = this.tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true");
    this.activate(selected < 0 ? 0 : selected);
  }

  static enhanceAll(root = document) {
    return Array.from(root.querySelectorAll("[data-tabs]"), (tablist) => new WebUITabs(tablist));
  }

  get enabled() {
    return this.tabs
      .map((tab, index) => ({ tab, index }))
      .filter(({ tab }) => !tab.disabled && tab.getAttribute("aria-disabled") !== "true");
  }

  activate(index, { focus = false } = {}) {
    this.tabs.forEach((tab, position) => {
      const selected = position === index;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      const panel = this.panels[position];
      if (panel) panel.hidden = !selected;
    });
    if (focus) this.tabs[index].focus();
    if (this.onActivate) this.onActivate(index);
  }

  onKeyDown(event) {
    const entries = this.enabled;
    if (!entries.length) return;
    const position = entries.findIndex(({ index }) => index === this.tabs.indexOf(event.target));
    if (position < 0) return;
    const rtl = window.getComputedStyle(this.tablist).direction === "rtl";
    const forward = rtl ? -1 : 1;
    let next = null;
    switch (event.key) {
      case "ArrowRight":
        next = (position + forward + entries.length) % entries.length;
        break;
      case "ArrowLeft":
        next = (position - forward + entries.length) % entries.length;
        break;
      case "ArrowDown":
        next = (position + 1) % entries.length;
        break;
      case "ArrowUp":
        next = (position - 1 + entries.length) % entries.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = entries.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    this.activate(entries[next].index, { focus: true });
  }

  destroy() {
    this.tablist.removeEventListener("keydown", this.onKeyDown);
  }
}
