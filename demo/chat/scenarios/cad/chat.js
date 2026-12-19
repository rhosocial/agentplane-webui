// demo/chat/scenarios/cad/chat.js
// The Copilot side of the CAD scenario: the context bar (selection-aware
// chips and quick actions), the scripted conversation timeline and the
// proposal card. No backend is involved; commands are matched on their ASCII
// slash tokens, and every visible string is a catalogue key.

import { WebUiComposer } from "../../../../src/rhosocial/webui/static/js/composer.js";
import { CadDom } from "./dom.js";

export class CadContextBar {
  constructor({ app, chips, quick }) {
    this.app = app;
    this.chips = chips;
    quick.querySelectorAll("[data-command]").forEach((button) => {
      button.addEventListener("click", () => this.app.insertCommand(button.dataset.command));
    });
  }

  render() {
    this.chips.replaceChildren(...this.chipNodes());
  }

  chipNodes() {
    const nodes = [
      this.chip({
        labelKey: "cad.chat.chip.drawing",
        value: this.app.drawing.document.id,
        meta: `v${this.app.drawing.version}`,
      }),
    ];
    const layer = this.app.activeLayer ? this.app.drawing.layer(this.app.activeLayer) : null;
    if (layer) {
      nodes.push(
        this.chip({
          labelKey: "cad.chat.chip.layer",
          value: this.app.t(layer.nameKey),
          onRemove: () => this.app.setActiveLayer(null),
          removeName: this.app.t(layer.nameKey),
        })
      );
    } else {
      nodes.push(
        this.chip({
          labelKey: "cad.chat.chip.layer",
          value: this.app.t("cad.chat.chip.allLayers"),
        })
      );
    }
    if (this.app.selection.size && !this.app.selectionDismissed) {
      nodes.push(
        this.chip({
          labelKey: "cad.chat.chip.selection",
          value: this.app.t("cad.selection.count", { count: this.app.selection.size }),
          meta: this.app.selectionKinds(),
          onRemove: () => this.app.dismissSelection(),
          removeName: this.app.t("cad.chat.chip.selection"),
        })
      );
    }
    nodes.push(
      this.chip({
        labelKey: "cad.chat.chip.units",
        value: this.app.t("cad.unit.mm"),
      })
    );
    return nodes;
  }

  chip({ labelKey, value, meta = null, onRemove = null, removeName = null }) {
    const chip = CadDom.el("span", "reference-chip cad-chip");
    const title = CadDom.el("span", "reference-chip__title");
    title.append(CadDom.el("span", "cad-chip__label", this.app.t(labelKey)));
    title.append(document.createTextNode(" "));
    title.append(CadDom.el("span", "cad-chip__value", value));
    chip.append(title);
    if (meta) chip.append(CadDom.el("span", "reference-chip__meta numeric", meta));
    if (onRemove) {
      const remove = CadDom.button("reference-chip__remove", "✕", onRemove);
      remove.setAttribute(
        "aria-label",
        this.app.t("cad.chat.chip.remove", { name: removeName || value })
      );
      chip.append(remove);
    }
    return chip;
  }
}

export class CadChat {
  constructor({ app, root }) {
    this.app = app;
    this.root = root;
    this.entries = [];
    this.sequence = 0;
  }

  mount(input, form, sendButton) {
    this.composer = new WebUiComposer(input, {
      form,
      sendButton,
      i18n: this.app.i18n,
      onSend: (text) => this.respond(text),
    });
  }

  t(key, params = {}) {
    return this.app.t(key, params);
  }

  append(role, part) {
    this.sequence += 1;
    this.entries.push({ id: `cad-message-${this.sequence}`, role, part });
    this.render();
    this.scroll();
  }

  assistant(key, params = {}) {
    this.append("assistant", { type: "text", key, params });
  }

  user(text) {
    this.append("user", { type: "text", text });
  }

  welcome() {
    this.assistant("cad.chat.welcome", {
      project: this.app.project ? this.t(this.app.project.nameKey) : this.app.drawing.document.id,
      floor: this.app.floor ? this.t(this.app.floor.nameKey) : "",
      version: this.app.drawing.version,
      units: this.t("cad.unit.mm"),
      entities: this.app.i18n.number(this.app.drawing.entities.length),
    });
    this.assistant("cad.chat.hint");
  }

  respond(text) {
    const command = text.trim().toLowerCase();
    this.user(text);
    if (command.startsWith("/propose") || command.startsWith("propose")) {
      this.propose();
    } else if (command.startsWith("/measure") || command.startsWith("measure")) {
      this.measure();
    } else if (command.startsWith("/explain") || command.startsWith("explain")) {
      this.explain();
    } else {
      this.assistant("cad.chat.generic");
    }
  }

  propose() {
    if (this.app.hasPendingProposal()) {
      this.assistant("cad.chat.proposal.pending");
      return;
    }
    const proposal = this.app.propose();
    if (proposal) this.append("assistant", { type: "proposal", proposal });
  }

  measure() {
    const ids = this.app.selection.list();
    if (!ids.length) {
      this.assistant("cad.chat.needSelection");
      return;
    }
    this.append("assistant", { type: "measure", ids });
  }

  explain() {
    const ids = this.app.selection.list();
    if (!ids.length) {
      this.assistant("cad.chat.needSelection");
      return;
    }
    this.append("assistant", { type: "explain", ids });
  }

  scroll() {
    this.root.scrollTop = this.root.scrollHeight;
  }

  // ---- rendering ----------------------------------------------------------
  render() {
    if (!this.root) return;
    this.root.replaceChildren(...this.entries.map((entry) => this.message(entry)));
  }

  message(entry) {
    const item = CadDom.el("li");
    const article = CadDom.el("article", `message message--${entry.role}`);
    article.dataset.messageId = entry.id;
    const meta = CadDom.el("div", "message__meta");
    meta.append(CadDom.el("span", null, this.t(`cad.chat.author.${entry.role}`)));
    article.append(meta);
    const body = CadDom.el("div", "message__body");
    body.append(this.part(entry.part));
    article.append(body);
    item.append(article);
    return item;
  }

  part(part) {
    if (part.type === "measure") return this.measureCard(part.ids);
    if (part.type === "explain") return this.explainCard(part.ids);
    if (part.type === "proposal") return this.proposalCard(part.proposal);
    return this.textPart(part);
  }

  textPart(part) {
    const wrapper = CadDom.el("div", "part");
    const paragraph = CadDom.el("p");
    if (part.key) {
      paragraph.textContent = this.t(part.key, part.params || {});
    } else {
      paragraph.textContent = part.text;
      paragraph.dir = "auto";
    }
    wrapper.append(paragraph);
    return wrapper;
  }

  entityLink(id) {
    const button = CadDom.el("button", "cad-link", id);
    button.type = "button";
    button.addEventListener("click", () => this.app.select([id], "replace"));
    return button;
  }

  measureCard(ids) {
    const card = CadDom.el("div", "cad-result");
    card.append(CadDom.el("strong", "cad-result__title", this.t("cad.chat.measure.title")));
    ids.forEach((id) => {
      const view = this.app.entityView(id);
      if (!view) return;
      const block = CadDom.el("div", "cad-result__row");
      const head = CadDom.el("div", "cad-result__head");
      head.append(this.entityLink(id), CadDom.el("span", "badge", view.kindLabel));
      block.append(head);
      const list = CadDom.el("dl", "cad-kv");
      view.measurements.forEach((row) => {
        list.append(CadDom.el("dt", null, this.t(row.labelKey)));
        list.append(CadDom.el("dd", "numeric", row.value));
      });
      block.append(list);
      card.append(block);
    });
    return card;
  }

  explainCard(ids) {
    const card = CadDom.el("div", "cad-result");
    card.append(CadDom.el("strong", "cad-result__title", this.t("cad.chat.explain.title")));
    if (ids.length > 1) {
      card.append(
        CadDom.el(
          "p",
          "small muted",
          this.t("cad.chat.explain.multi", { count: this.app.i18n.number(ids.length) })
        )
      );
    }
    const list = CadDom.el("ul", "cad-explain");
    ids.forEach((id) => {
      const view = this.app.entityView(id);
      if (!view) return;
      const sentence = view.explanation;
      const item = CadDom.el("li");
      item.append(this.entityLink(id));
      item.append(document.createTextNode(" "));
      item.append(document.createTextNode(this.t(sentence.key, sentence.params)));
      list.append(item);
    });
    card.append(list);
    return card;
  }

  // ---- proposal -----------------------------------------------------------
  patchValue(value) {
    if (typeof value === "number") return this.app.units.length(value);
    if (value && typeof value === "object") return JSON.stringify(value);
    return String(value);
  }

  diffEntries(proposal) {
    const entries = [];
    proposal.operations.forEach((operation) => {
      if (operation.op === "add") {
        const entity = operation.entity;
        const layer = this.app.drawing.layer(entity.layerId);
        entries.push({
          tone: "add",
          text: this.t("cad.chat.proposal.add", {
            id: entity.id,
            kind: this.t(`cad.entity.${entity.kind}`),
            layer: layer ? this.t(layer.nameKey) : entity.layerId,
          }),
        });
      } else if (operation.op === "update") {
        const current = this.app.drawing.entity(operation.id);
        if (!current) return;
        Object.entries(operation.patch).forEach(([field, value]) => {
          entries.push({
            tone: "change",
            text: this.t("cad.chat.proposal.update", {
              id: operation.id,
              field: this.t(`cad.inspector.${field}`),
              before: this.patchValue(current[field]),
              after: this.patchValue(value),
            }),
          });
        });
      }
    });
    return entries;
  }

  proposalCard(proposal) {
    const card = CadDom.el("article", "cad-proposal");
    card.id = `proposal-${proposal.id}`;
    card.tabIndex = -1;
    card.dataset.state = proposal.state;
    const head = CadDom.el("div", "cad-proposal__head");
    head.append(CadDom.el("strong", null, this.t("cad.chat.proposal.title")));
    head.append(
      CadDom.el(
        "span",
        "badge",
        this.t("cad.chat.proposal.badge", { version: proposal.baseVersion })
      )
    );
    card.append(head);
    card.append(CadDom.el("p", "small muted", this.t("cad.chat.proposal.reason")));

    const diff = CadDom.el("ul", "cad-diff");
    this.diffEntries(proposal).forEach((entry) => {
      diff.append(CadDom.el("li", `cad-diff__${entry.tone}`, entry.text));
    });
    card.append(diff);
    card.append(CadDom.el("p", "small muted", this.t("cad.chat.proposal.preview")));

    if (proposal.pending) {
      const actions = CadDom.el("div", "cluster");
      const apply = CadDom.button(
        "button button--primary button--sm",
        this.t("cad.chat.proposal.apply"),
        () => this.app.applyProposal(proposal)
      );
      apply.disabled = !this.app.canEdit();
      const reject = CadDom.button(
        "button button--ghost button--sm",
        this.t("cad.chat.proposal.reject"),
        () => this.app.rejectProposal(proposal)
      );
      actions.append(apply, reject);
      card.append(actions);
      if (!this.app.canEdit()) {
        card.append(CadDom.el("p", "small muted", this.t("cad.chat.reviewOnly")));
      }
    } else {
      const state = CadDom.el("div", "cad-proposal__state");
      const badge = CadDom.el(
        "span",
        "badge",
        this.t(`cad.chat.proposal.state.${proposal.state}`)
      );
      if (proposal.state === "applied") badge.classList.add("badge--ok");
      if (proposal.state === "rejected") badge.classList.add("badge--muted");
      state.append(badge);
      if (proposal.state === "applied") {
        state.append(
          CadDom.button(
            "button button--ghost button--sm",
            this.t("cad.chat.proposal.undo"),
            () => this.app.undoProposal(proposal)
          )
        );
      }
      card.append(state);
    }
    return card;
  }

  focusProposal(id) {
    const card = this.root.querySelector(`#proposal-${id}`);
    if (card) card.focus();
  }
}
