// demo/chat/scenarios/article/article-inspector.js
// The inspector: the rail tab that edits one selected block's settings. It owns
// only the form; every change goes back to the editor, which updates the block,
// re-renders it and schedules the save.

export class BlockInspector {
  constructor({ i18n, panel, onChange, onAction = null }) {
    this.i18n = i18n;
    this.panel = panel;
    this.onChange = onChange;
    this.onAction = onAction;
    this.block = null;
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  el(tag, className = null, text = null) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== null) element.textContent = text;
    return element;
  }

  render(block) {
    this.block = block;
    if (!this.panel) return;
    if (!block) {
      this.panel.replaceChildren(this.el("p", "empty empty--sm", this.t("inspector.empty")));
      return;
    }
    const form = this.el("div", "form inspector");
    const head = this.el("header", "inspector__head");
    head.append(this.el("h3", "inspector__title", this.t("inspector.selected")));
    const badge = this.el(
      "span",
      "badge",
      block.type === "heading" ? `H${block.level || 2}` : this.t(`block.type.${block.type}`)
    );
    head.append(badge);
    form.append(head);
    const fields = this.fields(block);
    if (fields.length) fields.forEach((field) => form.append(field));
    else form.append(this.el("p", "field__hint", this.t("inspector.noSettings")));
    form.append(this.el("p", "field__hint", this.t("inspector.hint")));
    this.panel.replaceChildren(form);
  }

  // ---- fields --------------------------------------------------------------
  fields(block) {
    const list = [];
    if (block.type === "heading") {
      list.push(
        this.select("level", "inspector.level", String(block.level || 2), [
          ["2", "H2"],
          ["3", "H3"],
          ["4", "H4"],
        ])
      );
      list.push(this.el("p", "field__hint", this.t("inspector.levelHint")));
    } else if (block.type === "list") {
      list.push(this.checkbox("ordered", "inspector.ordered", Boolean(block.ordered)));
    } else if (block.type === "code") {
      list.push(this.input("language", "inspector.language", block.language || ""));
      list.push(this.input("caption", "inspector.caption", block.caption || ""));
    } else if (block.type === "quote") {
      list.push(this.input("cite", "inspector.cite", block.cite || ""));
    } else if (block.type === "alert") {
      list.push(
        this.select("tone", "inspector.tone", block.tone || "info", [
          ["info", this.t("inspector.tone.info")],
          ["ok", this.t("inspector.tone.ok")],
          ["warn", this.t("inspector.tone.warn")],
          ["error", this.t("inspector.tone.error")],
        ])
      );
      list.push(this.input("title", "inspector.alertTitle", block.title || ""));
    } else if (block.type === "markdown" || block.type === "latex") {
      list.push(this.input("caption", "inspector.caption", block.caption || ""));
    } else if (block.type === "mermaid") {
      list.push(this.input("caption", "inspector.caption", block.caption || ""));
      list.push(this.textarea("description", "inspector.description", block.description || ""));
    } else if (block.type === "table") {
      list.push(this.input("caption", "inspector.caption", block.caption || ""));
      list.push(this.actions(block));
    } else if (block.type === "image") {
      list.push(this.input("alt", "inspector.alt", block.alt || ""));
      list.push(this.input("caption", "inspector.caption", block.caption || ""));
      list.push(this.input("src", "inspector.src", block.src || ""));
    } else if (block.type === "video") {
      list.push(this.checkbox("available", "inspector.available", block.available !== false));
      list.push(this.input("poster", "inspector.poster", block.poster || ""));
      list.push(this.input("caption", "inspector.caption", block.caption || ""));
      list.push(this.textarea("transcript", "inspector.transcript", block.transcript || ""));
    } else if (block.type === "audio") {
      list.push(this.input("caption", "inspector.caption", block.caption || ""));
      list.push(this.textarea("transcript", "inspector.transcript", block.transcript || ""));
    } else if (block.type === "pdf") {
      list.push(this.input("caption", "inspector.caption", block.caption || ""));
      list.push(this.input("src", "inspector.src", block.src || ""));
    }
    return list;
  }

  input(name, labelKey, value) {
    const id = `inspector-${this.block.id}-${name}`;
    const field = this.el("div", "field");
    const label = this.el("label", null, this.t(labelKey));
    label.htmlFor = id;
    const input = this.el("input", "input");
    input.id = id;
    input.type = "text";
    input.value = value;
    input.addEventListener("input", () => this.onChange(this.block.id, { [name]: input.value }));
    field.append(label, input);
    return field;
  }

  textarea(name, labelKey, value) {
    const id = `inspector-${this.block.id}-${name}`;
    const field = this.el("div", "field");
    const label = this.el("label", null, this.t(labelKey));
    label.htmlFor = id;
    const input = this.el("textarea", "textarea");
    input.id = id;
    input.rows = 3;
    input.value = value;
    input.addEventListener("input", () => this.onChange(this.block.id, { [name]: input.value }));
    field.append(label, input);
    return field;
  }

  select(name, labelKey, value, options) {
    const id = `inspector-${this.block.id}-${name}`;
    const field = this.el("div", "field");
    const label = this.el("label", null, this.t(labelKey));
    label.htmlFor = id;
    const select = this.el("select", "select");
    select.id = id;
    options.forEach(([optionValue, text]) => {
      const option = this.el("option", null, text);
      option.value = optionValue;
      option.selected = optionValue === value;
      select.append(option);
    });
    select.addEventListener("change", () => {
      const patch = { [name]: select.value };
      if (name === "level") patch.level = Number(select.value);
      this.onChange(this.block.id, patch);
    });
    field.append(label, select);
    return field;
  }

  checkbox(name, labelKey, checked) {
    const id = `inspector-${this.block.id}-${name}`;
    const label = this.el("label", "check");
    const input = this.el("input");
    input.id = id;
    input.type = "checkbox";
    input.checked = checked;
    input.addEventListener("change", () =>
      this.onChange(this.block.id, { [name]: input.checked })
    );
    label.append(input, document.createTextNode(this.t(labelKey)));
    return label;
  }

  actions(block) {
    const group = this.el("div", "cluster inspector__actions");
    [
      ["addRow", "inspector.addRow"],
      ["addColumn", "inspector.addColumn"],
    ].forEach(([action, key]) => {
      const button = this.el("button", "button button--ghost button--sm", this.t(key));
      button.type = "button";
      button.addEventListener("click", () => {
        if (this.onAction) this.onAction(block.id, action);
      });
      group.append(button);
    });
    return group;
  }
}
