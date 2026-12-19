// demo/chat/scenarios/cad/plan-generator.js
// Turns a structured plan (rooms, walls with openings, columns, dimension
// chains, north arrow) into the entity document the page draws. Pure data in,
// pure data out: no DOM, no fetch. The format is documented in PLAN_FORMAT.md;
// the generated plans/*.json stay the contract with the page and the backend.
//
//   const result = new CadPlanGenerator(plan).generate();
//   result.project  // the payload the page loads
//   result.warnings // plausibility findings of the source description

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;

export class CadPlanGenerator {
  static FORMAT = "tessera.cad-plan/1";

  static LAYERS = [
    { id: "walls", nameKey: "cad.layer.walls", colorId: "layer-1" },
    { id: "columns", nameKey: "cad.layer.columns", colorId: "layer-2" },
    { id: "doors", nameKey: "cad.layer.doors", colorId: "layer-3" },
    { id: "windows", nameKey: "cad.layer.windows", colorId: "layer-4" },
    { id: "dimensions", nameKey: "cad.layer.dimensions", colorId: "layer-5" },
    { id: "labels", nameKey: "cad.layer.labels", colorId: "layer-6" },
  ];

  constructor(plan) {
    this.plan = plan;
    this.warnings = [];
  }

  generate() {
    if (this.plan.format !== CadPlanGenerator.FORMAT) {
      throw new Error(`unknown plan format: ${this.plan.format}`);
    }
    if (!Array.isArray(this.plan.floors) || !this.plan.floors.length) {
      throw new Error("a plan needs at least one floor");
    }
    const floors = this.plan.floors.map((floor) => ({
      id: floor.id,
      nameKey: floor.nameKey,
      document: new FloorBuilder(this, floor).build(),
    }));
    return {
      project: { id: this.plan.id, nameKey: this.plan.nameKey, floors },
      warnings: this.warnings,
    };
  }

  warn(message) {
    this.warnings.push(message);
  }
}

class FloorBuilder {
  constructor(generator, floor) {
    this.generator = generator;
    this.floor = floor;
    this.entities = [];
    this.walls = Array.isArray(floor.walls) ? floor.walls : [];
  }

  build() {
    this.walls.forEach((wall) => this.validateWall(wall));
    this.walls.forEach((wall) => this.drawWall(wall));
    (this.floor.shell ? [this.floor.shell] : []).forEach((shell) => this.drawShell(shell));
    (this.floor.columns || []).forEach((column) => this.drawColumn(column));
    (this.floor.rooms || []).forEach((room) => this.validateRoom(room));
    (this.floor.rooms || []).forEach((room) => this.drawRoomLabel(room));
    (this.floor.dimensionChains || []).forEach((chain) => this.drawChain(chain));
    if (this.floor.north) this.drawNorth(this.floor.north);
    return {
      id:
        this.floor.id === "main"
          ? this.generator.plan.id
          : `${this.generator.plan.id}-${this.floor.id}`,
      version: 1,
      units: "mm",
      layers: CadPlanGenerator.LAYERS.map((layer) => ({ ...layer, visible: true, locked: false })),
      entities: this.entities,
    };
  }

  // ---- entity primitives --------------------------------------------------
  add(entity) {
    this.entities.push(entity);
    return entity;
  }

  line(id, layerId, ax, ay, bx, by) {
    return this.add({ kind: "line", id, layerId, a: { x: ax, y: ay }, b: { x: bx, y: by } });
  }

  rect(id, layerId, x1, y1, x2, y2) {
    return this.add({
      kind: "polyline",
      id,
      layerId,
      points: [
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x2, y: y2 },
        { x: x1, y: y2 },
      ],
      closed: true,
    });
  }

  arc(id, layerId, cx, cy, radius, startAngle, endAngle) {
    return this.add({
      kind: "arc",
      id,
      layerId,
      center: { x: cx, y: cy },
      radius,
      startAngle,
      endAngle,
    });
  }

  text(id, x, y, textKey, height, area = null) {
    return this.add({
      kind: "text",
      id,
      layerId: "labels",
      position: { x, y },
      textKey,
      height,
      area,
    });
  }

  polyline(id, layerId, points, closed = false) {
    return this.add({ kind: "polyline", id, layerId, points, closed });
  }

  // ---- walls and openings -------------------------------------------------
  static length(wall) {
    return Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  }

  static unit(wall) {
    const length = FloorBuilder.length(wall);
    return { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
  }

  validateWall(wall) {
    const length = FloorBuilder.length(wall);
    if (length <= 0) throw new Error(`wall ${wall.id}: zero length`);
    if (!(wall.thickness > 0)) throw new Error(`wall ${wall.id}: thickness must be positive`);
    const openings = wall.openings || [];
    openings.forEach((opening, index) => {
      if (!(opening.width > 0)) throw new Error(`wall ${wall.id}: opening ${index} has no width`);
      if (opening.offset < 0 || opening.offset + opening.width > length + 1) {
        throw new Error(`wall ${wall.id}: opening ${index} does not fit the wall`);
      }
      if (opening.kind === "door" && !["start", "end"].includes(opening.hinge)) {
        throw new Error(`wall ${wall.id}: door ${index} needs a hinge of start or end`);
      }
      if (opening.kind === "door" && !["left", "right"].includes(opening.swing)) {
        throw new Error(`wall ${wall.id}: door ${index} needs a swing of left or right`);
      }
    });
    const sorted = [...openings].sort((a, b) => a.offset - b.offset);
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index].offset < sorted[index - 1].offset + sorted[index - 1].width) {
        const spans = sorted.map((item) => `${item.id}@${item.offset}+${item.width}`).join(" ");
        throw new Error(`wall ${wall.id}: openings overlap (${spans})`);
      }
    }
  }

  drawWall(wall) {
    const length = FloorBuilder.length(wall);
    const unit = FloorBuilder.unit(wall);
    const normal = { x: -unit.y, y: unit.x };
    const thickness = wall.thickness;
    const at = (distance, side = 0) => ({
      x: wall.start.x + unit.x * distance + normal.x * side,
      y: wall.start.y + unit.y * distance + normal.y * side,
    });
    const openings = [...(wall.openings || [])].sort((a, b) => a.offset - b.offset);
    let cursor = 0;
    let index = 1;
    const solid = (from, to) => {
      const a = at(from, -thickness / 2);
      const b = at(to, -thickness / 2);
      const c = at(to, thickness / 2);
      const d = at(from, thickness / 2);
      this.polyline(`${wall.id}-${index++}`, "walls", [a, b, c, d], true);
    };
    openings.forEach((opening) => {
      if (opening.offset > cursor) solid(cursor, opening.offset);
      cursor = opening.offset + opening.width;
      this.drawOpening(wall, opening, at, unit, normal, thickness);
    });
    if (cursor < length) solid(cursor, length);
    this.checkConnections(wall);
  }

  drawOpening(wall, opening, at, unit, normal, thickness) {
    const id = `${wall.id}-${opening.id || opening.kind}`;
    const start = at(opening.offset);
    const end = at(opening.offset + opening.width);
    if (opening.kind === "window") {
      [0.25, 0.5, 0.75].forEach((ratio, index) => {
        const a = at(opening.offset, -thickness / 2 + thickness * ratio);
        const b = at(opening.offset + opening.width, -thickness / 2 + thickness * ratio);
        this.line(`${id}-glass-${index + 1}`, "windows", a.x, a.y, b.x, b.y);
      });
    } else if (opening.kind === "door") {
      const hinge = opening.hinge === "end" ? end : start;
      const other = opening.hinge === "end" ? start : end;
      const side = opening.swing === "left" ? 1 : -1;
      const swing = { x: normal.x * side, y: normal.y * side };
      this.drawDoor(id, hinge, other, swing);
    } else if (opening.kind === "sliding") {
      const middle = (opening.offset + opening.offset + opening.width) / 2;
      const a1 = at(opening.offset, -thickness / 4);
      const b1 = at(middle + 100, -thickness / 4);
      const a2 = at(middle - 100, thickness / 4);
      const b2 = at(opening.offset + opening.width, thickness / 4);
      this.line(`${id}-panel-1`, "doors", a1.x, a1.y, b1.x, b1.y);
      this.line(`${id}-panel-2`, "doors", a2.x, a2.y, b2.x, b2.y);
    }
  }

  drawDoor(id, hinge, other, swing) {
    const radius = Math.hypot(other.x - hinge.x, other.y - hinge.y);
    const unit = { x: (other.x - hinge.x) / radius, y: (other.y - hinge.y) / radius };
    const leaf = { x: hinge.x + swing.x * radius, y: hinge.y + swing.y * radius };
    this.line(`${id}-leaf`, "doors", hinge.x, hinge.y, leaf.x, leaf.y);
    let start = Math.atan2(unit.y, unit.x);
    let end = Math.atan2(swing.y, swing.x);
    const sweep = (((end - start) % TAU) + TAU) % TAU;
    if (Math.abs(sweep - HALF_PI) > 1e-6) [start, end] = [end, start];
    this.arc(`${id}-swing`, "doors", hinge.x, hinge.y, radius, start, end);
  }

  // Every wall end should land on, or meet, another wall. A freestanding
  // wall (a screen inside a room) is deliberate and exempt.
  checkConnections(wall) {
    if (wall.freestanding) return;
    const tolerance = 60;
    const shell = this.floor.shell;
    const onShell = (point) => {
      if (!shell) return false;
      const radius = FloorBuilder.ovalRadius(point, shell);
      return radius > 0.9 && radius < 1.05;
    };
    const touches = (point) =>
      this.walls.some((other) => {
        if (other === wall) return false;
        return FloorBuilder.distanceToSegment(point, other.start, other.end) <= tolerance;
      }) || onShell(point);
    const loose = [wall.start, wall.end].filter((point) => !touches(point));
    if (loose.length) {
      const where = loose.map((point) => `${Math.round(point.x)},${Math.round(point.y)}`).join(" ");
      this.generator.warn(`wall ${wall.id}: not connected at ${where}`);
    }
  }

  static distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy || 1;
    const raw = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
    const t = Math.max(0, Math.min(1, raw));
    return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
  }

  // ---- oval shell ---------------------------------------------------------
  drawShell(shell) {
    if (shell.kind !== "superellipse") throw new Error(`unknown shell kind: ${shell.kind}`);
    const { a, b, thickness, exponent = 2.1, segments = 96 } = shell;
    const outer = [];
    const inner = [];
    for (let index = 0; index < segments; index += 1) {
      const angle = (index / segments) * 360;
      outer.push(FloorBuilder.ovalPoint(a, b, angle, exponent));
      inner.push(FloorBuilder.ovalPoint(a - thickness, b - thickness, angle, exponent));
    }
    this.polyline("shell-outer", "walls", outer, true);
    this.polyline("shell-inner", "walls", inner, true);
    (shell.windows || []).forEach((window, index) => {
      [0.25, 0.5, 0.75].forEach((ratio, lineIndex) => {
        const points = [];
        for (let angle = window.from; angle <= window.to; angle += 2) {
          const outside = FloorBuilder.ovalPoint(a, b, angle, exponent);
          const inside = FloorBuilder.ovalPoint(a - thickness, b - thickness, angle, exponent);
          points.push({
            x: outside.x + (inside.x - outside.x) * ratio,
            y: outside.y + (inside.y - outside.y) * ratio,
          });
        }
        this.polyline(`window-shell-${index + 1}-${lineIndex + 1}`, "windows", points);
      });
    });
  }

  static ovalPoint(a, b, degrees, exponent) {
    const angle = (degrees * Math.PI) / 180;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const power = 2 / exponent;
    return {
      x: Math.sign(cosine) * Math.abs(cosine) ** power * a,
      y: Math.sign(sine) * Math.abs(sine) ** power * b,
    };
  }

  // ---- columns, rooms, chains, north --------------------------------------
  drawColumn(column) {
    const size = column.size || 400;
    this.rect(
      column.id,
      "columns",
      column.center.x - size / 2,
      column.center.y - size / 2,
      column.center.x + size / 2,
      column.center.y + size / 2
    );
  }

  static polygonArea(points) {
    let total = 0;
    for (let index = 0; index < points.length; index += 1) {
      const a = points[index];
      const b = points[(index + 1) % points.length];
      total += a.x * b.y - b.x * a.y;
    }
    return Math.abs(total) / 2;
  }

  static centroid(points) {
    const x = points.reduce((sum, item) => sum + item.x, 0) / points.length;
    const y = points.reduce((sum, item) => sum + item.y, 0) / points.length;
    return { x, y };
  }

  static inside(points, point) {
    let result = false;
    for (let index = 0, previous = points.length - 1; index < points.length; previous = index++) {
      const a = points[index];
      const b = points[previous];
      if (
        a.y > point.y !== b.y > point.y &&
        point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
      ) {
        result = !result;
      }
    }
    return result;
  }

  validateRoom(room) {
    if (!Array.isArray(room.polygon) || room.polygon.length < 3) {
      throw new Error(`room ${room.id}: a polygon needs at least three points`);
    }
    if (room.open) return;
    // Enclosure: every part of the boundary must touch a wall or the shell.
    const shell = this.floor.shell;
    for (let index = 0; index < room.polygon.length; index += 1) {
      const a = room.polygon[index];
      const b = room.polygon[(index + 1) % room.polygon.length];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 500));
      for (let step = 0; step <= steps; step += 1) {
        const sample = {
          x: a.x + ((b.x - a.x) * step) / steps,
          y: a.y + ((b.y - a.y) * step) / steps,
        };
        const nearWall = this.walls.some(
          (wall) => FloorBuilder.distanceToSegment(sample, wall.start, wall.end) <= 200
        );
        const nearShell =
          shell &&
          FloorBuilder.ovalRadius(sample, shell) > 0.9 &&
          FloorBuilder.ovalRadius(sample, shell) < 1.05;
        if (!nearWall && !nearShell) {
          const where = `${Math.round(sample.x)},${Math.round(sample.y)}`;
          this.generator.warn(`room ${room.id}: boundary not enclosed near ${where}`);
          return;
        }
      }
    }
  }

  static ovalRadius(point, shell) {
    const { a, b, exponent = 2.1 } = shell;
    const sum = (Math.abs(point.x) / a) ** exponent + (Math.abs(point.y) / b) ** exponent;
    return sum ** (1 / exponent);
  }

  drawRoomLabel(room) {
    const area = room.area ?? FloorBuilder.polygonArea(room.polygon) / 1e6;
    const center = FloorBuilder.centroid(room.polygon);
    const xs = room.polygon.map((item) => item.x);
    const ys = room.polygon.map((item) => item.y);
    const position = FloorBuilder.inside(room.polygon, center)
      ? center
      : { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    const height = room.labelHeight || Math.min(420, Math.max(160, Math.sqrt(area) * 48));
    this.text(`label-${room.id}`, position.x, position.y, room.nameKey, height, area);
  }

  drawChain(chain) {
    let position = chain.axis === "x" ? chain.origin.x : chain.origin.y;
    const direction = chain.direction || 1;
    chain.values.forEach((value, index) => {
      const id = `${chain.id}-${index + 1}`;
      if (chain.axis === "x") {
        this.add({
          kind: "dimension",
          id,
          layerId: "dimensions",
          dimKind: "linear",
          refs: [],
          a: { x: position, y: chain.origin.y },
          b: { x: position + value, y: chain.origin.y },
          offset: chain.offset || 0,
        });
      } else {
        this.add({
          kind: "dimension",
          id,
          layerId: "dimensions",
          dimKind: "linear",
          refs: [],
          a: { x: chain.origin.x, y: position },
          b: { x: chain.origin.x, y: position + direction * value },
          offset: chain.offset || 0,
        });
      }
      position += value * (chain.axis === "x" ? 1 : direction);
    });
  }

  drawNorth(north) {
    const size = north.size || 320;
    this.add({
      kind: "circle",
      id: "north-ring",
      layerId: "labels",
      center: { x: north.x, y: north.y },
      radius: size,
    });
    this.polyline(
      "north-arrow",
      "labels",
      [
        { x: north.x, y: north.y + size * 0.95 },
        { x: north.x - size * 0.3, y: north.y - size * 0.5 },
        { x: north.x, y: north.y - size * 0.15 },
        { x: north.x + size * 0.3, y: north.y - size * 0.5 },
      ],
      true
    );
    this.text("north-label", north.x, north.y + size * 1.7, "cad.label.north", size * 0.7);
  }
}
