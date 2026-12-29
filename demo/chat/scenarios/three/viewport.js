// demo/chat/scenarios/three/viewport.js
// The work-surface preview for the 3D Copilot demo. No three.js is vendored on
// this machine, so the scene is painted with the Canvas 2D API using an
// isometric projection: the camera orbit, light intensity, material colour and
// particle drift all come from the store and the timeline.
//
// The canvas is decoration only (aria-hidden in the markup). Everything it
// shows is also available from the scene tree, the inspector and the text
// description, and snapshots carry alt text generated from the typed summary.

export class Viewport {
  //: The six faces of a unit box, as signed corner offsets plus a normal.
  static BOX_FACES = [
    { normal: [0, 1, 0], corners: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
    { normal: [0, -1, 0], corners: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
    { normal: [1, 0, 0], corners: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
    { normal: [-1, 0, 0], corners: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
    { normal: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
    { normal: [0, 0, -1], corners: [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]] },
  ];

  static LIGHT_DIRECTION = [0.4, 0.85, 0.5];

  static rgb(hex) {
    const value = String(hex || "#888888").trim();
    if (value.startsWith("#")) {
      const digits = value.slice(1);
      const full =
        digits.length === 3
          ? digits
              .split("")
              .map((letter) => letter + letter)
              .join("")
          : digits;
      const number = Number.parseInt(full, 16) || 0x888888;
      return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
    }
    const match = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
    if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
    return [136, 136, 136];
  }

  static shade(hex, factor, alpha = 1) {
    const [red, green, blue] = Viewport.rgb(hex);
    const clamp = (value) => Math.max(0, Math.min(255, Math.round(value)));
    const parts = [clamp(red * factor), clamp(green * factor), clamp(blue * factor)];
    return `rgba(${parts.join(", ")}, ${alpha})`;
  }

  static rotate(point, orbit) {
    const angle = (orbit * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return [point[0] * cos - point[2] * sin, point[1], point[0] * sin + point[2] * cos];
  }

  constructor({ canvas, store, getView = () => ({ orbit: 32, lightScale: 1, drift: 0 }) }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.store = store;
    this.getView = getView;
    this.frame = null;
    this.width = 0;
    this.height = 0;
    this.orbitOffset = 0;
    this.zoom = 1;
    this.turntableAngle = 0;
    this.turntableFrame = null;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.store.subscribe(() => this.render());
    if (typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(canvas);
    }
    if (typeof MutationObserver !== "undefined") {
      this.themeObserver = new MutationObserver(() => this.render());
      this.themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "data-scheme", "data-font"],
      });
    }
    this.resize();
  }

  // ---- sizing -------------------------------------------------------------
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.min(8192, Math.max(1, Math.round(rect.width)));
    this.height = Math.min(8192, Math.max(1, Math.round(rect.height)));
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * ratio);
    this.canvas.height = Math.round(this.height * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.render();
  }

  render() {
    if (this.frame !== null) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = null;
      this.draw();
    });
  }

  // ---- shared interaction surface -----------------------------------------
  //: The WebGL viewport implements the same methods, so the page's keyboard
  //: and turntable controls do not care which renderer is active.
  setTurntable(enabled) {
    if (this.turntableFrame !== null) {
      window.cancelAnimationFrame(this.turntableFrame);
      this.turntableFrame = null;
    }
    if (!enabled || this.reducedMotion.matches) return;
    const spin = () => {
      this.turntableAngle = (this.turntableAngle + 0.5) % 360;
      this.render();
      this.turntableFrame = window.requestAnimationFrame(spin);
    };
    this.turntableFrame = window.requestAnimationFrame(spin);
  }

  orbit(delta) {
    this.orbitOffset += delta;
    this.render();
  }

  zoom(factor) {
    this.zoom = Math.max(0.4, Math.min(3, this.zoom * factor));
    this.render();
  }

  resetView() {
    this.orbitOffset = 0;
    this.zoom = 1;
    this.render();
  }

  frameRoom(room) {
    const extent = room ? Math.max(room.width || 4, room.depth || 4) : 4;
    this.zoom = Math.max(0.5, Math.min(1.8, 4 / extent));
    this.render();
  }

  draw() {
    if (!this.width || !this.height) return;
    const view = this.getView();
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.paint(this.ctx, this.width, this.height, this.tokens(), view, { highlight: true });
  }

  tokens() {
    const style = window.getComputedStyle(this.canvas);
    const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    return {
      bg: read("--bg", "#101418"),
      surface: read("--surface", "#1a2029"),
      border: read("--border", "#2a3340"),
      text: read("--text", "#e7ecf3"),
      muted: read("--muted", "#98a2b3"),
      accent: read("--accent", "#7aa2ff"),
      ok: read("--ok", "#7bd39a"),
      warn: read("--warn", "#e0b341"),
    };
  }

  // ---- painting -----------------------------------------------------------
  paint(ctx, width, height, tokens, view, { highlight = true } = {}) {
    const scale = Math.min(width, height) * 0.155 * this.zoom;
    const centre = { x: width / 2, y: height * 0.65 };
    const orbit = (view.orbit || 0) + this.orbitOffset + this.turntableAngle;
    const project = (point) => {
      const [x, y, z] = Viewport.rotate(point, orbit);
      return { x: centre.x + x * scale, y: centre.y - y * scale + z * scale * 0.45, depth: z };
    };

    const background = ctx.createLinearGradient(0, 0, 0, height);
    background.addColorStop(0, tokens.surface);
    background.addColorStop(1, tokens.bg);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    this.drawGrid(ctx, project, tokens);

    const lights = this.store.lights();
    const lightScale = (view.lightScale ?? 1) * (lights.length ? lights[0].light.intensity : 1);
    const glow = this.store.enabledEffect("glow") || this.store.enabledEffect("bloom");
    const outline = this.store.enabledEffect("outline");
    const glowStrength = glow ? Number(glow.params.strength ?? 0.6) : 0;

    const items = this.store
      .renderables()
      .map((node) => ({ node, depth: project(node.transform.position).depth }))
      .sort((left, right) => left.depth - right.depth);

    items.forEach(({ node }) => {
      const material = this.store.materialOf(node.id);
      const selected = highlight && this.store.selection.id === node.id;
      if (selected) this.drawSelection(ctx, project, node, tokens);
      const options = {
        material,
        lightScale,
        tokens,
        glowStrength,
        outline: Boolean(outline),
        selected,
        orbit,
      };
      if (node.kind === "particles") this.drawParticles(ctx, project, node, options, view);
      else if (node.geometry === "sphere") this.drawSphere(ctx, project, node, options);
      else this.drawBox(ctx, project, node, options);
    });

    const noise = this.store.enabledEffect("noise");
    if (noise) this.drawNoise(ctx, width, height, tokens);
  }

  drawGrid(ctx, project, tokens) {
    ctx.save();
    ctx.strokeStyle = Viewport.shade(tokens.border, 1, 0.85);
    ctx.lineWidth = 1;
    for (let line = -4; line <= 4; line += 1) {
      const across = [
        [line, 0, -4],
        [line, 0, 4],
      ];
      const along = [
        [-4, 0, line],
        [4, 0, line],
      ];
      [across, along].forEach((segment) => {
        const start = project(segment[0]);
        const end = project(segment[1]);
        ctx.globalAlpha = line === 0 ? 0.8 : 0.35;
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  drawSelection(ctx, project, node, tokens) {
    const [x, , z] = node.transform.position;
    const base = project([x, 0.02, z]);
    ctx.save();
    ctx.strokeStyle = tokens.accent;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, 34, 13, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawBox(
    ctx,
    project,
    node,
    { material, lightScale, tokens, glowStrength, outline, selected, orbit }
  ) {
    const [px, py, pz] = node.transform.position;
    const [sx, sy, sz] = node.transform.scale;
    const colour = material ? material.color : tokens.accent;
    const light = Viewport.rotate(Viewport.LIGHT_DIRECTION, orbit);
    const faces = Viewport.BOX_FACES.map((face) => {
      const points = face.corners.map((corner) =>
        project([
          px + corner[0] * sx * 0.55,
          py + corner[1] * sy * 0.55,
          pz + corner[2] * sz * 0.55,
        ])
      );
      const depth = points.reduce((total, point) => total + point.depth, 0) / points.length;
      const normal = Viewport.rotate(face.normal, orbit);
      const diffuse = Math.max(
        0,
        normal[0] * light[0] + normal[1] * light[1] + normal[2] * light[2]
      );
      return { points, depth, diffuse };
    }).sort((left, right) => left.depth - right.depth);

    ctx.save();
    faces.forEach(({ points, diffuse }) => {
      const brightness = (0.42 + 0.58 * diffuse) * (0.55 + 0.45 * Math.min(lightScale, 1.6));
      ctx.beginPath();
      points.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.closePath();
      if (glowStrength) {
        ctx.shadowColor = colour;
        ctx.shadowBlur = 16 * glowStrength;
      }
      ctx.fillStyle = Viewport.shade(colour, brightness);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = outline || selected ? tokens.accent : Viewport.shade(colour, 0.45);
      ctx.lineWidth = selected ? 2 : 1;
      ctx.stroke();
    });
    ctx.restore();
  }

  drawSphere(
    ctx,
    project,
    node,
    { material, lightScale, tokens, glowStrength, outline, selected }
  ) {
    const centre = project(node.transform.position);
    const [sx, sy] = node.transform.scale;
    const radius = Math.max(10, Math.min(this.width, this.height) * 0.155 * 0.5 * Math.max(sx, sy));
    const colour = material ? material.color : tokens.accent;
    ctx.save();
    if (glowStrength) {
      ctx.shadowColor = colour;
      ctx.shadowBlur = 20 * glowStrength;
    }
    const gradient = ctx.createRadialGradient(
      centre.x - radius * 0.35,
      centre.y - radius * 0.4,
      radius * 0.1,
      centre.x,
      centre.y,
      radius
    );
    const lift = 0.6 + 0.4 * Math.min(lightScale, 1.6);
    gradient.addColorStop(0, Viewport.shade(colour, 1.5 * lift));
    gradient.addColorStop(0.55, Viewport.shade(colour, 0.95 * lift));
    gradient.addColorStop(1, Viewport.shade(colour, 0.4));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (outline || selected) {
      ctx.strokeStyle = tokens.accent;
      ctx.lineWidth = selected ? 2 : 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawParticles(ctx, project, node, { material, glowStrength, tokens }, view) {
    const colour = material ? material.color : tokens.warn;
    const count = node.count || 20;
    const drift = view.drift || 0;
    const [px, py, pz] = node.transform.position;
    ctx.save();
    ctx.fillStyle = colour;
    if (glowStrength) {
      ctx.shadowColor = colour;
      ctx.shadowBlur = 10 * glowStrength;
    }
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2 + drift;
      const radius = 0.55 + ((index * 37) % 10) / 22;
      const lift = 0.1 + ((index * 13) % 12) / 14;
      const point = project([
        px + Math.cos(angle) * radius,
        py + lift,
        pz + Math.sin(angle) * radius,
      ]);
      const size = 1.4 + ((index * 7) % 5) / 3;
      ctx.globalAlpha = 0.55 + ((index * 11) % 5) / 10;
      ctx.beginPath();
      ctx.arc(point.x, point.y, size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawNoise(ctx, width, height, tokens) {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    ctx.save();
    ctx.fillStyle = Viewport.shade(tokens.muted, 1, 0.18);
    for (let index = 0; index < 180; index += 1) {
      ctx.fillRect(Math.floor(random() * width), Math.floor(random() * height), 1.5, 1.5);
    }
    ctx.restore();
  }

  // ---- snapshot -----------------------------------------------------------
  snapshot() {
    if (!this.width || !this.height) return null;
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(this.width * scale);
    canvas.height = Math.round(this.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    this.paint(ctx, this.width, this.height, this.tokens(), this.getView(), {
      highlight: false,
    });
    return canvas.toDataURL("image/png");
  }
}
