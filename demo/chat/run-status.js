// demo/chat/run-status.js
// The run badge in the conversation header: idle, working, stopped, error.
// It reads the chat store (running flag, message status, error parts), so the
// badge follows the stream instead of a timer, and it owns the badge's
// classes and short label in one place.

export class RunStatus {
  static STATES = Object.freeze(["idle", "working", "stopped", "error"]);

  //: Locale keys for the states that carry a label; idle renders nothing.
  static LABELS = Object.freeze({
    working: "chatdemo.status.generating",
    stopped: "chatdemo.status.stopped",
    error: "chatdemo.status.failed",
  });

  constructor(element, { i18n = null } = {}) {
    if (!element) throw new Error("RunStatus: a badge element is required");
    this.element = element;
    this.i18n = i18n;
    this.state = "idle";
    this.element.dataset.state = this.state;
    this.element.hidden = true;
  }

  t(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  // A run in flight wins; otherwise the last assistant message decides:
  // an error part, a stopped run, or a clean end.
  detect(store) {
    if (store.running) return "working";
    for (let index = store.messages.length - 1; index >= 0; index -= 1) {
      const message = store.messages[index];
      if (message.parts.some((part) => part.type === "error")) return "error";
      if (message.status === "stopped") return "stopped";
      if (message.role === "assistant") return "idle";
    }
    return "idle";
  }

  update(store) {
    this.setState(this.detect(store));
  }

  setState(state) {
    this.state = RunStatus.STATES.includes(state) ? state : "idle";
    this.element.dataset.state = this.state;
    this.element.hidden = this.state === "idle";
    this.render();
  }

  render() {
    const classes = ["badge"];
    if (this.state !== "idle") classes.push("badge--dot");
    if (this.state === "working") classes.push("badge--info");
    if (this.state === "stopped") classes.push("badge--muted");
    if (this.state === "error") classes.push("badge--error");
    this.element.className = classes.join(" ");
    const labelKey = RunStatus.LABELS[this.state];
    this.element.textContent = labelKey ? this.t(labelKey) : "";
  }
}
