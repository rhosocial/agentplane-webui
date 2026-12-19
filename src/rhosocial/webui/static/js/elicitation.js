// src/rhosocial/webui/static/js/elicitation.js
// Renders a server's structured question and resolves it through a callback.
// Two modes, following MCP elicitation: a form built from a flat JSON schema
// (accept/decline/cancel), and a URL consent card (open only on a user
// gesture, never automatically). The server owns the message and field text.
//
// Usage:
//   const card = new WebUiElicitation(part, { i18n, onAnswer });
//   element.append(card.render());

export class WebUiElicitation {
  constructor(part, { i18n, onAnswer = null } = {}) {
    this.part = part;
    this.i18n = i18n;
    this.onAnswer = onAnswer;
    this.controls = new Map();
    this.errors = [];
  }

  t(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  render() {
    const card = document.createElement("section");
    card.className = "elicitation";
    card.dataset.state = this.part.action || "open";
    card.dataset.mode = this.part.mode;
    card.setAttribute("aria-label", this.part.mode === "url" ? this.t("elicitation.url.title") : this.t("elicitation.form.title"));
    const message = document.createElement("p");
    message.className = "elicitation__message";
    message.textContent = this.part.message;
    card.append(message);
    if (this.part.mode === "url") this.renderUrl(card);
    else this.renderForm(card);
    return card;
  }

  renderForm(card) {
    const schema = this.part.schema || { properties: {} };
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
    const id = `${this.part.elicitationId}-${name}`;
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
    const origin = document.createElement("p");
    origin.className = "elicitation__origin";
    origin.textContent = this.part.origin || new URL(this.part.url).host;
    card.append(origin);
    const warning = document.createElement("p");
    warning.className = "elicitation__hint";
    warning.textContent = this.t("elicitation.url.warning");
    card.append(warning);
    const link = document.createElement("a");
    link.className = "button button--primary button--sm";
    link.href = this.part.url;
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
      button.className = name === "accept" ? "button button--primary button--sm" : "button button--ghost button--sm";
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
    if (action === "accept" && this.part.mode !== "url" && !this.validate()) return;
    if (this.onAnswer) this.onAnswer(this.part.elicitationId, action, action === "accept" ? this.values() : {});
  }
}
