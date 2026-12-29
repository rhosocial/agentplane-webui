// demo/chat/scenarios/cad/drawing.js
// The CAD drawing model of the Copilot scenario: layers, the typed entity
// union, the undoable version history and the selection set. Geometry stays
// in drawing units (millimetres) until a formatter turns it into text; the
// plans themselves are data (plans/*.json), shared with the scenario backend.

export const CAD_GRID_STEP = 10;

export class CadGeometry {
  static distance(a, b) {
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  static move(point, dx, dy) {
    return { x: point.x + dx, y: point.y + dy };
  }

  static midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  static polylineLength(points, closed = false) {
    let total = 0;
    for (let index = 1; index < points.length; index += 1) {
      total += CadGeometry.distance(points[index - 1], points[index]);
    }
    if (closed && points.length > 2) {
      total += CadGeometry.distance(points[points.length - 1], points[0]);
    }
    return total;
  }

  static pointsSize(points) {
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    return {
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    };
  }

  // Counter-clockwise sweep of an arc, always in (0, 2π].
  static sweep(startAngle, endAngle) {
    const full = Math.PI * 2;
    const delta = (((endAngle - startAngle) % full) + full) % full;
    return delta === 0 ? full : delta;
  }

  static arcLength(radius, startAngle, endAngle) {
    return radius * CadGeometry.sweep(startAngle, endAngle);
  }

  static arcPoint(center, radius, angle) {
    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
  }
}

// Numbers are formatted for reading, never for geometry: coordinates always
// use the Latin numbering system so a drawing stays legible in every locale.
export class CadUnits {
  constructor(language = "en", symbol = "mm") {
    this.language = language;
    this.symbol = symbol;
  }

  setLanguage(language) {
    this.language = language;
    return this;
  }

  number(value, digits = 1) {
    return new Intl.NumberFormat(this.language, {
      numberingSystem: "latn",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  }

  integer(value) {
    return new Intl.NumberFormat(this.language, {
      numberingSystem: "latn",
      maximumFractionDigits: 0,
    }).format(value);
  }

  point(point) {
    return `(${this.number(point.x)}, ${this.number(point.y)})`;
  }

  length(value) {
    return `${this.number(value)} ${this.symbol}`;
  }

  // Dimension text drops the decimal when the value is a whole millimetre,
  // which keeps the dense chains around a plan readable.
  measure(value) {
    const rounded = Math.round(value);
    const text = Math.abs(value - rounded) < 0.05 ? this.integer(value) : this.number(value);
    return `${text} ${this.symbol}`;
  }

  angle(radians) {
    return `${this.number((radians * 180) / Math.PI)}°`;
  }

  percent(ratio) {
    return new Intl.NumberFormat(this.language, {
      style: "percent",
      maximumFractionDigits: 0,
    }).format(ratio);
  }
}

export class CadSelection {
  constructor() {
    this.ids = new Set();
    this.anchorId = null;
    this.listeners = new Set();
  }

  get size() {
    return this.ids.size;
  }

  has(id) {
    return this.ids.has(id);
  }

  list() {
    return Array.from(this.ids);
  }

  set(ids, { anchorId = null, mode = "replace" } = {}) {
    const unique = Array.from(new Set(ids));
    if (mode === "replace") this.ids = new Set(unique);
    else if (mode === "add") unique.forEach((id) => this.ids.add(id));
    else if (mode === "toggle") {
      unique.forEach((id) => {
        if (this.ids.has(id)) this.ids.delete(id);
        else this.ids.add(id);
      });
    }
    this.anchorId = anchorId !== null ? anchorId : unique[unique.length - 1] || null;
    this.notify();
    return this;
  }

  clear() {
    if (!this.ids.size && this.anchorId === null) return this;
    this.ids.clear();
    this.anchorId = null;
    this.notify();
    return this;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.listeners.forEach((listener) => listener(this));
  }
}

export class CadDrawing {
  constructor(drawingDocument) {
    this.document = structuredClone(drawingDocument);
    this.undoStack = [];
    this.gestureOpen = false;
  }

  // The document shown when the plan cannot be loaded: the shell stays usable.
  static empty() {
    return { id: "plan-a", version: 1, units: "mm", layers: [], entities: [] };
  }

  get version() {
    return this.document.version;
  }

  get layers() {
    return this.document.layers;
  }

  get entities() {
    return this.document.entities;
  }

  entity(id) {
    return this.document.entities.find((item) => item.id === id) || null;
  }

  layer(id) {
    return this.document.layers.find((item) => item.id === id) || null;
  }

  layerOf(entity) {
    return this.layer(entity.layerId);
  }

  isVisible(entity) {
    const layer = this.layerOf(entity);
    return !layer || layer.visible;
  }

  isLocked(entity) {
    const layer = this.layerOf(entity);
    return Boolean(layer && layer.locked);
  }

  isSelectable(entity) {
    return this.isVisible(entity) && !this.isLocked(entity);
  }

  selectableEntities() {
    return this.document.entities.filter((entity) => this.isSelectable(entity));
  }

  entityCount(layerId) {
    return this.document.entities.filter((entity) => entity.layerId === layerId).length;
  }

  bounds() {
    const points = [];
    this.document.entities.forEach((entity) => {
      CadDrawing.entityBounds(entity, this).forEach((point) => points.push(point));
    });
    if (!points.length) return null;
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  }

  static entityBounds(entity, drawing) {
    switch (entity.kind) {
      case "line":
        return [entity.a, entity.b];
      case "polyline":
        return entity.points;
      case "text":
        return [entity.position];
      case "arc":
      case "circle": {
        const radius = entity.radius;
        return [
          { x: entity.center.x - radius, y: entity.center.y - radius },
          { x: entity.center.x + radius, y: entity.center.y + radius },
        ];
      }
      case "dimension": {
        const geometry = CadDrawing.dimensionGeometry(entity, drawing);
        return geometry ? [geometry.a, geometry.b, geometry.lineA, geometry.lineB] : [];
      }
      default:
        return [];
    }
  }

  // A linear dimension measures two points. They come either from the entity
  // itself (a and b, as the apartment plan stores them) or from the endpoints
  // of a referenced line; the offset puts the dimension line to one side.
  static dimensionGeometry(entity, drawing) {
    let a = entity.a || null;
    let b = entity.b || null;
    if (!a || !b) {
      const reference = drawing.entity(entity.refs[0]);
      if (!reference || reference.kind !== "line") return null;
      a = reference.a;
      b = reference.b;
    }
    const length = CadGeometry.distance(a, b);
    if (length === 0) return null;
    const direction = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const normal = { x: -direction.y, y: direction.x };
    const offset = entity.offset || 0;
    return {
      a,
      b,
      lineA: { x: a.x + normal.x * offset, y: a.y + normal.y * offset },
      lineB: { x: b.x + normal.x * offset, y: b.y + normal.y * offset },
      value: length,
    };
  }

  snapshot() {
    return { document: structuredClone(this.document), gestureOpen: this.gestureOpen };
  }

  apply(operations) {
    const snapshot = this.snapshot();
    operations.forEach((operation) => this.applyOperation(operation));
    this.document.version += 1;
    this.undoStack.push(snapshot);
    this.gestureOpen = false;
    return this.document.version;
  }

  applyOperation(operation) {
    if (operation.op === "add") {
      this.document.entities.push(structuredClone(operation.entity));
    } else if (operation.op === "update") {
      const entity = this.entity(operation.id);
      if (entity) Object.assign(entity, structuredClone(operation.patch));
    } else if (operation.op === "remove") {
      this.document.entities = this.document.entities.filter(
        (entity) => entity.id !== operation.id
      );
    }
  }

  updateLayer(id, patch) {
    const layer = this.layer(id);
    if (!layer) return;
    this.undoStack.push(this.snapshot());
    Object.assign(layer, patch);
    this.gestureOpen = false;
  }

  undo() {
    const snapshot = this.undoStack.pop();
    if (!snapshot) return null;
    this.document = snapshot.document;
    this.gestureOpen = false;
    return this.document.version;
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  // One nudge gesture is one undo step and one version bump, however many
  // arrow presses it takes; endGesture closes it on blur or selection change.
  transform(ids, dx, dy) {
    const targets = ids
      .map((id) => this.entity(id))
      .filter((entity) => entity && entity.kind !== "dimension");
    if (!targets.length) return false;
    if (!this.gestureOpen) {
      this.undoStack.push(this.snapshot());
      this.gestureOpen = true;
      this.document.version += 1;
    }
    targets.forEach((entity) => CadDrawing.translate(entity, dx, dy));
    return true;
  }

  static translate(entity, dx, dy) {
    if (entity.kind === "line") {
      entity.a = CadGeometry.move(entity.a, dx, dy);
      entity.b = CadGeometry.move(entity.b, dx, dy);
    } else if (entity.kind === "polyline") {
      entity.points = entity.points.map((point) => CadGeometry.move(point, dx, dy));
    } else if (entity.kind === "arc" || entity.kind === "circle") {
      entity.center = CadGeometry.move(entity.center, dx, dy);
    } else if (entity.kind === "text") {
      entity.position = CadGeometry.move(entity.position, dx, dy);
    }
  }

  endGesture() {
    this.gestureOpen = false;
  }
}

export class CadProposal {
  constructor({ id, baseVersion, operations }) {
    this.id = id;
    this.baseVersion = baseVersion;
    this.operations = operations;
    this.state = "pending";
    this.appliedVersion = null;
  }

  get pending() {
    return this.state === "pending";
  }

  // The scripted edit works on any of the demo plans: it adjusts the radius
  // of a door swing and moves a dimension line, preferring selected entities.
  // The values toggle so the demo stays useful after an apply and an undo.
  static demo(drawing, selectionIds = []) {
    const operations = [];
    const selected = selectionIds
      .map((id) => drawing.entity(id))
      .filter((entity) => entity !== null);
    const arc =
      selected.find((entity) => entity.kind === "arc") ||
      drawing.entities.find((entity) => entity.kind === "arc");
    if (arc) {
      operations.push({
        op: "update",
        id: arc.id,
        patch: { radius: Math.round(arc.radius) === 900 ? 1000 : 900 },
      });
    }
    const dimension =
      selected.find((entity) => entity.kind === "dimension") ||
      drawing.entities.find((entity) => entity.kind === "dimension");
    if (dimension) {
      operations.push({
        op: "update",
        id: dimension.id,
        patch: { offset: dimension.offset === 800 ? 1000 : 800 },
      });
    }
    return operations;
  }
}

export class CadEntityView {
  constructor(entity, drawing, units, i18n) {
    this.entity = entity;
    this.drawing = drawing;
    this.units = units;
    this.i18n = i18n;
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  get id() {
    return this.entity.id;
  }

  get layer() {
    return this.drawing.layerOf(this.entity);
  }

  get layerName() {
    return this.layer ? this.t(this.layer.nameKey) : this.entity.layerId;
  }

  get kindLabel() {
    return this.t(`cad.entity.${this.entity.kind}`);
  }

  get label() {
    if (this.entity.kind !== "text") return "";
    const name = this.t(this.entity.textKey);
    if (this.entity.area === null || this.entity.area === undefined) return name;
    return `${name} ${this.areaText(this.entity.area)}`;
  }

  areaText(area) {
    return `${this.units.number(area)} ${this.t("cad.unit.sqm")}`;
  }

  get selectable() {
    return this.drawing.isSelectable(this.entity);
  }

  get locked() {
    return this.drawing.isLocked(this.entity);
  }

  get hidden() {
    return !this.drawing.isVisible(this.entity);
  }

  get length() {
    const entity = this.entity;
    if (entity.kind === "line") return CadGeometry.distance(entity.a, entity.b);
    if (entity.kind === "polyline") return CadGeometry.polylineLength(entity.points, entity.closed);
    if (entity.kind === "arc") {
      return CadGeometry.arcLength(entity.radius, entity.startAngle, entity.endAngle);
    }
    if (entity.kind === "circle") return Math.PI * 2 * entity.radius;
    if (entity.kind === "dimension") {
      const geometry = CadDrawing.dimensionGeometry(entity, this.drawing);
      return geometry ? geometry.value : 0;
    }
    return 0;
  }

  get summary() {
    const entity = this.entity;
    switch (entity.kind) {
      case "line":
        return `${this.units.point(entity.a)} → ${this.units.point(entity.b)}`;
      case "polyline": {
        const size = CadGeometry.pointsSize(entity.points);
        return this.t("cad.summary.polyline", {
          points: this.units.integer(entity.points.length),
          state: this.t(entity.closed ? "cad.summary.closed" : "cad.summary.open"),
          width: this.units.length(size.width),
          height: this.units.length(size.height),
        });
      }
      case "text":
        return this.label;
      case "arc":
        return `R ${this.units.number(entity.radius)} · ${this.units.angle(
          CadGeometry.sweep(entity.startAngle, entity.endAngle)
        )}`;
      case "dimension":
        return this.units.length(this.length);
      default:
        return this.t("cad.entity.unsupported");
    }
  }

  get fields() {
    const entity = this.entity;
    const fields = [
      { labelKey: "cad.inspector.id", value: entity.id, numeric: true },
      { labelKey: "cad.inspector.kind", value: this.kindLabel },
      { labelKey: "cad.inspector.layer", value: this.layerName },
    ];
    if (entity.kind === "line") {
      fields.push(
        { labelKey: "cad.inspector.start", value: this.units.point(entity.a), numeric: true },
        { labelKey: "cad.inspector.end", value: this.units.point(entity.b), numeric: true },
        { labelKey: "cad.inspector.length", value: this.units.length(this.length), numeric: true }
      );
    } else if (entity.kind === "polyline") {
      const size = CadGeometry.pointsSize(entity.points);
      fields.push(
        {
          labelKey: "cad.inspector.points",
          value: this.units.integer(entity.points.length),
          numeric: true,
        },
        {
          labelKey: "cad.inspector.closed",
          value: this.t(entity.closed ? "cad.yes" : "cad.no"),
        },
        {
          labelKey: "cad.inspector.size",
          value: `${this.units.length(size.width)} × ${this.units.length(size.height)}`,
          numeric: true,
        },
        { labelKey: "cad.inspector.length", value: this.units.length(this.length), numeric: true }
      );
    } else if (entity.kind === "text") {
      fields.push(
        { labelKey: "cad.inspector.text", value: this.t(entity.textKey) },
        {
          labelKey: "cad.inspector.position",
          value: this.units.point(entity.position),
          numeric: true,
        },
        { labelKey: "cad.inspector.height", value: this.units.length(entity.height), numeric: true }
      );
      if (entity.area !== null && entity.area !== undefined) {
        fields.push({
          labelKey: "cad.inspector.area",
          value: this.areaText(entity.area),
          numeric: true,
        });
      }
    } else if (entity.kind === "arc") {
      fields.push(
        { labelKey: "cad.inspector.center", value: this.units.point(entity.center), numeric: true },
        {
          labelKey: "cad.inspector.radius",
          value: this.units.length(entity.radius),
          numeric: true,
        },
        {
          labelKey: "cad.inspector.angle",
          value: this.units.angle(CadGeometry.sweep(entity.startAngle, entity.endAngle)),
          numeric: true,
        },
        {
          labelKey: "cad.inspector.arcLength",
          value: this.units.length(this.length),
          numeric: true,
        }
      );
    } else if (entity.kind === "dimension") {
      fields.push(
        { labelKey: "cad.inspector.value", value: this.units.length(this.length), numeric: true },
        {
          labelKey: "cad.inspector.offset",
          value: this.units.length(entity.offset || 0),
          numeric: true,
        }
      );
      if (entity.refs.length) {
        fields.push({
          labelKey: "cad.inspector.refs",
          value: entity.refs.join(", "),
          numeric: true,
        });
      }
    }
    return fields;
  }

  get measurements() {
    const entity = this.entity;
    if (entity.kind === "line" || entity.kind === "polyline") {
      return [{ labelKey: "cad.measure.length", value: this.units.length(this.length) }];
    }
    if (entity.kind === "arc") {
      return [
        { labelKey: "cad.measure.radius", value: this.units.length(entity.radius) },
        {
          labelKey: "cad.measure.angle",
          value: this.units.angle(CadGeometry.sweep(entity.startAngle, entity.endAngle)),
        },
        { labelKey: "cad.measure.arcLength", value: this.units.length(this.length) },
      ];
    }
    if (entity.kind === "dimension") {
      return [{ labelKey: "cad.measure.value", value: this.units.length(this.length) }];
    }
    return [];
  }

  get explanation() {
    const entity = this.entity;
    if (entity.kind === "line") {
      return {
        key: "cad.chat.explain.line",
        params: {
          id: entity.id,
          layer: this.layerName,
          a: this.units.point(entity.a),
          b: this.units.point(entity.b),
          length: this.units.length(this.length),
        },
      };
    }
    if (entity.kind === "polyline") {
      return {
        key: "cad.chat.explain.polyline",
        params: {
          id: entity.id,
          layer: this.layerName,
          points: this.units.integer(entity.points.length),
          state: this.t(entity.closed ? "cad.summary.closed" : "cad.summary.open"),
        },
      };
    }
    if (entity.kind === "text") {
      return {
        key: "cad.chat.explain.text",
        params: { id: entity.id, layer: this.layerName, text: this.label },
      };
    }
    if (entity.kind === "arc") {
      return {
        key: "cad.chat.explain.arc",
        params: {
          id: entity.id,
          layer: this.layerName,
          center: this.units.point(entity.center),
          radius: this.units.length(entity.radius),
          angle: this.units.angle(CadGeometry.sweep(entity.startAngle, entity.endAngle)),
        },
      };
    }
    if (entity.kind === "dimension") {
      return {
        key: "cad.chat.explain.dimension",
        params: {
          id: entity.id,
          layer: this.layerName,
          value: this.units.length(this.length),
        },
      };
    }
    return { key: "cad.chat.explain.unsupported", params: { id: entity.id } };
  }

  get handles() {
    const entity = this.entity;
    if (entity.kind === "line") return [entity.a, entity.b];
    if (entity.kind === "polyline") return entity.points;
    if (entity.kind === "text") return [entity.position];
    if (entity.kind === "arc") {
      return [
        entity.center,
        CadGeometry.arcPoint(entity.center, entity.radius, entity.startAngle),
        CadGeometry.arcPoint(entity.center, entity.radius, entity.endAngle),
      ];
    }
    if (entity.kind === "dimension") {
      const geometry = CadDrawing.dimensionGeometry(entity, this.drawing);
      return geometry ? [geometry.lineA, geometry.lineB] : [];
    }
    return [];
  }
}
