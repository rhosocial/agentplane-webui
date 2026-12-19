// demo/chat/scenarios/cad/viewport.js
// The SVG viewport of the CAD Copilot: grid, entities, selection handles and
// the dashed ghost of a proposed edit. The SVG is decorative (aria-hidden);
// the entity list is its accessible equivalent. The drawing never mirrors in
// RTL: x grows to the right and y grows upward, and the arrow keys keep that
// spatial meaning.

import { CadDrawing, CadEntityView, CadGeometry, CAD_GRID_STEP } from "./drawing.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export class CadViewport {
  // 1 mm = 4 px at 100 %; the HUD shows the zoom relative to this reference.
  static BASE_SCALE = 4;

  constructor({ app, host, svg, toolbar }) {
    this.app = app;
    this.host = host;
    this.svg = svg;
    this.toolbar = toolbar;
    this.scale = CadViewport.BASE_SCALE;
    this.translateX = 40;
    this.translateY = 40;
    this.width = 0;
    this.height = 0;
    this.ghost = null;
    this.manual = false;
    this.minScale = 0.01;
    this.maxScale = 40;
    this.fitScale = CadViewport.BASE_SCALE;
    this.observer = new ResizeObserver(() => this.resize());
  }

  mount() {
    this.resize();
    this.fit();
    this.bindToolbar();
    this.host.addEventListener("keydown", (event) => this.onKeyDown(event));
    this.observer.observe(this.host);
  }

  resize() {
    const rect = this.host.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width));
    this.height = Math.max(1, Math.round(rect.height));
    if (!this.manual) this.fit();
    else this.render();
  }

  // ---- projection ---------------------------------------------------------
  project(point) {
    return {
      x: this.translateX + point.x * this.scale,
      y: this.translateY - point.y * this.scale,
    };
  }

  unproject(screen) {
    return {
      x: (screen.x - this.translateX) / this.scale,
      y: (this.translateY - screen.y) / this.scale,
    };
  }

  // ---- view state ---------------------------------------------------------
  fit() {
    const bounds = this.app.drawing.bounds();
    if (!bounds || this.width < 2 || this.height < 2) return;
    const margin = 36;
    const scaleX = (this.width - margin * 2) / Math.max(bounds.width, 1);
    const scaleY = (this.height - margin * 2) / Math.max(bounds.height, 1);
    this.scale = Math.min(Math.max(Math.min(scaleX, scaleY), this.minScale), this.maxScale);
    this.fitScale = this.scale;
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    this.translateX = this.width / 2 - centerX * this.scale;
    this.translateY = this.height / 2 + centerY * this.scale;
    this.manual = false;
    this.render();
    this.notifyChange();
  }

  zoom(factor) {
    const center = { x: this.width / 2, y: this.height / 2 };
    const before = this.unproject(center);
    this.scale = Math.min(Math.max(this.scale * factor, this.minScale), this.maxScale);
    this.translateX = center.x - before.x * this.scale;
    this.translateY = center.y + before.y * this.scale;
    this.manual = true;
    this.render();
    this.notifyChange();
  }

  pan(dx, dy) {
    this.translateX += dx;
    this.translateY += dy;
    this.manual = true;
    this.render();
    this.notifyChange();
  }

  notifyChange() {
    if (this.app.viewportChanged) this.app.viewportChanged();
  }

  get zoomRatio() {
    return this.scale / (this.fitScale || CadViewport.BASE_SCALE);
  }

  // ---- ghost of a proposal ------------------------------------------------
  setGhost(operations) {
    this.ghost = operations;
    this.render();
  }

  clearGhost() {
    this.ghost = null;
    this.render();
  }

  // ---- rendering ----------------------------------------------------------
  svgElement(tag, attributes = {}, className = null) {
    const node = document.createElementNS(SVG_NS, tag);
    if (className) node.setAttribute("class", className);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
    return node;
  }

  render() {
    if (!this.width || !this.height) return;
    this.svg.setAttribute("viewBox", `0 0 ${this.width} ${this.height}`);
    this.svg.replaceChildren(
      this.renderBackground(),
      this.renderGrid(),
      this.renderAxes(),
      this.renderEntities(),
      this.renderGhost(),
      this.renderSelection()
    );
  }

  renderBackground() {
    const rect = this.svgElement(
      "rect",
      { x: 0, y: 0, width: this.width, height: this.height },
      "cad-background"
    );
    rect.addEventListener("click", () => this.app.select([]));
    return rect;
  }

  // The grid keeps a readable screen spacing at any zoom: the smallest
  // round millimetre step whose minor lines are at least 6 px apart.
  gridStep() {
    const steps = [10, 50, 100, 500, 1000, 5000, 10000];
    return steps.find((step) => step * this.scale >= 6) || steps[steps.length - 1];
  }

  renderGrid() {
    const group = this.svgElement("g", {}, "cad-grid");
    const minor = this.svgElement("g", {}, "cad-grid__minor");
    const major = this.svgElement("g", {}, "cad-grid__major");
    const step = this.gridStep() * this.scale;
    this.gridLines(step, minor);
    this.gridLines(step * 5, major);
    group.append(minor, major);
    return group;
  }

  gridLines(step, group) {
    const startX = ((this.translateX % step) + step) % step;
    for (let x = startX; x <= this.width; x += step) {
      group.append(this.svgElement("line", { x1: x, y1: 0, x2: x, y2: this.height }));
    }
    const startY = ((this.translateY % step) + step) % step;
    for (let y = startY; y <= this.height; y += step) {
      group.append(this.svgElement("line", { x1: 0, y1: y, x2: this.width, y2: y }));
    }
  }

  renderAxes() {
    const group = this.svgElement("g", {}, "cad-axes");
    const origin = this.project({ x: 0, y: 0 });
    if (origin.y >= 0 && origin.y <= this.height) {
      group.append(
        this.svgElement(
          "line",
          { x1: 0, y1: origin.y, x2: this.width, y2: origin.y },
          "cad-axis cad-axis--x"
        )
      );
    }
    if (origin.x >= 0 && origin.x <= this.width) {
      group.append(
        this.svgElement(
          "line",
          { x1: origin.x, y1: 0, x2: origin.x, y2: this.height },
          "cad-axis cad-axis--y"
        )
      );
    }
    return group;
  }

  renderEntities() {
    const group = this.svgElement("g", {}, "cad-entities");
    this.app.drawing.entities.forEach((entity) => {
      if (this.app.drawing.isVisible(entity)) group.append(this.entityNode(entity));
    });
    return group;
  }

  entityNode(entity, { ghost = false } = {}) {
    const layer = this.app.drawing.layerOf(entity);
    const group = this.svgElement(
      "g",
      {},
      ghost ? "cad-entity cad-entity--ghost" : "cad-entity"
    );
    group.dataset.layer = entity.layerId;
    group.dataset.kind = entity.kind;
    group.style.setProperty(
      "--cad-entity-color",
      `var(--cad-${layer ? layer.colorId : "layer-4"})`
    );
    if (!ghost) {
      group.dataset.entityId = entity.id;
      group.dataset.selected = String(this.app.selection.has(entity.id));
    }
    const shape = this.shape(entity);
    if (shape) group.append(shape);
    if (!ghost && this.app.drawing.isSelectable(entity)) {
      const hit = this.hitShape(entity);
      if (hit) group.append(hit);
      group.addEventListener("click", (event) => this.onEntityClick(event, entity));
    }
    return group;
  }

  shape(entity) {
    if (entity.kind === "line") {
      const a = this.project(entity.a);
      const b = this.project(entity.b);
      return this.svgElement("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, "cad-shape");
    }
    if (entity.kind === "polyline") {
      const points = entity.points
        .map((point) => this.project(point))
        .map((screen) => `${screen.x},${screen.y}`)
        .join(" ");
      return this.svgElement(
        entity.closed ? "polygon" : "polyline",
        { points },
        "cad-shape"
      );
    }
    if (entity.kind === "arc") {
      const center = this.project(entity.center);
      return this.svgElement(
        "path",
        {
          d: this.arcPath(
            center,
            entity.radius * this.scale,
            entity.startAngle,
            entity.endAngle
          ),
        },
        "cad-shape"
      );
    }
    if (entity.kind === "circle") {
      const center = this.project(entity.center);
      return this.svgElement(
        "circle",
        { cx: center.x, cy: center.y, r: entity.radius * this.scale },
        "cad-shape"
      );
    }
    if (entity.kind === "text") return this.textShape(entity);
    if (entity.kind === "dimension") return this.dimensionShape(entity);
    return null;
  }

  // Labels keep a screen-readable size: they scale with the drawing but stay
  // between 9 and 18 px, so the plan reads at fit zoom and at detail zoom.
  fontSize(entity) {
    return Math.min(Math.max(entity.height * this.scale, 9), 18);
  }

  textShape(entity) {
    const position = this.project(entity.position);
    const node = this.svgElement(
      "text",
      {
        x: position.x,
        y: position.y,
        "text-anchor": "middle",
        "dominant-baseline": "central",
      },
      "cad-label"
    );
    node.style.fontSize = `${this.fontSize(entity)}px`;
    const name = this.svgElement("tspan", { x: position.x }, "cad-label__name");
    name.textContent = this.app.t(entity.textKey);
    node.append(name);
    if (entity.area !== null && entity.area !== undefined) {
      const area = this.svgElement(
        "tspan",
        { x: position.x, dy: "1.15em" },
        "cad-label__area"
      );
      area.textContent = this.app.entityView(entity.id).areaText(entity.area);
      node.append(area);
    }
    return node;
  }

  arcPath(center, radius, startAngle, endAngle) {
    const sweep = CadGeometry.sweep(startAngle, endAngle);
    const large = sweep > Math.PI ? 1 : 0;
    const start = {
      x: center.x + radius * Math.cos(startAngle),
      y: center.y - radius * Math.sin(startAngle),
    };
    const end = {
      x: center.x + radius * Math.cos(endAngle),
      y: center.y - radius * Math.sin(endAngle),
    };
    return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${large} 0 ${end.x} ${end.y}`;
  }

  dimensionShape(entity) {
    const geometry = CadDrawing.dimensionGeometry(entity, this.app.drawing);
    if (!geometry) return null;
    const group = this.svgElement("g", {}, "cad-dimension");
    const a = this.project(geometry.a);
    const b = this.project(geometry.b);
    const lineA = this.project(geometry.lineA);
    const lineB = this.project(geometry.lineB);

    [this.extension(a, lineA), this.extension(b, lineB)].forEach((attrs) => {
      group.append(this.svgElement("line", attrs, "cad-dimension__extension"));
    });
    group.append(
      this.svgElement(
        "line",
        { x1: lineA.x, y1: lineA.y, x2: lineB.x, y2: lineB.y },
        "cad-dimension__line"
      )
    );

    const direction = this.unit(lineA, lineB);
    group.append(
      this.svgElement("path", { d: this.arrow(lineA, direction) }, "cad-dimension__arrow")
    );
    group.append(
      this.svgElement(
        "path",
        { d: this.arrow(lineB, { x: -direction.x, y: -direction.y }) },
        "cad-dimension__arrow"
      )
    );

    const mid = this.midpoint(lineA, lineB);
    const side = entity.offset >= 0 ? -1 : 1;
    // Level of detail: a crowded chain keeps its lines and drops its text.
    if (Math.hypot(lineB.x - lineA.x, lineB.y - lineA.y) < 64) return group;
    const text = this.svgElement(
      "text",
      { x: mid.x, y: mid.y + side * 15, "text-anchor": "middle" },
      "cad-dimension__text"
    );
    text.textContent = this.app.units.measure(geometry.value);
    group.append(text);
    return group;
  }

  extension(from, to) {
    const direction = this.unit(from, to);
    return {
      x1: from.x + direction.x * 2,
      y1: from.y + direction.y * 2,
      x2: to.x + direction.x * 6,
      y2: to.y + direction.y * 6,
    };
  }

  unit(a, b) {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  }

  midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  arrow(tip, direction) {
    const normal = { x: -direction.y, y: direction.x };
    const base = { x: tip.x - direction.x * 8, y: tip.y - direction.y * 8 };
    return [
      `M ${tip.x} ${tip.y}`,
      `L ${base.x + normal.x * 3} ${base.y + normal.y * 3}`,
      `L ${base.x - normal.x * 3} ${base.y - normal.y * 3}`,
      "Z",
    ].join(" ");
  }

  hitShape(entity) {
    if (entity.kind === "line") {
      const a = this.project(entity.a);
      const b = this.project(entity.b);
      return this.svgElement(
        "line",
        { x1: a.x, y1: a.y, x2: b.x, y2: b.y },
        "cad-hit"
      );
    }
    if (entity.kind === "polyline") {
      const points = entity.points
        .map((point) => this.project(point))
        .map((screen) => `${screen.x},${screen.y}`)
        .join(" ");
      return this.svgElement(entity.closed ? "polygon" : "polyline", { points }, "cad-hit");
    }
    if (entity.kind === "arc") {
      const center = this.project(entity.center);
      return this.svgElement(
        "path",
        {
          d: this.arcPath(
            center,
            entity.radius * this.scale,
            entity.startAngle,
            entity.endAngle
          ),
        },
        "cad-hit"
      );
    }
    if (entity.kind === "circle") {
      const center = this.project(entity.center);
      return this.svgElement(
        "circle",
        { cx: center.x, cy: center.y, r: entity.radius * this.scale },
        "cad-hit"
      );
    }
    if (entity.kind === "text") {
      const position = this.project(entity.position);
      const size = this.fontSize(entity);
      const width = Math.max(this.app.t(entity.textKey).length * size * 0.7, size);
      return this.svgElement(
        "rect",
        {
          x: position.x - width / 2,
          y: position.y - size,
          width,
          height: size * 2,
        },
        "cad-hit cad-hit--text"
      );
    }
    if (entity.kind === "dimension") {
      const geometry = CadDrawing.dimensionGeometry(entity, this.app.drawing);
      if (!geometry) return null;
      const lineA = this.project(geometry.lineA);
      const lineB = this.project(geometry.lineB);
      return this.svgElement(
        "line",
        { x1: lineA.x, y1: lineA.y, x2: lineB.x, y2: lineB.y },
        "cad-hit"
      );
    }
    return null;
  }

  renderGhost() {
    const group = this.svgElement("g", {}, "cad-ghost");
    if (!this.ghost) return group;
    this.ghost.forEach((operation) => {
      const entity = this.ghostEntity(operation);
      if (!entity) return;
      const layer = this.app.drawing.layerOf(entity);
      if (layer && !layer.visible) return;
      group.append(this.entityNode(entity, { ghost: true }));
    });
    return group;
  }

  ghostEntity(operation) {
    if (operation.op === "add") return operation.entity;
    if (operation.op === "update") {
      const current = this.app.drawing.entity(operation.id);
      if (current) return { ...structuredClone(current), ...operation.patch };
    }
    return null;
  }

  renderSelection() {
    const group = this.svgElement("g", {}, "cad-selection");
    this.app.selection.list().forEach((id) => {
      const entity = this.app.drawing.entity(id);
      if (!entity) return;
      if (entity.kind !== "dimension" && entity.kind !== "text") {
        const halo = this.shape(entity);
        if (halo) {
          halo.setAttribute("class", "cad-selection-shape");
          group.append(halo);
        }
      }
      const view = this.entityView(entity);
      view.handles.forEach((point) => {
        const screen = this.project(point);
        group.append(
          this.svgElement(
            "circle",
            { cx: screen.x, cy: screen.y, r: 4 },
            "cad-handle"
          )
        );
      });
    });
    return group;
  }

  entityView(entity) {
    return new CadEntityView(entity, this.app.drawing, this.app.units, this.app.i18n);
  }

  // ---- interaction --------------------------------------------------------
  onEntityClick(event, entity) {
    event.stopPropagation();
    const mode = event.shiftKey
      ? "add"
      : event.ctrlKey || event.metaKey
        ? "toggle"
        : "replace";
    this.app.select([entity.id], mode);
  }

  onKeyDown(event) {
    const step = event.shiftKey ? CAD_GRID_STEP : 1;
    // Spatial semantics stay unflipped under RTL: right is +x, up is +y.
    const moves = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (moves[event.key]) {
      event.preventDefault();
      this.nudge(moves[event.key][0], moves[event.key][1]);
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      this.zoom(1.25);
      this.announceZoom();
    } else if (event.key === "-") {
      event.preventDefault();
      this.zoom(0.8);
      this.announceZoom();
    } else if (event.key === "Escape") {
      this.app.drawing.endGesture();
      this.app.selection.clear();
    }
  }

  nudge(dx, dy) {
    const ids = this.app.selection.list();
    if (!ids.length) {
      this.app.announce("cad.announce.noSelection");
      return;
    }
    if (!this.app.canEdit()) {
      this.app.announce("cad.chat.reviewOnly");
      return;
    }
    if (!this.app.drawing.transform(ids, dx, dy)) {
      this.app.announce("cad.announce.noSelection");
      return;
    }
    this.app.announce("cad.announce.nudge", {
      count: ids.length,
      dx: this.app.units.length(dx),
      dy: this.app.units.length(dy),
    });
    this.app.refreshDrawing();
  }

  announceZoom() {
    this.app.announce("cad.announce.zoom", {
      percent: this.app.units.percent(this.zoomRatio),
    });
  }

  bindToolbar() {
    if (!this.toolbar) return;
    this.toolbar.querySelectorAll("[data-view-action]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.viewAction;
        if (action === "zoom-in") {
          this.zoom(1.25);
          this.announceZoom();
        } else if (action === "zoom-out") {
          this.zoom(0.8);
          this.announceZoom();
        } else if (action === "fit") {
          this.fit();
          this.announceZoom();
        } else if (action === "pan-left") {
          this.pan(-40, 0);
          this.app.announce("cad.announce.pan");
        } else if (action === "pan-right") {
          this.pan(40, 0);
          this.app.announce("cad.announce.pan");
        } else if (action === "pan-up") {
          this.pan(0, -40);
          this.app.announce("cad.announce.pan");
        } else if (action === "pan-down") {
          this.pan(0, 40);
          this.app.announce("cad.announce.pan");
        }
      });
    });
  }
}
