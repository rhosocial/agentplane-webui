// demo/chat/tool-call.js
// One tool call as two tiers of text instead of a card: the call line names
// the tool and summarizes its arguments, then the output sits indented below
// it, monospace and muted, bounded by the display's outputMaxHeight. The call
// line is the disclosure; when the output overflows its bound a second
// affordance expands it in full. The layout half is chat-parts.css.

export class ChatToolCall {
  //: Characters of the argument summary kept on the call line.
  static ARGUMENT_LIMIT = 96;

  constructor(
    part,
    { i18n = null, display = null, onDecision = null, disabled = false } = {}
  ) {
    this.part = part;
    this.i18n = i18n;
    this.display = display || {};
    this.onDecision = onDecision;
    this.disabled = disabled;
    this.details = null;
    this.result = null;
    this.more = null;
  }

  t(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  number(value) {
    return this.i18n ? this.i18n.number(value) : String(value);
  }

  element(tag, className = null, text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
  }

  // The argument summary is data, not a sentence: `command` stands alone,
  // a true flag is its own name, and everything else is key=value.
  static argumentText(args, limit = ChatToolCall.ARGUMENT_LIMIT) {
    const bits = Object.entries(args || {})
      .map(([key, value]) => {
        if (value === null || value === undefined || value === false) return "";
        if (key === "command") return String(value);
        if (value === true) return key;
        return `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`;
      })
      .filter(Boolean);
    const text = bits.join(" ");
    return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
  }

  static tone(state) {
    if (state === "failed" || state === "denied") return "danger";
    if (state === "awaiting-approval" || state === "proposed") return "warn";
    return "quiet";
  }

  render() {
    const root = this.element("div", "tool-call");
    root.dataset.state = this.part.state;
    if (this.part.server) root.dataset.server = this.part.server;
    if (this.disabled) root.dataset.disabled = "true";
    if (this.display.outputMaxHeight) {
      root.style.setProperty("--tool-output-max", this.display.outputMaxHeight);
    }
    const line = this.line();
    const body = this.output();
    if (body) {
      this.details = this.element("details", "tool-call__details");
      this.details.open = this.display.collapsed === false;
      const summary = this.element("summary", "tool-call__line");
      summary.append(...line);
      this.details.append(summary, body);
      this.details.addEventListener("toggle", () => this.measure());
      root.append(this.details);
      // An open-by-default output is measured once it has been laid out.
      if (this.details.open) window.requestAnimationFrame(() => this.measure());
    } else {
      const row = this.element("div", "tool-call__line");
      row.append(...line);
      root.append(row);
    }
    if (this.part.state === "running") {
      const sweep = this.element("span", "tool-call__sweep");
      sweep.setAttribute("aria-hidden", "true");
      root.append(sweep);
    }
    this.actions(root);
    return root;
  }

  line() {
    const nodes = [this.element("span", "tool-call__name", this.part.name)];
    if (this.display.showToolArguments !== false) {
      const text = ChatToolCall.argumentText(this.part.args);
      if (text) {
        const args = this.element("span", "tool-call__args", text);
        args.dir = "ltr";
        args.title = text;
        nodes.push(args);
      }
    }
    const state = this.element(
      "span",
      "tool-call__state",
      this.t(`chatdemo.tool.state.${this.part.state}`)
    );
    state.dataset.tone = ChatToolCall.tone(this.part.state);
    nodes.push(state);
    nodes.push(
      this.element(
        "span",
        "tool-call__latency numeric",
        this.t("chatdemo.receipt.ms", { value: this.number(this.part.durationMs || 0) })
      )
    );
    return nodes;
  }

  output() {
    if (!this.part.result) return null;
    const body = this.element("div", "tool-call__output");
    this.result = this.element("pre", "tool-call__result", this.part.result);
    this.result.dir = "auto";
    this.result.tabIndex = 0;
    this.result.setAttribute("aria-label", this.t("chatdemo.tool.output"));
    this.more = this.element("button", "tool-call__more", this.t("chatdemo.tool.expand"));
    this.more.type = "button";
    this.more.hidden = true;
    this.more.setAttribute("aria-expanded", "false");
    this.more.addEventListener("click", () => this.toggle());
    body.append(this.result, this.more);
    return body;
  }

  // The bound only matters once the output is open and laid out.
  measure() {
    if (!this.details || !this.result || !this.more) return;
    if (!this.details.open || this.result.dataset.expanded === "true") return;
    this.more.hidden = this.result.scrollHeight <= this.result.clientHeight + 1;
  }

  toggle() {
    const expanded = this.result.dataset.expanded === "true";
    if (expanded) delete this.result.dataset.expanded;
    else this.result.dataset.expanded = "true";
    this.more.textContent = this.t(
      expanded ? "chatdemo.tool.expand" : "chatdemo.tool.collapse"
    );
    this.more.setAttribute("aria-expanded", String(!expanded));
  }

  actions(root) {
    if (this.part.state !== "awaiting-approval" || !this.onDecision) return;
    const actions = this.element("div", "tool-call__actions");
    const approve = this.element(
      "button",
      "button button--primary button--sm",
      this.t("chatdemo.tool.approve")
    );
    approve.type = "button";
    approve.addEventListener("click", () => this.onDecision(this.part.callId, "approve"));
    const deny = this.element(
      "button",
      "button button--ghost button--sm",
      this.t("chatdemo.tool.deny")
    );
    deny.type = "button";
    deny.addEventListener("click", () => this.onDecision(this.part.callId, "deny"));
    actions.append(approve, deny);
    root.append(actions);
  }
}
