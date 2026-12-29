// demo/chat/rich-text.js
// In-conversation artifacts: markdown with inline and block LaTeX plus Mermaid
// fences, built as DOM nodes and never as HTML strings. The LaTeX and Mermaid
// previews are the article scenario's own (LatexMath, MermaidFlow). While a
// block is still streaming it degrades to its plain source instead of failing.

import { WebUIMarkdown } from "../../src/rhosocial/webui/static/js/markdown.js";
import { LatexMath } from "./scenarios/article/article-latex.js";
import { MermaidFlow } from "./scenarios/article/article-mermaid.js";
import { StreamText } from "./stream-text.js";

export class RichText {
  //: A complete fenced block or a complete $$ display formula.
  static BLOCK = /```(?<language>[\w-]*)\r?\n(?<code>[\s\S]*?)```|\$\$(?<tex>[\s\S]*?)\$\$/g;

  //: Inline math: one dollar sign on each side, never a display pair.
  static INLINE_MATH = /\$(?!\$)(?<tex>[^$\n]+)\$/g;

  constructor({ i18n = null } = {}) {
    this.i18n = i18n;
  }

  t(key) {
    return this.i18n ? this.i18n.t(key) : key;
  }

  render(text) {
    const fragment = document.createDocumentFragment();
    const source = String(text ?? "");
    let index = 0;
    for (const match of source.matchAll(RichText.BLOCK)) {
      this.markdown(source.slice(index, match.index), fragment);
      if (match.groups.code !== undefined) {
        this.code(match.groups.language, match.groups.code, fragment);
      } else {
        this.math(match.groups.tex, fragment);
      }
      index = match.index + match[0].length;
    }
    this.tail(source.slice(index), fragment);
    return fragment;
  }

  // ---- blocks --------------------------------------------------------------
  markdown(text, parent) {
    text.split(/\n{2,}/).forEach((block) => {
      const trimmed = block.trim();
      if (!trimmed) return;
      const paragraph = document.createElement("p");
      this.inline(trimmed, paragraph);
      parent.append(paragraph);
    });
  }

  inline(text, parent) {
    let index = 0;
    for (const match of text.matchAll(RichText.INLINE_MATH)) {
      WebUIMarkdown.inline(text.slice(index, match.index), parent);
      const { math, unsupported } = LatexMath.render(match.groups.tex);
      parent.append(math);
      if (unsupported) parent.append(this.note("chatdemo.rich.latexUnsupported"));
      index = match.index + match[0].length;
    }
    WebUIMarkdown.inline(text.slice(index), parent);
  }

  math(tex, parent) {
    const wrapper = document.createElement("div");
    wrapper.className = "rich-math";
    const { math, unsupported } = LatexMath.render(tex);
    math.setAttribute("display", "block");
    wrapper.append(math);
    if (unsupported) wrapper.append(this.note("chatdemo.rich.latexUnsupported"));
    parent.append(wrapper);
  }

  code(language, code, parent) {
    if (language === "mermaid") {
      parent.append(this.mermaid(code));
      return;
    }
    parent.append(WebUIMarkdown.code(language, code));
  }

  mermaid(code) {
    const figure = document.createElement("figure");
    figure.className = "rich-mermaid";
    const svg = MermaidFlow.render(code, { title: this.t("chatdemo.rich.mermaid") });
    if (svg) {
      figure.append(svg);
    } else {
      figure.append(this.source(code));
      figure.append(this.note("chatdemo.rich.mermaidIncomplete"));
    }
    return figure;
  }

  source(code) {
    const pre = document.createElement("pre");
    const node = document.createElement("code");
    node.textContent = code;
    pre.append(node);
    return pre;
  }

  note(key) {
    const note = document.createElement("p");
    note.className = "rich-note small muted";
    note.textContent = this.t(key);
    return note;
  }

  // ---- incomplete tail -----------------------------------------------------
  tail(text, parent) {
    const fence = text.lastIndexOf("```");
    const math = text.lastIndexOf("$$");
    if (fence > math && fence >= 0) {
      this.markdown(text.slice(0, fence), parent);
      const opening = /^([\w-]*)\r?\n?/.exec(text.slice(fence + 3));
      const language = opening ? opening[1] : "";
      parent.append(this.source(text.slice(fence + 3).slice(opening ? opening[0].length : 0)));
      if (language === "mermaid") parent.append(this.note("chatdemo.rich.mermaidIncomplete"));
      return;
    }
    if (math > fence && math >= 0) {
      this.markdown(text.slice(0, math), parent);
      this.math(text.slice(math + 2), parent);
      return;
    }
    this.markdown(text, parent);
  }
}

export class RichTextStream {
  // Appends one streaming text part frame by frame: every completed block is
  // rendered once, and the unfinished tail is only ever a text update, so a
  // chunk never re-parses the message. LaTeX and Mermaid wait for a complete
  // block; the tail degrades to plain text, exactly like RichText.tail.
  constructor(rich, container) {
    this.rich = rich;
    this.container = container;
    this.committed = 0;
    this.source = "";
    this.tail = null;
    this.stream = null;
    this.live = false;
    this.caret = document.createElement("span");
    this.caret.className = "stream-caret";
    this.caret.setAttribute("aria-hidden", "true");
  }

  update(text, { live = true } = {}) {
    this.source = String(text ?? "");
    this.live = live;
    const safe = this.safeEnd(this.source);
    if (safe > this.committed) {
      this.container.append(this.rich.render(this.source.slice(this.committed, safe)));
      this.committed = safe;
    }
    this.showTail(this.source.slice(this.committed));
  }

  finish(text = this.source) {
    this.source = String(text ?? "");
    this.live = false;
    this.showTail("");
    if (this.committed < this.source.length) {
      this.container.append(this.rich.render(this.source.slice(this.committed)));
      this.committed = this.source.length;
    }
  }

  safeEnd(text) {
    // End of the last complete block: a closed fence or $$, or a paragraph
    // followed by a blank line. Anything after it is the live tail.
    let closed = 0;
    for (const match of text.matchAll(RichText.BLOCK)) {
      closed = match.index + match[0].length;
    }
    const rest = text.slice(closed);
    const openers = [rest.indexOf("```"), rest.indexOf("$$")].filter((index) => index >= 0);
    const limit = openers.length ? Math.min(...openers) : rest.length;
    const paragraph = rest.slice(0, limit).lastIndexOf("\n\n");
    return paragraph >= 0 ? closed + paragraph + 2 : closed;
  }

  showTail(text) {
    if (!text) {
      if (this.tail) {
        this.tail.remove();
        this.tail = null;
        this.stream = null;
      }
    } else {
      if (!this.tail) {
        this.tail = document.createElement("span");
        this.tail.className = "part-tail";
        this.stream = new StreamText(this.tail);
        this.container.append(this.tail);
      }
      this.stream.update(text);
    }
    if (!this.live) {
      this.caret.remove();
      return;
    }
    if (this.container.lastElementChild !== this.caret) this.container.append(this.caret);
  }
}
