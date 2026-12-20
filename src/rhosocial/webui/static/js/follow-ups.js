// src/rhosocial/webui/static/js/follow-ups.js
// Candidate replies shown after an assistant turn: two to four chips that put
// their text into the composer - they never send it - plus a dismiss control.
// The suggestions are payload strings, not UI copy; the group label and the
// dismiss name are catalogue keys. The layout half is
// 50-patterns/follow-ups.css.
//
// Usage:
//   new WebUIFollowUps(element, {
//     i18n,
//     suggestions: ["Break it down by subject", "Show the last 7 days"],
//     onSelect: (text) => { composer.value = text; composer.focus(); },
//   });
//   WebUIFollowUps.enhanceAll(root, { i18n, onSelect });

/**
 * @typedef {{
 *   i18n?: object | null,
 *   suggestions?: string[],
 *   max?: number,
 *   dismissible?: boolean,
 *   onSelect?: ((text: string) => void) | null,
 * }} FollowUpsOptions
 */

export class WebUIFollowUps {
  static SELECTOR = "[data-follow-ups]";

  static MIN = 2;

  static MAX = 4;

  static MESSAGES = Object.freeze({
    label: "agent.followups.label",
    dismiss: "agent.followups.dismiss",
  });

  static enhanceAll(root = document, options = {}) {
    return Array.from(root.querySelectorAll(WebUIFollowUps.SELECTOR), (element) =>
      new WebUIFollowUps(element, options)
    );
  }

  /** @param {HTMLElement} root @param {FollowUpsOptions} options */
  constructor(
    root,
    {
      i18n = null,
      suggestions = [],
      max = WebUIFollowUps.MAX,
      dismissible = true,
      onSelect = null,
    } = {}
  ) {
    if (!root) throw new Error("WebUIFollowUps: a root element is required");
    this.root = root;
    this.i18n = i18n;
    this.max = max;
    this.dismissible = dismissible;
    this.onSelect = onSelect;
    this.dismissed = false;
    this.suggestions = [];
    this.setSuggestions(suggestions);
  }

  t(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  setSuggestions(values) {
    const seen = new Set();
    this.suggestions = Array.from(values ?? [], (value) => String(value).trim())
      .filter((value) => {
        if (!value || seen.has(value)) return false;
        seen.add(value);
        return true;
      })
      .slice(0, this.max);
    this.dismissed = false;
    return this.render();
  }

  get visible() {
    return !this.dismissed && this.suggestions.length > 0;
  }

  chip(text) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip follow-ups__item";
    button.textContent = text;
    button.addEventListener("click", () => this.select(text));
    return button;
  }

  dismissButton() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-button follow-ups__dismiss";
    button.textContent = "✕";
    if (this.i18n) button.setAttribute("aria-label", this.t(WebUIFollowUps.MESSAGES.dismiss));
    else button.dataset.i18nAriaLabel = WebUIFollowUps.MESSAGES.dismiss;
    button.addEventListener("click", () => this.dismiss());
    return button;
  }

  render() {
    this.root.hidden = !this.visible;
    if (!this.visible) {
      this.root.replaceChildren();
      return this;
    }
    const group = document.createElement("div");
    group.className = "follow-ups__group";
    group.setAttribute("role", "group");
    if (this.i18n) group.setAttribute("aria-label", this.t(WebUIFollowUps.MESSAGES.label));
    else group.dataset.i18nAriaLabel = WebUIFollowUps.MESSAGES.label;
    group.append(...this.suggestions.map((text) => this.chip(text)));
    this.root.replaceChildren(group);
    if (this.dismissible) this.root.append(this.dismissButton());
    return this;
  }

  select(text) {
    if (this.onSelect) this.onSelect(text);
    else {
      this.root.dispatchEvent(
        new CustomEvent("followups:select", { detail: { text }, bubbles: true })
      );
    }
  }

  dismiss() {
    this.dismissed = true;
    return this.render();
  }

  destroy() {
    this.suggestions = [];
    this.root.hidden = true;
    this.root.replaceChildren();
  }
}
