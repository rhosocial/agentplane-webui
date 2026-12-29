// demo/chat/scenarios/article/article-blocks.js
// The article block model and its renderers. A block is plain data; the
// renderer dispatches on its type and returns DOM, never an HTML string.
// Editable regions carry data-field so the selection menu, the suggestion
// flow and the inspector can address one field of one block without knowing
// which renderer produced it.

import { WebUIMarkdown } from "../../../../src/rhosocial/webui/static/js/markdown.js";
import { LatexMath } from "./article-latex.js";
import { MermaidFlow } from "./article-mermaid.js";

export class BlockModel {
  static TYPES = [
    "paragraph", "heading", "list", "quote", "alert", "code", "markdown",
    "latex", "table", "mermaid", "image", "video", "audio", "pdf",
  ];

  static TONES = ["info", "ok", "warn", "error"];

  //: Short glyphs for the list view and the inserter; decoration only.
  static ICONS = {
    paragraph: "¶",
    heading: "H",
    list: "•",
    quote: "❝",
    alert: "!",
    code: "{}",
    markdown: "M↓",
    latex: "∑",
    table: "▦",
    mermaid: "⇉",
    image: "▣",
    video: "▶",
    audio: "♪",
    pdf: "PDF",
  };

  static DEFAULTS = {
    paragraph: () => ({ text: "" }),
    heading: () => ({ level: 2, text: "" }),
    list: () => ({ ordered: false, items: [""] }),
    quote: () => ({ text: "", cite: "" }),
    alert: () => ({ tone: "info", title: "", text: "" }),
    code: () => ({ language: "text", caption: "", text: "" }),
    markdown: () => ({ caption: "", text: "" }),
    latex: () => ({ caption: "", text: "" }),
    table: () => ({ caption: "", head: ["", ""], rows: [["", ""]] }),
    mermaid: () => ({ caption: "", description: "", text: "" }),
    image: () => ({ src: "assets/quiet-web.svg", alt: "", caption: "" }),
    video: () => ({
      src: "assets/demo.mp4",
      poster: "assets/demo-poster.svg",
      available: true,
      caption: "",
      transcript: "",
    }),
    audio: () => ({ src: "assets/chime.wav", caption: "", transcript: "" }),
    pdf: () => ({ src: "assets/specimen.pdf", caption: "" }),
  };

  static clone(block) {
    return JSON.parse(JSON.stringify(block));
  }

  static create(type, id) {
    const defaults = BlockModel.DEFAULTS[type];
    return { id, type, ...(defaults ? defaults() : { text: "" }) };
  }

  // ---- field addressing ----------------------------------------------------
  static fieldValue(block, field) {
    if (field === "text") return block.text ?? "";
    if (field === "caption") return block.caption ?? "";
    if (field === "cite") return block.cite ?? "";
    if (field === "description") return block.description ?? "";
    if (field === "transcript") return block.transcript ?? "";
    if (field.startsWith("items.")) return block.items?.[Number(field.slice(6))] ?? "";
    if (field.startsWith("head.")) return block.head?.[Number(field.slice(5))] ?? "";
    if (field.startsWith("cell.")) {
      const [, row, column] = field.split(".").map(Number);
      return block.rows?.[row]?.[column] ?? "";
    }
    return "";
  }

  static setFieldValue(block, field, value) {
    if (field === "text") block.text = value;
    else if (field === "caption") block.caption = value;
    else if (field === "cite") block.cite = value;
    else if (field === "description") block.description = value;
    else if (field === "transcript") block.transcript = value;
    else if (field.startsWith("items.")) {
      const index = Number(field.slice(6));
      if (Array.isArray(block.items) && index < block.items.length) block.items[index] = value;
    } else if (field.startsWith("head.")) {
      const index = Number(field.slice(5));
      if (Array.isArray(block.head) && index < block.head.length) block.head[index] = value;
    } else if (field.startsWith("cell.")) {
      const [, row, column] = field.split(".").map(Number);
      if (block.rows?.[row] && column < block.rows[row].length) block.rows[row][column] = value;
    }
    return block;
  }

  // ---- reading -------------------------------------------------------------
  static texts(block) {
    const values = [];
    if (typeof block.text === "string") values.push(block.text);
    if (Array.isArray(block.items)) values.push(...block.items);
    if (Array.isArray(block.head)) values.push(...block.head);
    if (Array.isArray(block.rows)) block.rows.forEach((row) => values.push(...row));
    ["title", "caption", "cite", "description", "transcript", "alt"].forEach((key) => {
      if (typeof block[key] === "string" && block[key]) values.push(block[key]);
    });
    return values.filter((value) => typeof value === "string" && value.trim());
  }

  static summary(block) {
    const first = BlockModel.texts(block).find((text) => text.trim());
    const clean = first ? first.replace(/\s+/g, " ").trim() : "";
    return clean.length > 64 ? `${clean.slice(0, 63)}…` : clean;
  }
}

export class BlockRenderer {
  //: Media sources in the document are scenario-relative ("assets/...").
  static ASSET_BASE = "chat/scenarios/article/";

  constructor({ i18n, onAnnounce = null }) {
    this.i18n = i18n;
    this.onAnnounce = onAnnounce;
  }

  asset(src) {
    const value = String(src ?? "");
    if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(value)) return value;
    return `${BlockRenderer.ASSET_BASE}${value}`;
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  el(tag, className = null, text = null) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== null) element.textContent = text;
    return element;
  }

  typeLabel(type) {
    return this.t(`block.type.${type}`);
  }

  editable(tag, className, block, field, value, { placeholder = true } = {}) {
    const element = this.el(tag, className, value ?? "");
    element.contentEditable = "true";
    element.spellcheck = true;
    element.dataset.field = field;
    element.setAttribute("dir", "auto");
    if (placeholder) element.dataset.placeholder = this.t("block.placeholder.write");
    return element;
  }

  // ---- dispatch ------------------------------------------------------------
  render(block) {
    const container = this.el("div", `block-content block-content--${block.type}`);
    switch (block.type) {
      case "heading":
        container.append(this.heading(block));
        break;
      case "list":
        container.append(this.list(block));
        break;
      case "quote":
        container.append(this.quote(block));
        break;
      case "alert":
        container.append(this.alert(block));
        break;
      case "code":
        container.append(this.code(block));
        break;
      case "markdown":
        container.append(this.markdown(block));
        break;
      case "latex":
        container.append(this.latex(block));
        break;
      case "table":
        container.append(this.table(block));
        break;
      case "mermaid":
        container.append(this.mermaid(block));
        break;
      case "image":
        container.append(this.image(block));
        break;
      case "video":
        container.append(this.video(block));
        break;
      case "audio":
        container.append(this.audio(block));
        break;
      case "pdf":
        container.append(this.pdf(block));
        break;
      default:
        container.append(this.paragraph(block));
        break;
    }
    return container;
  }

  // ---- text blocks ---------------------------------------------------------
  paragraph(block) {
    return this.editable("p", "doc-block__text", block, "text", block.text);
  }

  heading(block) {
    const level = Math.min(4, Math.max(2, Number(block.level) || 2));
    const heading = this.editable(
      `h${level}`,
      `doc-heading doc-heading--${level}`,
      block,
      "text",
      block.text,
      {}
    );
    return heading;
  }

  list(block) {
    const list = this.el(block.ordered ? "ol" : "ul", "block-list");
    (block.items || []).forEach((item, index) => {
      list.append(
        this.editable("li", "block-list__item", block, `items.${index}`, item, {
          placeholder: true,
        })
      );
    });
    return list;
  }

  quote(block) {
    const figure = this.el("figure", "block-quote");
    figure.append(
      this.editable("blockquote", "block-quote__text", block, "text", block.text)
    );
    if (block.cite) {
      figure.append(this.el("figcaption", "block-quote__cite", `— ${block.cite}`));
    }
    return figure;
  }

  alert(block) {
    const tone = BlockModel.TONES.includes(block.tone) ? block.tone : "info";
    const alert = this.el("div", `alert alert--${tone} block-alert`);
    if (block.title) alert.append(this.el("p", "block-alert__title", block.title));
    alert.append(this.editable("div", "block-alert__body", block, "text", block.text));
    return alert;
  }

  code(block) {
    const wrapper = this.el("div", "code-block block-code");
    const head = this.el("div", "code-block__head");
    const language = this.el("span", "badge", block.language || "text");
    const copy = this.el("button", "icon-button block-code__copy");
    copy.type = "button";
    copy.setAttribute("aria-label", this.t("block.code.copy"));
    copy.title = this.t("block.code.copy");
    copy.textContent = "⧉";
    copy.addEventListener("click", () => {
      if (!navigator.clipboard) return;
      navigator.clipboard
        .writeText(block.text || "")
        .then(() => {
          copy.dataset.copied = "true";
          if (this.onAnnounce) this.onAnnounce(this.t("block.code.copied"));
          window.setTimeout(() => {
            delete copy.dataset.copied;
          }, 1500);
        })
        .catch(() => {});
    });
    head.append(language, copy);
    const pre = this.el("pre");
    pre.append(this.editable("code", null, block, "text", block.text));
    wrapper.append(head, pre);
    if (block.caption) {
      wrapper.append(this.el("p", "block-caption small muted", block.caption));
    }
    return wrapper;
  }

  markdown(block) {
    const wrapper = this.el("div", "block-markdown");
    if (block.caption) {
      wrapper.append(this.el("p", "block-caption small muted", block.caption));
    }
    const source = this.el("textarea", "textarea block-markdown__source mono");
    source.rows = 6;
    source.value = block.text || "";
    source.dataset.field = "text";
    source.spellcheck = false;
    source.setAttribute("aria-label", this.t("block.markdown.source"));
    const preview = this.el("details", "disclosure block-markdown__preview");
    preview.open = true;
    const body = this.el("div", "block-markdown__body");
    body.append(WebUIMarkdown.render(block.text || ""));
    preview.append(this.el("summary", null, this.t("block.markdown.preview")), body);
    source.addEventListener("input", () => {
      body.replaceChildren(WebUIMarkdown.render(source.value));
    });
    wrapper.append(source, preview);
    return wrapper;
  }

  latex(block) {
    const wrapper = this.el("div", "block-latex");
    if (block.caption) {
      wrapper.append(this.el("p", "block-caption small muted", block.caption));
    }
    const source = this.editable("pre", "tex-source", block, "text", block.text);
    source.setAttribute("aria-label", this.t("block.latex.source"));
    const preview = this.el("div", "math-preview");
    preview.setAttribute("role", "group");
    preview.setAttribute("aria-label", this.t("block.latex.preview"));
    const paint = () => {
      const { math, unsupported } = LatexMath.render(source.textContent);
      preview.replaceChildren(math);
      if (unsupported) {
        preview.append(this.el("p", "small muted", this.t("block.latex.unsupported")));
      }
    };
    source.addEventListener("input", paint);
    paint();
    wrapper.append(source, preview);
    return wrapper;
  }

  table(block) {
    const scroll = this.el("div", "table-scroll block-table");
    scroll.tabIndex = 0;
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", this.t("block.table.region"));
    const table = this.el("table", "table");
    if (block.caption) {
      table.append(this.el("caption", "sr-only", block.caption));
    }
    const head = this.el("thead");
    const headRow = this.el("tr");
    (block.head || []).forEach((cell, column) => {
      const th = this.editable("th", null, block, `head.${column}`, cell, {
        placeholder: true,
      });
      th.scope = "col";
      headRow.append(th);
    });
    head.append(headRow);
    const body = this.el("tbody");
    (block.rows || []).forEach((row, rowIndex) => {
      const line = this.el("tr");
      row.forEach((cell, column) => {
        line.append(
          this.editable("td", null, block, `cell.${rowIndex}.${column}`, cell, {
            placeholder: true,
          })
        );
      });
      body.append(line);
    });
    table.append(head, body);
    scroll.append(table);
    return scroll;
  }

  mermaid(block) {
    const wrapper = this.el("div", "block-mermaid");
    if (block.caption) {
      wrapper.append(this.el("p", "block-caption small muted", block.caption));
    }
    const source = this.el("textarea", "textarea block-mermaid__source mono");
    source.rows = 4;
    source.value = block.text || "";
    source.dataset.field = "text";
    source.spellcheck = false;
    source.setAttribute("aria-label", this.t("block.mermaid.source"));
    const figure = this.el("figure", "card block-mermaid__figure");
    const paint = () => {
      figure.replaceChildren();
      const svg = MermaidFlow.render(source.value, {
        title: block.caption || this.t("block.mermaid.preview"),
        description: block.description || "",
      });
      if (svg) figure.append(svg);
      else figure.append(this.el("p", "empty empty--sm", this.t("block.mermaid.unsupported")));
      if (block.description) {
        figure.append(
          this.el("figcaption", "block-caption small muted", block.description)
        );
      }
    };
    source.addEventListener("input", paint);
    paint();
    wrapper.append(source, figure);
    return wrapper;
  }

  // ---- media ---------------------------------------------------------------
  image(block) {
    const figure = this.el("figure", "block-media block-media--image");
    const image = this.el("img", "block-media__image");
    image.src = this.asset(block.src);
    image.alt = block.alt || "";
    image.loading = "lazy";
    image.decoding = "async";
    image.addEventListener("error", () => {
      image.replaceWith(this.el("p", "alert alert--warn", this.t("block.media.unavailable")));
    });
    figure.append(image);
    if (!block.alt) {
      figure.append(this.el("span", "badge badge--warn", this.t("block.image.missingAlt")));
    }
    if (block.caption) {
      figure.append(this.el("figcaption", "block-caption", block.caption));
    }
    return figure;
  }

  mediaActions(block) {
    const actions = this.el("div", "cluster block-media__actions");
    const link = this.el("a", "button button--ghost button--sm", this.t("block.media.download"));
    link.href = this.asset(block.src);
    link.download = "";
    actions.append(link);
    return actions;
  }

  transcript(block) {
    if (!block.transcript) return null;
    const details = this.el("details", "disclosure block-media__transcript");
    details.append(this.el("summary", null, this.t("block.media.transcript")));
    details.append(this.el("p", null, block.transcript));
    return details;
  }

  video(block) {
    const figure = this.el("figure", "block-media block-media--video");
    const frame = this.el("div", "block-media__frame");
    const unavailable = this.el("div", "block-media__unavailable");
    unavailable.hidden = true;
    if (block.available === false) {
      unavailable.hidden = false;
    } else {
      const video = this.el("video", "block-media__video");
      video.controls = true;
      video.preload = "metadata";
      video.src = this.asset(block.src);
      if (block.poster) video.poster = this.asset(block.poster);
      video.addEventListener("error", () => {
        video.remove();
        unavailable.hidden = false;
      });
      frame.append(video);
    }
    if (block.poster && (block.available === false || !block.src)) {
      const poster = this.el("img", "block-media__poster");
      poster.src = this.asset(block.poster);
      poster.alt = "";
      frame.append(poster);
    }
    unavailable.append(
      this.el("p", "alert alert--warn", this.t("block.media.unavailable")),
      this.mediaActions(block)
    );
    frame.append(unavailable);
    figure.append(frame);
    if (block.caption) {
      figure.append(this.el("figcaption", "block-caption", block.caption));
    }
    const transcript = this.transcript(block);
    if (transcript) figure.append(transcript);
    return figure;
  }

  audio(block) {
    const figure = this.el("figure", "block-media block-media--audio");
    const audio = this.el("audio", "block-media__audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = this.asset(block.src);
    audio.addEventListener("error", () => {
      audio.replaceWith(this.el("p", "alert alert--warn", this.t("block.media.unavailable")));
    });
    figure.append(audio);
    if (block.caption) {
      figure.append(this.el("figcaption", "block-caption", block.caption));
    }
    const transcript = this.transcript(block);
    if (transcript) figure.append(transcript);
    return figure;
  }

  pdf(block) {
    const wrapper = this.el("div", "block-pdf");
    const frame = this.el("iframe", "block-pdf__frame");
    frame.src = this.asset(block.src);
    frame.title = this.t("block.pdf.label");
    frame.loading = "lazy";
    wrapper.append(frame);
    const actions = this.el("div", "cluster block-pdf__actions");
    const open = this.el("a", "button button--ghost button--sm", this.t("block.pdf.open"));
    open.href = this.asset(block.src);
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    actions.append(open);
    wrapper.append(actions);
    wrapper.append(this.el("p", "small muted", this.t("block.pdf.fallback")));
    if (block.caption) {
      wrapper.append(this.el("p", "block-caption", block.caption));
    }
    return wrapper;
  }
}
