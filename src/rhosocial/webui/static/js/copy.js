// src/rhosocial/webui/static/js/copy.js
// Copy a target's text to the clipboard and show brief feedback on the
// button. The target is a CSS selector in data-copy, or an element passed
// explicitly. The button keeps its accessible name; feedback is visual only.
//
// Usage:
//   new WebUICopy(button);              // button[data-copy="#snippet"]
//   WebUICopy.enhanceAll();             // every [data-copy]

export class WebUICopy {
  constructor(button, { target = null, feedback = 1500 } = {}) {
    if (!button) throw new Error("WebUICopy: a button element is required");
    this.button = button;
    this.target =
      target || (button.dataset.copy ? document.querySelector(button.dataset.copy) : null);
    this.feedback = feedback;
    this.onClick = this.onClick.bind(this);
    button.addEventListener("click", this.onClick);
  }

  static enhanceAll(root = document) {
    return Array.from(root.querySelectorAll("[data-copy]"), (button) => new WebUICopy(button));
  }

  get text() {
    if (!this.target) return "";
    if (this.target instanceof HTMLInputElement || this.target instanceof HTMLTextAreaElement) {
      return this.target.value;
    }
    return this.target.textContent || "";
  }

  async copy() {
    const text = this.text;
    if (!text) return false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    this.button.dataset.copied = "true";
    window.setTimeout(() => {
      delete this.button.dataset.copied;
    }, this.feedback);
    return true;
  }

  onClick() {
    void this.copy();
  }

  destroy() {
    this.button.removeEventListener("click", this.onClick);
  }
}
