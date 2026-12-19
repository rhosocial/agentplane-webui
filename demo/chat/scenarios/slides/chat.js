// demo/chat/scenarios/slides/chat.js
// The scripted conversation of the slides Copilot. Proposals never edit the
// deck by themselves; the Apply/Reject and Allow/Deny buttons call back into
// the app, which owns the model and the filmstrip animation. A proposal is
// requested from the scenario service and falls back to the local fixture.
// Text is a catalogue key, deck text is data.

export class ChatTimeline {
  constructor({ i18n, list, model, restructure, deleteTargetId, actions }) {
    this.i18n = i18n;
    this.list = list;
    this.model = model;
    this.restructure = restructure;
    this.deleteTargetId = deleteTargetId;
    this.actions = actions;
    this.locked = false;
    this.replies = 0;
    this.counter = 0;
    this.nodes = new Map();
    this.messages = [
      { id: "m1", role: "assistant", textKey: "chat.m1" },
      { id: "m2", role: "user", textKey: "chat.u1" },
      { id: "m3", role: "assistant", kind: "proposal", state: "pending" },
      { id: "m4", role: "user", textKey: "chat.u2" },
      { id: "m5", role: "assistant", kind: "confirm", state: "pending" },
    ];
    this.render();
  }

  loadProposals() {
    this.messages
      .filter((message) => message.kind === "proposal")
      .forEach((message) => void this.loadProposal(message));
  }

  // A project switch starts a fresh conversation for the new deck.
  resetForDeck(deck) {
    this.deleteTargetId = deck.slides.length ? deck.slides[deck.slides.length - 1].id : null;
    this.counter = 0;
    this.replies = 0;
    this.messages = [
      {
        id: "m1",
        role: "assistant",
        textKey: "chat.welcome",
        params: {
          title: deck.title,
          count: this.i18n.number(deck.slides.length),
          version: this.i18n.number(deck.version),
        },
      },
      { id: "m2", role: "user", textKey: "chat.prompt" },
      { id: "m3", role: "assistant", kind: "proposal", state: "pending" },
    ];
    this.render();
    this.loadProposals();
  }

  get t() {
    return (key, params = {}) => this.i18n.t(key, params);
  }

  create(tag, className = null, text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
  }

  // ---- rendering ----------------------------------------------------------
  render() {
    this.nodes.clear();
    this.list.replaceChildren(...this.messages.map((message) => this.messageElement(message)));
    this.scroll();
  }

  messageElement(message) {
    const item = this.create("li");
    item.id = `chat-${message.id}`;
    const article = this.create("article", `message message--${message.role}`);
    const meta = this.create("div", "message__meta");
    meta.append(this.create("span", null, this.t(`chatdemo.author.${message.role}`)));
    article.append(meta);
    const body = this.create("div", "message__body");
    if (message.kind === "proposal") body.append(this.proposalElement(message));
    else if (message.kind === "confirm") body.append(this.confirmElement(message));
    else body.append(this.create("p", "part", this.messageText(message)));
    article.append(body);
    item.append(article);
    this.nodes.set(message.id, item);
    return item;
  }

  messageText(message) {
    if (message.text !== undefined) return message.text;
    return this.t(message.textKey, message.params || {});
  }

  proposalElement(message) {
    if (!message.lines) message.lines = this.buildLines(this.spec(message));
    const card = this.create("div", "proposal");
    card.dataset.state = message.state;
    card.dataset.kind = "restructure";
    card.append(
      this.proposalHead(message, "chat.proposal.name", "chat.proposal.kind", "badge--info")
    );
    card.append(this.create("p", "proposal__summary", this.summaryText(this.spec(message))));
    card.append(this.diffList(message));
    if (message.state === "pending") card.append(this.proposalActions(message, "chat.proposal"));
    card.append(this.statusElement(message));
    return card;
  }

  spec(message) {
    return message.proposal || this.restructure;
  }

  summaryText(spec) {
    return this.t("chat.proposal.summary", {
      moves: this.i18n.number((spec.moves || []).length),
      retitles: this.i18n.number((spec.retitles || []).length),
    });
  }

  // The service proposal replaces the fixture once it answers; on failure the
  // fixture already rendered and stays in place.
  async loadProposal(message) {
    if (!this.actions.propose) return;
    let proposal = null;
    try {
      proposal = await this.actions.propose();
    } catch {
      proposal = null;
    }
    if (!proposal || message.state !== "pending") return;
    message.proposal = proposal;
    message.lines = this.buildLines(proposal);
    this.refreshProposal(message);
  }

  refreshProposal(message) {
    const node = this.nodes.get(message.id);
    if (!node) return;
    const summary = node.querySelector(".proposal__summary");
    if (summary) summary.textContent = this.summaryText(this.spec(message));
    const diff = node.querySelector(".proposal__diff");
    if (diff) diff.replaceWith(this.diffList(message));
  }

  confirmElement(message) {
    const target = this.model.slide(this.deleteTargetId);
    if (!message.target && target) {
      message.target = { index: this.model.indexOf(this.deleteTargetId) + 1, title: target.title };
    }
    const card = this.create("div", "proposal proposal--destructive");
    card.dataset.state = message.state;
    card.dataset.kind = "delete";
    card.append(
      this.proposalHead(message, "chat.confirm.name", "chat.confirm.destructive", "badge--error")
    );
    if (message.target) {
      card.append(
        this.create(
          "p",
          "proposal__summary",
          this.t("chat.confirm.body", {
            index: this.i18n.number(message.target.index),
            title: message.target.title,
          })
        )
      );
    }
    card.append(this.create("p", "proposal__meta small muted", this.t("chat.confirm.scope")));
    if (message.state === "pending") {
      card.append(this.proposalActions(message, "chat.confirm", { destructive: true }));
    }
    card.append(this.statusElement(message));
    return card;
  }

  proposalHead(message, nameKey, kindKey, variant) {
    const head = this.create("div", "proposal__head");
    head.append(this.create("span", "proposal__name", this.t(nameKey)));
    const kind = this.create("span", `badge ${variant}`, this.t(kindKey));
    head.append(kind);
    const state = this.create("span", "badge proposal__state", this.stateLabel(message));
    head.append(state);
    return head;
  }

  stateLabel(message) {
    const prefix = message.kind === "confirm" ? "chat.confirm.state" : "chat.proposal.state";
    return this.t(`${prefix}.${message.state}`);
  }

  diffList(message) {
    const list = this.create("ul", "proposal__diff");
    message.lines.forEach((line) => {
      const item = this.create("li", `proposal__line proposal__line--${line.kind}`);
      const marker = this.create("span", "proposal__marker", line.kind === "move" ? "⇅" : "~");
      marker.setAttribute("aria-hidden", "true");
      item.append(marker);
      const text = this.create("span", "proposal__line-text");
      if (line.kind === "move") {
        text.textContent = this.t("chat.proposal.line.move", {
          from: this.i18n.number(line.from),
          to: this.i18n.number(line.to),
          title: line.title,
        });
      } else {
        text.append(
          this.create(
            "span",
            null,
            this.t("chat.proposal.line.retitle", { index: this.i18n.number(line.index) })
          )
        );
        text.append(document.createTextNode(" "));
        text.append(this.create("del", null, line.from));
        text.append(document.createTextNode(" "));
        const after = line.toTitle !== undefined ? line.toTitle : this.t(line.toKey);
        text.append(this.create("ins", null, after));
      }
      item.append(text);
      list.append(item);
    });
    return list;
  }

  buildLines(spec = this.restructure) {
    const lines = [];
    (spec.moves || []).forEach(({ id, toIndex }) => {
      const from = this.model.indexOf(id);
      const slide = this.model.slide(id);
      if (from < 0 || !slide) return;
      lines.push({ kind: "move", from: from + 1, to: toIndex + 1, title: slide.title });
    });
    (spec.retitles || []).forEach(({ id, key, title }) => {
      const index = this.model.indexOf(id);
      const slide = this.model.slide(id);
      if (index < 0 || !slide) return;
      lines.push({
        kind: "retitle",
        index: index + 1,
        from: slide.title,
        toKey: key,
        toTitle: title,
      });
    });
    return lines;
  }

  proposalActions(message, prefix, { destructive = false } = {}) {
    const actions = this.create("div", "proposal__actions");
    const safe = this.create(
      "button",
      `button button--sm ${destructive ? "button--ghost" : "button--primary"}`,
      this.t(destructive ? `${prefix}.deny` : `${prefix}.reject`)
    );
    safe.type = "button";
    safe.disabled = this.locked;
    const risky = this.create(
      "button",
      `button button--sm ${destructive ? "button--danger" : "button--ghost"}`,
      this.t(destructive ? `${prefix}.allow` : `${prefix}.apply`)
    );
    risky.type = "button";
    risky.disabled = this.locked;
    if (destructive) {
      safe.addEventListener("click", () => this.denyDelete(message));
      risky.addEventListener("click", () => this.allowDelete(message));
      actions.append(safe, risky);
    } else {
      safe.addEventListener("click", () => this.rejectProposal(message));
      risky.addEventListener("click", () => this.applyProposal(message));
      actions.append(risky, safe);
    }
    return actions;
  }

  statusElement(message) {
    const status = this.create("p", "proposal__status");
    status.tabIndex = -1;
    status.hidden = message.state === "pending";
    if (message.statusKey) {
      status.textContent = this.t(message.statusKey, message.statusParams || {});
    }
    return status;
  }

  // ---- actions ------------------------------------------------------------
  async applyProposal(message) {
    if (message.state !== "pending" || this.locked) return;
    let result = null;
    try {
      result = await this.actions.applyProposal(message.proposal || null);
    } catch {
      result = null;
    }
    if (!result) return;
    this.resolve(message, "applied", "chat.proposal.receipt", {
      changed: this.i18n.number(result.changed),
      version: this.i18n.number(result.version),
    });
    this.actions.announce("live.applied", { version: this.i18n.number(result.version) });
  }

  rejectProposal(message) {
    if (message.state !== "pending" || this.locked) return;
    this.actions.rejectProposal(message.proposal || null);
    this.resolve(message, "rejected", "chat.proposal.receiptRejected");
    this.actions.announce("live.rejected");
  }

  async allowDelete(message) {
    if (message.state !== "pending" || this.locked) return;
    const result = await this.actions.deleteSlide(this.deleteTargetId);
    if (!result) {
      this.resolve(message, "denied", "chat.confirm.receiptDenied");
      return;
    }
    this.resolve(message, "allowed", "chat.confirm.receipt", {
      index: this.i18n.number(result.index),
      title: result.title,
      version: this.i18n.number(result.version),
    });
    this.actions.announce("live.deleted", { index: this.i18n.number(result.index) });
  }

  denyDelete(message) {
    if (message.state !== "pending" || this.locked) return;
    this.resolve(message, "denied", "chat.confirm.receiptDenied");
    this.actions.announce("live.rejected");
  }

  resolve(message, state, statusKey, statusParams = {}) {
    message.state = state;
    message.statusKey = statusKey;
    message.statusParams = statusParams;
    const node = this.nodes.get(message.id);
    if (!node) return;
    node.dataset.state = state;
    const card = node.querySelector(".proposal");
    if (card) card.dataset.state = state;
    const badge = node.querySelector(".proposal__state");
    if (badge) badge.textContent = this.stateLabel(message);
    const actions = node.querySelector(".proposal__actions");
    if (actions) actions.remove();
    const status = node.querySelector(".proposal__status");
    if (status) {
      status.hidden = false;
      status.textContent = this.t(statusKey, statusParams);
      status.focus({ preventScroll: true });
    }
  }

  // ---- composer -----------------------------------------------------------
  send(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed || this.locked) return;
    this.append({ role: "user", text: trimmed });
    const key = `chat.reply.${(this.replies % 3) + 1}`;
    this.replies += 1;
    window.setTimeout(() => {
      this.append({ role: "assistant", textKey: key });
    }, 450);
  }

  append(message) {
    this.counter += 1;
    const entry = { id: `m${this.messages.length + 1}-${this.counter}`, ...message };
    this.messages.push(entry);
    this.list.append(this.messageElement(entry));
    this.scroll();
  }

  scroll() {
    this.list.scrollTop = this.list.scrollHeight;
  }

  setLocked(locked) {
    this.locked = locked;
    this.render();
  }
}
