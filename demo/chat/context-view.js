// demo/chat/context-view.js
// The context sheet: the summary line, the stacked category bar, one tile per
// category, the growth histogram and the grouped breakdown (config and rules
// first, then the conversation). It renders a ContextBudget payload produced
// by the demo backend; there is no tokenizer on this side, only formatting.

import { WebUIDialog } from "../../src/rhosocial/webui/static/js/dialog.js";

export class ContextView {
  //: Category id -> locale key, in the backend's reporting order.
  static LABELS = Object.freeze({
    system: "chatdemo.context.category.system",
    rules: "chatdemo.context.category.rules",
    tools: "chatdemo.context.category.tools",
    skills: "chatdemo.context.category.skills",
    mcp: "chatdemo.context.category.mcp",
    messages: "chatdemo.context.category.messages",
    thinking: "chatdemo.context.category.thinking",
    "tool-outputs": "chatdemo.context.category.toolOutputs",
    files: "chatdemo.context.category.files",
    images: "chatdemo.context.category.images",
  });

  //: The config group names its entries the way the workspace does.
  static CONFIG_LABELS = Object.freeze({
    system: "chatdemo.context.category.system",
    rules: "chatdemo.context.config.agents",
    tools: "chatdemo.context.config.toolCatalogue",
    skills: "chatdemo.context.category.skills",
    mcp: "chatdemo.context.category.mcp",
  });

  constructor({ dialog, body, opener = null, i18n = null }) {
    if (!dialog || !body) throw new Error("ContextView: a dialog and a body are required");
    this.dialogElement = dialog;
    this.body = body;
    this.opener = opener;
    this.i18n = i18n;
    this.payload = null;
    this.dialog = new WebUIDialog(dialog);
    if (opener) opener.addEventListener("click", () => this.open());
    if (i18n) {
      i18n.subscribe(() => {
        if (this.dialogElement.open) this.render();
      });
    }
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

  get percent() {
    return this.payload ? Math.round(this.payload.percent) : 0;
  }

  open() {
    this.dialog.open(this.opener || document.activeElement);
    this.render();
  }

  close() {
    this.dialog.close();
  }

  update(payload) {
    if (!payload) return;
    this.payload = payload;
    if (this.dialogElement.open) this.render();
  }

  tokensText(tokens) {
    return this.t("chatdemo.context.tokens", { count: this.number(tokens) });
  }

  categoryLabel(id) {
    return this.t(ContextView.LABELS[id] || id);
  }

  configLabel(id) {
    return this.t(ContextView.CONFIG_LABELS[id] || ContextView.LABELS[id] || id);
  }

  render() {
    if (!this.payload) {
      this.body.replaceChildren(
        this.element("p", "muted", this.t("chatdemo.context.empty"))
      );
      return;
    }
    const payload = this.payload;
    const total = Math.max(1, payload.used);
    this.body.replaceChildren(
      this.summary(payload),
      this.bar(payload, total),
      this.tiles(payload),
      this.growth(payload),
      this.breakdown(payload, total)
    );
  }

  summary(payload) {
    const summary = this.element("div", "context-summary");
    const percent = this.element("p", "context-summary__percent");
    percent.append(
      this.element(
        "strong",
        null,
        this.t("chatdemo.context.percent", { value: Math.round(payload.percent) })
      )
    );
    percent.append(this.element("span", null, this.t("chatdemo.context.used")));
    summary.append(
      percent,
      this.element(
        "p",
        "context-summary__tokens numeric",
        this.t("chatdemo.context.window", {
          used: this.number(payload.used),
          window: this.number(payload.window),
        })
      ),
      this.element(
        "p",
        "context-summary__cache",
        this.t("chatdemo.context.cache", {
          rate: Math.round((payload.cacheHitRate || 0) * 100),
        })
      )
    );
    return summary;
  }

  bar(payload, total) {
    const bar = this.element("div", "context-bar");
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", this.t("chatdemo.context.breakdown"));
    payload.categories.forEach((category) => {
      if (!category.tokens) return;
      const segment = this.element("span", "context-bar__segment");
      segment.dataset.category = category.id;
      segment.style.setProperty("--context-share", `${(category.tokens / total) * 100}%`);
      segment.title = `${this.categoryLabel(category.id)} · ${this.tokensText(
        category.tokens
      )}`;
      bar.append(segment);
    });
    return bar;
  }

  tiles(payload) {
    const tiles = this.element("div", "context-tiles");
    payload.categories.forEach((category) => {
      if (!category.tokens) return;
      const tile = this.element("div", "context-tile");
      tile.dataset.category = category.id;
      const label = this.categoryLabel(category.id);
      tile.title = label;
      tile.append(
        this.element("span", "context-tile__value numeric", this.number(category.tokens)),
        this.element("span", "context-tile__label", label)
      );
      tiles.append(tile);
    });
    return tiles;
  }

  growth(payload) {
    const section = this.element("section", "context-section");
    section.append(
      this.element("h3", "context-section__title", this.t("chatdemo.context.growth"))
    );
    const plot = this.element("div", "context-growth");
    const history = payload.history || [];
    const min = Math.min(...history);
    const max = Math.max(...history);
    const span = Math.max(1, max - min);
    plot.setAttribute("role", "img");
    plot.setAttribute(
      "aria-label",
      `${this.t("chatdemo.context.growth")}: ${this.tokensText(history[history.length - 1] || 0)}`
    );
    // A sparkline: the first run is the baseline and the bars grow from it,
    // so two nearly equal totals still read as growth instead of full bars.
    history.forEach((value, index) => {
      const bar = this.element("span", "context-growth__bar");
      const ratio = (value - min) / span;
      bar.style.setProperty("--context-height", `${8 + ratio * 92}%`);
      bar.title = `${this.t("chatdemo.context.turn", { turn: index })} · ${this.tokensText(
        value
      )}`;
      bar.setAttribute("aria-hidden", "true");
      plot.append(bar);
    });
    section.append(plot);
    return section;
  }

  breakdown(payload, total) {
    const section = this.element("section", "context-section");
    section.append(
      this.element("h3", "context-section__title", this.t("chatdemo.context.breakdown"))
    );
    [
      { id: "config", title: "chatdemo.context.config" },
      { id: "conversation", title: "chatdemo.context.conversation" },
    ].forEach((group) => {
      section.append(
        this.element("h4", "context-group__title", this.t(group.title))
      );
      const list = this.element("ul", "context-list");
      payload.categories
        .filter((category) => category.group === group.id)
        .forEach((category) => list.append(this.row(category, total, group.id)));
      section.append(list);
    });
    return section;
  }

  row(category, total, group) {
    const item = this.element("li", "context-item");
    item.dataset.category = category.id;
    const label =
      group === "config" ? this.configLabel(category.id) : this.categoryLabel(category.id);
    const meter = this.element("span", "context-item__meter");
    const fill = this.element("span", "context-item__fill");
    fill.style.setProperty("--context-share", `${(category.tokens / total) * 100}%`);
    meter.append(fill);
    item.append(
      this.element("span", "context-item__swatch"),
      this.element("span", "context-item__label", label),
      meter,
      this.element("span", "context-item__value numeric", this.tokensText(category.tokens)),
      this.element(
        "span",
        "context-item__share numeric",
        this.t("chatdemo.context.percent", {
          value: Math.round((category.tokens / total) * 100),
        })
      )
    );
    return item;
  }
}
