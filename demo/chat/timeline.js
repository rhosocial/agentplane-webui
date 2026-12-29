// demo/chat/timeline.js
// The mini-timeline beside the message list: one tick per message, coloured by
// role, with a hover/focus preview and a click-to-jump. Ticks are rebuilt only
// when the conversation's ids or roles change; the viewport highlight is
// rAF-throttled, so scrolling never does more than one pass per frame.

export class ChatTimeline {
  //: Below this many messages the strip stays hidden.
  static MINIMUM = 4;

  //: Characters of a message shown in the preview.
  static EXCERPT = 80;

  constructor({ container, list, i18n }) {
    this.container = container;
    this.list = list;
    this.i18n = i18n;
    this.signature = null;
    this.ticks = new Map();
    this.times = new Map();
    this.messages = [];
    this.shownTitle = "";
    this.frame = 0;
    this.root = document.createElement("div");
    this.root.className = "chat-timeline";
    this.root.hidden = true;
    this.preview = this.element("div", "chat-timeline__preview");
    this.preview.setAttribute("role", "tooltip");
    this.preview.setAttribute("aria-hidden", "true");
    this.preview.hidden = true;
    this.root.append(this.preview);
    this.container.append(this.root);
    this.list.addEventListener("scroll", () => this.schedule(), { passive: true });
    new ResizeObserver(() => this.markCurrent()).observe(this.list);
  }

  element(tag, className = null, text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
  }

  // ---- state ---------------------------------------------------------------
  role(message) {
    if (message.parts.some((part) => part.type === "error")) return "error";
    if (message.parts.some((part) => part.type === "tool")) return "tool";
    return message.role === "user" ? "user" : "assistant";
  }

  excerpt(message) {
    let text = message.text || "";
    if (!text) {
      const part = message.parts.find((item) =>
        ["text", "thinking", "tool", "error", "code"].includes(item.type)
      );
      if (part) {
        if (part.type === "text") text = part.markdown;
        else if (part.type === "thinking") text = part.text;
        else if (part.type === "tool") text = `${part.name}: ${part.result || ""}`;
        else if (part.type === "error") text = part.message;
        else text = part.code;
      }
    }
    const flat = String(text || "").replace(/\s+/g, " ").trim();
    return flat.length > ChatTimeline.EXCERPT
      ? `${flat.slice(0, ChatTimeline.EXCERPT - 1)}…`
      : flat;
  }

  toolNames(message) {
    return message.parts
      .filter((part) => part.type === "tool")
      .map((part) => part.name)
      .join(", ");
  }

  time(message) {
    if (!this.times.has(message.id)) this.times.set(message.id, new Date());
    return this.times.get(message.id);
  }

  label(message, role) {
    const bits = [
      this.i18n.t(`chatdemo.author.${message.role}`),
      role === "tool" ? this.toolNames(message) : "",
      this.i18n.date(this.time(message), { timeStyle: "short" }),
      this.excerpt(message),
    ];
    return bits.filter(Boolean).join(" · ");
  }

  // ---- build and sync ------------------------------------------------------
  sync(messages) {
    this.messages = messages;
    this.root.hidden = messages.length <= ChatTimeline.MINIMUM;
    const signature = messages.map((message) => `${message.id}:${this.role(message)}`).join(",");
    if (signature === this.signature) return;
    this.signature = signature;
    this.build();
    this.markCurrent();
  }

  build() {
    this.ticks.clear();
    Array.from(this.root.querySelectorAll(".chat-timeline__tick")).forEach((tick) => tick.remove());
    const alive = new Set(this.messages.map((message) => message.id));
    for (const id of this.times.keys()) {
      if (!alive.has(id)) this.times.delete(id);
    }
    const fragment = document.createDocumentFragment();
    this.messages.forEach((message) => {
      const role = this.role(message);
      const tick = this.element("button", "chat-timeline__tick");
      tick.type = "button";
      tick.dataset.role = role;
      tick.dataset.messageId = message.id;
      tick.setAttribute("aria-label", this.label(message, role));
      tick.addEventListener("mouseenter", () => this.show(tick, message, role));
      tick.addEventListener("focus", () => this.show(tick, message, role));
      tick.addEventListener("mouseleave", () => this.hide());
      tick.addEventListener("blur", () => this.hide());
      tick.addEventListener("click", () => this.jump(message.id));
      fragment.append(tick);
      this.ticks.set(message.id, tick);
    });
    this.root.append(fragment);
  }

  // ---- preview -------------------------------------------------------------
  show(tick, message, role) {
    this.preview.replaceChildren();
    const meta = this.element("p", "chat-timeline__meta");
    meta.append(
      this.element("span", "chat-timeline__role", this.i18n.t(`chatdemo.author.${message.role}`))
    );
    meta.append(
      this.element(
        "span",
        "chat-timeline__time numeric",
        this.i18n.date(this.time(message), { timeStyle: "short" })
      )
    );
    this.preview.append(meta);
    if (role === "tool") {
      this.preview.append(this.element("p", "chat-timeline__tool", this.toolNames(message)));
    }
    this.preview.append(this.element("p", "chat-timeline__text", this.excerpt(message)));
    this.preview.hidden = false;
    const top = Math.max(
      0,
      Math.min(tick.offsetTop, this.root.clientHeight - this.preview.offsetHeight)
    );
    this.preview.style.insetBlockStart = `${top}px`;
  }

  hide() {
    this.preview.hidden = true;
  }

  // ---- viewport highlight and jump -----------------------------------------
  schedule() {
    if (this.frame) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      this.markCurrent();
    });
  }

  markCurrent() {
    if (this.root.hidden) return;
    const box = this.list.getBoundingClientRect();
    this.ticks.forEach((tick, id) => {
      const target = this.list.querySelector(`[data-message-id="${CSS.escape(id)}"]`);
      if (!target) return;
      const rect = target.getBoundingClientRect();
      tick.classList.toggle("is-current", rect.bottom > box.top && rect.top < box.bottom);
    });
  }

  jump(id) {
    const target = this.list.querySelector(`[data-message-id="${CSS.escape(id)}"]`);
    if (!target) return;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    this.schedule();
  }
}
