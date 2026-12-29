// demo/chat/display-options.js
// The small set of knobs that shape the conversation's presentation. The
// defaults are the quiet reading layout; a scenario overrides one of them
// through a data attribute on the message list or the page query string,
// for example ?density=compact&collapsed=false.
//
// Usage:
//   const display = ChatDisplayOptions.fromDataset(messages, location.search);
//   display.apply(messages);
//   new ChatRenderer({ i18n, store, display });

export class ChatDisplayOptions {
  //: What the conversation looks like when nothing overrides it.
  static DEFAULTS = Object.freeze({
    collapsed: true,
    density: "comfortable",
    showMetrics: true,
    showToolArguments: true,
    outputMaxHeight: "12rem",
  });

  static DENSITIES = Object.freeze(["comfortable", "compact"]);

  //: A bounded output needs a real CSS length, never a bare number.
  static LENGTH = /^\d+(\.\d+)?(rem|em|px|ch)$/;

  constructor(values = {}) {
    const given = Object.fromEntries(
      Object.entries(values).filter(([, value]) => value !== undefined && value !== null)
    );
    const merged = { ...ChatDisplayOptions.DEFAULTS, ...given };
    this.collapsed = ChatDisplayOptions.boolean(merged.collapsed, "collapsed");
    this.density = ChatDisplayOptions.choice(
      ChatDisplayOptions.DENSITIES,
      merged.density,
      "density"
    );
    this.showMetrics = ChatDisplayOptions.boolean(merged.showMetrics, "showMetrics");
    this.showToolArguments = ChatDisplayOptions.boolean(
      merged.showToolArguments,
      "showToolArguments"
    );
    this.outputMaxHeight = ChatDisplayOptions.length(merged.outputMaxHeight);
  }

  static boolean(value, field) {
    if (value === true || value === "true" || value === "1") return true;
    if (value === false || value === "false" || value === "0") return false;
    throw new Error(`ChatDisplayOptions: ${field} must be a boolean`);
  }

  static choice(allowed, value, field) {
    if (!allowed.includes(value)) {
      throw new Error(`ChatDisplayOptions: unknown ${field} "${value}"`);
    }
    return value;
  }

  static length(value) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      return `${value}rem`;
    }
    if (typeof value === "string" && ChatDisplayOptions.LENGTH.test(value)) {
      return value;
    }
    throw new Error(`ChatDisplayOptions: outputMaxHeight must be a CSS length`);
  }

  // The message list carries the scenario's overrides; the query string wins
  // so a link can demonstrate a variant without a second page.
  static fromDataset(element, search = "") {
    const data = element ? element.dataset : {};
    const params = new URLSearchParams(search);
    const pick = (query, attribute) =>
      params.has(query) ? params.get(query) : data[attribute];
    return new ChatDisplayOptions({
      collapsed: pick("collapsed", "collapsed"),
      density: pick("density", "density"),
      showMetrics: pick("metrics", "showMetrics"),
      showToolArguments: pick("toolArguments", "showToolArguments"),
      outputMaxHeight: pick("outputMaxHeight", "outputMaxHeight"),
    });
  }

  // Mirror the resolved values onto the list so CSS can follow them too.
  apply(element) {
    if (!element) return this;
    element.dataset.density = this.density;
    element.dataset.collapsed = String(this.collapsed);
    element.dataset.showMetrics = String(this.showMetrics);
    element.dataset.showToolArguments = String(this.showToolArguments);
    element.dataset.outputMaxHeight = this.outputMaxHeight;
    element.style.setProperty("--tool-output-max", this.outputMaxHeight);
    return this;
  }
}
