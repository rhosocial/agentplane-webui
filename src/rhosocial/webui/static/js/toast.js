// src/rhosocial/webui/static/js/toast.js
// Transient notifications in a live region. Messages are text, never HTML;
// the region is polite, and an error is also reported where it happened.
//
// Usage:
//   const toasts = new WebUIToast();     // creates the region
//   toasts.show("Saved.", { variant: "ok" });

export class WebUIToast {
  static MESSAGES = {
    close: "toast.close",
  };

  constructor(region = null, { timeout = 5000, i18n = null } = {}) {
    this.region = region || document.createElement("div");
    if (!region) {
      this.region.className = "toasts";
      this.region.setAttribute("aria-live", "polite");
      this.region.setAttribute("aria-atomic", "false");
      document.body.append(this.region);
    }
    this.timeout = timeout;
    this.i18n = i18n;
    this.timers = new Map();
  }

  show(message, { variant = "info", timeout = this.timeout } = {}) {
    const toast = document.createElement("div");
    toast.className = `toast toast--${variant}`;
    toast.setAttribute("role", "status");
    const text = document.createElement("span");
    text.textContent = message;
    toast.append(text);
    if (this.i18n) {
      const close = document.createElement("button");
      close.type = "button";
      close.className = "icon-button toast__close";
      close.setAttribute("aria-label", this.i18n.t(WebUIToast.MESSAGES.close));
      close.textContent = "✕";
      close.addEventListener("click", () => this.dismiss(toast));
      toast.append(close);
    }
    this.region.append(toast);
    if (timeout > 0) {
      this.timers.set(toast, window.setTimeout(() => this.dismiss(toast), timeout));
    }
    return toast;
  }

  dismiss(toast) {
    const timer = this.timers.get(toast);
    if (timer !== undefined) window.clearTimeout(timer);
    this.timers.delete(toast);
    toast.remove();
  }

  clear() {
    for (const toast of Array.from(this.timers.keys())) this.dismiss(toast);
    this.region.replaceChildren();
  }
}
