// demo/chat/render.js
// Turns WebUiChatStore state into DOM. Every text comes from the i18n
// catalogue; parts arrive as a discriminated union and unknown types fall back
// to plain text. Model output is treated as untrusted: no raw HTML anywhere,
// and HTML artifacts only render in the sandboxed panel iframe.

import { WebUiElicitation } from "../../src/rhosocial/webui/static/js/elicitation.js";
import { WebUiMarkdown } from "../../src/rhosocial/webui/static/js/markdown.js";

export class ChatRenderer {
  constructor({ i18n, store, onArtifact, onDecision, onAnswer, onClarify, onRetry }) {
    this.i18n = i18n;
    this.store = store;
    this.onArtifact = onArtifact;
    this.onDecision = onDecision;
    this.onAnswer = onAnswer;
    this.onClarify = onClarify;
    this.onRetry = onRetry;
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

  render(container) {
    container.replaceChildren(...this.store.messages.map((message) => this.message(message)));
  }

  message(message) {
    const item = this.element("li");
    const article = this.element("article", `message message--${message.role}`);
    article.dataset.messageId = message.id;
    const meta = this.element("div", "message__meta");
    const author = this.element(
      "span",
      null,
      this.t(`chatdemo.author.${message.role}`)
    );
    meta.append(author);
    if (message.role === "assistant") {
      const dot = this.element("span", "dot");
      dot.setAttribute("aria-hidden", "true");
      meta.prepend(dot);
      if (message.status === "streaming") {
        const cursor = this.element("span", "cursor");
        cursor.setAttribute("aria-hidden", "true");
        meta.append(cursor);
      }
    }
    if (message.status && message.status !== "streaming" && message.status !== "done") {
      meta.append(this.element("span", "badge", this.t(`chatdemo.status.${message.status}`)));
    }
    article.append(meta);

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
      article.append(references);
    }

    const body = this.element("div", "message__body");
    message.parts.forEach((part) => {
      const rendered = this.part(part, message);
      if (rendered) body.append(rendered);
    });
    article.append(body);

    if (message.usage) {
      const footer = this.element("div", "message__footer");
      footer.append(
        this.element(
          "span",
          null,
          this.t("chatdemo.usage", {
            input: this.i18n.number(message.usage.inputTokens),
            output: this.i18n.number(message.usage.outputTokens),
            cost: this.i18n.currency(message.usage.cost),
          })
        )
      );
      footer.append(this.feedback());
      article.append(footer);
    }
    item.append(article);
    return item;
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
      default:
        return this.element("p", "part", JSON.stringify(part));
    }
  }

  text(part) {
    const wrapper = this.element("div", "part");
    wrapper.append(WebUiMarkdown.render(part.markdown || ""));
    return wrapper;
  }

  thinking(part) {
    const details = this.element("details", "part part--thinking");
    details.open = part.state === "streaming";
    const summary = this.element("summary", "thinking__summary");
    if (part.state === "streaming") {
      summary.append(this.element("span", "thinking__shimmer", this.t("chatdemo.thinking.running")));
    } else {
      summary.append(
        this.element(
          "span",
          null,
          this.t("chatdemo.thinking.done", {
            seconds: this.i18n.number(Math.round((part.durationMs || 0) / 1000)),
          })
        )
      );
    }
    details.append(summary);
    details.append(this.element("div", "thinking__body", part.text || ""));
    return details;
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
      body.append(WebUiMarkdown.render(part.text || ""));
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
    const card = this.element("div", "tool-card");
    card.dataset.state = part.state;
    const head = this.element("div", "tool-card__head");
    head.append(this.element("span", "tool-card__name", part.name));
    const kind = this.element("span", "badge");
    if (part.kind === "mcp") {
      kind.textContent = `MCP · ${part.server || "server"}`;
      kind.classList.add("badge--info");
    } else if (part.kind === "skill") {
      kind.textContent = `Skill · ${part.skill || part.name}`;
      kind.classList.add("badge--info");
    } else {
      kind.textContent = this.t("chatdemo.tool.kind.tool");
    }
    head.append(kind);
    const state = this.element("span", "badge tool-card__state", this.t(`chatdemo.tool.state.${part.state}`));
    if (part.state === "succeeded") state.classList.add("badge--ok");
    if (part.state === "failed" || part.state === "denied") state.classList.add("badge--error");
    if (part.state === "awaiting-approval") state.classList.add("badge--warn");
    head.append(state);
    card.append(head);

    const body = this.element("div", "tool-card__body");
    body.append(this.element("p", "tool-card__label", this.t("chatdemo.tool.args")));
    body.append(this.element("pre", "tool-card__args", JSON.stringify(part.args || {}, null, 2)));
    if (part.result) {
      body.append(this.element("p", "tool-card__label", this.t("chatdemo.tool.result")));
      body.append(this.element("pre", "tool-card__result", part.result));
    }
    card.append(body);

    if (part.durationMs !== null && part.durationMs !== undefined) {
      const meta = this.element("p", "tool-card__details small muted", this.t("chatdemo.tool.duration", { seconds: this.i18n.number(part.durationMs / 1000) }));
      card.append(meta);
    }
    if (part.state === "awaiting-approval") {
      const actions = this.element("div", "tool-card__actions");
      const approve = this.element("button", "button button--primary button--sm", this.t("chatdemo.tool.approve"));
      approve.type = "button";
      approve.addEventListener("click", () => this.onDecision(part.callId, "approve"));
      const deny = this.element("button", "button button--ghost button--sm", this.t("chatdemo.tool.deny"));
      deny.type = "button";
      deny.addEventListener("click", () => this.onDecision(part.callId, "deny"));
      actions.append(approve, deny);
      card.append(actions);
    }
    return card;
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
    const card = new WebUiElicitation(part, {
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
