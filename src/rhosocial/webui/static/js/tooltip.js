// src/rhosocial/webui/static/js/tooltip.js
// A non-interactive tooltip on hover and focus. The target keeps its
// accessible name; the tooltip is referenced with aria-describedby and is
// hidden from assistive technology when closed. Escape dismisses it.
//
// Usage:
//   new WebUiTooltip(button);           // text from data-tooltip or title
//   WebUiTooltip.enhanceAll();          // every [data-tooltip]

export class WebUiTooltip {
  constructor(target, { text = null, placement = "block-start" } = {}) {
    if (!target) throw new Error("WebUiTooltip: a target element is required");
    this.target = target;
    if (target.hasAttribute("title")) {
      target.dataset.tooltipTitle = target.getAttribute("title");
      target.removeAttribute("title");
    }
    this.text = text || target.getAttribute("data-tooltip") || target.dataset.tooltipTitle || "";
    this.placement = placement;
    this.id = `webui-tooltip-${crypto.randomUUID()}`;
    this.element = document.createElement("span");
    this.element.className = "tooltip";
    this.element.id = this.id;
    this.element.setAttribute("role", "tooltip");
    this.element.dataset.placement = placement;
    this.element.hidden = true;
    this.element.textContent = this.text;
    document.body.append(this.element);
    target.setAttribute("aria-describedby", this.id);
    this.onPointerEnter = this.show.bind(this);
    this.onPointerLeave = this.hide.bind(this);
    this.onFocusIn = this.show.bind(this);
    this.onFocusOut = this.hide.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);
    target.addEventListener("pointerenter", this.onPointerEnter);
    target.addEventListener("pointerleave", this.onPointerLeave);
    target.addEventListener("focusin", this.onFocusIn);
    target.addEventListener("focusout", this.onFocusOut);
    target.addEventListener("keydown", this.onKeyDown);
  }

  static enhanceAll(root = document) {
    return Array.from(root.querySelectorAll("[data-tooltip]"), (target) =>
      new WebUiTooltip(target)
    );
  }

  get isOpen() {
    return !this.element.hidden;
  }

  show() {
    if (!this.text) return;
    this.element.hidden = false;
    this.position();
  }

  hide() {
    this.element.hidden = true;
  }

  position() {
    const target = this.target.getBoundingClientRect();
    const tip = this.element.getBoundingClientRect();
    const above = this.placement !== "block-end";
    const top = above ? target.top - tip.height - 6 : target.bottom + 6;
    const left = Math.min(
      Math.max(8, target.left + target.width / 2 - tip.width / 2),
      window.innerWidth - tip.width - 8
    );
    this.element.style.top = `${window.scrollY + top}px`;
    this.element.style.left = `${window.scrollX + left}px`;
  }

  onKeyDown(event) {
    if (event.key === "Escape" && this.isOpen) {
      event.stopPropagation();
      if (document.activeElement !== this.target) this.target.focus();
      this.hide();
    }
  }

  destroy() {
    this.target.removeEventListener("pointerenter", this.onPointerEnter);
    this.target.removeEventListener("pointerleave", this.onPointerLeave);
    this.target.removeEventListener("focusin", this.onFocusIn);
    this.target.removeEventListener("focusout", this.onFocusOut);
    this.target.removeEventListener("keydown", this.onKeyDown);
    this.target.removeAttribute("aria-describedby");
    this.element.remove();
  }
}
