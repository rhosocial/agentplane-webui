// src/rhosocial/webui/static/js/context-meter.js
// Cross-highlights one context source across the stacked bar, the source
// legend and the per-turn chart. CSS cannot compare the hovered row's
// data-source with the other elements, so this is the progressive-enhancement
// half: without it every view still renders, the legend keeps its own hover
// style and the bar and chart dim their siblings on their own. The layout half
// is 50-patterns/assist-context.css.
//
// Usage:
//   const meter = new WebUIContextMeter(element);
//   WebUIContextMeter.enhanceAll(root);

export class WebUIContextMeter {
  static SELECTOR = "[data-context-meter]";

  //: Every node that carries a source id: segments, ticks and legend rows.
  static SOURCE = "[data-source]";

  //: The legend rows that drive the highlight.
  static ROW = "[data-context-source]";

  static enhanceAll(root = document) {
    return Array.from(root.querySelectorAll(WebUIContextMeter.SELECTOR), (element) =>
      new WebUIContextMeter(element)
    );
  }

  /** @param {HTMLElement} root */
  constructor(root) {
    if (!root) throw new Error("WebUIContextMeter: a root element is required");
    this.root = root;
    this.active = null;
    this.rows = Array.from(root.querySelectorAll(WebUIContextMeter.ROW));
    this.onEnter = this.onEnter.bind(this);
    this.onLeave = this.onLeave.bind(this);
    this.onFocus = this.onFocus.bind(this);
    this.onBlur = this.onBlur.bind(this);
    this.bind();
  }

  bind() {
    for (const row of this.rows) {
      row.addEventListener("pointerenter", this.onEnter);
      row.addEventListener("pointerleave", this.onLeave);
      row.addEventListener("focus", this.onFocus);
      row.addEventListener("blur", this.onBlur);
    }
    return this;
  }

  onEnter(event) {
    this.highlight(event.currentTarget.dataset.source);
  }

  onLeave() {
    this.highlight(null);
  }

  onFocus(event) {
    this.highlight(event.currentTarget.dataset.source);
  }

  onBlur() {
    this.highlight(null);
  }

  /** @param {string | null} source */
  highlight(source) {
    const active = source ?? null;
    if (this.active === active) return this;
    this.active = active;
    for (const node of this.root.querySelectorAll(WebUIContextMeter.SOURCE)) {
      const row = node.hasAttribute("data-context-source");
      const match = active !== null && node.dataset.source === active;
      node.classList.toggle("is-active", match);
      // The legend stays readable while it drives the highlight; only the
      // bar and the chart dim.
      node.classList.toggle("is-dimmed", active !== null && !match && !row);
    }
    return this;
  }

  destroy() {
    for (const row of this.rows) {
      row.removeEventListener("pointerenter", this.onEnter);
      row.removeEventListener("pointerleave", this.onLeave);
      row.removeEventListener("focus", this.onFocus);
      row.removeEventListener("blur", this.onBlur);
    }
    this.highlight(null);
    this.rows = [];
  }
}
