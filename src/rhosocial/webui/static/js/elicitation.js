// src/rhosocial/webui/static/js/elicitation.js
// Renders a server's structured question and resolves it through a callback.
// Two kinds, following MCP elicitation: a form built from a flat JSON schema
// (accept/decline/cancel), and a URL card - a delegated link the user opens,
// where only the URL and a label are ever shown, never the page content.
//
// Placement says where the card is observed, not who answers it:
//   inline     inside the conversation loop (console mode)
//   forwarded  outside a sealed loop: the run view / observable web link
// The pending state itself (WebUiPendingElicitation) carries both delivery
// paths; the MCP caller answers through request(), never through this card.
//
// Usage:
//   const card = new WebUiElicitation(pending, { i18n, onAnswer });
//   element.append(card.render());
//   new WebUiElicitation(pending, { i18n, placement: "forwarded", onAnswer });

import { WebUiPendingElicitation } from "./pending-elicitation.js";

/**
 * @typedef {"inline" | "forwarded"} ElicitationPlacement
 * @typedef {{
 *   i18n?: object | null,
 *   placement?: ElicitationPlacement,
 *   onAnswer?: ((
 *     id: string,
 *     action: string,
 *     content: object,
 *     outcome: object,
 *   ) => void) | null,
 * }} ElicitationOptions
 */

export class WebUiElicitation {
  static PLACEMENTS = Object.freeze(["inline", "forwarded"]);

  /** @param {object} part @param {ElicitationOptions} options */
  constructor(part, { i18n = null, placement = "inline", onAnswer = null } = {}) {
    if (!WebUiElicitation.PLACEMENTS.includes(placement)) {
      throw new Error(`WebUiElicitation: unknown placement "${placement}"`);
    }
    this.i18n = i18n;
    this.placement = placement;
    this.onAnswer = onAnswer;
    this.pending = WebUiPendingElicitation.fromPart(part);
    this.controls = new Map();
    this.errors = [];
    this.card = null;
  }

  t(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  render() {
    const pending = this.pending;
    const card = document.createElement("section");
    card.className =
      this.placement === "forwarded" ? "elicitation elicitation--forwarded" : "elicitation";
    card.dataset.placement = this.placement;
    card.dataset.kind = pending.kind;
    card.dataset.state = "open";
    card.setAttribute(
      "aria-label",
      pending.kind === "url"
        ? this.t("elicitation.url.title")
        : this.t("elicitation.form.title")
    );
    card.append(this.head());
    const message = document.createElement("p");
    message.className = "elicitation__message";
    message.textContent = pending.message;
    card.append(message);
    if (pending.kind === "url") this.renderUrl(card);
    else this.renderForm(card);
    this.card = card;
    return card;
  }

  head() {
    const head = document.createElement("header");
    head.className = "elicitation__head";
    if (this.placement === "forwarded") {
      const forwarded = document.createElement("span");
      forwarded.className = "badge badge--warn";
      forwarded.textContent = this.t("elicitation.forwarded");
      head.append(forwarded);
    }
    const kind = document.createElement("span");
    kind.className = "badge";
    kind.textContent = this.t(`elicitation.kind.${this.pending.kind}`);
    head.append(kind);
    return head;
  }

  renderForm(card) {
    const schema = this.pending.schema || { properties: {} };
    const required = new Set(schema.required || []);
    const form = document.createElement("form");
    form.className = "elicitation__form";
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.submit("accept");
    });
    Object.entries(schema.properties || {}).forEach(([name, spec]) => {
      form.append(this.field(name, spec, required.has(name)));
    });
    card.append(form);
    card.append(this.actions(["accept", "decline", "cancel"], card));
  }

  field(name, spec, isRequired) {
    const wrapper = document.createElement("div");
    wrapper.className = "elicitation__field";
    const id = `${this.pending.id}-${this.placement}-${name}`;
    const label = document.createElement("label");
    label.htmlFor = id;
    label.textContent = spec.title || name;
    if (isRequired) {
      const mark = document.createElement("span");
      mark.className = "required";
      mark.textContent = " *";
      label.append(mark);
    }
    wrapper.append(label);
    let control;
    if (Array.isArray(spec.enum)) {
      control = document.createElement("select");
      control.className = "select";
      spec.enum.forEach((value) => {
        const option = document.createElement("option");
        option.value = String(value);
        option.textContent = String(value);
        control.append(option);
      });
      if (spec.default !== undefined) control.value = String(spec.default);
    } else if (spec.type === "boolean") {
      control = document.createElement("input");
      control.type = "checkbox";
      control.checked = Boolean(spec.default);
    } else {
      control = document.createElement("input");
      control.className = "input";
      control.type = spec.type === "number" || spec.type === "integer" ? "number" : "text";
      if (spec.type === "integer") control.step = "1";
      if (spec.default !== undefined) control.value = String(spec.default);
    }
    control.id = id;
    control.name = name;
    control.dataset.type = spec.type || "string";
    control.dataset.required = String(isRequired);
    wrapper.append(control);
    if (spec.description) {
      const hint = document.createElement("p");
      hint.className = "elicitation__hint";
      hint.textContent = spec.description;
      wrapper.append(hint);
    }
    const error = document.createElement("p");
    error.className = "elicitation__error";
    error.hidden = true;
    wrapper.append(error);
    this.controls.set(name, { control, error, spec, isRequired });
    return wrapper;
  }

  renderUrl(card) {
    if (this.pending.label) {
      const label = document.createElement("p");
      label.className = "elicitation__label";
      label.textContent = this.pending.label;
      card.append(label);
    }
    // Only the URL travels: nothing is fetched, embedded or read.
    const url = document.createElement("p");
    url.className = "elicitation__origin";
    url.textContent = this.pending.url;
    card.append(url);
    const warning = document.createElement("p");
    warning.className = "elicitation__hint";
    warning.textContent = this.t("elicitation.url.warning");
    card.append(warning);
    const link = document.createElement("a");
    link.className = "button button--primary button--sm";
    link.href = this.pending.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = this.t("elicitation.url.open");
    card.append(link);
    card.append(this.actions(["accept", "decline", "cancel"], card));
  }

  actions(names, card) {
    const group = document.createElement("div");
    group.className = "elicitation__actions";
    names.forEach((name) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className =
        name === "accept"
          ? "button button--primary button--sm"
          : "button button--ghost button--sm";
      button.textContent = this.t(`elicitation.action.${name}`);
      button.addEventListener("click", () => this.submit(name));
      group.append(button);
    });
    return group;
  }

  values() {
    const content = {};
    for (const [name, { control, spec }] of this.controls) {
      if (spec.type === "boolean") content[name] = control.checked;
      else if (spec.type === "number" || spec.type === "integer") {
        content[name] = control.value === "" ? null : Number(control.value);
      } else content[name] = control.value;
    }
    return content;
  }

  validate() {
    let valid = true;
    for (const [, { control, error, isRequired }] of this.controls) {
      const empty = control.type === "checkbox" ? false : !control.value;
      const invalid = isRequired && empty;
      error.hidden = !invalid;
      if (invalid) {
        error.textContent = this.t("elicitation.field.required");
        valid = false;
      }
    }
    return valid;
  }

  submit(action) {
    if (action === "accept" && this.pending.kind !== "url" && !this.validate()) return;
    const content =
      action === "accept" && this.pending.kind !== "url" ? this.values() : {};
    const outcome = this.pending.outcome(action, content);
    if (this.card) {
      this.card.dataset.state = outcome.status;
      this.card.querySelectorAll(".elicitation__actions").forEach((node) => {
        node.hidden = true;
      });
      const note = document.createElement("p");
      note.className = "elicitation__outcome";
      note.textContent = `${this.t("elicitation.outcome")}: ${this.t(
        `elicitation.status.${outcome.status}`
      )}`;
      this.card.append(note);
    }
    if (this.onAnswer) this.onAnswer(this.pending.id, action, content, outcome);
  }
}
