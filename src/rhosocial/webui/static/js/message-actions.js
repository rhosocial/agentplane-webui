// src/rhosocial/webui/static/js/message-actions.js
// The action row under one message: copy, retry, feedback (up/down, with an
// optional reason) and share. A callback receives each action; without one the
// root emits "message:action" with the same detail, so a consumer can listen
// instead of wiring every button. The layout half is
// 50-patterns/message-actions.css.
//
// Usage:
//   new WebUIMessageActions(element, {
//     i18n,
//     message,
//     onRetry: () => retry(message),
//     onFeedback: (direction, reason) => record(direction, reason),
//   });
//   WebUIMessageActions.enhanceAll(root, { i18n });

/**
 * @typedef {"up" | "down"} FeedbackDirection
 * @typedef {{
 *   i18n?: object | null,
 *   message?: HTMLElement | null,
 *   text?: string | null,
 *   url?: string | null,
 *   canRetry?: boolean,
 *   canShare?: boolean,
 *   onCopy?: ((text: string) => void) | null,
 *   onRetry?: (() => void) | null,
 *   onFeedback?: ((direction: FeedbackDirection, reason: string) => void) | null,
 *   onShare?: ((url: string) => void) | null,
 * }} MessageActionsOptions
 */

export class WebUIMessageActions {
  static SELECTOR = "[data-message-actions]";

  static MESSAGES = Object.freeze({
    copy: "agent.actions.copy",
    copied: "agent.actions.copied",
    retry: "agent.actions.retry",
    up: "agent.actions.feedback.up",
    down: "agent.actions.feedback.down",
    reason: "agent.actions.feedback.reason",
    submit: "agent.actions.feedback.submit",
    share: "agent.actions.share",
    shared: "agent.actions.shared",
  });

  static enhanceAll(root = document, options = {}) {
    return Array.from(root.querySelectorAll(WebUIMessageActions.SELECTOR), (element) =>
      new WebUIMessageActions(element, options)
    );
  }

  /** @param {HTMLElement} root @param {MessageActionsOptions} options */
  constructor(
    root,
    {
      i18n = null,
      message = null,
      text = null,
      url = null,
      canRetry = true,
      canShare = true,
      onCopy = null,
      onRetry = null,
      onFeedback = null,
      onShare = null,
    } = {}
  ) {
    if (!root) throw new Error("WebUIMessageActions: a root element is required");
    this.root = root;
    this.i18n = i18n;
    this.message = message;
    this.text = text;
    this.url = url;
    this.canRetry = canRetry;
    this.canShare = canShare;
    this.onCopy = onCopy;
    this.onRetry = onRetry;
    this.onFeedback = onFeedback;
    this.onShare = onShare;
    this.direction = null;
    this.noteKey = null;
    this.timer = null;
    this.unsubscribe = i18n ? i18n.subscribe(() => this.render()) : () => {};
    this.render();
  }

  t(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  label(button, key) {
    if (this.i18n) button.setAttribute("aria-label", this.t(key));
    else button.setAttribute("data-i18n-aria-label", key);
  }

  emit(action, detail = {}) {
    this.root.dispatchEvent(
      new CustomEvent("message:action", { detail: { action, ...detail }, bubbles: true })
    );
  }

  // ---- rendering ----------------------------------------------------------
  button(action, key, glyph, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-button message-actions__button";
    button.dataset.action = action;
    button.textContent = glyph;
    this.label(button, key);
    if (action === "up" || action === "down") {
      button.setAttribute("aria-pressed", String(this.direction === action));
    }
    button.addEventListener("click", onClick);
    return button;
  }

  reason() {
    const form = document.createElement("form");
    form.className = "message-actions__reason";
    const label = document.createElement("label");
    label.className = "message-actions__reason-label";
    const text = document.createElement("span");
    text.className = "sr-only";
    if (this.i18n) text.textContent = this.t(WebUIMessageActions.MESSAGES.reason);
    else text.dataset.i18n = WebUIMessageActions.MESSAGES.reason;
    const input = document.createElement("input");
    input.className = "input";
    input.type = "text";
    input.name = "reason";
    if (this.i18n) input.placeholder = this.t(WebUIMessageActions.MESSAGES.reason);
    else input.dataset.i18nPlaceholder = WebUIMessageActions.MESSAGES.reason;
    label.append(text, input);
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "button button--sm";
    if (this.i18n) submit.textContent = this.t(WebUIMessageActions.MESSAGES.submit);
    else submit.dataset.i18n = WebUIMessageActions.MESSAGES.submit;
    form.append(label, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.record("down", input.value.trim());
    });
    return form;
  }

  note() {
    const node = document.createElement("span");
    node.className = "message-actions__note";
    node.setAttribute("role", "status");
    if (this.i18n) node.textContent = this.t(this.noteKey);
    else node.dataset.i18n = this.noteKey;
    return node;
  }

  render() {
    this.root.replaceChildren();
    this.root.append(
      this.button("copy", WebUIMessageActions.MESSAGES.copy, "⧉", () => void this.copy())
    );
    if (this.canRetry) {
      this.root.append(
        this.button("retry", WebUIMessageActions.MESSAGES.retry, "↻", () => this.retry())
      );
    }
    const feedback = document.createElement("span");
    feedback.className = "message-actions__feedback";
    feedback.append(
      this.button("up", WebUIMessageActions.MESSAGES.up, "👍", () => this.feedback("up")),
      this.button("down", WebUIMessageActions.MESSAGES.down, "👎", () => this.feedback("down"))
    );
    this.root.append(feedback);
    if (this.canShare) {
      this.root.append(
        this.button("share", WebUIMessageActions.MESSAGES.share, "↗", () => void this.share())
      );
    }
    if (this.direction === "down") this.root.append(this.reason());
    if (this.noteKey) this.root.append(this.note());
    if (this.noteKey === WebUIMessageActions.MESSAGES.copied) {
      const copy = this.root.querySelector('[data-action="copy"]');
      if (copy) copy.dataset.copied = "true";
    }
    return this;
  }

  // ---- actions ------------------------------------------------------------
  copyText() {
    if (this.text !== null) return this.text;
    if (!this.message) return "";
    const body = this.message.querySelector(".message__body") || this.message;
    return body.innerText.trim();
  }

  async write(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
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

  async copy() {
    const text = this.copyText();
    if (!text) return;
    try {
      await this.write(text);
    } catch {
      return;
    }
    if (this.onCopy) this.onCopy(text);
    else this.emit("copy", { text });
    this.showNote(WebUIMessageActions.MESSAGES.copied);
  }

  retry() {
    if (this.onRetry) this.onRetry();
    else this.emit("retry", {});
  }

  feedback(direction) {
    this.direction = this.direction === direction ? null : direction;
    this.noteKey = null;
    this.render();
    const input = this.root.querySelector(".message-actions__reason input");
    if (input) input.focus();
    if (this.direction === "up") this.record("up", "");
  }

  record(direction, reason = "") {
    if (this.onFeedback) this.onFeedback(direction, reason);
    else this.emit("feedback", { direction, reason });
    this.direction = null;
    this.render();
  }

  async share() {
    const url = this.url || window.location.href;
    if (this.onShare) {
      this.onShare(url);
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({ url });
        return;
      }
      await this.write(url);
    } catch {
      return;
    }
    this.emit("share", { url });
    this.showNote(WebUIMessageActions.MESSAGES.shared);
  }

  showNote(key) {
    this.noteKey = key;
    this.render();
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.noteKey = null;
      this.render();
    }, 1600);
  }

  destroy() {
    this.unsubscribe();
    if (this.timer !== null) window.clearTimeout(this.timer);
  }
}
