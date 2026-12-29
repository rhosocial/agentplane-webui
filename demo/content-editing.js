// demo/content-editing.js
//
// The content-editing showcase. The rule it demonstrates: the block's source is
// the authoritative text and the rendered area is only its projection. Editing
// happens on the source, in a floating panel below the block, so opening an
// editor never changes how long the page is. Block presentation (alignment,
// level, width) is not part of the source -- it lives in the block's own
// toolbar, the ribbon shape, and is applied to the projection.
//
// Reading order for the code: Text/maths helpers, inline markup, the per-kind
// projection, the toolbar spec, then the controller that wires them together.

import katex from "./vendor/katex/katex.js";
// Registers \ce and \pu on the same KaTeX instance.
import "./vendor/katex/mhchem.js";
import SmilesDrawer from "./vendor/smiles-drawer/smiles-drawer.min.js";

class Text {
  static escape(value) {
    return value.replace(
      /[&<>"]/g,
      (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]
    );
  }

  static attribute(value) {
    return Text.escape(value).replace(/'/g, "&#39;");
  }
}

class MathRenderer {
  static inline(latex) {
    const html = katex.renderToString(latex, {
      throwOnError: false,
      displayMode: false,
      output: "htmlAndMathml",
    });
    return `<span class="ce-inline-math" data-latex="${Text.attribute(latex)}">${html}</span>`;
  }

  static display(latex) {
    return katex.renderToString(latex, {
      throwOnError: false,
      displayMode: true,
      output: "htmlAndMathml",
    });
  }
}

class Range {
  constructor(start, end) {
    this.start = start;
    this.end = end;
  }

  get length() {
    return this.end - this.start;
  }

  shifted(delta) {
    return new Range(this.start + delta, this.end + delta);
  }
}

class Markers {
  static BOLD = { kind: "bold", marker: "**", tag: "strong" };
  static ITALIC = { kind: "italic", marker: "*", tag: "em" };
  static UNDERLINE = { kind: "underline", marker: "__", tag: "u" };
  static CODE = { kind: "code", marker: "`", tag: "code" };

  static KINDS = {
    bold: Markers.BOLD,
    italic: Markers.ITALIC,
    underline: Markers.UNDERLINE,
    code: Markers.CODE,
  };

  //: Longest first: `**` must win over `*`, `__` must win over `_`.
  static ORDER = [Markers.BOLD, Markers.UNDERLINE, Markers.ITALIC];
}

class InlineToken {
  constructor(kind, outer, inner) {
    this.kind = kind;
    this.outer = outer;
    this.inner = inner;
  }
}

class RichText {
  //: Build a node tree first and serialise second: a closing tag cannot carry
  //: attributes, so only a post-order pass knows where a container ends. Each
  //: node keeps both ranges -- `outer` covers the markers, `inner` the text
  //: they wrap -- because formatting wraps the inner range and re-reading it
  //: must find the same markers back.
  static parse(text, base = 0) {
    const root = { kind: null, children: [] };
    const stack = [root];
    const tokens = [];
    let buffer = "";
    let bufferStart = base;
    let index = 0;

    const top = () => stack[stack.length - 1];

    const flush = () => {
      if (!buffer) return;
      const node = { kind: "text", start: bufferStart, end: bufferStart + buffer.length, value: buffer };
      top().children.push(node);
      buffer = "";
    };

    const append = (character) => {
      if (!buffer) bufferStart = base + index;
      buffer += character;
    };

    const open = (marker) => {
      flush();
      const start = base + index;
      stack.push({ kind: marker.kind, tag: marker.tag, outerStart: start, children: [] });
      index += marker.marker.length;
    };

    const close = (marker, width = marker.marker.length) => {
      flush();
      const frame = stack.pop();
      const innerEnd = base + index;
      const end = innerEnd + width;
      const node = {
        kind: "container",
        tag: frame.tag,
        outer: new Range(frame.outerStart, end),
        inner: new Range(frame.outerStart + marker.marker.length, innerEnd),
        children: frame.children,
      };
      top().children.push(node);
      tokens.push(new InlineToken(marker.kind, node.outer, node.inner));
      index += width;
    };

    const atom = (node) => {
      flush();
      top().children.push(node);
      tokens.push(new InlineToken(node.tag, node.outer, node.inner));
    };

    while (index < text.length) {
      const character = text[index];

      if (character === "\\" && index + 1 < text.length) {
        append(text[index + 1]);
        index += 2;
        continue;
      }

      if (character === "$") {
        const closeAt = text.indexOf("$", index + 1);
        if (closeAt > index) {
          const latex = text.slice(index + 1, closeAt);
          const outer = new Range(base + index, base + closeAt + 1);
          atom({
            kind: "atom",
            tag: "span",
            attributes: ' class="ce-inline-math"',
            outer,
            inner: new Range(outer.start + 1, outer.end - 1),
            html: MathRenderer.inline(latex),
          });
          index = closeAt + 1;
          continue;
        }
      }

      if (character === "`") {
        const closeAt = text.indexOf("`", index + 1);
        if (closeAt > index) {
          const inner = text.slice(index + 1, closeAt);
          const outer = new Range(base + index, base + closeAt + 1);
          atom({
            kind: "atom",
            tag: "code",
            attributes: "",
            outer,
            inner: new Range(outer.start + 1, outer.end - 1),
            html: Text.escape(inner),
          });
          index = closeAt + 1;
          continue;
        }
      }

      if (character === "[") {
        const match = text.slice(index).match(/^\[([^\]]+)\]\(([^)\s]+)\)/);
        if (match) {
          const outer = new Range(base + index, base + index + match[0].length);
          atom({
            kind: "atom",
            tag: "a",
            attributes: ` href="${Text.attribute(match[2])}" rel="noopener noreferrer"`,
            outer,
            inner: new Range(outer.start + 1, outer.start + 1 + match[1].length),
            html: Text.escape(match[1]),
          });
          index += match[0].length;
          continue;
        }
      }

      // `***This***` closes italic with the first star, then bold with the
      // remaining pair; reading `***` as one `**` would nest the rest of the
      // paragraph inside an italic that never closes.
      if (text.startsWith("***", index) && top().kind === "italic") {
        close(Markers.ITALIC, 1);
        continue;
      }
      const marker = Markers.ORDER.find((candidate) => text.startsWith(candidate.marker, index));
      if (marker) {
        if (top().kind === marker.kind) close(marker);
        else open(marker);
        continue;
      }

      append(character);
      index += 1;
    }

    flush();
    while (stack.length > 1) {
      const frame = stack.pop();
      const end = base + text.length;
      const node = {
        kind: "container",
        tag: frame.tag,
        outer: new Range(frame.outerStart, end),
        inner: new Range(frame.outerStart + Markers.KINDS[frame.kind].marker.length, end),
        children: frame.children,
      };
      top().children.push(node);
      tokens.push(new InlineToken(frame.kind, node.outer, node.inner));
    }

    return { html: RichText.serialize(root.children), tokens };
  }

  static serialize(children) {
    return children.map((node) => RichText.renderNode(node)).join("");
  }

  static renderNode(node) {
    if (node.kind === "text") {
      return `<span class="ce-run" data-src-start="${node.start}" data-src-end="${node.end}">${Text.escape(node.value)}</span>`;
    }
    const attributes =
      ` data-src-start="${node.outer.start}" data-src-end="${node.outer.end}"` +
      ` data-src-inner-start="${node.inner.start}" data-src-inner-end="${node.inner.end}"`;
    if (node.kind === "atom") {
      return `<${node.tag}${attributes}${node.attributes}>${node.html}</${node.tag}>`;
    }
    return `<${node.tag}${attributes}>${RichText.serialize(node.children)}</${node.tag}>`;
  }

  static render(text) {
    return RichText.parse(text, 0).html;
  }

  //: Paragraph runs of the source, each rendered with its true source offset,
  //: so a selection on the rendered block maps back exactly.
  static paragraphs(source) {
    const parts = [];
    for (const match of source.matchAll(/([^\n]+(?:\n(?!\n)[^\n]+)*)/g)) {
      if (!match[1].trim()) continue;
      parts.push({ html: RichText.parse(match[1], match.index).html, start: match.index });
    }
    return parts;
  }

  static paragraphHtml(source) {
    return RichText.paragraphs(source)
      .map((part) => `<p>${part.html}</p>`)
      .join("");
  }
}

class InlineMarkup {
  static render(text) {
    return RichText.render(text);
  }

  static paragraphs(source) {
    return RichText.paragraphs(source).map((part) => part.html);
  }

  static paragraphHtml(source) {
    return RichText.paragraphHtml(source);
  }
}

class TableSource {
  static rows(source) {
    return source
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("|"))
      .map((line) =>
        line
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim())
      )
      // The `---` divider is structure, not data: drop it here and let write()
      // put exactly one back.
      .filter((cells) => !cells.every((cell) => /^:?-{2,}:?$/.test(cell)));
  }

  static write(rows) {
    const separator = rows[0].map(() => "---");
    return [rows[0], separator, ...rows.slice(1)]
      .map((cells) => `| ${cells.join(" | ")} |`)
      .join("\n");
  }

  static addRow(source) {
    const rows = TableSource.rows(source);
    if (!rows.length) return source;
    return TableSource.write([...rows, Array(rows[0].length).fill("")]);
  }

  static removeRow(source) {
    const rows = TableSource.rows(source);
    if (rows.length <= 1) return source;
    return TableSource.write(rows.slice(0, -1));
  }

  static addColumn(source) {
    const rows = TableSource.rows(source);
    if (!rows.length) return source;
    return TableSource.write(rows.map((cells, index) => [...cells, index === 0 ? "New" : ""]));
  }

  static removeColumn(source) {
    const rows = TableSource.rows(source);
    if (!rows.length || rows[0].length <= 1) return source;
    return TableSource.write(rows.map((cells) => cells.slice(0, -1)));
  }
}

class Blocks {
  static heading(source, settings) {
    const level = Math.min(6, Math.max(2, Number(settings.level) || 2));
    const lead = source.length - source.trimStart().length;
    const text = source.trimEnd().slice(lead);
    return `<h${level}>${RichText.parse(text, lead).html}</h${level}>`;
  }

  static paragraph(source, settings) {
    const lines = Number(settings.lineHeight) || 0;
    const style = lines ? ` style="line-height:${lines}"` : "";
    return RichText.paragraphs(source)
      .map((part) => `<p${style}>${part.html}</p>`)
      .join("");
  }

  static quote(source) {
    const body = RichText.paragraphs(source)
      .map((part) => `<p>${part.html}</p>`)
      .join("");
    return `<blockquote class="ce-quote">${body}</blockquote>`;
  }

  static list(source, settings) {
    const ordered = settings.listStyle === "ordered";
    const items = [];
    let cursor = 0;
    for (const raw of source.split("\n")) {
      const lineStart = cursor;
      cursor += raw.length + 1;
      if (!raw.trim()) continue;
      const prefix = raw.match(/^(\s*)(\d+[.)]|[-*+])\s+/);
      const body = prefix ? raw.slice(prefix[0].length) : raw;
      const base = lineStart + (prefix ? prefix[0].length : 0);
      items.push(`<li>${RichText.parse(body, base).html}</li>`);
    }
    const body = items.join("");
    return ordered ? `<ol>${body}</ol>` : `<ul>${body}</ul>`;
  }

  static code(source, settings) {
    const label = settings.language
      ? `<div class="ce-code__lang">${Text.escape(settings.language)}</div>`
      : "";
    const wrap = settings.wrap === "on" ? " white-space:pre-wrap" : "";
    return `<div class="ce-code-wrap">${label}<pre class="ce-code"><code style="white-space:${settings.wrap === "on" ? "pre-wrap" : "pre"}">${Text.escape(
      source.replace(/\n$/, "")
    )}</code></pre></div>`;
  }

  static table(source, settings) {
    const rows = TableSource.rows(source);
    if (!rows.length) return "";
    const header = settings.header === "off" ? "" : `<thead><tr>${rows[0].map((cell) => `<th>${InlineMarkup.render(cell)}</th>`).join("")}</tr></thead>`;
    const body = rows
      .slice(1)
      .map((cells) => `<tr>${cells.map((cell) => `<td>${InlineMarkup.render(cell)}</td>`).join("")}</tr>`)
      .join("");
    return `<div class="table-wrap"><table class="table">${header}<tbody>${body}</tbody></table></div>`;
  }

  static image(source, settings) {
    const match = source.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)\)/);
    const caption = match ? match[1] : "";
    const url = match ? match[2] : "";
    const width = settings.width || "auto";
    const frame = `<div class="ce-image-frame"><span class="muted">${Text.escape(url || "image")}</span></div>`;
    const cap = settings.caption === "off" ? "" : `<figcaption class="small muted">${InlineMarkup.render(caption)}</figcaption>`;
    return `<figure class="ce-figure" style="max-inline-size:${Text.attribute(width === "auto" ? "100%" : width)}">${frame}${cap}</figure>`;
  }

  static divider(source, settings) {
    const weight = settings.weight || "1";
    return `<hr style="border-block-start-width:${Text.attribute(weight)}px">`;
  }

  static math(source, settings) {
    const latex = source.trim();
    const inline = settings.display === "inline";
    const body = inline
      ? `<p>${MathRenderer.inline(latex)}</p>`
      : `<div class="ce-math-box">${MathRenderer.display(latex)}</div>`;
    return body;
  }

  static chemistry(source, settings) {
    const lines = source
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const notation = settings.notation || "mhchem";
    const formulas = lines
      .filter((line) => line.startsWith("\\ce{"))
      .map((line) => {
        if (notation === "plain") {
          const body = line.replace(/^\\ce\{/, "").replace(/\}$/, "");
          return `<div class="ce-math-box"><code>${Text.escape(body)}</code></div>`;
        }
        return `<div class="ce-math-box">${MathRenderer.display(line)}</div>`;
      })
      .join("");
    const structures = lines
      .filter((line) => /^SMILES:/i.test(line))
      .map((line) => line.replace(/^SMILES:\s*/i, "").trim())
      .map(
        (smiles) =>
          `<figure class="ce-figure"><svg class="ce-molecule" data-smiles="${Text.attribute(
            smiles
          )}" width="220" height="170" role="img"></svg><figcaption class="small muted mono">${Text.escape(
            smiles
          )}</figcaption></figure>`
      )
      .join("");
    return `<div class="ce-chemistry">${formulas}${structures}</div>`;
  }

  static mermaid(source, settings) {
    return `<pre class="mermaid ce-mermaid" data-source="${Text.attribute(source.trim())}" data-theme="${Text.attribute(
      settings.theme || "default"
    )}"></pre>`;
  }

  static markdown(source) {
    return source
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const heading = part.match(/^(#{1,6})\s+(.*)$/);
        if (heading) {
          const level = Math.min(4, heading[1].length + 1);
          return `<h${level}>${InlineMarkup.render(heading[2])}</h${level}>`;
        }
        if (part.split("\n").every((line) => /^[-*+]\s/.test(line.trim()))) {
          return Blocks.list(part, { listStyle: "unordered" });
        }
        return `<p>${InlineMarkup.render(part.replace(/\n/g, " "))}</p>`;
      })
      .join("");
  }

  static embed(source, settings) {
    const url = source.replace(/^url:\s*/i, "").trim();
    const ratio = settings.ratio || "16 / 9";
    return `<div class="ce-image-frame" style="aspect-ratio:${Text.attribute(ratio)}"><span class="muted">${Text.escape(
      url
    )}</span></div>`;
  }

  static media(source, settings) {
    const entries = source
      .split("\n")
      .map((line) => line.match(/^([a-z]+):\s*(.+)$/i))
      .filter(Boolean)
      .map((match) => [match[1].toLowerCase(), match[2].trim()]);
    const items = entries
      .map(([kind, value]) => {
        const labels = settings.labels === "off" ? "" : `<span class="small muted">${Text.escape(kind)}</span>`;
        if (kind === "file") return `<div class="ce-media__item"><a href="#" rel="noopener">${Text.escape(value)}</a></div>`;
        return `<div class="ce-media__item">${labels}<span>${Text.escape(value)}</span></div>`;
      })
      .join("");
    return `<div class="ce-media">${items}</div>`;
  }

  static group(source, settings) {
    const layout = settings.layout || "stack";
    const body = InlineMarkup.paragraphs(source)
      .map((part) => `<p>${part}</p>`)
      .join("");
    return `<div class="ce-group ce-group--${Text.attribute(layout)}">${body}</div>`;
  }
}

class RenderedSelection {
  //: A selection made on the rendered block, expressed in source offsets.
  //: Runs carry their own `data-src-*` ranges, so this is arithmetic, not
  //: guesswork; an atomic inline (math, code, link) collapses to its inner
  //: range because its rendered glyphs are not the source characters.
  static read(canvas) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    if (!canvas.contains(range.startContainer) || !canvas.contains(range.endContainer)) {
      return null;
    }
    const start = RenderedSelection.#boundary(range.startContainer, range.startOffset, false);
    const end = RenderedSelection.#boundary(range.endContainer, range.endOffset, true);
    if (start === null || end === null || end <= start) return null;
    return new Range(start, end);
  }

  static #boundary(node, offset, isEnd) {
    const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    let current = element;
    while (current && current.dataset && current.dataset.srcStart === undefined) {
      current = current.parentElement;
    }
    if (!current || current.dataset.srcStart === undefined) return null;
    if (current.dataset.srcInnerStart !== undefined) {
      return isEnd ? Number(current.dataset.srcInnerEnd) : Number(current.dataset.srcInnerStart);
    }
    if (node.nodeType !== Node.TEXT_NODE) {
      const outerStart = Number(current.dataset.srcStart);
      return isEnd ? Number(current.dataset.srcEnd) : outerStart;
    }
    const runStart = Number(current.dataset.srcStart);
    const runEnd = Number(current.dataset.srcEnd);
    const position = runStart + Math.min(Math.max(offset, 0), runEnd - runStart);
    return position;
  }
  //: Keep the author's selection after a re-render: the formatted run is
  //: found again by its inner range and selected, so the next click on the
  //: same button clears the format instead of losing the caret.
  static select(canvas, range) {
    if (!canvas || !range) return false;
    const element = [...canvas.querySelectorAll("[data-src-inner-start]")].find(
      (candidate) =>
        Number(candidate.dataset.srcInnerStart) === range.start &&
        Number(candidate.dataset.srcInnerEnd) === range.end
    );
    if (!element) return false;
    const selection = window.getSelection();
    if (!selection) return false;
    const domRange = document.createRange();
    domRange.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(domRange);
    return true;
  }
}

class InlineTools {
  //: Markers are inserted into the source; nothing is written into the DOM.
  //: A second application over the same range removes the markers, so the
  //: same button both formats and clears -- the behaviour a word processor
  //: teaches and an author expects.
  static toggle(source, range, kind) {
    const marker = Markers.KINDS[kind];
    if (!marker) return null;
    // Whether the range is already formatted is answered by the parser, not by
    // peeking at neighbouring characters: `*` next to `**` is not a match, and
    // only the token whose inner range is exactly the selection can be cleared.
    const token = RichText.parse(source, 0).tokens.find(
      (candidate) =>
        candidate.kind === kind && candidate.inner.start === range.start && candidate.inner.end === range.end
    );
    if (token) {
      const value = source.slice(0, token.outer.start) + source.slice(token.inner.start, token.inner.end) + source.slice(token.outer.end);
      return {
        value,
        selection: new Range(token.outer.start, token.outer.start + token.inner.length),
      };
    }
    const length = marker.marker.length;
    return {
      value: source.slice(0, range.start) + marker.marker + source.slice(range.start, range.end) + marker.marker + source.slice(range.end),
      selection: new Range(range.start + length, range.end + length),
    };
  }

  //: The caret belongs to the textarea after an edit; the rendered block is
  //: re-created by the renderer, so its DOM selection cannot be preserved
  //: meaningfully. The toolbar acts on whichever selection is current.
  static readSourceSelection(source) {
    if (!source) return null;
    const start = source.selectionStart;
    const end = source.selectionEnd;
    if (start === null || end === null || end <= start) return null;
    return new Range(start, end);
  }
}

class Cues {
  //: Lyrics in LRC or WebVTT, parsed to a list of {start, end, text}. Both
  //: formats carry the same information, so the renderer does not care which
  //: one the author wrote -- only the editing surface does.
  static parse(format, body) {
    if (!body || format === "off") return [];
    return format === "vtt" ? Cues.parseVtt(body) : Cues.parseLrc(body);
  }

  static parseLrc(body) {
    const cues = [];
    for (const line of body.split("\n")) {
      const match = line.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{2}))?\]\s*(.*)$/);
      if (!match) continue;
      const start = Number(match[1]) * 60 + Number(match[2]) + (match[3] ? Number(match[3]) / 100 : 0);
      const text = match[4].trim();
      if (text) cues.push({ start, text });
    }
    return Cues.finish(cues);
  }

  static parseVtt(body) {
    const cues = [];
    const blocks = body.split(/\n{2,}/);
    for (const block of blocks) {
      const match = block.match(/(\d{2}):(\d{2})(?:\.(\d{3}))?\s*-->\s*(\d{2}):(\d{2})(?:\.(\d{3}))?/);
      if (!match) continue;
      const start = Number(match[1]) * 60 + Number(match[2]) + (match[3] ? Number(match[3]) / 1000 : 0);
      const end = Number(match[4]) * 60 + Number(match[5]) + (match[6] ? Number(match[6]) / 1000 : 0);
      const text = block
        .split("\n")
        .filter((line) => line && !line.includes("-->") && !line.startsWith("WEBVTT"))
        .join(" ")
        .trim();
      if (text) cues.push({ start, end, text });
    }
    return Cues.finish(cues);
  }

  //: LRC carries no end time: a cue lasts until the next one starts.
  static finish(cues) {
    const sorted = [...cues].sort((a, b) => a.start - b.start);
    return sorted.map((cue, index) => ({
      start: cue.start,
      end: cue.end ?? (sorted[index + 1]?.start ?? cue.start + 4),
      text: cue.text,
    }));
  }
}

class AudioCaptions {
  //: A three-line lyric window: the cue being sung sits centred and lit, its
  //: neighbours read as context above and below. The whole track is translated
  //: so the active line lands in the middle -- forward playback moves the text
  //: up, a backwards seek moves it down -- and CSS animates the distance. Only
  //: a track that actually has lyrics gets a window at all.
  static attach(root) {
    root
      .querySelectorAll("audio[data-ce-cues], audio[data-ce-cues-url]")
      .forEach((audio) => {
        const window_ = audio.parentElement.querySelector("[data-ce-caption-window]");
        const track = window_?.querySelector("[data-ce-caption-track]");
        if (!window_ || !track) return;
        let cues = [];
        try {
          cues = JSON.parse(audio.dataset.ceCues || "[]");
        } catch {
          cues = [];
        }
        const lines = [...track.querySelectorAll("[data-ce-cue]")];
        let current = -1;

        const place = (index, animate) => {
          const line = lines[index];
          if (!line) return;
          const lineHeight = line.offsetHeight || 28;
          const centre = window_.clientHeight / 2 - (line.offsetTop + lineHeight / 2);
          track.classList.toggle("is-moving", animate);
          track.style.transform = `translateY(${centre}px)`;
          lines.forEach((candidate, position) => {
            candidate.classList.toggle("is-active", position === index);
            candidate.classList.toggle("is-near", Math.abs(position - index) === 1);
          });
        };

        const sync = (animate = false) => {
          const time = audio.currentTime;
          const index = cues.findIndex((cue) => time >= cue.start && time < cue.end);
          if (index === current) return;
          current = index;
          if (index < 0) return;
          place(index, animate);
        };

        const loadCues = async () => {
          const url = audio.dataset.ceCuesUrl;
          if (!url) return;
          try {
            const response = await fetch(encodeURI(url));
            if (!response.ok) return;
            cues = Cues.parse(audio.dataset.ceCuesFormat || "lrc", await response.text());
            track.replaceChildren(
              ...cues.map((cue, index) => {
                const line = document.createElement("p");
                line.className = "ce-caption";
                line.dataset.ceCue = String(index);
                line.textContent = cue.text;
                return line;
              })
            );
            lines.length = 0;
            lines.push(...track.querySelectorAll("[data-ce-cue]"));
            current = -1;
            sync(false);
          } catch {
            cues = [];
          }
        };

        audio.addEventListener("timeupdate", () => sync(true));
        audio.addEventListener("seeked", () => sync(true));
        audio.addEventListener("seeking", () => sync(false));
        audio.addEventListener("error", () => {
          audio.replaceWith(
            Object.assign(document.createElement("p"), {
              className: "small muted",
              textContent: `Media not found: ${audio.getAttribute("src")}`,
            })
          );
        });
        void loadCues();
        sync(false);
      });
  }
}

class ChartSpec {
  static parse(source) {
    try {
      const value = JSON.parse(source || "{}");
      return typeof value === "object" && value ? value : {};
    } catch {
      return {};
    }
  }
}

class MediaCard {
  //: The head carries one `key: value` per line; a blank line starts the body,
  //: which for audio is the caption text itself (LRC or WebVTT).
  static parts(source) {
    const bodyAt = source.indexOf("\n\n");
    const head = bodyAt >= 0 ? source.slice(0, bodyAt) : source;
    const body = bodyAt >= 0 ? source.slice(bodyAt + 2) : "";
    const fields = new Map();
    for (const line of head.split("\n")) {
      const match = line.match(/^([a-z_]+):\s*(.+)$/i);
      if (match) fields.set(match[1].toLowerCase(), match[2].trim());
    }
    return { fields, body };
  }

  static fields(source) {
    const map = new Map();
    for (const line of source.split("\n")) {
      const match = line.match(/^([a-z_]+):\s*(.+)$/i);
      if (match) map.set(match[1].toLowerCase(), match[2].trim());
    }
    return map;
  }

  static render(kind, source, settings) {
    const { fields, body } = MediaCard.parts(source);
    const title = fields.get("title") || fields.get("name") || kind;
    const url = fields.get("url") || "";
    const transcript = fields.get("transcript") || "";
    const transcriptLine =
      transcript && settings.transcript !== "off"
        ? `<a class="ce-media-card__link" href="${Text.attribute(transcript)}" rel="noopener noreferrer">${Text.escape(transcript)}</a>`
        : "";

    if (kind === "audio") {
      const format = fields.get("captions") || "off";
      const disabled = settings.captions === "off" || format === "off";
      const cues = disabled ? [] : Cues.parse(format, body);
      const captionFile = disabled ? "" : fields.get("captions_url");
      const cueAttribute = disabled
        ? ""
        : cues.length
          ? ` data-ce-cues="${Text.attribute(JSON.stringify(cues))}"`
          : captionFile
            ? ` data-ce-cues-url="${Text.attribute(captionFile)}" data-ce-cues-format="${Text.attribute(format)}"`
            : "";
      const player = url
        ? `<audio class="ce-audio" controls preload="metadata" src="${Text.attribute(url)}"${cueAttribute}></audio>`
        : `<div class="ce-media-card__player"><span class="ce-media-card__badge">\u266A</span><span>${Text.escape(title)}</span></div>`;
      const captions = cueAttribute
        ? `<div class="ce-caption-window" data-ce-caption-window aria-live="polite">` +
          `<div class="ce-caption-track" data-ce-caption-track>` +
          cues.map((cue, index) => `<p class="ce-caption" data-ce-cue="${index}">${Text.escape(cue.text)}</p>`).join("") +
          `</div></div>`
        : "";
      return `<figure class="ce-media-card"><figcaption class="ce-media-card__title">${Text.escape(title)}</figcaption>${player}${captions}${transcriptLine}</figure>`;
    }

    if (kind === "video") {
      const poster = fields.get("poster");
      const player = url
        ? `<video class="ce-video" controls preload="metadata" src="${Text.attribute(url)}"${
            poster ? ` poster="${Text.attribute(poster)}"` : ""
          }></video>`
        : `<div class="ce-video ce-video--placeholder"><span class="ce-media-card__badge">▶</span></div>`;
      const captions = fields.get("captions");
      return `<figure class="ce-media-card"><figcaption class="ce-media-card__title">${Text.escape(title)}</figcaption>${player}${
        captions ? `<p class="small muted">${Text.escape(captions)}</p>` : ""
      }${transcriptLine}</figure>`;
    }

    if (kind === "document") {
      const pages = fields.get("pages");
      const preview = url
        ? `<iframe class="ce-pdf" src="${Text.attribute(url)}#toolbar=0&navpanes=0&view=FitH" title="${Text.attribute(
            title
          )}" loading="lazy"></iframe>`
        : `<div class="ce-pdf ce-pdf--placeholder"><span>${Text.escape(title)}</span></div>`;
      const meta = [url ? "PDF" : "", pages ? `${Text.escape(pages)} pages` : ""].filter(Boolean).join(" \u00B7 ");
      const open = url
        ? `<a class="ce-media-card__link" href="${Text.attribute(url)}" rel="noopener noreferrer">Open</a>`
        : "";
      return `<figure class="ce-document"><div class="ce-document__head"><span class="ce-file__name">${Text.escape(
        title
      )}</span><span class="small muted">${meta}</span></div>${preview}${open}</figure>`;
    }

    const meta = [fields.get("mime") || "", settings.size === "off" ? "" : fields.get("size") || ""]
      .filter(Boolean)
      .join(" \u00B7 ");
    const detail = fields.get("description");
    return (
      `<div class="ce-file"><span class="ce-file__badge">FILE</span>` +
      `<span class="ce-file__name">${Text.escape(title)}</span>` +
      `<span class="small muted">${Text.escape(meta)}</span></div>` +
      (detail ? `<p class="small muted">${Text.escape(detail)}</p>` : "")
    );
  }
}


class CardBlock {
  static render(source, settings) {
    const fields = new Map();
    for (const line of source.split("\n")) {
      const match = line.match(/^([a-z_]+):\s*(.+)$/i);
      if (match) fields.set(match[1].toLowerCase(), match[2].trim());
    }
    const align = settings.layout === "media-end" ? "ce-card--media-end" : "ce-card--media-start";
    const eyebrow = fields.get("eyebrow") ? `<span class="ce-card__eyebrow">${Text.escape(fields.get("eyebrow"))}</span>` : "";
    const title = `<strong class="ce-card__title">${Text.escape(fields.get("title") || "")}</strong>`;
    const body = fields.get("body") ? `<span>${RichText.render(fields.get("body"))}</span>` : "";
    const link = fields.get("link") && settings.link !== "off"
      ? `<a href="${Text.attribute(fields.get("link"))}" rel="noopener noreferrer">${Text.escape(fields.get("link_label") || fields.get("link"))}</a>`
      : "";
    return `<article class="ce-card ${align}"><div class="ce-card__media"></div><div class="ce-card__text">${eyebrow}${title}${body}${link}</div></article>`;
  }
}

class ChartRenderer {
  render(target) {
    let spec;
    try {
      spec = JSON.parse(target.dataset.source || "{}");
    } catch {
      target.textContent = target.dataset.source || "";
      return;
    }
    const labels = spec.labels ?? [];
    const values = spec.values ?? [];
    const width = 360;
    const height = 200;
    const padding = 26;
    const max = Math.max(1, ...values);
    const d3 = window.d3;
    if (!d3 || !labels.length) {
      target.innerHTML = `<svg viewBox="0 0 ${width} ${height}" class="ce-chart"></svg>`;
      return;
    }
    const svg = d3
      .select(target)
      .append("svg")
      .attr("viewBox", `0 0 ${width} ${height}`)
      .attr("class", "ce-chart");
    const x = d3
      .scaleBand()
      .domain(labels)
      .range([padding, width - padding])
      .padding(0.25);
    const y = d3.scaleLinear().domain([0, max]).nice().range([height - padding, padding]);
    svg
      .append("g")
      .selectAll("rect")
      .data(values)
      .join("rect")
      .attr("x", (_value, index) => x(labels[index]))
      .attr("y", (value) => y(value))
      .attr("width", x.bandwidth())
      .attr("height", (value) => y(0) - y(value))
      .attr("fill", `var(--${spec.palette || "accent"})`);
    svg
      .append("g")
      .selectAll("text")
      .data(labels)
      .join("text")
      .attr("x", (label) => x(label) + x.bandwidth() / 2)
      .attr("y", height - 8)
      .attr("text-anchor", "middle")
      .attr("fill", "currentColor")
      .attr("font-size", 10)
      .text((label) => label);
    svg
      .append("g")
      .call(d3.axisLeft(y).ticks(4).tickSize(-width + padding * 2))
      .attr("color", "var(--border)");
    return;
  }
}

class SceneRenderer {
  #three = null;

  async render(target) {
    let spec;
    try {
      spec = JSON.parse(target.dataset.source || "{}");
    } catch {
      target.textContent = target.dataset.source || "";
      return;
    }
    if (!this.#three) {
      try {
        this.#three = await import("./vendor/three/three.module.min.js");
      } catch {
        target.textContent = "three.js unavailable";
        return;
      }
    }
    const THREE = this.#three;
    if (target.__ceRenderer) {
      target.__ceRenderer.dispose();
      target.__ceRenderer = null;
    }
    const width = 320;
    const height = 200;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(1.7, 1.4, 2.3);
    camera.lookAt(0, 0, 0);
    const geometries = {
      box: () => new THREE.BoxGeometry(1, 1, 1),
      sphere: () => new THREE.SphereGeometry(0.62, 32, 24),
      torus: () => new THREE.TorusGeometry(0.58, 0.2, 20, 48),
    };
    const geometry = (geometries[spec.shape] ?? geometries.box)();
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.color || "#7aa2f7"),
      metalness: 0.25,
      roughness: 0.35,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.set(0.42, 0.7, 0);
    scene.add(mesh);
    scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(2, 3, 2);
    scene.add(key);
    renderer.render(scene, camera);
    target.replaceChildren(renderer.domElement);
    target.__ceRenderer = renderer;
  }
}

class MermaidRenderer {
  #mermaid = null;

  async #load() {
    if (this.#mermaid) return this.#mermaid;
    const module = await import("./vendor/mermaid/mermaid.esm.min.js");
    const mermaid = module.default || module;
    this.#mermaid = mermaid;
    return mermaid;
  }

  async render(pre, id) {
    const source = pre.dataset.source || "";
    const theme = pre.dataset.theme || "default";
    try {
      const mermaid = await this.#load();
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme });
      const { svg } = await mermaid.render(id, source);
      pre.innerHTML = svg;
    } catch {
      pre.textContent = source;
    }
  }
}

class MoleculeRenderer {
  static #drawer = new SmilesDrawer.SvgDrawer({
    width: 220,
    height: 170,
    padding: 6,
    bondThickness: 0.7,
    bondLength: 16,
    fontSizeLarge: 8,
    fontSizeSmall: 5,
  });

  static render(svg) {
    const smiles = svg.dataset.smiles || "";
    if (!smiles) return;
    const fail = () => {
      const replacement = document.createElement("span");
      replacement.className = "muted mono";
      replacement.textContent = smiles;
      svg.replaceWith(replacement);
    };
    SmilesDrawer.parse(
      smiles,
      (tree) => {
        try {
          MoleculeRenderer.#drawer.draw(tree, svg, "light");
        } catch {
          fail();
        }
      },
      fail
    );
  }
}

class Settings {
  static KEYS = {
    level: "ceLevel",
    align: "ceAlign",
    lineHeight: "ceLineHeight",
    listStyle: "ceListStyle",
    language: "ceLanguage",
    wrap: "ceWrap",
    header: "ceHeader",
    width: "ceWidth",
    caption: "ceCaption",
    weight: "ceWeight",
    display: "ceDisplay",
    notation: "ceNotation",
    theme: "ceTheme",
    ratio: "ceRatio",
    labels: "ceLabels",
    layout: "ceLayout",
  };

  static read(block) {
    const settings = {};
    Object.entries(Settings.KEYS).forEach(([name, key]) => {
      settings[name] = block.dataset[key] || "";
    });
    return settings;
  }

  static write(block, name, value) {
    block.dataset[Settings.KEYS[name]] = value;
  }
}

class PostProcessors {
  static #chart = new ChartRenderer();
  static #scene = new SceneRenderer();

  static apply(target, kind) {
    AudioCaptions.attach(target);
    target.querySelectorAll("[data-ce-chart]").forEach((element) => PostProcessors.#chart.render(element));
    target.querySelectorAll("[data-ce-scene]").forEach((element) => void PostProcessors.#scene.render(element));
  }
}

class BlockRenderer {
  #mermaid = new MermaidRenderer();
  #sequence = 0;

  static KINDS = {
    heading: Blocks.heading,
    paragraph: Blocks.paragraph,
    quote: Blocks.quote,
    list: Blocks.list,
    code: Blocks.code,
    table: Blocks.table,
    image: Blocks.image,
    divider: Blocks.divider,
    math: Blocks.math,
    chemistry: Blocks.chemistry,
    mermaid: Blocks.mermaid,
    markdown: Blocks.markdown,
    embed: Blocks.embed,
    group: Blocks.group,
    audio: (source, settings) => MediaCard.render("audio", source, settings),
    video: (source, settings) => MediaCard.render("video", source, settings),
    file: (source, settings) => MediaCard.render("file", source, settings),
    document: (source, settings) => MediaCard.render("document", source, settings),
    card: CardBlock.render,
    d3: (source, settings) =>
      `<div class="ce-chart-frame" data-ce-chart data-source="${Text.attribute(
        JSON.stringify({ ...ChartSpec.parse(source), palette: settings.palette || "accent" })
      )}"></div>`,
    three: (source, settings) =>
      `<div class="ce-scene-frame" data-ce-scene data-source="${Text.attribute(
        JSON.stringify({ ...ChartSpec.parse(source), shape: settings.shape || "box" })
      )}"></div>`,
  };

  renderBlock(block) {
    const kind = block.dataset.ceKind || "paragraph";
    const projection = BlockRenderer.KINDS[kind] ?? Blocks.paragraph;
    const source = block.querySelector("[data-ce-source]")?.value ?? "";
    const settings = Settings.read(block);
    block.querySelectorAll("[data-ce-render]").forEach((target) => {
      target.innerHTML = projection(source, settings);
      if (settings.align) target.style.textAlign = settings.align;
      else target.style.removeProperty("text-align");
      target.querySelectorAll("svg.ce-molecule").forEach((svg) => MoleculeRenderer.render(svg));
      PostProcessors.apply(target, target.closest(".ce-block")?.dataset.ceKind || "");
      target.querySelectorAll("pre.ce-mermaid").forEach((pre) => {
        void this.#mermaid.render(pre, `ce-mermaid-${(this.#sequence += 1)}`);
      });
    });
  }

  render(panel) {
    panel.querySelectorAll(".ce-block").forEach((block) => this.renderBlock(block));
  }
}

/* --- per-kind toolbars -------------------------------------------------- */

class Labels {
  //: Every toolbar string is named by a key so the gallery can translate it;
  //: the English text stays as the visible fallback until i18n applies.
  static key(text) {
    return `components.content.toolbar.${text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")}`;
  }

  static attach(element, text) {
    element.dataset.i18n = Labels.key(text);
    element.textContent = text;
    return element;
  }

  static attachAria(element, text) {
    element.dataset.i18nAriaLabel = Labels.key(text);
    element.setAttribute("aria-label", text);
    return element;
  }
}

const SELECT = (id, label, options, current, disabled = false) => ({
  type: "select",
  id,
  label,
  options,
  current,
  disabled,
});

const TOGGLE = (id, label, pressed) => ({ type: "toggle", id, label, pressed });

const BUTTON = (id, label, icon) => ({ type: "button", id, label, icon });

class ToolbarSpec {
  static GROUPS = {
    heading: [
      { label: "Level", items: [SELECT("level", "Level", ["2", "3", "4", "5", "6"], "2")] },
      { label: "Paragraph", items: [SELECT("align", "Align", ["", "start", "center", "end"], "")] },
      {
        label: "Inline",
        items: [
          BUTTON("inline-bold", "Bold", "B"),
          BUTTON("inline-italic", "Italic", "I"),
          BUTTON("inline-underline", "Underline", "U"),
          BUTTON("inline-code", "Code", "<>"),
          BUTTON("insert-math", "Insert math", "\u2211"),
        ],
      },
    ],
    paragraph: [
      { label: "Paragraph", items: [SELECT("align", "Align", ["", "start", "center", "end"], ""), SELECT("lineHeight", "Line spacing", ["", "1.4", "1.75", "2"], "")] },
      {
        label: "Inline",
        items: [
          BUTTON("inline-bold", "Bold", "B"),
          BUTTON("inline-italic", "Italic", "I"),
          BUTTON("inline-underline", "Underline", "U"),
          BUTTON("inline-code", "Code", "<>"),
          BUTTON("insert-math", "Insert math", "\u2211"),
        ],
      },
    ],
    quote: [
      { label: "Paragraph", items: [SELECT("align", "Align", ["", "start", "center", "end"], "")] },
      {
        label: "Inline",
        items: [
          BUTTON("inline-bold", "Bold", "B"),
          BUTTON("inline-italic", "Italic", "I"),
          BUTTON("inline-underline", "Underline", "U"),
          BUTTON("inline-code", "Code", "<>"),
          BUTTON("insert-math", "Insert math", "\u2211"),
        ],
      },
    ],
    list: [
      { label: "List", items: [SELECT("listStyle", "Style", ["unordered", "ordered"], "unordered")] },
      {
        label: "Inline",
        items: [
          BUTTON("inline-bold", "Bold", "B"),
          BUTTON("inline-italic", "Italic", "I"),
          BUTTON("inline-underline", "Underline", "U"),
          BUTTON("inline-code", "Code", "<>"),
          BUTTON("insert-math", "Insert math", "\u2211"),
        ],
      },
    ],
    code: [
      { label: "Code", items: [SELECT("language", "Language", ["", "python", "javascript", "html"], "")] },
      { label: "Layout", items: [SELECT("wrap", "Wrap", ["off", "on"], "off")] },
      { label: "Source", items: [BUTTON("copy", "Copy", "⧉")] },
    ],
    table: [
      { label: "Rows", items: [BUTTON("table-add-row", "Add row", "+"), BUTTON("table-remove-row", "Remove row", "−")] },
      { label: "Columns", items: [BUTTON("table-add-column", "Add column", "+"), BUTTON("table-remove-column", "Remove column", "−")] },
      { label: "Header", items: [SELECT("header", "Header row", ["on", "off"], "on")] },
    ],
    image: [
      { label: "Size", items: [SELECT("width", "Width", ["100%", "75%", "50%", "auto"], "auto")] },
      { label: "Caption", items: [SELECT("caption", "Caption", ["on", "off"], "on")] },
    ],
    divider: [{ label: "Line", items: [SELECT("weight", "Weight", ["1", "2", "4"], "1")] }],
    math: [
      { label: "Layout", items: [SELECT("display", "Mode", ["display", "inline"], "display")] },
      { label: "Source", items: [BUTTON("copy", "Copy", "⧉")] },
    ],
    chemistry: [
      { label: "Notation", items: [SELECT("notation", "Formulas", ["mhchem", "plain"], "mhchem")] },
      { label: "Source", items: [BUTTON("copy", "Copy", "⧉")] },
    ],
    mermaid: [
      { label: "Diagram", items: [SELECT("theme", "Theme", ["default", "dark", "neutral", "forest"], "default")] },
      { label: "Source", items: [BUTTON("copy", "Copy", "⧉")] },
    ],
    markdown: [],
    embed: [{ label: "Frame", items: [SELECT("ratio", "Aspect", ["16 / 9", "4 / 3", "1 / 1"], "16 / 9")] }],
    group: [{ label: "Container", items: [SELECT("layout", "Layout", ["stack", "row", "grid"], "stack")] }],
    audio: [
      { label: "Audio", items: [SELECT("captions", "Captions", ["on", "off"], "on"), SELECT("transcript", "Transcript", ["on", "off"], "on")] },
      { label: "Source", items: [BUTTON("copy", "Copy", "\u29C9")] },
    ],
    video: [{ label: "Video", items: [SELECT("transcript", "Transcript", ["on", "off"], "on")] }, { label: "Source", items: [BUTTON("copy", "Copy", "\u29C9")] }],
    file: [{ label: "File", items: [SELECT("size", "Size", ["on", "off"], "on")] }, { label: "Source", items: [BUTTON("copy", "Copy", "\u29C9")] }],
    document: [{ label: "Document", items: [SELECT("size", "Size", ["on", "off"], "on")] }, { label: "Source", items: [BUTTON("copy", "Copy", "\u29C9")] }],
    card: [
      { label: "Card", items: [SELECT("layout", "Layout", ["media-start", "media-end"], "media-start"), SELECT("link", "Link", ["on", "off"], "on")] },
      { label: "Source", items: [BUTTON("copy", "Copy", "\u29C9")] },
    ],
    d3: [
      { label: "Chart", items: [SELECT("palette", "Palette", ["accent", "ok", "warn", "danger"], "accent")] },
      { label: "Source", items: [BUTTON("copy", "Copy", "\u29C9")] },
    ],
    three: [
      { label: "Scene", items: [SELECT("shape", "Shape", ["box", "sphere", "torus"], "box")] },
      { label: "Source", items: [BUTTON("copy", "Copy", "\u29C9")] },
    ],
  };

  static groups(kind) {
    return ToolbarSpec.GROUPS[kind] ?? [];
  }
}

class Toolbars {
  //: A control's value and its visible caption are different things: the
  //: value is what the projection reads, the caption is what the author sees.
  static OPTION_LABELS = {
    "": "Default",
    start: "Align left",
    center: "Center",
    end: "Align right",
    unordered: "Bulleted",
    ordered: "Numbered",
    display: "Display",
    inline: "Inline",
    on: "On",
    off: "Off",
    mhchem: "mhchem",
    plain: "Plain text",
    stack: "Stack",
    row: "Row",
    grid: "Grid",
  };

  #controller;

  constructor(controller) {
    this.#controller = controller;
  }

  build(block) {
    const toolbar = block.querySelector("[data-ce-toolbar]");
    if (!toolbar) return;
    const kind = block.dataset.ceKind || "paragraph";
    const groups = ToolbarSpec.groups(kind);
    toolbar.classList.toggle("ribbon--inline", true);
    toolbar.classList.toggle("ribbon", true);
    toolbar.setAttribute("role", "toolbar");
    toolbar.replaceChildren(...groups.map((group) => this.#group(block, group)));
  }

  #group(block, group) {
    const element = document.createElement("div");
    element.className = "ribbon__group";
    const items = document.createElement("div");
    items.className = "ribbon__items";
    group.items.forEach((item) => items.append(this.#item(block, item)));
    const label = Labels.attach(document.createElement("div"), group.label);
    label.className = "ribbon__label";
    element.append(items, label);
    return element;
  }

  #item(block, item) {
    const settings = Settings.read(block);
    if (item.type === "select") {
      const wrapper = document.createElement("label");
      wrapper.className = "ribbon-control";
      const name = Labels.attach(document.createElement("span"), item.label);
      name.className = "ribbon-control__name";
      const select = document.createElement("select");
      select.className = "ribbon-select";
      select.dataset.ceAct = item.id;
      item.options.forEach((option) => {
        const element = document.createElement("option");
        element.value = option;
        const caption = Toolbars.OPTION_LABELS[option] ?? option;
        if (caption === option && /^[0-9.%/ ]+$/.test(option)) element.textContent = option;
        else Labels.attach(element, caption);
        select.append(element);
      });
      select.value = settings[item.id] || (item.current ?? "");
      if (select.value !== item.options.find((option) => option !== undefined) && !item.options.includes(select.value)) {
        select.value = item.current ?? "";
      }
      select.setAttribute("aria-label", item.label);
      wrapper.append(name, select);
      return wrapper;
    }
    if (item.type === "toggle") {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ribbon-btn ribbon-btn--icon";
      button.dataset.ceAct = item.id;
      button.setAttribute("aria-pressed", String(item.pressed));
      button.textContent = item.icon || item.label;
      Labels.attachAria(button, item.label);
      return button;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ribbon-btn";
    button.dataset.ceAct = item.id;
    button.textContent = item.icon || item.label;
    Labels.attachAria(button, item.label);
    return button;
  }
}

class ContentEditing {
  #renderer = new BlockRenderer();
  #panel = document.getElementById("panel-content");
  #toolbars = new Toolbars(this);

  start() {
    if (!this.#panel) return;
    this.#panel.addEventListener("click", (event) => this.#onClick(event));
    this.#panel.addEventListener("input", (event) => this.#onInput(event));
    this.#panel.addEventListener("change", (event) => this.#onChange(event));
    this.#panel.addEventListener("keydown", (event) => this.#onKeydown(event));

    document.getElementById("tab-content")?.addEventListener("click", () => window.setTimeout(() => this.render(), 30));
    this.#panel.querySelectorAll(".ce-block").forEach((block) => this.#toolbars.build(block));
    if (!this.#panel.hidden) this.render();
  }

  render() {
    if (!this.#panel || this.#panel.hidden) return;
    this.#renderer.render(this.#panel);
  }

  #blockOf(element) {
    return element.closest(".ce-block");
  }

  #closeFloats(except = null) {
    this.#panel.querySelectorAll(".ce-float").forEach((float) => {
      if (float !== except) float.hidden = true;
    });
  }

  #openFloat(block) {
    const float = block.querySelector(".ce-float");
    const canvas = block.querySelector(".ce-canvas");
    if (!float || !canvas) return;
    this.#closeFloats(float);
    float.hidden = false;
    // The panel is absolutely positioned, so opening it never lengthens the
    // page; its static position already sits right below the projection.
    float.style.insetInlineStart = `${canvas.offsetLeft}px`;
    const source = float.querySelector("textarea");
    source?.focus();
  }

  #onClick(event) {
    const modeButton = event.target.closest("[data-ce-mode]");
    if (modeButton) {
      this.#switchMode(modeButton);
      return;
    }
    if (event.target.closest("[data-ce-close]")) {
      const float = event.target.closest(".ce-float");
      if (float) float.hidden = true;
      return;
    }
    const act = event.target.closest("[data-ce-act]");
    if (act && act.tagName === "BUTTON") {
      this.#runAction(this.#blockOf(act), act.dataset.ceAct);
      return;
    }
    const canvas = event.target.closest(".ce-edit .ce-canvas");
    if (canvas) this.#openFloat(this.#blockOf(canvas));
  }

  #onChange(event) {
    const select = event.target.closest("[data-ce-act]");
    if (!select || select.tagName !== "SELECT") return;
    const block = this.#blockOf(select);
    if (!block) return;
    Settings.write(block, select.dataset.ceAct, select.value);
    this.#renderer.renderBlock(block);
  }

  #switchMode(button) {
    const block = this.#blockOf(button);
    if (!block) return;
    const mode = button.dataset.ceMode;
    block.querySelectorAll("[data-ce-mode]").forEach((other) => {
      other.setAttribute("aria-pressed", String(other === button));
    });
    block.querySelector(".ce-view").hidden = mode !== "view";
    block.querySelector(".ce-edit").hidden = mode !== "edit";
    this.#closeFloats();
  }

  #onInput(event) {
    const source = event.target.closest("[data-ce-source]");
    if (!source) return;
    const block = this.#blockOf(source);
    if (!block) return;
    window.clearTimeout(Number(block.dataset.renderTimer || 0));
    block.dataset.renderTimer = String(window.setTimeout(() => this.#renderer.renderBlock(block), 120));
  }

  #onKeydown(event) {
    if (event.key === "Escape" && event.target.closest(".ce-float")) {
      event.target.closest(".ce-float").hidden = true;
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const kind = { b: "bold", i: "italic", u: "underline" }[event.key.toLowerCase()];
    if (!kind) return;
    const block = this.#blockOf(event.target);
    if (block && this.#applyInline(block, kind)) event.preventDefault();
  }

  #inlineRange(block) {
    const source = this.#sourceOf(block);
    const float = block.querySelector(".ce-float");
    if (float && !float.hidden) {
      const inSource = InlineTools.readSourceSelection(source);
      if (inSource) return inSource;
    }
    const canvas = block.querySelector(".ce-canvas");
    const live = RenderedSelection.read(canvas);
    // A selection is only meaningful against the source that produced it; a
    // cached range from before an edit would format the wrong characters, so
    // the range is read fresh every time and never remembered.
    if (!live || !source || live.end > source.value.length) return null;
    return live;
  }

  #applyInline(block, kind) {
    const range = this.#inlineRange(block);
    const source = this.#sourceOf(block);
    if (!range || !source) return false;
    const result = InlineTools.toggle(source.value, range, kind);
    if (!result) return false;
    source.value = result.value;
    this.#renderer.renderBlock(block);
    const float = block.querySelector(".ce-float");
    if (float && !float.hidden) {
      source.focus();
      source.setSelectionRange(result.selection.start, result.selection.end);
    } else {
      RenderedSelection.select(block.querySelector(".ce-canvas"), result.selection);
    }
    return true;
  }

  #sourceOf(block) {
    return block.querySelector("[data-ce-source]");
  }

  #rewriteSource(block, value) {
    const source = this.#sourceOf(block);
    if (!source) return;
    source.value = value;
    this.#renderer.renderBlock(block);
  }

  #runAction(block, act) {
    if (!block) return;
    const source = this.#sourceOf(block);
    switch (act) {
      case "insert-math": {
        const float = block.querySelector(".ce-float");
        if (float && float.hidden) this.#openFloat(block);
        if (!source) return;
        const position = source.selectionStart ?? source.value.length;
        const text = " $x$ ";
        source.value = `${source.value.slice(0, position)}${text}${source.value.slice(position)}`;
        source.focus();
        source.selectionStart = source.selectionEnd = position + text.length;
        this.#renderer.renderBlock(block);
        return;
      }
      case "table-add-row":
        this.#rewriteSource(block, TableSource.addRow(source.value));
        return;
      case "table-remove-row":
        this.#rewriteSource(block, TableSource.removeRow(source.value));
        return;
      case "table-add-column":
        this.#rewriteSource(block, TableSource.addColumn(source.value));
        return;
      case "table-remove-column":
        this.#rewriteSource(block, TableSource.removeColumn(source.value));
        return;
      case "copy":
        void navigator.clipboard?.writeText(source?.value ?? "");
        return;
      case "inline-bold":
      case "inline-italic":
      case "inline-underline":
      case "inline-code":
        this.#applyInline(block, act.replace("inline-", ""));
        return;
      default:
    }
  }
}

new ContentEditing().start();
