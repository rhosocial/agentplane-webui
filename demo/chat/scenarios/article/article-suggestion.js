// demo/chat/scenarios/article/article-suggestion.js
// The suggestion flow of the article copilot. The engine turns one selected
// passage and one action into a proposal (prepared variants first, then small
// deterministic copy-edits); the card shows a word diff with accept / reject,
// and only an accept asks the editor for a new document version.

import { WordDiff } from "./article-diff.js";

export class SuggestionEngine {
  //: Copy-edits applied when the demo has no prepared rewrite for a passage.
  static PHRASES = [
    [/\bin order to\b/gi, "to"],
    [/\bdue to the fact that\b/gi, "because"],
    [/\bat this point in time\b/gi, "now"],
    [/\bit is important to note that\b/gi, ""],
    [/\ba lot of\b/gi, "many"],
    [/\bis able to\b/gi, "can"],
    [/\butilize\b/gi, "use"],
    [/\bleverage\b/gi, "use"],
    [/\bvery\b\s*/gi, ""],
    [/\breally\b\s*/gi, ""],
    [/\bjust\b\s*/gi, ""],
    [/\bactually\b\s*/gi, ""],
    [/\bquite\b\s*/gi, ""],
    [/\s+-\s+/g, " — "],
  ];

  static propose(action, context, data = {}) {
    const { blockId, blockText, quote, start, end } = context;
    const variants = data.variants || {};
    const translations = data.translations || {};
    if (action === "translate") {
      const after = translations[blockId];
      if (!after) return null;
      return {
        action,
        locale: data.translationLocale || "zh-CN",
        start: 0,
        end: blockText.length,
        before: blockText,
        after,
        expanded: quote.trim() !== blockText.trim(),
      };
    }
    const prepared = (variants[blockId] || {})[action];
    if (prepared && quote.trim() === blockText.trim()) {
      return { action, start, end, before: quote, after: prepared, expanded: false };
    }
    const after =
      action === "shorten" ? SuggestionEngine.shorten(quote) : SuggestionEngine.rewrite(quote);
    if (!after) return null;
    return { action, start, end, before: quote, after, expanded: false };
  }

  static rewrite(text) {
    const source = String(text).trim();
    let value = String(text);
    SuggestionEngine.PHRASES.forEach(([pattern, replacement]) => {
      value = value.replace(pattern, replacement);
    });
    value = value.replace(/\s{2,}/g, " ").trim();
    if (!value || value === source) return null;
    return value[0].toUpperCase() + value.slice(1);
  }

  static shorten(text) {
    const source = String(text).trim();
    let value = source.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s{2,}/g, " ");
    const sentences = value.match(/[^.!?]+[.!?]+["”']?\s*/g);
    if (sentences && sentences.length > 1) {
      value = sentences[0].trim();
    } else if (value.split(/\s+/).length > 12) {
      const cut = value.lastIndexOf(",", Math.floor(value.length * 0.7));
      value = cut > 0 ? `${value.slice(0, cut)}.` : `${value.split(/\s+/).slice(0, 10).join(" ")}…`;
    }
    return value.length < source.length ? value : null;
  }
}

export class SuggestionCard {
  constructor({ i18n, suggestion, canAccept, onAccept, onReject }) {
    this.i18n = i18n;
    this.suggestion = suggestion;
    this.canAccept = canAccept;
    this.onAccept = onAccept;
    this.onReject = onReject;
    this.operations = WordDiff.compare(suggestion.before, suggestion.after);
    this.state = "proposed";
    this.element = this.render();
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

  render() {
    const { suggestion } = this;
    const card = this.node("article", "suggestion");
    card.dataset.state = "proposed";
    const titleId = `suggestion-${suggestion.id}-title`;
    card.setAttribute("aria-labelledby", titleId);

    const head = this.node("header", "suggestion__head");
    const icon = this.node("span", "suggestion__icon", "✎");
    icon.setAttribute("aria-hidden", "true");
    const title = this.node(
      "h3",
      "suggestion__title",
      this.t("article.suggestion.title", {
        action: this.t(`article.action.${suggestion.action}`),
        section: suggestion.sectionTitle,
      })
    );
    title.id = titleId;
    const base = this.node(
      "span",
      "badge",
      this.t("article.suggestion.base", { version: suggestion.baseVersion })
    );
    head.append(icon, title, base);
    card.append(head);

    if (suggestion.expanded) {
      card.append(this.node("p", "suggestion__note small", this.t("article.suggestion.scopeNote")));
    }
    if (suggestion.action === "translate" && suggestion.locale) {
      card.append(
        this.node(
          "p",
          "suggestion__note small",
          this.t("article.suggestion.target", { locale: suggestion.locale })
        )
      );
    }
    card.append(this.diff());
    card.append(this.changes());
    card.append(this.actions());
    this.status = this.node("p", "suggestion__state small muted");
    this.status.setAttribute("role", "status");
    card.append(this.status);
    this.permission = this.node("p", "suggestion__note small muted");
    card.append(this.permission);
    this.refresh();
    return card;
  }

  diff() {
    const container = this.node("div", "suggestion__diff");
    container.setAttribute("role", "group");
    container.setAttribute("aria-label", this.t("article.suggestion.diffLabel"));
    this.operations.forEach((operation) => {
      if (operation.kind === "same") {
        container.append(document.createTextNode(operation.text));
        return;
      }
      const node = document.createElement(operation.kind === "add" ? "ins" : "del");
      node.className = `suggestion__word suggestion__word--${operation.kind}`;
      node.textContent = operation.text;
      container.append(node);
    });
    return container;
  }

  changes() {
    const details = this.node("details", "suggestion__changes");
    details.append(this.node("summary", null, this.t("article.suggestion.changes")));
    const list = this.node("ul", "suggestion__change-list");
    WordDiff.changes(this.operations).forEach((operation) => {
      const item = document.createElement("li");
      const added = operation.kind === "add";
      item.append(
        this.node(
          "span",
          "sr-only",
          this.t(added ? "article.suggestion.added" : "article.suggestion.removed")
        )
      );
      const node = document.createElement(added ? "ins" : "del");
      node.textContent = operation.text;
      item.append(node);
      list.append(item);
    });
    details.append(list);
    return details;
  }

  actions() {
    this.actionGroup = this.node("div", "suggestion__actions");
    this.acceptButton = this.node(
      "button",
      "button button--primary button--sm",
      this.t("article.suggestion.accept")
    );
    this.acceptButton.type = "button";
    this.acceptButton.addEventListener("click", () => this.accept());
    this.rejectButton = this.node(
      "button",
      "button button--ghost button--sm",
      this.t("article.suggestion.reject")
    );
    this.rejectButton.type = "button";
    this.rejectButton.addEventListener("click", () => this.reject());
    this.actionGroup.append(this.acceptButton, this.rejectButton);
    return this.actionGroup;
  }

  refresh() {
    if (this.state !== "proposed") return;
    const allowed = this.canAccept();
    this.acceptButton.disabled = !allowed;
    this.permission.textContent = allowed ? "" : this.t("article.suggestion.permission");
  }

  summary() {
    return WordDiff.summary(this.operations);
  }

  accept() {
    if (this.state !== "proposed" || !this.canAccept()) return;
    const result = this.onAccept ? this.onAccept(this.suggestion) : null;
    if (result && result.ok) this.setState("applied", { version: result.version });
    else this.setState(result && result.reason === "conflict" ? "conflict" : "stale");
  }

  reject() {
    if (this.state !== "proposed") return;
    if (this.onReject) this.onReject(this.suggestion);
    this.setState("rejected");
  }

  setState(state, params = {}) {
    this.state = state;
    this.element.dataset.state = state;
    const key = `article.suggestion.state.${state}`;
    if (state === "applied" || state === "rejected") {
      this.actionGroup.remove();
      this.permission.remove();
      this.status.classList.remove("muted");
      this.status.textContent = this.t(key, params);
    } else if (state === "stale" || state === "conflict") {
      this.acceptButton.disabled = true;
      this.status.textContent = this.t(key);
    }
  }
}
