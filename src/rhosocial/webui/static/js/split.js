// src/rhosocial/webui/static/js/split.js
// A resizable split with one flexible pane and one fixed side pane. The handle
// is a separator in the tab sequence: arrow keys resize, Home/End pick the
// bounds, and the width is persisted when a storage key is given.
//
// Usage:
//   new WebUISplit({ root, handle, storageKey: "demo-artifact-width" });
//   // root { --artifact-width: ... } drives the grid-template-columns.

export class WebUISplit {
  constructor({ root, handle, storageKey = null, min = 260, max = 720, initial = 360 } = {}) {
    if (!root || !handle) throw new Error("WebUISplit: root and handle are required");
    this.root = root;
    this.handle = handle;
    this.storageKey = storageKey;
    this.min = min;
    this.max = max;
    this.width = this.stored() ?? initial;
    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);
    handle.addEventListener("pointerdown", this.onPointerDown);
    handle.addEventListener("keydown", this.onKeyDown);
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("tabindex", "0");
    this.render();
  }

  stored() {
    if (!this.storageKey) return null;
    const value = Number(window.localStorage.getItem(this.storageKey));
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  render() {
    this.width = Math.min(Math.max(this.width, this.min), this.max);
    this.root.style.setProperty("--artifact-width", `${this.width}px`);
    this.handle.setAttribute("aria-valuenow", String(Math.round(this.width)));
    this.handle.setAttribute("aria-valuemin", String(this.min));
    this.handle.setAttribute("aria-valuemax", String(this.max));
    if (this.storageKey) window.localStorage.setItem(this.storageKey, String(Math.round(this.width)));
  }

  setWidth(width) {
    this.width = width;
    this.render();
  }

  onPointerDown(event) {
    event.preventDefault();
    this.startX = event.clientX;
    this.startWidth = this.width;
    this.handle.setPointerCapture(event.pointerId);
    this.handle.addEventListener("pointermove", this.onPointerMove);
    this.handle.addEventListener("pointerup", this.onPointerUp);
  }

  onPointerMove(event) {
    const rtl = window.getComputedStyle(this.root).direction === "rtl";
    const delta = (event.clientX - this.startX) * (rtl ? 1 : -1);
    this.setWidth(this.startWidth + delta);
  }

  onPointerUp(event) {
    this.handle.releasePointerCapture(event.pointerId);
    this.handle.removeEventListener("pointermove", this.onPointerMove);
    this.handle.removeEventListener("pointerup", this.onPointerUp);
  }

  onKeyDown(event) {
    const rtl = window.getComputedStyle(this.root).direction === "rtl";
    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        this.setWidth(this.width + (rtl ? -16 : 16));
        break;
      case "ArrowRight":
        event.preventDefault();
        this.setWidth(this.width + (rtl ? 16 : -16));
        break;
      case "Home":
        event.preventDefault();
        this.setWidth(this.min);
        break;
      case "End":
        event.preventDefault();
        this.setWidth(this.max);
        break;
      default:
        break;
    }
  }
}
