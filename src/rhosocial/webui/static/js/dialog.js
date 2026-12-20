// src/rhosocial/webui/static/js/dialog.js
// A thin layer over the native <dialog>: showModal, first-field focus and
// focus return to the opener. Escape, the top layer and background inertness
// come from the platform, so no key handling is duplicated here.
//
// Usage:
//   const dialog = new WebUIDialog(document.querySelector("#confirm"));
//   dialog.open();                     // from a button's click handler
//   WebUIDialog.enhanceAll();           // every dialog[data-dialog]

export class WebUIDialog {
  constructor(dialog) {
    if (!dialog) throw new Error("WebUIDialog: a dialog element is required");
    this.dialog = dialog;
    this.opener = null;
    this.onClose = this.onClose.bind(this);
    dialog.addEventListener("close", this.onClose);
    dialog.querySelectorAll("[data-dialog-close]").forEach((button) => {
      button.addEventListener("click", () => this.close());
    });
  }

  static enhanceAll(root = document) {
    return Array.from(root.querySelectorAll("dialog[data-dialog]"), (element) => {
      const instance = new WebUIDialog(element);
      root.querySelectorAll(`[data-dialog-open="${element.id}"]`).forEach((opener) => {
        opener.addEventListener("click", () => instance.open(opener));
      });
      return instance;
    });
  }

  get isOpen() {
    return this.dialog.open;
  }

  open(opener = document.activeElement) {
    this.opener = opener instanceof HTMLElement ? opener : null;
    this.dialog.showModal();
    const target = this.dialog.querySelector(
      "[autofocus], input, select, textarea, button, a[href]"
    );
    if (target) target.focus();
    return this;
  }

  close() {
    if (this.dialog.open) this.dialog.close();
  }

  onClose() {
    if (this.opener && this.opener.isConnected) this.opener.focus();
    this.opener = null;
  }
}
