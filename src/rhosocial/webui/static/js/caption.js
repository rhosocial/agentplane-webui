// src/rhosocial/webui/static/js/caption.js
// Marks the current line of a caption window and scrolls it into view. The
// window is a fixed-height scroll box; the lines are the application's, this
// module owns only which one is current. Smoothness follows the stylesheet's
// scroll-behavior, so prefers-reduced-motion is handled in CSS. The layout
// half is 40-composites/assist-caption.css.
//
// Usage:
//   const caption = new WebUICaption(element);
//   caption.show(2);        // or caption.advance() / caption.reset()
//   WebUICaption.enhanceAll(root);

export class WebUICaption {
  static SELECTOR = "[data-caption-window]";

  static LINE = "[data-caption-line]";

  static enhanceAll(root = document) {
    return Array.from(root.querySelectorAll(WebUICaption.SELECTOR), (element) =>
      new WebUICaption(element)
    );
  }

  /** @param {HTMLElement} root @param {{ index?: number | null }} options */
  constructor(root, { index = null } = {}) {
    if (!root) throw new Error("WebUICaption: a root element is required");
    this.root = root;
    this.index = -1;
    const current = index ?? this.initialIndex();
    if (current !== null) this.mark(current);
  }

  get lines() {
    return Array.from(this.root.querySelectorAll(WebUICaption.LINE));
  }

  initialIndex() {
    const lines = this.lines;
    if (!lines.length) return null;
    const marked = lines.findIndex((line) => line.getAttribute("aria-current") === "true");
    return marked >= 0 ? marked : 0;
  }

  clamp(index) {
    const lines = this.lines;
    if (!lines.length) return -1;
    const number = Number(index);
    const value = Number.isFinite(number) ? Math.trunc(number) : 0;
    return Math.min(Math.max(value, 0), lines.length - 1);
  }

  mark(index) {
    const next = this.clamp(index);
    if (next < 0) return this;
    this.lines.forEach((line, position) => {
      if (position === next) line.setAttribute("aria-current", "true");
      else line.removeAttribute("aria-current");
    });
    this.index = next;
    return this;
  }

  /** Mark a line as current and bring it into view. @param {number} index */
  show(index) {
    this.mark(index);
    const line = this.lines[this.index];
    if (line) line.scrollIntoView({ block: "nearest", inline: "nearest" });
    return this;
  }

  /** Move the current line. @param {number} step */
  advance(step = 1) {
    return this.show(this.index + step);
  }

  reset() {
    return this.show(0);
  }
}
