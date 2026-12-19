// demo/chat/scenarios/article/article-chat.js
// The conversation timeline of the article copilot. It is scripted locally:
// a small runner streams thinking and text parts and then hands over a
// suggestion part. The timeline never edits the document itself; a suggestion
// asks the editor for a new version only when the reader accepts it.

import { WebUiComposer } from "../../../../src/rhosocial/webui/static/js/composer.js";
import { WebUiMarkdown } from "../../../../src/rhosocial/webui/static/js/markdown.js";
import { ScriptedRunner } from "./article-runner.js";
import { SuggestionCard, SuggestionEngine } from "./article-suggestion.js";

export class ArticleChat {
  constructor({ i18n, elements, editor, live }) {
    this.i18n = i18n;
    this.elements = elements;
    this.editor = editor;
    this.live = live;
    this.messages = elements.messages;
    this.empty = elements.empty;
    this.status = elements.status;
    this.runner = new ScriptedRunner();
    this.selections = new Map();
    this.cards = [];
    this.sequence = 0;
    this.role = "author";
    this.pending = false;
    this.runToken = 0;
    this.follow = true;
    this.messages.addEventListener("scroll", () => {
      const distance =
        this.messages.scrollHeight - this.messages.scrollTop - this.messages.clientHeight;
      this.follow = distance < 80;
    });
    this.composer = new WebUiComposer(elements.input, {
      form: elements.form,
      sendButton: elements.send,
      stopButton: elements.stop,
      references: elements.references,
      i18n: this.i18n,
      onSend: (text, references) => this.send(text, references),
      onStop: () => this.runner.cancel(),
    });
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  node(tag, className = null, text = null) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== null) element.textContent = text;
    return element;
  }

  get busy() {
    return this.runner.running || this.pending;
  }

  setRole(role) {
    this.role = role;
    this.cards.forEach((card) => card.refresh());
  }

  // ---- references ----------------------------------------------------------
  reference(selection, version) {
    const id = `${selection.blockId}:${selection.field}:${selection.start}-${selection.end}`;
    const title = `${this.editor.sectionTitle(selection.blockId)} · ${this.t(
      "article.chip.range",
      { start: selection.start, end: selection.end }
    )}`;
    this.selections.set(id, { ...selection, version });
    return { kind: "selection", id, title, version };
  }

  markStaleReferences() {
    let stale = false;
    this.composer.items.forEach((item) => {
      if (item.version && item.version < this.editor.version) {
        item.stale = true;
        stale = true;
      }
    });
    if (!stale) return;
    this.composer.renderReferences();
    Array.from(this.elements.references.querySelectorAll(".reference-chip")).forEach(
      (chip, index) => {
        const item = this.composer.items[index];
        if (!item || !item.stale) return;
        chip.classList.add("reference-chip--stale");
        chip.title = this.t("article.chip.stale");
      }
    );
  }

  discuss(selection) {
    const reference = this.reference(selection, this.editor.version);
    this.composer.addReference(reference);
    this.composer.textarea.focus();
    this.announce(
      this.t("article.announce.selection", {
        section: this.editor.sectionTitle(selection.blockId),
      })
    );
  }

  // ---- sending -------------------------------------------------------------
  act(action, selection) {
    if (this.busy) return;
    void this.runAction(action, selection, this.reference(selection, this.editor.version));
  }

  send(text, references) {
    if (this.busy) return;
    const chosen = references
      .map((reference) => ({ reference, selection: this.selections.get(reference.id) }))
      .find((item) => item.selection);
    const action = ArticleChat.actionOf(text);
    if (action && chosen) {
      void this.runAction(action, chosen.selection, chosen.reference);
      return;
    }
    this.runFreeText(text, chosen ? chosen.reference : null);
  }

  static actionOf(text) {
    if (/translat|翻译/i.test(text)) return "translate";
    if (/short|concise|精简|缩短/i.test(text)) return "shorten";
    if (/rewrite|reword|改写|润色/i.test(text)) return "rewrite";
    return null;
  }

  // ---- scripted runs -------------------------------------------------------
  async runAction(action, selection, reference) {
    this.pending = true;
    this.pushUser(this.t(`article.chat.user.${action}`), reference, selection.quote);
    const blockText = this.editor.fieldText(selection.blockId, selection.field);
    const remote = await this.editor.suggestRemote({
      blockId: selection.blockId,
      field: selection.field,
      start: selection.start,
      end: selection.end,
      action,
    });
    const proposal =
      remote ||
      SuggestionEngine.propose(
        action,
        {
          blockId: selection.blockId,
          blockText,
          quote: selection.quote,
          start: selection.start,
          end: selection.end,
        },
        this.editor.suggestionData()
      );
    const reply = this.pushAssistant();
    const steps = [
      { type: "thinking", text: this.t(`article.chat.${action}.thinking`) },
      {
        type: "text",
        text: this.t(proposal ? `article.chat.${action}.answer` : "article.chat.noChange.answer"),
      },
    ];
    if (proposal) {
      steps.push({
        type: "suggestion",
        suggestion: {
          id: `suggestion-${(this.sequence += 1)}`,
          blockId: selection.blockId,
          field: selection.field,
          sectionTitle: this.editor.sectionTitle(selection.blockId),
          baseVersion: this.editor.version,
          ...proposal,
        },
      });
    }
    this.run(steps, reply);
  }

  runFreeText(text, reference) {
    this.pushUser(text, reference, null);
    const reply = this.pushAssistant();
    this.run(
      [
        { type: "thinking", text: this.t("article.chat.free.thinking") },
        { type: "text", text: this.t("article.chat.free.answer") },
      ],
      reply
    );
  }

  run(steps, message) {
    this.pending = false;
    this.setBusy(true);
    const token = this.runToken;
    this.runner.run(steps, {
      partStarted: (part) => {
        if (token === this.runToken) this.startPart(message, part);
      },
      partDelta: (part) => {
        if (token === this.runToken) this.updatePart(part);
      },
      partFinished: (part) => {
        if (token === this.runToken) this.finishPart(part);
      },
      runFinished: ({ cancelled }) => {
        if (token === this.runToken) this.finishRun(message, { cancelled });
      },
    });
  }

  // Drop the timeline, the references and any run in flight; a project switch
  // calls this so nothing from the previous article survives.
  reset() {
    this.runToken += 1;
    this.runner.cancel();
    this.runner.running = false;
    this.pending = false;
    this.cards = [];
    this.selections.clear();
    this.sequence = 0;
    this.messages.replaceChildren();
    this.empty.hidden = false;
    this.status.textContent = "";
    this.composer.clear();
    this.composer.setBusy(false);
  }

  setBusy(busy) {
    this.composer.setBusy(busy);
    this.status.textContent = busy ? this.t("article.chat.running") : "";
  }

  // ---- message rendering ---------------------------------------------------
  pushUser(text, reference, quote) {
    const item = this.node("li");
    const article = this.node("article", "message message--user");
    const meta = this.node("div", "message__meta");
    meta.append(this.node("span", null, this.t("article.author.you")));
    meta.append(this.node("span", "message__time", this.i18n.date(new Date(), {
      timeStyle: "short",
    })));
    article.append(meta);
    const body = this.node("div", "message__body");
    body.append(this.node("p", "message__text", text));
    if (reference) body.append(this.chip(reference));
    if (quote) {
      const blockquote = this.node("blockquote", "message__quote", quote);
      blockquote.setAttribute("dir", "auto");
      body.append(blockquote);
    }
    article.append(body);
    item.append(article);
    this.messages.append(item);
    this.empty.hidden = true;
    this.scroll();
    return item;
  }

  chip(reference) {
    const chip = this.node("span", "reference-chip");
    chip.append(this.node("span", "reference-chip__title", reference.title));
    if (reference.version) {
      chip.append(this.node("span", "reference-chip__meta", `v${reference.version}`));
    }
    return chip;
  }

  pushAssistant() {
    const item = this.node("li");
    const article = this.node("article", "message message--assistant");
    article.dataset.state = "streaming";
    const meta = this.node("div", "message__meta");
    const dot = this.node("span", "dot");
    dot.setAttribute("aria-hidden", "true");
    meta.append(dot, this.node("span", null, "Tessera"));
    const cursor = this.node("span", "cursor");
    cursor.setAttribute("aria-hidden", "true");
    meta.append(cursor);
    article.append(meta);
    const body = this.node("div", "message__body");
    article.append(body);
    item.append(article);
    this.messages.append(item);
    this.empty.hidden = true;
    this.scroll();
    return { item, article, body, cursor };
  }

  // ---- part lifecycle ------------------------------------------------------
  startPart(message, part) {
    if (part.type === "thinking") {
      const details = this.node("details", "part part--thinking");
      details.open = true;
      const summary = this.node("summary", "thinking__summary");
      summary.append(this.node("span", "thinking__shimmer", this.t("article.thinking.running")));
      const body = this.node("div", "thinking__body");
      details.append(summary, body);
      part.element = details;
      part.summary = summary;
      part.body = body;
      message.body.append(details);
    } else if (part.type === "text") {
      const container = this.node("div", "part");
      const plain = this.node("div", "part__stream");
      plain.setAttribute("dir", "auto");
      container.append(plain);
      part.element = container;
      part.plain = plain;
      message.body.append(container);
    } else if (part.type === "suggestion") {
      const card = new SuggestionCard({
        i18n: this.i18n,
        suggestion: part.suggestion,
        canAccept: () => this.role !== "reviewer",
        onAccept: (suggestion) => {
          const result = this.editor.apply(suggestion);
          if (result.ok) this.markStaleReferences();
          return result;
        },
        onReject: (suggestion) => this.editor.returnToAnchor(suggestion),
      });
      this.cards.push(card);
      part.element = card.element;
      message.body.append(card.element);
    }
    this.scroll();
  }

  updatePart(part) {
    if (part.type === "thinking" && part.body) part.body.textContent = part.text;
    else if (part.type === "text" && part.plain) part.plain.textContent = part.text;
    this.scroll();
  }

  finishPart(part) {
    if (part.type === "thinking" && part.summary) {
      const seconds = Math.max(1, Math.round((part.durationMs || 0) / 1000));
      part.summary.replaceChildren(
        this.node("span", null, this.t("article.thinking.done", {
          seconds: this.i18n.number(seconds),
        }))
      );
    } else if (part.type === "text" && part.plain) {
      part.plain.replaceWith(WebUiMarkdown.render(part.text));
      part.plain = null;
    }
  }

  finishRun(message, { cancelled }) {
    this.setBusy(false);
    message.article.dataset.state = cancelled ? "stopped" : "done";
    if (message.cursor) message.cursor.remove();
    if (cancelled) {
      const meta = message.article.querySelector(".message__meta");
      meta.append(this.node("span", "badge", this.t("article.chat.stopped")));
      return;
    }
    const card = this.cards.find((item) => message.body.contains(item.element));
    if (card) {
      if (card.state !== "proposed") return;
      const { added, removed } = card.summary();
      this.announce(
        this.t("article.chat.readyDiff", {
          added: this.i18n.number(added),
          removed: this.i18n.number(removed),
        })
      );
      return;
    }
    this.announce(this.t("article.chat.replyReady"));
  }

  // ---- housekeeping --------------------------------------------------------
  scroll() {
    if (!this.follow) return;
    this.messages.scrollTop = this.messages.scrollHeight;
  }

  refresh() {
    if (this.busy) this.status.textContent = this.t("article.chat.running");
    this.cards.forEach((card) => card.refresh());
  }

  announce(message) {
    if (!this.live) return;
    this.live.textContent = "";
    window.setTimeout(() => {
      this.live.textContent = message;
    }, 30);
  }
}
