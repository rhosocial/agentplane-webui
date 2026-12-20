// src/rhosocial/webui/static/js/message-metrics.js
// The collapsible footer of one assistant message: first-token latency, output
// speed, tokens and cost. The summary keeps the headline figures visible; the
// body lists every measure. Values arrive as options or as data attributes on
// the root. The layout half is 50-patterns/message-metrics.css.
//
// Usage:
//   new WebUIMessageMetrics(element, { i18n, firstTokenMs: 420, outputTokens: 356,
//     durationMs: 8400, cost: 0.0042 });
//   WebUIMessageMetrics.enhanceAll(root, { i18n });

/**
 * @typedef {{
 *   i18n?: object | null,
 *   firstTokenMs?: number | null,
 *   outputTokens?: number | null,
 *   durationMs?: number | null,
 *   cost?: number | null,
 *   currency?: string | null,
 *   open?: boolean,
 * }} MessageMetricsOptions
 */

export class WebUIMessageMetrics {
  static SELECTOR = "[data-message-metrics]";

  static MESSAGES = Object.freeze({
    title: "agent.metrics.title",
    firstToken: "agent.metrics.firstToken",
    speed: "agent.metrics.speed",
    tokens: "agent.metrics.tokens",
    cost: "agent.metrics.cost",
    milliseconds: "agent.metrics.milliseconds",
    tokensPerSecond: "agent.metrics.tokensPerSecond",
    tokensShort: "agent.metrics.tokensShort",
  });

  static enhanceAll(root = document, options = {}) {
    return Array.from(root.querySelectorAll(WebUIMessageMetrics.SELECTOR), (element) =>
      new WebUIMessageMetrics(element, options)
    );
  }

  /** @param {HTMLElement} root @param {MessageMetricsOptions} options */
  constructor(
    root,
    {
      i18n = null,
      firstTokenMs = null,
      outputTokens = null,
      durationMs = null,
      cost = null,
      currency = null,
      open = false,
    } = {}
  ) {
    if (!root) throw new Error("WebUIMessageMetrics: a root element is required");
    this.root = root;
    this.root.classList.add("message-metrics");
    this.i18n = i18n;
    this.firstTokenMs = this.measure(firstTokenMs ?? root.dataset.firstTokenMs, "firstTokenMs");
    this.outputTokens = this.measure(outputTokens ?? root.dataset.outputTokens, "outputTokens");
    this.durationMs = this.measure(durationMs ?? root.dataset.durationMs, "durationMs");
    this.cost = this.measure(cost ?? root.dataset.cost, "cost");
    this.currency = currency;
    this.open = open;
    this.unsubscribe = i18n ? i18n.subscribe(() => this.render()) : () => {};
    this.render();
  }

  measure(value, field) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) {
      throw new Error(`WebUIMessageMetrics: ${field} must be a non-negative number`);
    }
    return number;
  }

  get speed() {
    if (this.outputTokens === null || !this.durationMs) return null;
    return this.outputTokens / (this.durationMs / 1000);
  }

  number(value, options = {}) {
    return this.i18n ? this.i18n.number(value, options) : String(value);
  }

  money(value) {
    if (value === null) return "";
    if (!this.i18n) return String(value);
    const options = { maximumFractionDigits: value > 0 && value < 1 ? 4 : 2 };
    if (this.currency) options.currency = this.currency;
    return this.i18n.currency(value, options);
  }

  message(key, params = {}, fallback = "") {
    if (!this.i18n) return fallback;
    const text = this.i18n.t(key, params);
    return text === key ? fallback : text;
  }

  label(tag, className, key) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (this.i18n) node.textContent = this.i18n.t(key);
    else node.dataset.i18n = key;
    return node;
  }

  summary() {
    const node = document.createElement("summary");
    node.className = "message-metrics__summary";
    node.append(this.label("span", "message-metrics__title", WebUIMessageMetrics.MESSAGES.title));
    if (this.outputTokens !== null) {
      const value = this.number(this.outputTokens);
      const item = document.createElement("span");
      item.className = "message-metrics__value";
      item.textContent = this.message(
        WebUIMessageMetrics.MESSAGES.tokensShort,
        { count: this.outputTokens },
        value
      );
      node.append(item);
    }
    if (this.speed !== null) {
      const value = this.number(this.speed, { maximumFractionDigits: 1 });
      const item = document.createElement("span");
      item.className = "message-metrics__value";
      item.textContent = this.message(
        WebUIMessageMetrics.MESSAGES.tokensPerSecond,
        { value },
        `${value} tok/s`
      );
      node.append(item);
    }
    if (this.cost !== null) {
      const item = document.createElement("span");
      item.className = "message-metrics__value";
      item.textContent = this.money(this.cost);
      node.append(item);
    }
    return node;
  }

  grid() {
    const list = document.createElement("dl");
    list.className = "message-metrics__grid";
    const rows = [
      [
        WebUIMessageMetrics.MESSAGES.firstToken,
        this.firstTokenMs === null
          ? null
          : this.message(
              WebUIMessageMetrics.MESSAGES.milliseconds,
              { value: this.number(this.firstTokenMs) },
              `${this.number(this.firstTokenMs)} ms`
            ),
      ],
      [
        WebUIMessageMetrics.MESSAGES.speed,
        this.speed === null
          ? null
          : this.message(
              WebUIMessageMetrics.MESSAGES.tokensPerSecond,
              { value: this.number(this.speed, { maximumFractionDigits: 1 }) },
              `${this.number(this.speed, { maximumFractionDigits: 1 })} tok/s`
            ),
      ],
      [
        WebUIMessageMetrics.MESSAGES.tokens,
        this.outputTokens === null ? null : this.number(this.outputTokens),
      ],
      [WebUIMessageMetrics.MESSAGES.cost, this.cost === null ? null : this.money(this.cost)],
    ];
    rows.forEach(([key, value]) => {
      if (value === null) return;
      const group = document.createElement("div");
      group.append(this.label("dt", null, key));
      const description = document.createElement("dd");
      description.textContent = value;
      group.append(description);
      list.append(group);
    });
    return list;
  }

  render() {
    const current = this.root.querySelector("details");
    const details = document.createElement("details");
    details.className = "message-metrics__details";
    details.open = current ? current.open : this.open;
    details.append(this.summary(), this.grid());
    this.root.replaceChildren(details);
    return this;
  }

  destroy() {
    this.unsubscribe();
  }
}
