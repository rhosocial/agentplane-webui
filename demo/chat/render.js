// demo/chat/render.js
// Turns WebUIChatStore state into DOM. Every text comes from the i18n
// catalogue; parts arrive as a discriminated union and unknown types fall back
// to plain text. Model output is treated as untrusted: no raw HTML anywhere,
// and HTML artifacts only render in the sandboxed panel iframe.

import { WebUIElicitation } from "../../src/rhosocial/webui/static/js/elicitation.js";
import { WebUIFollowUps } from "../../src/rhosocial/webui/static/js/follow-ups.js";
import { WebUIMessageMetrics } from "../../src/rhosocial/webui/static/js/message-metrics.js";
import { WebUIProcessCard } from "../../src/rhosocial/webui/static/js/process-card.js";
import { ChatDisplayOptions } from "./display-options.js";
import { RichText, RichTextStream } from "./rich-text.js";
import { ThinkingStream } from "./thinking-stream.js";
import { ChatToolCall } from "./tool-call.js";

export class ChatRenderer {
  constructor({
    i18n,
    store,
    display = null,
    onArtifact,
    onDecision,
    onAnswer,
    onClarify,
    onRetry,
    onFollowUp,
    toolEnabled = null,
  }) {
    this.i18n = i18n;
    this.store = store;
    this.display =
      display instanceof ChatDisplayOptions
        ? display
        : new ChatDisplayOptions(display || {});
    this.onArtifact = onArtifact;
    this.onDecision = onDecision;
    this.onAnswer = onAnswer;
    this.onClarify = onClarify;
    this.onRetry = onRetry;
    this.onFollowUp = onFollowUp;
    this.toolEnabled = toolEnabled;
    this.rich = new RichText({ i18n });
    this.entries = new Map();
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  element(tag, className = null, text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
  }

  dispose() {
    this.entries.forEach((entry) => this.disposeEntry(entry));
    this.entries = new Map();
  }

  disposeEntry(entry) {
    entry.disposables.forEach((item) => item.destroy());
    entry.parts.forEach((record) => {
      if (record.timer) window.clearInterval(record.timer);
    });
  }

  render(container) {
    this.dispose();
    container.replaceChildren(
      ...this.store.messages.map((message) => {
        const entry = this.build(message);
        this.entries.set(message.id, entry);
        return entry.item;
      })
    );
  }

  update(container) {
    // Incremental pass: existing messages keep their DOM, so a streamed chunk
    // only touches the one text node it extends.
    const seen = new Set();
    this.store.messages.forEach((message) => {
      seen.add(message.id);
      let entry = this.entries.get(message.id);
      if (!entry) {
        entry = this.build(message);
        this.entries.set(message.id, entry);
        container.append(entry.item);
      }
      this.refresh(entry, message);
    });
    for (const [id, entry] of this.entries) {
      if (seen.has(id)) continue;
      this.disposeEntry(entry);
      entry.item.remove();
      this.entries.delete(id);
    }
  }

  build(message) {
    const entry = {
      id: message.id,
      message,
      parts: [],
      disposables: [],
      cursor: null,
      badge: null,
      status: undefined,
      footer: null,
      actions: null,
      working: null,
      raw: false,
      rawBody: null,
      rawCode: null,
      rawText: "",
      sourceButton: null,
    };
    entry.item = this.element("li");
    entry.article = this.element("article", `message message--${message.role}`);
    entry.article.dataset.messageId = message.id;
    // The side identifies the speaker; the meta row only carries quiet state
    // (a streaming caret or a status word), never an author name.
    entry.meta = this.element("div", "message__meta");
    entry.article.append(entry.meta);

    if (message.references && message.references.length) {
      const references = this.element("div", "message__references");
      message.references.forEach((reference) => {
        const chip = this.element("span", "reference-chip");
        chip.append(this.element("span", "reference-chip__title", reference.title || reference.id));
        if (reference.version) {
          chip.append(this.element("span", "reference-chip__meta", `v${reference.version}`));
        }
        references.append(chip);
      });
      entry.article.append(references);
    }

    entry.body = this.element("div", "message__body");
    // A prompt may be in any script: let the browser pick its direction.
    if (message.role === "user") entry.body.dir = "auto";
    message.parts.forEach((part, index) => {
      entry.parts.push(this.mountPart(entry, part, message, index));
    });
    entry.article.append(entry.body);
    entry.actions = this.actions(entry, message);
    entry.article.append(entry.actions);
    this.refreshWorking(entry, message);

    if (message.usage) this.appendFooter(entry, message);
    entry.item.append(entry.article);
    this.refreshMeta(entry, message);
    return entry;
  }

  refresh(entry, message) {
    entry.message = message;
    this.refreshMeta(entry, message);
    message.parts.forEach((part, index) => {
      const record = entry.parts[index];
      if (!record) {
        const mounted = this.mountPart(entry, part, message, index);
        if (entry.raw) mounted.node.hidden = true;
        entry.parts.push(mounted);
        return;
      }
      if (!entry.raw) this.refreshPart(entry, record, part, message, index);
    });
    this.refreshWorking(entry, message);
    if (entry.raw) this.refreshRaw(entry);
    if (message.usage && !entry.footer) this.appendFooter(entry, message);
  }

  // The assistant slot answers a submit before its first token: a quiet
  // working line stands in until thinking, a tool call or text arrives. The
  // action row waits too, so copy never sees the placeholder.
  waiting(message) {
    return (
      message.role === "assistant" &&
      message.status === "streaming" &&
      message.parts.length === 0
    );
  }

  refreshWorking(entry, message) {
    const waiting = this.waiting(message);
    if (waiting && !entry.working) {
      entry.working = this.working();
      entry.body.append(entry.working);
    } else if (!waiting && entry.working) {
      entry.working.remove();
      entry.working = null;
    }
    if (entry.actions) entry.actions.hidden = waiting;
  }

  working() {
    const node = this.element("div", "part part--working");
    node.setAttribute("role", "status");
    const indicator = this.element("span", "working__indicator");
    indicator.setAttribute("aria-hidden", "true");
    for (let index = 0; index < 3; index += 1) {
      indicator.append(this.element("span", "working__dot"));
    }
    node.append(indicator, this.element("span", "working__label", this.t("chatdemo.working")));
    return node;
  }

  isLive(message, index) {
    return (
      message.role === "assistant" &&
      message.status === "streaming" &&
      index === message.parts.length - 1
    );
  }

  mountPart(entry, part, message, index) {
    const record = {
      type: part.type,
      signature: this.signature(part),
      stream: null,
      card: null,
      state: part.state,
    };
    if (part.type === "text") {
      record.node = this.element("div", "part");
      record.stream = new RichTextStream(this.rich, record.node);
      const live = this.isLive(message, index);
      record.stream.update(part.markdown || "", { live });
      if (!live) record.stream.finish();
    } else if (part.type === "thinking") {
      record.node = this.element("details", "part process-card");
      record.card = new WebUIProcessCard(record.node, {
        i18n: this.i18n,
        kind: "thinking",
        status: part.state === "streaming" ? "running" : "ok",
        open: !this.display.collapsed,
        variant: "plain",
      });
      entry.disposables.push(record.card);
      record.ticker = this.ticker();
      record.card.summary.append(record.ticker);
      const body = this.element("div", "process-card__body");
      record.thinking = new ThinkingStream(body, {
        onSection: (title) => this.rollTitle(record, title),
      });
      record.thinking.update(part.text || "");
      if (part.state !== "streaming") record.thinking.finish();
      record.node.append(body);
    } else {
      record.node = this.part(part, message);
      if (part.type === "tool" && part.state === "running") this.startLatency(record);
    }
    entry.body.append(record.node);
    return record;
  }

  startLatency(record) {
    // A running call counts its own elapsed ms until the result replaces it.
    const started = performance.now();
    record.timer = window.setInterval(() => {
      const label = record.node.querySelector(".tool-call__latency");
      if (!label) return;
      const elapsed = Math.round(performance.now() - started);
      label.textContent = this.t("chatdemo.receipt.ms", { value: this.i18n.number(elapsed) });
    }, 100);
  }

  refreshPart(entry, record, part, message, index) {
    if (record.type === "text") {
      const live = this.isLive(message, index);
      record.stream.update(part.markdown || "", { live });
      if (!live) record.stream.finish();
      return;
    }
    if (record.type === "thinking") {
      record.thinking.update(part.text || "");
      if (record.state !== part.state) {
        record.state = part.state;
        if (part.state !== "streaming") record.thinking.finish();
        record.card.setStatus(part.state === "streaming" ? "running" : "ok");
        record.card.summary.append(record.ticker);
      }
      return;
    }
    const signature = this.signature(part);
    if (signature === record.signature) return;
    record.signature = signature;
    if (record.timer) {
      window.clearInterval(record.timer);
      record.timer = null;
    }
    record.open = record.node.querySelector("details")?.open ?? record.open;
    const replacement = this.part(part, message);
    if (record.open) {
      const details = replacement.querySelector("details");
      if (details) details.open = true;
    }
    record.node.replaceWith(replacement);
    record.node = replacement;
  }

  ticker() {
    const ticker = this.element("span", "thinking-ticker");
    ticker.setAttribute("aria-hidden", "true");
    return ticker;
  }

  rollTitle(record, title) {
    // The old title rolls up and out while the new one rolls in from below.
    const lines = [];
    if (record.shownTitle) {
      lines.push(
        this.element("span", "thinking-ticker__line thinking-ticker__line--out", record.shownTitle)
      );
    }
    lines.push(this.element("span", "thinking-ticker__line thinking-ticker__line--in", title));
    record.ticker.replaceChildren(...lines);
    record.shownTitle = title;
  }

  signature(part) {
    // Only the parts that mutate in the store need a change key.
    if (part.type === "tool") {
      return [part.state, part.result, part.durationMs, part.finished].join("|");
    }
    if (part.type === "elicitation") return String(part.action);
    return "";
  }

  refreshMeta(entry, message) {
    if (entry.status === message.status) return;
    entry.status = message.status;
    if (entry.cursor) {
      entry.cursor.remove();
      entry.cursor = null;
    }
    if (entry.badge) {
      entry.badge.remove();
      entry.badge = null;
    }
    // While the working placeholder stands alone the indicator is the only
    // activity cue; the caret joins once real content streams.
    if (
      message.role === "assistant" &&
      message.status === "streaming" &&
      message.parts.length > 0
    ) {
      entry.cursor = this.element("span", "cursor");
      entry.cursor.setAttribute("aria-hidden", "true");
      entry.meta.append(entry.cursor);
    }
    if (message.status && message.status !== "streaming" && message.status !== "done") {
      entry.badge = this.element("span", "badge", this.t(`chatdemo.status.${message.status}`));
      entry.meta.append(entry.badge);
    }
  }

  appendFooter(entry, message) {
    entry.footer = this.element("div", "message__footer");
    if (this.display.showMetrics) {
      const metrics = this.element("div");
      entry.disposables.push(
        new WebUIMessageMetrics(metrics, {
          i18n: this.i18n,
          firstTokenMs: message.usage.firstTokenMs,
          outputTokens: message.usage.outputTokens,
          durationMs: message.usage.durationMs,
          cost: message.usage.cost,
          currency: "USD",
          open: !this.display.collapsed,
        })
      );
      entry.footer.append(metrics);
    }
    entry.footer.append(this.feedback());
    entry.article.append(entry.footer);
  }

  // ---- message actions -----------------------------------------------------
  actions(entry, message) {
    const row = this.element("div", "message-actions message__actions");
    const copy = this.element("button", "icon-button", "⧉");
    copy.type = "button";
    copy.dataset.action = "copy";
    copy.setAttribute("aria-label", this.t("chatdemo.copy"));
    copy.title = this.t("chatdemo.copy");
    copy.addEventListener("click", () => this.copyMessage(entry, copy));
    const source = this.element("button", "icon-button", "</>");
    source.type = "button";
    source.dataset.action = "source";
    source.setAttribute("aria-pressed", "false");
    source.setAttribute("aria-label", this.t("chatdemo.source"));
    source.title = this.t("chatdemo.source");
    source.addEventListener("click", () => this.toggleSource(entry, source));
    row.append(copy, source);
    entry.sourceButton = source;
    return row;
  }

  source(message) {
    // The raw text of a message: the prompt for the user, the textual parts of
    // the answer for the assistant. It is always inserted with textContent.
    if (!message) return "";
    if (message.role === "user") return message.text || "";
    return message.parts
      .map((part) => this.rawPart(part))
      .filter(Boolean)
      .join("\n\n");
  }

  rawPart(part) {
    switch (part.type) {
      case "text":
        return part.markdown || "";
      case "thinking":
        return part.text || "";
      case "code":
        return part.code || "";
      case "tool":
        return [`${part.name}(${JSON.stringify(part.args || {})})`, part.result || ""]
          .filter(Boolean)
          .join("\n");
      case "error":
        return part.message || "";
      case "result-table":
        return [
          (part.columns || []).join(" | "),
          ...(part.rows || []).map((row) => row.join(" | ")),
        ].join("\n");
      default:
        return "";
    }
  }

  toggleSource(entry, button) {
    entry.raw = !entry.raw;
    button.setAttribute("aria-pressed", String(entry.raw));
    if (entry.raw) {
      if (!entry.rawBody) {
        entry.rawBody = this.element("pre", "message__raw");
        entry.rawCode = this.element("code");
        entry.rawBody.append(entry.rawCode);
      }
      entry.body.append(entry.rawBody);
      entry.parts.forEach((record) => {
        record.node.hidden = true;
      });
      if (entry.working) entry.working.hidden = true;
      this.refreshRaw(entry);
    } else {
      if (entry.rawBody) entry.rawBody.remove();
      entry.parts.forEach((record) => {
        record.node.hidden = false;
      });
      if (entry.working) entry.working.hidden = false;
      this.refresh(entry, entry.message);
    }
  }

  refreshRaw(entry) {
    const text = this.source(entry.message);
    if (text === entry.rawText) return;
    entry.rawText = text;
    entry.rawCode.textContent = text;
  }

  async copyMessage(entry, button) {
    const text = this.source(entry.message);
    if (!text || !(await this.copyText(text))) return;
    button.dataset.copied = "true";
    window.setTimeout(() => {
      delete button.dataset.copied;
    }, 1500);
  }

  async copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // The clipboard may be blocked outside a secure context: fall through.
      }
    }
    const area = this.element("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  }

  feedback() {
    const group = this.element("span", "feedback");
    ["up", "down"].forEach((direction) => {
      const button = this.element("button");
      button.type = "button";
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", this.t(`chatdemo.feedback.${direction}`));
      button.textContent = direction === "up" ? "👍" : "👎";
      button.addEventListener("click", () => {
        const pressed = button.getAttribute("aria-pressed") === "true";
        group.querySelectorAll("button").forEach((item) => item.setAttribute("aria-pressed", "false"));
        button.setAttribute("aria-pressed", String(!pressed));
      });
      group.append(button);
    });
    return group;
  }

  // ---- part dispatch -------------------------------------------------------
  part(part, message) {
    switch (part.type) {
      case "text":
        return this.text(part);
      case "thinking":
        return this.thinking(part);
      case "code":
        return this.code(part);
      case "preview":
        return this.preview(part);
      case "tool":
        return this.tool(part);
      case "artifact":
        return this.artifact(part);
      case "elicitation":
        return this.elicitation(part);
      case "permission":
        return this.permission(part);
      case "result-table":
        return this.table(part);
      case "receipt":
        return this.receipt(part);
      case "delegated-link":
        return this.delegated(part);
      case "confirm":
        return this.confirm(part);
      case "clarify":
        return this.clarify(part);
      case "error":
        return this.error(part);
      case "follow-ups":
        return this.followUps(part);
      default:
        return this.element("p", "part", JSON.stringify(part));
    }
  }

  text(part) {
    const wrapper = this.element("div", "part");
    wrapper.append(this.rich.render(part.markdown || ""));
    return wrapper;
  }

  thinking(part) {
    // Static fallback outside the live path: the conversation's thinking parts
    // are mounted as WebUIProcessCards in mountPart, which owns their
    // subscription. Keeping this stateless keeps the dispatcher total.
    const details = this.element("details", "part");
    details.open = part.state === "streaming";
    details.append(
      this.element("summary", "process-card__summary", this.t("chatdemo.thinking"))
    );
    details.append(this.element("p", "process-card__text", part.text || ""));
    return details;
  }

  followUps(part) {
    const root = this.element("div", "follow-ups");
    const pairs = part.suggestions || [];
    new WebUIFollowUps(root, {
      i18n: this.i18n,
      suggestions: pairs.map((item) => item.label),
      onSelect: (label) => {
        const pair = pairs.find((item) => item.label === label);
        if (this.onFollowUp) this.onFollowUp(pair ? pair.prompt : label);
      },
    });
    return root;
  }

  code(part) {
    const block = this.element("div", "code-block");
    const head = this.element("div", "code-block__head");
    head.append(this.element("span", null, part.filename || part.language || "text"));
    const actions = this.element("div", "code-block__actions");
    const copy = this.element("button", "icon-button");
    copy.type = "button";
    copy.setAttribute("aria-label", this.t("chatdemo.copy"));
    copy.textContent = "⧉";
    copy.addEventListener("click", () => {
      void navigator.clipboard.writeText(part.code || "");
    });
    actions.append(copy);
    head.append(actions);
    const pre = this.element("pre");
    const code = this.element("code", null, part.code || "");
    if (part.language) code.dataset.language = part.language;
    pre.append(code);
    block.append(head, pre);
    return block;
  }

  preview(part) {
    const figure = this.element("figure", "preview");
    const head = this.element("div", "preview__head");
    head.append(this.element("span", null, part.title || this.t(`chatdemo.preview.${part.kind}`)));
    figure.append(head);
    const body = this.element("div", "preview__body");
    if (part.kind === "markdown") {
      body.append(WebUIMarkdown.render(part.text || ""));
    } else if (part.kind === "diff") {
      body.append(this.diff(part.text || ""));
    } else if (part.kind === "image" && part.src) {
      const image = this.element("img", "preview__media");
      image.src = part.src;
      image.alt = part.alt || part.title || "";
      image.loading = "lazy";
      body.append(image);
    } else if (part.kind === "audio" && part.src) {
      const audio = this.element("audio");
      audio.controls = true;
      audio.preload = "metadata";
      audio.src = part.src;
      body.append(audio);
    } else if (part.kind === "video" && part.src) {
      const video = this.element("video", "preview__media");
      video.controls = true;
      video.preload = "metadata";
      video.src = part.src;
      if (part.poster) video.poster = part.poster;
      body.append(video);
    } else {
      body.append(this.element("p", "muted", this.t("chatdemo.preview.unavailable")));
    }
    figure.append(body);
    if (part.caption) figure.append(this.element("figcaption", "preview__caption", part.caption));
    if (part.transcript) {
      const details = this.element("details", "preview__transcript");
      details.append(this.element("summary", null, this.t("chatdemo.preview.transcript")));
      details.append(this.element("p", null, part.transcript));
      figure.append(details);
    }
    return figure;
  }

  diff(text) {
    const pre = this.element("pre", "diff");
    text.split("\n").forEach((line, index) => {
      const span = this.element("span", "diff__line");
      if (line.startsWith("+")) span.classList.add("diff__line--add");
      else if (line.startsWith("-")) span.classList.add("diff__line--remove");
      span.append(this.element("span", "diff__gutter numeric", String(index + 1)));
      span.append(document.createTextNode(line));
      pre.append(span);
    });
    return pre;
  }

  tool(part) {
    return new ChatToolCall(part, {
      i18n: this.i18n,
      display: this.display,
      onDecision: this.onDecision,
      disabled: Boolean(this.toolEnabled && part.server && !this.toolEnabled(part.server)),
    }).render();
  }

  artifact(part) {
    const artifact = this.store.artifact(part.artifactId);
    const card = this.element("div", "artifact-card");
    card.append(this.element("span", "artifact-card__title", artifact ? artifact.title : part.artifactId));
    card.append(this.element("span", "artifact-card__meta", `v${part.version}`));
    const actions = this.element("div", "artifact-card__actions");
    const open = this.element("button", "button button--ghost button--sm", this.t("chatdemo.artifact.open"));
    open.type = "button";
    open.addEventListener("click", () => this.onArtifact(part.artifactId, "open"));
    const reference = this.element("button", "button button--sm", this.t("chatdemo.artifact.reference"));
    reference.type = "button";
    reference.addEventListener("click", () => this.onArtifact(part.artifactId, "reference"));
    actions.append(open, reference);
    card.append(actions);
    return card;
  }

  elicitation(part) {
    if (part.action) {
      const resolved = this.element("div", "elicitation");
      resolved.dataset.state = part.action === "accept" ? "resolved" : "declined";
      resolved.append(this.element("p", "elicitation__message", part.message));
      resolved.append(
        this.element(
          "p",
          "muted small",
          this.t(`chatdemo.elicitation.resolved.${part.action}`)
        )
      );
      return resolved;
    }
    const card = new WebUIElicitation(part, {
      i18n: this.i18n,
      onAnswer: (id, action, content) => this.onAnswer(id, action, content),
    });
    return card.render();
  }

  permission(part) {
    const card = this.element("div", "permission-card");
    card.append(this.element("strong", null, this.t("chatdemo.permission.title")));
    card.append(
      this.element(
        "p",
        null,
        this.t("chatdemo.permission.body", {
          required: this.t(`chatdemo.role.${part.required}`),
          current: this.t(`chatdemo.role.${part.current}`),
        })
      )
    );
    return card;
  }

  table(part) {
    const wrapper = this.element("div", "table-scroll");
    wrapper.tabIndex = 0;
    wrapper.setAttribute("role", "region");
    wrapper.setAttribute("aria-label", part.caption || this.t("chatdemo.table.region"));
    const table = this.element("table", "table");
    if (part.caption) {
      const caption = this.element("caption", "sr-only", part.caption);
      table.append(caption);
    }
    const head = this.element("thead");
    const row = this.element("tr");
    part.columns.forEach((column) => {
      const th = this.element("th", null, column);
      th.scope = "col";
      row.append(th);
    });
    head.append(row);
    const body = this.element("tbody");
    part.rows.forEach((values) => {
      const line = this.element("tr");
      values.forEach((value, index) => {
        const cell = this.element("td", index === values.length - 1 ? "numeric" : null, String(value));
        line.append(cell);
      });
      body.append(line);
    });
    table.append(head, body);
    wrapper.append(table);
    if (part.truncated) {
      const note = this.element("p", "small muted", this.t("chatdemo.table.truncated", { total: this.i18n.number(part.total) }));
      const container = this.element("div", "part");
      container.append(wrapper, note);
      return container;
    }
    return wrapper;
  }

  receipt(part) {
    const list = this.element("dl", "receipt");
    const entries = [
      ["chatdemo.receipt.execution", part.executionId],
      ["chatdemo.receipt.status", this.t(`chatdemo.receipt.state.${part.status}`)],
      ["chatdemo.receipt.rows", this.i18n.number(part.rows)],
      ["chatdemo.receipt.latency", this.t("chatdemo.receipt.ms", { value: this.i18n.number(part.latencyMs) })],
    ];
    entries.forEach(([key, value]) => {
      list.append(this.element("dt", null, this.t(key)));
      list.append(this.element("dd", "numeric", value));
    });
    return list;
  }

  delegated(part) {
    const card = this.element("div", "delegated");
    card.append(this.element("strong", null, this.t("chatdemo.delegated.title")));
    card.append(this.element("p", null, part.purpose));
    card.append(this.element("p", "delegated__origin", part.displayOrigin));
    const expires = new Date(Date.now() + part.expiresIn * 1000);
    const time = this.i18n.date(expires, { timeStyle: "short" });
    card.append(
      this.element("p", "delegated__note", this.t("chatdemo.delegated.expires", { time }))
    );
    const actions = this.element("div", "cluster");
    const copy = this.element("button", "button button--sm button--ghost", this.t("chatdemo.delegated.copy"));
    copy.type = "button";
    copy.addEventListener("click", () => {
      void navigator.clipboard.writeText(part.url);
    });
    const open = this.element("a", "button button--primary button--sm", this.t("chatdemo.delegated.open"));
    open.href = part.url;
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    actions.append(copy, open);
    card.append(actions);
    card.append(this.element("p", "delegated__note", this.t("chatdemo.delegated.invisible")));
    return card;
  }

  confirm(part) {
    const card = this.element("div", "confirm-card");
    card.append(this.element("strong", null, part.action));
    card.append(this.element("p", "confirm-card__target", part.target));
    if (part.scope) {
      card.append(this.element("p", "confirm-card__meta", this.t("chatdemo.confirm.scope", { scope: part.scope })));
    }
    if (part.permission) {
      card.append(this.element("p", "confirm-card__meta", this.t("chatdemo.confirm.permission", { permission: part.permission })));
    }
    const actions = this.element("div", "cluster");
    const deny = this.element("button", "button button--ghost button--sm", this.t("chatdemo.confirm.deny"));
    deny.type = "button";
    const allow = this.element("button", "button button--primary button--sm", this.t("chatdemo.confirm.allow"));
    allow.type = "button";
    const resolve = (accepted) => {
      card.dataset.state = accepted ? "accepted" : "denied";
      actions.remove();
      card.append(
        this.element("p", "confirm-card__meta", this.t(accepted ? "chatdemo.confirm.accepted" : "chatdemo.confirm.denied"))
      );
    };
    deny.addEventListener("click", () => resolve(false));
    allow.addEventListener("click", () => resolve(true));
    actions.append(deny, allow);
    card.append(actions);
    return card;
  }

  clarify(part) {
    const form = this.element("form", "elicitation");
    form.append(this.element("p", "elicitation__message", part.question));
    const fieldset = this.element("fieldset", "clarify__options");
    fieldset.append(this.element("legend", "sr-only", part.question));
    part.options.forEach((option, index) => {
      const label = this.element("label", "check");
      const input = this.element("input");
      input.type = part.multiple ? "checkbox" : "radio";
      input.name = `clarify-${index}`;
      input.value = option.value;
      label.append(input, document.createTextNode(option.label));
      fieldset.append(label);
    });
    form.append(fieldset);
    const actions = this.element("div", "elicitation__actions");
    const submit = this.element("button", "button button--primary button--sm", this.t("chatdemo.clarify.apply"));
    submit.type = "submit";
    const skip = this.element("button", "button button--ghost button--sm", this.t("chatdemo.clarify.skip"));
    skip.type = "button";
    skip.addEventListener("click", () => form.remove());
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const selected = Array.from(form.querySelectorAll("input:checked")).map((input) => {
        const option = part.options.find((item) => item.value === input.value);
        return option ? option.label : input.value;
      });
      if (selected.length && this.onClarify) this.onClarify(selected);
      form.remove();
    });
    actions.append(submit, skip);
    form.append(actions);
    return form;
  }

  error(part) {
    const card = this.element("div", "error-card");
    card.append(this.element("strong", null, part.message));
    card.append(this.element("span", "error-card__code", part.code));
    if (part.retryable) {
      const retry = this.element("button", "button button--ghost button--sm", this.t("chatdemo.retry"));
      retry.type = "button";
      retry.addEventListener("click", () => this.onRetry && this.onRetry());
      card.append(document.createElement("br"), retry);
    }
    return card;
  }
}
