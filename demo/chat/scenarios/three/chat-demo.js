// demo/chat/scenarios/three/chat-demo.js
// The Copilot conversation: a local scripted timeline with no backend. The
// assistant proposes a "glow + particle drift" preset; applying it is a
// destructive scene write, so the card goes through a confirm step before the
// store commits a new scene version.
//
// Every message is data: a catalogue key plus params, or a typed card. The
// renderer only ever writes textContent, never HTML.

export class ChatDemo {
  constructor({ root, store, i18n, getRole, announce = null }) {
    this.root = root;
    this.store = store;
    this.i18n = i18n;
    this.getRole = getRole;
    this.announce = announce;
    this.messagesElement = root.querySelector("#messages");
    this.empty = root.querySelector("#chat-empty");
    this.contextBadge = root.querySelector("#chat-context");
    this.messages = [];
    this.cardCounter = 0;
    this.pendingFocus = null;
    store.subscribe((current, reason) => {
      this.renderContext();
      if (reason === "project") this.reset();
    });
    i18n.subscribe(() => {
      this.renderContext();
      this.render();
    });
    this.renderContext();
    this.start();
  }

  //: Each project has its own conversation; switching replays the opener so
  //: the proposal always targets a node of the room that is on screen.
  reset() {
    this.messages = [];
    this.cardCounter = 0;
    this.pendingFocus = null;
    this.start();
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  // ---- scripted timeline --------------------------------------------------
  start() {
    this.append({ role: "user", textKey: "threejs.chat.user.prompt" });
    this.append({ role: "assistant", textKey: "threejs.chat.assistant.proposal" });
    this.append({ role: "assistant", card: this.newCard() });
  }

  newCard() {
    this.cardCounter += 1;
    const node = this.store.selectedNode();
    return {
      id: `effect-card-${this.cardCounter}`,
      state: "proposed",
      targetId: node ? node.id : "cube",
      targetNameKey: node ? node.nameKey : "threejs.node.cube",
      version: null,
    };
  }

  send(text) {
    const value = text.trim();
    if (!value) return;
    this.append({ role: "user", text: value });
    const reply = this.replyFor(value);
    window.setTimeout(() => {
      this.append({ role: "assistant", textKey: reply.key });
      if (reply.card) this.append({ role: "assistant", card: this.newCard() });
      if (reply.select) this.store.select(reply.select);
    }, 350);
  }

  replyFor(text) {
    const value = text.toLowerCase();
    if (this.getRole() === "viewer") return { key: "threejs.chat.reply.viewer" };
    if (/glow|bloom|effect|发光|效果/.test(value)) {
      return { key: "threejs.chat.reply.effect", card: true };
    }
    if (/light|灯光|光/.test(value)) {
      return { key: "threejs.chat.reply.light", select: "ceiling-light" };
    }
    if (/camera|相机/.test(value)) return { key: "threejs.chat.reply.camera", select: "camera" };
    if (/particle|粒子/.test(value)) {
      return { key: "threejs.chat.reply.particles", select: "dust" };
    }
    return { key: "threejs.chat.reply.default" };
  }

  append(message) {
    this.messages.push(message);
    this.render();
  }

  // ---- card state machine -------------------------------------------------
  card(id) {
    const message = this.messages.find((item) => item.card && item.card.id === id);
    return message ? message.card : null;
  }

  onCardAction(id, action) {
    const card = this.card(id);
    if (!card) return;
    if (action === "apply") {
      if (this.getRole() === "viewer") {
        card.state = "denied";
        this.render();
        if (this.announce) this.announce(this.t("threejs.announce.denied"));
        return;
      }
      card.state = "confirming";
      this.pendingFocus = () => this.root.querySelector(`#${id} [data-card-cancel]`);
      this.render();
      return;
    }
    if (action === "cancel") {
      card.state = "proposed";
      this.pendingFocus = () => this.root.querySelector(`#${id} [data-card-apply]`);
      this.render();
      return;
    }
    if (action === "reject") {
      card.state = "rejected";
      this.render();
      return;
    }
    if (action === "commit") {
      const result = this.store.applyPreset(card.targetId);
      card.state = "applied";
      card.version = result.version;
      this.append({
        role: "assistant",
        textKey: "threejs.chat.applied",
        params: { version: this.version(result.version) },
        diff: result.changes.map((change) => this.describe(change)),
      });
      if (this.announce) {
        this.announce(this.t("threejs.announce.applied", { version: result.version }));
      }
    }
  }

  version(number) {
    return this.t("threejs.version", { version: this.i18n.number(number) });
  }

  describe(change) {
    const number = (value) =>
      this.i18n.number(value, { maximumFractionDigits: 2, minimumFractionDigits: 0 });
    if (change.op === "add-effect") {
      return this.t("threejs.diff.addEffect", { name: this.t(`threejs.effect.${change.kind}`) });
    }
    if (change.op === "set-material") {
      return this.t("threejs.diff.material", {
        name: this.t(change.materialNameKey),
        from: number(change.from),
        to: number(change.to),
      });
    }
    if (change.op === "set-light") {
      return this.t("threejs.diff.light", {
        name: this.t(change.nameKey),
        from: number(change.from),
        to: number(change.to),
      });
    }
    return change.op;
  }

  // ---- rendering ----------------------------------------------------------
  renderContext() {
    if (!this.contextBadge) return;
    const node = this.store.selectedNode();
    this.contextBadge.textContent = node
      ? this.t("threejs.chat.context", { name: this.t(node.nameKey) })
      : "";
  }

  render() {
    this.messagesElement.replaceChildren(
      ...this.messages.map((message) => this.messageElement(message))
    );
    if (this.empty) this.empty.hidden = this.messages.length > 0;
    if (this.pendingFocus) {
      const target = this.pendingFocus();
      this.pendingFocus = null;
      if (target) target.focus();
    }
    this.messagesElement.scrollTop = this.messagesElement.scrollHeight;
  }

  messageElement(message) {
    const item = document.createElement("li");
    const article = document.createElement("article");
    article.className = `message message--${message.role}`;
    const meta = document.createElement("div");
    meta.className = "message__meta";
    meta.textContent = this.t(`chatdemo.author.${message.role}`);
    article.append(meta);
    const body = document.createElement("div");
    body.className = "message__body";
    if (message.textKey) {
      body.append(this.element("p", null, this.t(message.textKey, message.params || {})));
    } else if (message.text) {
      body.append(this.element("p", null, message.text));
    }
    if (message.diff && message.diff.length) {
      const list = this.element("ul", "scene-diff");
      message.diff.forEach((line) => list.append(this.element("li", null, line)));
      body.append(list);
    }
    if (message.card) body.append(this.cardElement(message.card));
    article.append(body);
    item.append(article);
    return item;
  }

  element(tag, className = null, text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null) node.textContent = text;
    return node;
  }

  cardElement(card) {
    const wrapper = this.element("div", "effect-card");
    wrapper.id = card.id;
    wrapper.dataset.state = card.state;
    const head = this.element("div", "effect-card__head");
    head.append(this.element("span", "effect-card__title", this.t("threejs.chat.card.title")));
    head.append(this.element("span", "badge badge--info", this.t("threejs.chat.card.kind")));
    wrapper.append(head);
    wrapper.append(
      this.element(
        "p",
        "effect-card__summary",
        this.t("threejs.chat.card.summary", { name: this.t(card.targetNameKey) })
      )
    );

    const params = this.element("ul", "effect-card__params");
    [
      ["glow", "strength", 0.85],
      ["drift", "amplitude", 0.4],
    ].forEach(([kind, key, value]) => {
      const row = this.element("li");
      row.append(this.element("span", null, this.t(`threejs.effect.${kind}`)));
      row.append(
        this.element(
          "span",
          "numeric",
          `${this.t(`threejs.param.${key}`)} ${this.i18n.number(value, {
            maximumFractionDigits: 2,
          })}`
        )
      );
      params.append(row);
    });
    wrapper.append(params);

    const actions = this.element("div", "effect-card__actions");
    if (card.state === "proposed") {
      actions.append(
        this.cardButton(card, "reject", "threejs.chat.card.reject", "button--ghost"),
        this.cardButton(card, "apply", "threejs.chat.card.apply", "button--primary")
      );
    } else if (card.state === "confirming") {
      wrapper.append(
        this.element(
          "p",
          "effect-card__confirm",
          this.t("threejs.chat.card.confirm", { version: this.version(this.store.version + 1) })
        )
      );
      actions.append(
        this.cardButton(card, "cancel", "threejs.chat.card.cancel", "button--ghost"),
        this.cardButton(card, "commit", "threejs.chat.card.confirmApply", "button--primary")
      );
    } else if (card.state === "applied") {
      wrapper.append(
        this.element(
          "p",
          "effect-card__status",
          this.t("threejs.chat.card.applied", { version: this.version(card.version) })
        )
      );
    } else if (card.state === "rejected") {
      wrapper.append(
        this.element("p", "effect-card__status muted", this.t("threejs.chat.card.rejected"))
      );
    } else if (card.state === "denied") {
      wrapper.append(
        this.element("p", "effect-card__status", this.t("threejs.chat.card.denied"))
      );
    }
    if (actions.childElementCount) wrapper.append(actions);
    return wrapper;
  }

  cardButton(card, action, labelKey, variant) {
    const button = this.element(
      "button",
      `button button--sm ${variant}`,
      this.t(labelKey)
    );
    button.type = "button";
    button.dataset.cardAction = action;
    if (action === "cancel") button.dataset.cardCancel = "true";
    if (action === "apply") button.dataset.cardApply = "true";
    button.addEventListener("click", () => this.onCardAction(card.id, action));
    return button;
  }
}
