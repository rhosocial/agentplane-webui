// demo/chat/scenarios/slides/deck.js
// The deck model and the deck view of the slides Copilot demo. The model is
// the single source of truth (slides, selection, theme, undo history); the
// view projects it onto the filmstrip, the 16:9 stage and the inspector.
// Every string that reaches the DOM comes from the i18n catalogue or from
// deck content typed by the user, and is set with textContent.

const SVG_NS = "http://www.w3.org/2000/svg";

//: Chart data: catalogue key for the region plus its share of revenue.
const CHART_DATA = [
  { key: "slide.chart.region.apac", value: 42 },
  { key: "slide.chart.region.emea", value: 28 },
  { key: "slide.chart.region.amer", value: 21 },
  { key: "slide.chart.region.latam", value: 9 },
];

//: Inspector labels per slide layout: [title field, subtitle field].
const FIELD_LABELS = {
  title: ["inspector.field.title", "inspector.field.subtitle"],
  bullets: ["inspector.field.title", "inspector.field.subtitle"],
  split: ["inspector.field.title", "inspector.field.subtitle"],
  table: ["inspector.field.title", "inspector.field.subtitle"],
  image: ["inspector.field.title", "inspector.field.subtitle"],
  quote: ["inspector.field.quote", "inspector.field.attribution"],
  closing: ["inspector.field.title", "inspector.field.subtitle"],
};

//: Elements of each layout in reading order.
const READING_ORDER = {
  title: ["title", "subtitle", "footer"],
  bullets: ["title", "body", "footer"],
  split: ["title", "body", "chart", "footer"],
  table: ["title", "table", "footer"],
  image: ["title", "image", "footer"],
  quote: ["quote", "attribution", "footer"],
  closing: ["title", "subtitle", "footer"],
};

export class DeckModel {
  constructor({ deck, historyLimit = 40 }) {
    this.deck = deck;
    this.historyLimit = historyLimit;
    this.past = [];
    this.future = [];
    this.dirty = false;
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(reason) {
    this.listeners.forEach((listener) => listener(reason, this));
  }

  // ---- state --------------------------------------------------------------
  get slides() {
    return this.deck.slides;
  }

  get selectedIndex() {
    return this.indexOf(this.deck.selectedId);
  }

  get selected() {
    return this.slide(this.deck.selectedId);
  }

  slide(id) {
    return this.deck.slides.find((slide) => slide.id === id) || null;
  }

  indexOf(id) {
    return this.deck.slides.findIndex((slide) => slide.id === id);
  }

  // ---- history ------------------------------------------------------------
  snapshot() {
    return JSON.stringify({
      slides: this.deck.slides,
      selectedId: this.deck.selectedId,
      theme: this.deck.theme,
    });
  }

  restore(snapshot) {
    const data = JSON.parse(snapshot);
    this.deck.slides = data.slides;
    this.deck.selectedId = data.selectedId;
    this.deck.theme = data.theme;
  }

  record(key = null) {
    const last = this.past[this.past.length - 1];
    if (key && last && last.key === key && Date.now() - last.at < 800) {
      last.at = Date.now();
      this.future = [];
      return;
    }
    this.past.push({ snapshot: this.snapshot(), key, at: Date.now() });
    if (this.past.length > this.historyLimit) this.past.shift();
    this.future = [];
  }

  commit(reason, mutate, { key = null, bump = true } = {}) {
    this.record(key);
    mutate();
    if (bump) this.deck.version += 1;
    this.dirty = true;
    this.notify(reason);
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  undo() {
    const entry = this.past.pop();
    if (!entry) return false;
    this.future.push({ snapshot: this.snapshot() });
    this.restore(entry.snapshot);
    this.deck.version += 1;
    this.dirty = true;
    this.notify("undo");
    return true;
  }

  redo() {
    const entry = this.future.pop();
    if (!entry) return false;
    this.past.push({ snapshot: this.snapshot() });
    this.restore(entry.snapshot);
    this.deck.version += 1;
    this.dirty = true;
    this.notify("redo");
    return true;
  }

  markSaved() {
    this.dirty = false;
    this.notify("saved");
  }

  // A loaded document replaces the fixture without entering the undo history.
  reset(deck) {
    this.deck = deck;
    this.past = [];
    this.future = [];
    this.dirty = false;
    this.notify("load");
  }

  // A document produced elsewhere (the demo service) is a normal undoable step.
  adopt(deck) {
    this.record(null);
    const selected = this.deck.selectedId;
    Object.assign(this.deck, {
      title: deck.title,
      subtitle: deck.subtitle,
      version: deck.version,
      locale: deck.locale,
      dir: deck.dir,
      theme: deck.theme,
      slides: deck.slides,
    });
    this.deck.selectedId = this.slide(selected) ? selected : deck.selectedId;
    this.dirty = false;
    this.notify("applied");
  }

  // ---- selection ----------------------------------------------------------
  select(id) {
    if (id === this.deck.selectedId) return;
    this.deck.selectedId = id;
    this.notify("selection");
  }

  // ---- content edits ------------------------------------------------------
  setField(id, field, value) {
    const slide = this.slide(id);
    if (!slide || slide[field] === value) return;
    this.commit("edit", () => {
      slide[field] = value;
    }, { key: `edit:${id}:${field}`, bump: false });
  }

  setNotes(id, value) {
    const slide = this.slide(id);
    if (!slide || slide.notes === value) return;
    this.commit("notes", () => {
      slide.notes = value;
    }, { key: `notes:${id}`, bump: false });
  }

  setLayout(id, layout) {
    const slide = this.slide(id);
    if (!slide || slide.layout === layout) return;
    this.commit("layout", () => {
      slide.layout = layout;
    });
  }

  setDir(id, dir) {
    const slide = this.slide(id);
    if (!slide || slide.dir === dir) return;
    this.commit("dir", () => {
      slide.dir = dir;
    });
  }

  setTheme(theme) {
    if (this.deck.theme === theme) return;
    this.commit("theme", () => {
      this.deck.theme = theme;
    });
  }

  // ---- structure ----------------------------------------------------------
  addSlide(slide, afterId = null) {
    const at = afterId ? this.indexOf(afterId) + 1 : this.slides.length;
    this.commit("structure", () => {
      this.deck.slides.splice(at, 0, slide);
      this.deck.selectedId = slide.id;
    });
    return at;
  }

  duplicateSlide(id, suffix = "") {
    const source = this.slide(id);
    if (!source) return null;
    const copy = structuredClone(source);
    copy.id = this.newId();
    copy.title = `${source.title}${suffix}`;
    const at = this.indexOf(id) + 1;
    this.commit("structure", () => {
      this.deck.slides.splice(at, 0, copy);
      this.deck.selectedId = copy.id;
    });
    return at;
  }

  newId() {
    const highest = this.slides.reduce((value, slide) => {
      const match = /^s(\d+)$/.exec(slide.id);
      return match ? Math.max(value, Number(match[1])) : value;
    }, 0);
    return `s${highest + 1}`;
  }

  moveSlide(id, delta) {
    const from = this.indexOf(id);
    if (from < 0) return from;
    const to = Math.max(0, Math.min(from + delta, this.slides.length - 1));
    if (to === from) return from;
    this.commit("structure", () => {
      const [slide] = this.deck.slides.splice(from, 1);
      this.deck.slides.splice(to, 0, slide);
    });
    return to;
  }

  moveTo(id, targetIndex) {
    const from = this.indexOf(id);
    if (from < 0) return from;
    const to = Math.max(0, Math.min(targetIndex, this.slides.length - 1));
    if (to === from) return from;
    this.commit("structure", () => {
      const [slide] = this.deck.slides.splice(from, 1);
      this.deck.slides.splice(to, 0, slide);
    });
    return to;
  }

  deleteSlide(id) {
    const index = this.indexOf(id);
    if (index < 0) return index;
    this.commit("structure", () => {
      this.deck.slides.splice(index, 1);
      if (this.deck.selectedId === id) {
        const next = this.deck.slides[Math.min(index, this.deck.slides.length - 1)];
        this.deck.selectedId = next ? next.id : null;
      }
    });
    return index;
  }

  applyRestructure({ moves = [], retitles = [] }, resolveTitle) {
    const affected = new Set();
    this.commit("patch", () => {
      moves.forEach(({ id, toIndex }) => {
        if (!this.slide(id)) return;
        const from = this.indexOf(id);
        const [slide] = this.deck.slides.splice(from, 1);
        this.deck.slides.splice(toIndex, 0, slide);
        affected.add(id);
      });
      retitles.forEach(({ id, key, title }) => {
        const slide = this.slide(id);
        if (!slide) return;
        // The service sends resolved text; the local fixture sends a key.
        slide.title = title !== undefined ? title : resolveTitle(key);
        affected.add(id);
      });
    });
    return affected.size;
  }
}

export class DeckView {
  constructor({ model, i18n, shell, elements, actions }) {
    this.model = model;
    this.i18n = i18n;
    this.shell = shell;
    this.el = elements;
    this.actions = actions;
    this.saveState = "saved";
    this.savedAt = null;
    this.locked = false;
    this.focusId = null;
    this.fieldHandler = (event) => this.onFieldKeyDown(event);
    this.bind();
    this.model.subscribe((reason) => this.update(reason));
    this.renderAll();
  }

  get t() {
    return (key, params = {}) => this.i18n.t(key, params);
  }

  create(tag, className = null, text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
  }

  svg(tag, attributes = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
    return node;
  }

  announce(key, params = {}) {
    const text = this.t(key, params);
    this.el.live.textContent = "";
    window.setTimeout(() => {
      this.el.live.textContent = text;
    }, 30);
  }

  // ---- rendering ----------------------------------------------------------
  renderAll() {
    this.renderChrome();
    this.renderFilmstrip();
    this.renderStage();
    this.renderNotes();
    this.syncInspector();
  }

  update(reason) {
    this.renderChrome();
    this.renderFilmstrip();
    this.renderStage();
    if (reason === "notes") {
      this.renderNotes({ skip: document.activeElement });
    } else if (reason !== "edit") {
      this.renderNotes({ skip: document.activeElement });
      this.syncInspector();
    }
    if (reason === "selection") {
      const slide = this.model.selected;
      if (slide) {
        this.announce("live.selected", {
          index: this.i18n.number(this.model.selectedIndex + 1),
          title: slide.title,
        });
      }
    }
  }

  renderChrome() {
    const { deck } = this.model;
    this.el.title.textContent = deck.title;
    this.el.version.textContent = this.t("deck.version", {
      version: this.i18n.number(deck.version),
    });
    const states = {
      saved: ["badge--ok", "deck.saved"],
      saving: ["badge--info", "deck.saving"],
      unsaved: ["badge--warn", "deck.unsaved"],
      local: ["badge--warn", "deck.local"],
    };
    const [variant, key] = states[this.saveState] || states.saved;
    this.el.save.className = `badge ${variant}`;
    const saved = this.savedAt && !Number.isNaN(Date.parse(this.savedAt));
    const label =
      this.saveState === "saved" && saved
        ? this.t("deck.savedAt", { time: this.i18n.time(this.savedAt) })
        : this.t(key);
    if (this.el.save.textContent !== label) this.el.save.textContent = label;
    this.el.undo.disabled = !this.model.canUndo;
    this.el.redo.disabled = !this.model.canRedo;
    this.el.count.textContent = this.t("filmstrip.count", { count: this.model.slides.length });
    this.el.chatToggle.setAttribute("aria-expanded", String(this.shell.dataset.chat === "open"));
    this.el.inspectorToggle.setAttribute(
      "aria-expanded",
      String(this.shell.dataset.inspector === "open")
    );
    this.el.notesToggle.setAttribute("aria-expanded", String(this.shell.dataset.notes === "open"));
  }

  renderFilmstrip() {
    const items = this.model.slides.map((slide, index) => this.filmstripItem(slide, index));
    this.el.filmstrip.replaceChildren(...items);
    if (this.focusId) {
      const target = this.el.filmstrip.querySelector(`[data-slide-id="${this.focusId}"]`);
      this.focusId = null;
      if (target) target.focus();
    }
  }

  filmstripItem(slide, index) {
    const selected = slide.id === this.model.deck.selectedId;
    const dir = slide.dir || this.model.deck.dir;
    const item = this.create("li", "filmstrip__item");
    item.id = `film-${slide.id}`;
    item.dataset.slideId = slide.id;
    item.dataset.index = String(index);
    item.tabIndex = selected ? 0 : -1;
    item.draggable = !this.locked;
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", String(selected));
    const name = [this.t("filmstrip.option", { index: index + 1, title: slide.title })];
    if (slide.notes) name.push(this.t("filmstrip.badge.notes"));
    if (dir === "rtl") name.push(this.t("filmstrip.badge.rtl"));
    item.setAttribute("aria-label", name.join(" · "));

    const number = this.create("span", "filmstrip__index numeric", String(index + 1));
    number.setAttribute("aria-hidden", "true");
    item.append(number, this.thumbnail(slide));

    const meta = this.create("span", "filmstrip__meta");
    meta.append(this.create("span", "filmstrip__title", slide.title));
    const badges = this.create("span", "filmstrip__badges");
    badges.setAttribute("aria-hidden", "true");
    if (slide.notes) {
      badges.append(this.create("span", "badge badge--muted", this.t("filmstrip.badge.notes")));
    }
    if (dir === "rtl") {
      badges.append(this.create("span", "badge badge--info", this.t("filmstrip.badge.rtl")));
    }
    meta.append(badges);
    item.append(meta);

    item.addEventListener("click", () => {
      this.focusId = slide.id;
      this.actions.select(slide.id);
    });
    return item;
  }

  thumbnail(slide) {
    const thumb = this.create("span", "thumb");
    thumb.dataset.deckTheme = this.model.deck.theme;
    thumb.dataset.layout = slide.layout;
    thumb.setAttribute("aria-hidden", "true");
    thumb.append(this.create("span", "thumb__title"));
    const lines = this.create("span", "thumb__lines");
    for (let index = 0; index < 3; index += 1) {
      lines.append(this.create("span", "thumb__line"));
    }
    thumb.append(lines);
    if (slide.layout === "split") thumb.append(this.create("span", "thumb__chart"));
    if (slide.layout === "quote") thumb.append(this.create("span", "thumb__quote"));
    return thumb;
  }

  renderStage() {
    const slide = this.model.selected;
    if (!slide) {
      this.el.frame.replaceChildren();
      return;
    }
    const index = this.model.selectedIndex;
    const total = this.model.slides.length;
    const layout = this.t(`slide.layout.${slide.layout}`);
    const dir = (slide.dir || this.model.deck.dir).toUpperCase();
    this.el.meta.textContent = [
      this.t("stage.meta", {
        index: this.i18n.number(index + 1),
        total: this.i18n.number(total),
        layout,
        dir,
      }),
      this.locked ? this.t("deck.readonly") : null,
    ]
      .filter(Boolean)
      .join(" · ");
    this.el.frame.replaceChildren(this.slideElement(slide));
  }

  slideElement(slide) {
    const index = this.model.selectedIndex;
    const total = this.model.slides.length;
    const dir = slide.dir || this.model.deck.dir;
    const article = this.create("article", `slide slide--${slide.layout}`);
    article.id = "slide";
    article.dataset.deckTheme = this.model.deck.theme;
    article.dataset.slideId = slide.id;
    article.setAttribute("dir", dir);
    article.setAttribute("lang", this.model.deck.locale);
    article.setAttribute("role", "group");
    article.setAttribute(
      "aria-label",
      this.t("filmstrip.option", { index: index + 1, title: slide.title })
    );

    const content = this.create("div", "slide__content");
    if (slide.layout === "title" || slide.layout === "closing") {
      content.append(this.titleElement(slide, "h3"), this.subtitleElement(slide));
    } else if (slide.layout === "bullets") {
      content.append(this.titleElement(slide, "h3"), this.bulletsElement(slide, dir));
    } else if (slide.layout === "split") {
      content.append(this.titleElement(slide, "h3"), this.splitElement(slide, dir));
    } else if (slide.layout === "table") {
      content.append(this.titleElement(slide, "h3"), this.tableElement(slide, dir));
    } else if (slide.layout === "image") {
      content.append(this.titleElement(slide, "h3"), this.imageElement(slide, dir));
    } else if (slide.layout === "quote") {
      content.append(this.quoteElement(slide, dir));
    }
    article.append(content);

    const footer = this.create("footer", "slide__footer");
    footer.append(this.create("span", "slide__brand", "Tessera"));
    const page = this.create("span", "slide__page numeric", `${index + 1} / ${total}`);
    footer.append(page);
    article.append(footer);
    return article;
  }

  field(element, field, labelKey, text) {
    element.tabIndex = this.locked ? -1 : 0;
    element.dataset.field = field;
    element.setAttribute("aria-label", this.t(labelKey, { text }));
    element.addEventListener("keydown", this.fieldHandler);
    return element;
  }

  onFieldKeyDown(event) {
    if (event.key !== "Enter") return;
    const field = event.currentTarget.dataset.field;
    if (!field) return;
    event.preventDefault();
    this.actions.revealField(field);
  }

  titleElement(slide, tag) {
    const heading = this.create(tag, "slide__title", slide.title);
    return this.field(heading, "title", "slide.element.title", slide.title);
  }

  subtitleElement(slide) {
    const subtitle = this.create("p", "slide__subtitle", slide.subtitle);
    return this.field(subtitle, "subtitle", "slide.element.subtitle", slide.subtitle);
  }

  lines(slide) {
    return String(slide.body || "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }

  bulletsElement(slide, dir) {
    const lines = this.lines(slide);
    const list = this.create("ul", "slide__bullets");
    lines.forEach((line) => list.append(this.create("li", null, line)));
    const summary = lines.join("; ");
    this.field(list, "body", "slide.element.body", summary);
    list.setAttribute("dir", dir);
    return list;
  }

  splitElement(slide, dir) {
    const columns = this.create("div", "slide__columns");
    columns.append(this.bulletsElement(slide, dir), this.chartElement(slide, dir));
    return columns;
  }

  tableElement(slide, dir) {
    const rows = this.lines(slide).map((line) => {
      const [label, value = ""] = line.split("|").map((part) => part.trim());
      return { label, value };
    });
    const table = this.create("table", "slide__table");
    table.setAttribute("dir", dir);
    table.append(this.create("caption", "sr-only", this.t("slide.table.caption")));
    const head = this.create("thead");
    const headRow = this.create("tr");
    [this.t("slide.table.room"), this.t("slide.table.area")].forEach((text) => {
      const th = this.create("th", null, text);
      th.scope = "col";
      headRow.append(th);
    });
    head.append(headRow);
    const body = this.create("tbody");
    rows.forEach(({ label, value }) => {
      const row = this.create("tr");
      const name = this.create("th", null, label);
      name.scope = "row";
      row.append(name, this.create("td", "numeric", value));
      body.append(row);
    });
    table.append(head, body);
    const summary = rows.map((row) => row.label).join("; ");
    return this.field(table, "body", "slide.element.table", summary);
  }

  imageElement(slide, dir) {
    const figure = this.create("figure", "slide__figure");
    figure.setAttribute("dir", dir);
    const source = DeckView.safeImageSource(slide.image);
    if (source) {
      const image = document.createElement("img");
      image.className = "slide__image";
      image.src = source;
      image.alt = this.t("slide.element.image", { text: slide.title });
      image.loading = "lazy";
      figure.append(image);
    } else {
      figure.append(this.create("p", "slide__figure-empty", this.t("slide.element.imageMissing")));
    }
    if (slide.subtitle) {
      figure.append(this.create("figcaption", "slide__caption", slide.subtitle));
    }
    return this.field(figure, "image", "slide.element.image", slide.title);
  }

  // Only same-origin relative paths: no scheme, no host, no traversal.
  static safeImageSource(value) {
    const source = String(value || "").trim();
    if (!source || !/^[A-Za-z0-9][A-Za-z0-9_./-]*$/.test(source)) return "";
    if (source.includes("..") || source.startsWith("/")) return "";
    return source;
  }

  quoteElement(slide, dir) {
    const block = this.create("blockquote", "slide__quote");
    block.setAttribute("dir", dir);
    const mark = this.create("span", "slide__quote-mark", "“");
    mark.setAttribute("aria-hidden", "true");
    const text = this.create("p", "slide__quote-text", slide.title);
    this.field(text, "title", "slide.element.quote", slide.title);
    const attribution = this.create("footer", "slide__attribution", slide.subtitle);
    this.field(attribution, "subtitle", "slide.element.attribution", slide.subtitle);
    block.append(mark, text, attribution);
    return block;
  }

  chartElement(slide, dir) {
    const figure = this.create("figure", "slide__chart");
    const rtl = dir === "rtl";
    const title = this.t("slide.chart.title");
    const caption = this.t("slide.chart.caption");
    figure.setAttribute("aria-label", this.t("slide.element.chart", { text: title }));
    const svg = this.svg("svg", {
      viewBox: "0 0 320 190",
      role: "img",
      "aria-labelledby": "chart-title chart-desc",
      focusable: "false",
    });
    const svgTitle = this.svg("title", { id: "chart-title" });
    svgTitle.textContent = title;
    const svgDesc = this.svg("desc", { id: "chart-desc" });
    svgDesc.textContent = caption;
    svg.append(svgTitle, svgDesc);

    const max = 50;
    const labelEdge = 0;
    const plotStart = 100;
    const plotWidth = 128;
    const scale = plotWidth / max;
    CHART_DATA.forEach((item, index) => {
      const y = 18 + index * 42;
      const barWidth = item.value * scale;
      const label = this.svg("text", {
        x: rtl ? 320 : labelEdge,
        y: y + 18,
        "text-anchor": rtl ? "end" : "start",
        class: "slide__chart-label",
      });
      label.textContent = this.t(item.key);
      svg.append(label);

      const barX = rtl ? 320 - plotStart - barWidth : plotStart;
      const bar = this.svg("rect", {
        x: barX,
        y: y + 4,
        width: barWidth,
        height: 16,
        rx: 4,
        class: "slide__chart-bar",
      });
      svg.append(bar);

      const value = this.svg("text", {
        x: rtl ? barX - 6 : barX + barWidth + 6,
        y: y + 18,
        "text-anchor": rtl ? "end" : "start",
        class: "slide__chart-value numeric",
      });
      value.textContent = this.t("slide.chart.value", {
        value: this.i18n.number(item.value),
      });
      svg.append(value);
    });

    figure.append(svg);
    const figcaption = this.create("figcaption", "slide__chart-caption", caption);
    figcaption.dir = "auto";
    figure.append(figcaption);
    figure.append(this.chartTable());
    return figure;
  }

  chartTable() {
    const table = this.create("table", "sr-only");
    table.append(this.create("caption", null, this.t("slide.chart.table.caption")));
    const head = this.create("thead");
    const headRow = this.create("tr");
    [this.t("slide.chart.table.region"), this.t("slide.chart.table.share")].forEach((text) => {
      const th = this.create("th", null, text);
      th.scope = "col";
      headRow.append(th);
    });
    head.append(headRow);
    const body = this.create("tbody");
    CHART_DATA.forEach((item) => {
      const row = this.create("tr");
      const region = this.create("th", null, this.t(item.key));
      region.scope = "row";
      row.append(region);
      const cell = this.create("td", "numeric", String(item.value));
      row.append(cell);
      body.append(row);
    });
    table.append(head, body);
    return table;
  }

  renderNotes({ skip = null } = {}) {
    const slide = this.model.selected;
    const notes = slide ? slide.notes || "" : "";
    [this.el.notesInput, this.el.inspNotes].forEach((input) => {
      if (input === skip) return;
      if (input.value !== notes) input.value = notes;
    });
  }

  syncInspector() {
    const slide = this.model.selected;
    if (!slide) return;
    this.setValue(this.el.inspTitle, slide.title || "");
    this.setValue(this.el.inspSubtitle, slide.subtitle || "");
    this.setValue(this.el.inspBody, slide.body || "");
    this.setValue(this.el.inspImage, slide.image || "");
    const [titleKey, subtitleKey] = FIELD_LABELS[slide.layout] || FIELD_LABELS.bullets;
    this.el.titleLabel.textContent = this.t(titleKey);
    this.el.subtitleLabel.textContent = this.t(subtitleKey);
    this.fieldBox("title").hidden = false;
    this.fieldBox("subtitle").hidden = !["title", "quote", "closing", "image"].includes(
      slide.layout
    );
    this.fieldBox("body").hidden = !["bullets", "split", "table"].includes(slide.layout);
    this.fieldBox("image").hidden = slide.layout !== "image";
    this.el.layoutRadios.forEach((radio) => {
      radio.checked = radio.value === slide.layout;
    });
    const dir = slide.dir || this.model.deck.dir;
    this.el.dirButtons.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.dir === dir));
    });
    this.el.themeRadios.forEach((radio) => {
      radio.checked = radio.value === this.model.deck.theme;
    });
    this.renderOrder(slide);
    this.renderContrast();
    this.el.lang.textContent = this.t("inspector.notes.langValue", {
      deck: this.model.deck.locale,
      ui: this.i18n.current,
    });
  }

  fieldBox(name) {
    return this.el.contentFields.find((field) => field.dataset.field === name);
  }

  setValue(input, value) {
    if (document.activeElement === input) return;
    if (input.value !== value) input.value = value;
  }

  renderOrder(slide) {
    const order = READING_ORDER[slide.layout] || READING_ORDER.bullets;
    this.el.order.replaceChildren(
      ...order.map((key, index) => {
        const item = this.create("li", "deck-order__item");
        item.append(this.create("span", "deck-order__index numeric", String(index + 1)));
        item.append(this.create("span", null, this.t(`inspector.order.${key}`)));
        return item;
      })
    );
  }

  renderContrast() {
    const slide = this.el.frame.querySelector(".slide");
    if (!slide) return;
    const styles = window.getComputedStyle(slide);
    const foreground = styles.getPropertyValue("--slide-fg").trim() || "#111111";
    const background = styles.getPropertyValue("--slide-surface").trim() || "#ffffff";
    const ratio = DeckView.contrastRatio(foreground, background);
    const verdict = this.t(
      ratio >= 4.5 ? "inspector.theme.contrastOk" : "inspector.theme.contrastWarn"
    );
    this.el.contrast.textContent = `${this.t("inspector.theme.contrastValue", {
      ratio: ratio.toFixed(1),
    })} · ${verdict}`;
  }

  static contrastRatio(foreground, background) {
    const luminance = (value) => {
      const hex = String(value).trim().replace("#", "");
      const full = hex.length === 3 ? hex.split("").map((part) => part + part).join("") : hex;
      const [r, g, b] = [0, 2, 4].map(
        (offset) => parseInt(full.slice(offset, offset + 2), 16) / 255
      );
      const channel = (part) => (part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const first = luminance(foreground);
    const second = luminance(background);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  }

  // ---- filmstrip motion ---------------------------------------------------
  captureFilmstrip() {
    const positions = new Map();
    this.el.filmstrip.querySelectorAll('[role="option"]').forEach((item) => {
      const rect = item.getBoundingClientRect();
      positions.set(item.dataset.slideId, { left: rect.left, top: rect.top });
    });
    return positions;
  }

  animateFilmstrip(positions) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    this.el.filmstrip.querySelectorAll('[role="option"]').forEach((item) => {
      const before = positions.get(item.dataset.slideId);
      if (!before) return;
      const rect = item.getBoundingClientRect();
      const dx = before.left - rect.left;
      const dy = before.top - rect.top;
      if (!dx && !dy) return;
      item.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: 320, easing: "ease-out" }
      );
    });
  }

  flashRejected(ids) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    ids.forEach((id) => {
      const item = this.el.filmstrip.querySelector(`[data-slide-id="${id}"]`);
      if (!item) return;
      item.classList.add("filmstrip__item--rejected");
      window.setTimeout(() => item.classList.remove("filmstrip__item--rejected"), 700);
    });
  }

  animateRemoval(id, done) {
    const item = this.el.filmstrip.querySelector(`[data-slide-id="${id}"]`);
    if (!item || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      done();
      return;
    }
    const rtl = window.getComputedStyle(this.el.filmstrip).direction === "rtl";
    const animation = item.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: `translateX(${rtl ? 16 : -16}px)` },
      ],
      { duration: 220, easing: "ease-in" }
    );
    animation.onfinish = () => done();
  }

  // ---- events -------------------------------------------------------------
  bind() {
    this.el.filmstrip.addEventListener("keydown", (event) => this.onFilmstripKeyDown(event));
    this.el.filmstrip.addEventListener("dragstart", (event) => this.onDragStart(event));
    this.el.filmstrip.addEventListener("dragover", (event) => this.onDragOver(event));
    this.el.filmstrip.addEventListener("dragleave", (event) => this.onDragLeave(event));
    this.el.filmstrip.addEventListener("drop", (event) => this.onDrop(event));
    this.el.filmstrip.addEventListener("dragend", () => this.clearDropMarks());
    this.el.inspTitle.addEventListener("input", () =>
      this.actions.editField("title", this.el.inspTitle.value)
    );
    this.el.inspSubtitle.addEventListener("input", () =>
      this.actions.editField("subtitle", this.el.inspSubtitle.value)
    );
    this.el.inspBody.addEventListener("input", () =>
      this.actions.editField("body", this.el.inspBody.value)
    );
    this.el.inspImage.addEventListener("input", () =>
      this.actions.editField("image", this.el.inspImage.value)
    );
    this.el.layoutRadios.forEach((radio) => {
      radio.addEventListener("change", () => {
        if (radio.checked) this.actions.setLayout(radio.value);
      });
    });
    this.el.dirButtons.forEach((button) => {
      button.addEventListener("click", () => this.actions.setDir(button.dataset.dir));
    });
    this.el.themeRadios.forEach((radio) => {
      radio.addEventListener("change", () => {
        if (radio.checked) this.actions.setTheme(radio.value);
      });
    });
    this.el.notesInput.addEventListener("input", () =>
      this.actions.editNotes(this.el.notesInput.value)
    );
    this.el.inspNotes.addEventListener("input", () =>
      this.actions.editNotes(this.el.inspNotes.value)
    );
    this.el.notesToggle.addEventListener("click", () => this.toggleNotes());
    document.addEventListener("keydown", (event) => this.onDocumentKeyDown(event));
  }

  toggleNotes() {
    const open = this.shell.dataset.notes === "open";
    this.shell.dataset.notes = open ? "closed" : "open";
    this.renderChrome();
  }

  onFilmstripKeyDown(event) {
    const option = event.target.closest('[role="option"]');
    if (!option) return;
    const index = Number(option.dataset.index);
    const count = this.model.slides.length;
    const rtl = window.getComputedStyle(this.el.filmstrip).direction === "rtl";
    if (event.altKey && event.key.startsWith("Arrow")) {
      event.preventDefault();
      if (this.locked) return;
      const forward =
        event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight");
      this.focusId = option.dataset.slideId;
      this.actions.move(index, forward ? 1 : -1);
      return;
    }
    let next = null;
    switch (event.key) {
      case "ArrowDown":
        next = Math.min(index + 1, count - 1);
        break;
      case "ArrowUp":
        next = Math.max(index - 1, 0);
        break;
      case "ArrowRight":
        next = Math.min(index + (rtl ? -1 : 1), count - 1);
        break;
      case "ArrowLeft":
        next = Math.max(index + (rtl ? 1 : -1), 0);
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = count - 1;
        break;
      case "Enter":
        event.preventDefault();
        this.actions.focusStage();
        return;
      case "Delete":
        event.preventDefault();
        this.actions.requestDelete();
        return;
      default:
        return;
    }
    event.preventDefault();
    this.focusId = this.model.slides[next].id;
    this.actions.selectByIndex(next);
  }

  onDragStart(event) {
    const item = event.target.closest('[role="option"]');
    if (!item || this.locked) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", item.dataset.slideId);
  }

  onDragOver(event) {
    const item = event.target.closest('[role="option"]');
    if (!item) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    this.clearDropMarks();
    item.dataset.drop = "true";
  }

  onDragLeave(event) {
    const item = event.target.closest('[role="option"]');
    if (item) delete item.dataset.drop;
  }

  onDrop(event) {
    const item = event.target.closest('[role="option"]');
    if (!item) return;
    event.preventDefault();
    const draggedId = event.dataTransfer.getData("text/plain");
    const from = this.model.indexOf(draggedId);
    const target = Number(item.dataset.index);
    this.clearDropMarks();
    if (from < 0) return;
    const insertAt = from < target ? target - 1 : target;
    this.focusId = draggedId;
    this.actions.moveTo(draggedId, insertAt);
  }

  clearDropMarks() {
    this.el.filmstrip.querySelectorAll("[data-drop]").forEach((item) => {
      delete item.dataset.drop;
    });
  }

  onDocumentKeyDown(event) {
    const editable = event.target.closest("input, textarea, select, [contenteditable='true']");
    const modifier = event.metaKey || event.ctrlKey;
    if (modifier && event.key.toLowerCase() === "z" && !editable) {
      event.preventDefault();
      if (event.shiftKey) this.actions.redo();
      else this.actions.undo();
      return;
    }
    if (modifier && event.key.toLowerCase() === "s") {
      event.preventDefault();
      this.actions.save();
      return;
    }
    if (editable) return;
    if (event.key === "PageDown") {
      event.preventDefault();
      const next = Math.min(this.model.selectedIndex + 1, this.model.slides.length - 1);
      this.actions.selectByIndex(next);
    } else if (event.key === "PageUp") {
      event.preventDefault();
      this.actions.selectByIndex(Math.max(this.model.selectedIndex - 1, 0));
    }
  }

  // ---- role ---------------------------------------------------------------
  setLocked(locked) {
    this.locked = locked;
    this.el.inspector
      .querySelectorAll(".tabpanel input, .tabpanel textarea, .tabpanel select, .tabpanel button")
      .forEach((control) => {
        control.disabled = locked;
      });
    [this.el.add, this.el.duplicate, this.el.up, this.el.down, this.el.delete].forEach(
      (button) => {
        button.disabled = locked;
      }
    );
    this.el.notesInput.disabled = locked;
    this.renderFilmstrip();
    this.renderStage();
    this.renderChrome();
  }

  setSaveState(state, savedAt = null) {
    this.saveState = state;
    this.savedAt = savedAt;
    this.renderChrome();
  }
}
