// src/rhosocial/webui/static/js/scheme-toggle.js
// Turns the colour-scheme select into one cycling button (system, light,
// dark) without changing the code that owns the select: the button changes
// the select's value and dispatches its change event, and unsupported values
// (a dark-only theme disables them) are skipped.
//
// The button's label is owned here: the option value (auto/light/dark) picks a
// message key, never the option text. Without an i18n instance the option text
// is used instead, so existing consumers keep their current behaviour.
//
// Usage:
//   new WebUiSchemeToggle(document.getElementById("scheme-select"));
//   new WebUiSchemeToggle(document.getElementById("scheme-select"), { i18n });

export class WebUiSchemeToggle {
  static ICONS = { auto: "◐", light: "☀", dark: "☾" };

  //: The message key of each option value.
  static LABELS = { auto: "scheme.system", light: "scheme.light", dark: "scheme.dark" };

  constructor(select, { i18n = null } = {}) {
    if (!select) throw new Error("WebUiSchemeToggle: a select element is required");
    this.select = select;
    this.i18n = i18n;
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "scheme-toggle";
    this.icon = document.createElement("span");
    this.icon.className = "scheme-toggle__icon";
    this.icon.setAttribute("aria-hidden", "true");
    this.label = document.createElement("span");
    this.button.append(this.icon, this.label);
    const holder = select.closest("label");
    if (holder) {
      const icon = holder.querySelector(".picker__icon");
      if (icon) icon.hidden = true;
      holder.after(this.button);
    } else select.before(this.button);
    select.hidden = true;
    this.onClick = this.onClick.bind(this);
    this.button.addEventListener("click", this.onClick);
    select.addEventListener("change", () => this.render());
    // The option labels are localized after this module runs.
    this.observer = new MutationObserver(() => this.render());
    this.observer.observe(select, { childList: true, subtree: true, characterData: true });
    this.render();
  }

  get values() {
    return Array.from(this.select.options)
      .filter((option) => !option.disabled)
      .map((option) => option.value);
  }

  onClick() {
    const values = this.values;
    if (!values.length) return;
    const index = values.indexOf(this.select.value);
    this.select.value = values[(index + 1) % values.length];
    this.select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  labelFor(value, option) {
    const key = WebUiSchemeToggle.LABELS[value];
    if (this.i18n && key) {
      const text = this.i18n.t(key);
      if (text !== key) return text;
    }
    return option && option.textContent.trim() ? option.textContent.trim() : value;
  }

  render() {
    const value = this.select.value;
    const option = this.select.selectedOptions[0];
    const text = this.labelFor(value, option);
    this.icon.textContent = WebUiSchemeToggle.ICONS[value] || WebUiSchemeToggle.ICONS.auto;
    this.label.textContent = text;
    this.button.dataset.scheme = value;
    this.button.setAttribute("aria-label", text);
    this.button.title = text;
  }
}
