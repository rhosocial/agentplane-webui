// src/rhosocial/webui/static/js/process-card.js
// A collapsible card for one step of an agent's process: thinking, a tool call
// or a result. The status is running, ok or error; the summary keeps a result
// preview visible while the body holds the full text. The layout half is
// 50-patterns/process-card.css.
//
// Usage:
//   const card = new WebUIProcessCard(element, { i18n, status: "ok" });
//   const line = new WebUIProcessCard(element, { i18n, variant: "plain" });
//   card.setStatus("error", { preview: "Export refused" });
//   WebUIProcessCard.enhanceAll(root, { i18n });

/**
 * @typedef {"thinking" | "tool" | "result"} ProcessKind
 * @typedef {"running" | "ok" | "error"} ProcessStatus
 * @typedef {"boxed" | "plain"} ProcessVariant
 * @typedef {{
 *   i18n?: object | null,
 *   kind?: ProcessKind,
 *   status?: ProcessStatus,
 *   preview?: string | null,
 *   open?: boolean | null,
 *   variant?: ProcessVariant,
 * }} ProcessCardOptions
 */

export class WebUIProcessCard {
  static SELECTOR = "[data-process-card]";

  static KINDS = Object.freeze(["thinking", "tool", "result"]);

  static STATUSES = Object.freeze(["running", "ok", "error"]);

  //: "boxed" is the standalone card; "plain" is a quiet line in a transcript.
  static VARIANTS = Object.freeze(["boxed", "plain"]);

  static MESSAGES = Object.freeze({
    kind: "agent.process.kind",
    status: "agent.process.status",
  });

  static enhanceAll(root = document, options = {}) {
    return Array.from(root.querySelectorAll(WebUIProcessCard.SELECTOR), (element) =>
      new WebUIProcessCard(element, options)
    );
  }

  /** @param {HTMLElement} root @param {ProcessCardOptions} options */
  constructor(
    root,
    { i18n = null, kind = null, status = null, preview = null, open = null, variant = null } = {}
  ) {
    if (!root) throw new Error("WebUIProcessCard: a root element is required");
    if (root.tagName !== "DETAILS") {
      throw new Error("WebUIProcessCard: the root must be a details element");
    }
    this.root = root;
    this.i18n = i18n;
    this.kind = WebUIProcessCard.oneOf(
      WebUIProcessCard.KINDS,
      kind ?? root.dataset.kind ?? "thinking",
      "kind"
    );
    this.status = WebUIProcessCard.oneOf(
      WebUIProcessCard.STATUSES,
      status ?? root.dataset.status ?? "running",
      "status"
    );
    this.variant = WebUIProcessCard.oneOf(
      WebUIProcessCard.VARIANTS,
      variant ?? root.dataset.variant ?? "boxed",
      "variant"
    );
    this.preview = preview;
    this.summary = root.querySelector("[data-process-summary]") || root.querySelector("summary");
    if (!this.summary) {
      this.summary = document.createElement("summary");
      this.summary.className = "process-card__summary";
      this.summary.dataset.processSummary = "";
      root.prepend(this.summary);
    }
    this.root.open =
      open === null ? root.hasAttribute("open") || this.status === "running" : open;
    this.unsubscribe = i18n ? i18n.subscribe(() => this.render()) : () => {};
    this.render();
  }

  static oneOf(allowed, value, field) {
    if (!allowed.includes(value)) {
      throw new Error(`WebUIProcessCard: unknown ${field} "${value}"`);
    }
    return value;
  }

  message(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  label(className, key) {
    const node = document.createElement("span");
    if (className) node.className = className;
    if (this.i18n) node.textContent = this.message(key);
    else node.dataset.i18n = key;
    return node;
  }

  get previewText() {
    if (this.preview !== null && this.preview !== undefined) return this.preview;
    const key = this.root.dataset.previewKey;
    if (!key) return "";
    return this.i18n ? this.i18n.t(key) : "";
  }

  metaText() {
    const key = this.root.dataset.metaKey;
    if (!key) return this.root.dataset.meta || "";
    const raw = this.root.dataset.metaValue;
    if (raw === undefined) return "";
    if (!this.i18n) return raw;
    return this.i18n.t(key, { value: this.i18n.number(Number(raw)) });
  }

  render() {
    this.root.dataset.kind = this.kind;
    this.root.dataset.status = this.status;
    this.root.dataset.variant = this.variant;
    this.root.setAttribute("aria-busy", String(this.status === "running"));
    this.summary.replaceChildren();
    const icon = document.createElement("span");
    icon.className = "process-card__icon";
    icon.setAttribute("aria-hidden", "true");
    this.summary.append(icon);
    this.summary.append(
      this.label("process-card__kind", `${WebUIProcessCard.MESSAGES.kind}.${this.kind}`)
    );
    if (this.root.dataset.title) {
      const title = document.createElement("span");
      title.className = "process-card__title";
      title.textContent = this.root.dataset.title;
      this.summary.append(title);
    } else if (this.root.dataset.titleKey) {
      this.summary.append(this.label("process-card__title", this.root.dataset.titleKey));
    }
    const preview = this.previewText;
    const previewKey = this.root.dataset.previewKey;
    if (preview || (previewKey && !this.i18n)) {
      const node = document.createElement("span");
      node.className = "process-card__preview";
      if (preview) node.textContent = preview;
      else node.dataset.i18n = previewKey;
      this.summary.append(node);
    }
    this.summary.append(
      this.label("process-card__status", `${WebUIProcessCard.MESSAGES.status}.${this.status}`)
    );
    if (this.root.dataset.meta || this.root.dataset.metaKey) {
      const meta = document.createElement("span");
      meta.className = "process-card__meta";
      meta.textContent = this.metaText();
      this.summary.append(meta);
    }
    const name = Array.from(this.summary.children, (node) => node.textContent.trim())
      .filter(Boolean)
      .join(" · ");
    if (name) this.summary.setAttribute("aria-label", name);
    return this;
  }

  setStatus(status, { preview = null, meta = null, open = null } = {}) {
    this.status = WebUIProcessCard.oneOf(WebUIProcessCard.STATUSES, status, "status");
    if (preview !== null) this.preview = preview;
    if (meta !== null) {
      this.root.dataset.meta = meta;
      delete this.root.dataset.metaKey;
      delete this.root.dataset.metaValue;
    }
    if (open !== null) this.root.open = open;
    return this.render();
  }

  setPreview(text) {
    this.preview = text;
    return this.render();
  }

  setOpen(open) {
    this.root.open = open;
    return this;
  }

  destroy() {
    this.unsubscribe();
  }
}
