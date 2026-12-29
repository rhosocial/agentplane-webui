// demo/chat/scenarios/three/scene-store.js
// The scene document behind the 3D Copilot demo: nodes, materials, the effect
// stack, the current selection and the version counter. It owns no DOM and no
// rendering; the viewport, the inspector, the tree and the chat subscribe to
// its changes.
//
// Two version chains exist, as in the design: editing marks the document dirty
// and only a commit (from the editor or from an applied chat proposal) bumps
// the scene version.

export class SceneStore {
  static clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  // ---- demo document -------------------------------------------------------
  static initialDocument() {
    const identity = () => ({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
    return {
      nodes: [
        {
          id: "studio",
          kind: "group",
          nameKey: "threejs.node.studio",
          parentId: null,
          visible: true,
          locked: false,
          transform: identity(),
          children: ["cube", "sphere", "particles"],
        },
        {
          id: "cube",
          kind: "mesh",
          geometry: "box",
          nameKey: "threejs.node.cube",
          parentId: "studio",
          visible: true,
          locked: false,
          materialId: "mat-frost",
          transform: {
            position: [-1.1, 0.6, 0],
            rotation: [0, 18, 0],
            scale: [1, 1, 1],
          },
        },
        {
          id: "sphere",
          kind: "mesh",
          geometry: "sphere",
          nameKey: "threejs.node.sphere",
          parentId: "studio",
          visible: true,
          locked: false,
          materialId: "mat-coral",
          transform: {
            position: [1.05, 0.55, -0.35],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          },
        },
        {
          id: "particles",
          kind: "particles",
          nameKey: "threejs.node.particles",
          parentId: "studio",
          visible: true,
          locked: false,
          count: 26,
          materialId: "mat-glow",
          transform: {
            position: [0.1, 0.15, 1.15],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          },
        },
        {
          id: "key-light",
          kind: "light",
          nameKey: "threejs.node.keyLight",
          parentId: null,
          visible: true,
          locked: false,
          light: { type: "directional", color: "#ffe9c4", intensity: 1.2 },
          transform: {
            position: [-2.4, 3.2, 2.1],
            rotation: [-40, -20, 0],
            scale: [1, 1, 1],
          },
        },
        {
          id: "rim-light",
          kind: "light",
          nameKey: "threejs.node.rimLight",
          parentId: null,
          visible: true,
          locked: false,
          light: { type: "point", color: "#9db8ff", intensity: 0.7 },
          transform: {
            position: [2.6, 1.8, -2.2],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          },
        },
        {
          id: "camera",
          kind: "camera",
          nameKey: "threejs.node.camera",
          parentId: null,
          visible: true,
          locked: false,
          camera: { fov: 45 },
          transform: {
            position: [4.2, 2.3, 4.2],
            rotation: [18, 45, 0],
            scale: [1, 1, 1],
          },
        },
      ],
      materials: [
        {
          id: "mat-frost",
          nameKey: "threejs.material.frost",
          color: "#7aa2ff",
          roughness: 0.35,
          metalness: 0.1,
        },
        {
          id: "mat-coral",
          nameKey: "threejs.material.coral",
          color: "#ff8a80",
          roughness: 0.55,
          metalness: 0.05,
        },
        {
          id: "mat-glow",
          nameKey: "threejs.material.emissive",
          color: "#ffd166",
          roughness: 0.3,
          metalness: 0,
        },
      ],
      effects: [
        { id: "fx-bloom", kind: "bloom", enabled: true, params: { strength: 0.6 } },
        { id: "fx-outline", kind: "outline", enabled: false, params: { width: 1.5 } },
      ],
    };
  }

  static defaultSelection() {
    return { kind: "node", id: "cube" };
  }

  constructor({ version = 12 } = {}) {
    const document = SceneStore.initialDocument();
    this.nodes = document.nodes;
    this.materials = document.materials;
    this.effects = document.effects;
    this.selection = SceneStore.defaultSelection();
    this.version = version;
    this.dirty = false;
    this.listeners = new Set();
    this.effectCounter = this.effects.length;
    this.projectId = null;
    this.room = null;
    this.states = new Map();
  }

  // ---- projects -----------------------------------------------------------
  //: One project holds its own document, version chain and selection; the
  //: active one is mirrored on the store so every consumer keeps reading
  //: nodes/materials/effects/version without knowing about projects.
  static firstSelectable(document) {
    const nodes = document && Array.isArray(document.nodes) ? document.nodes : [];
    const node =
      nodes.find((item) => item.kind === "mesh" && item.modelId) ||
      nodes.find((item) => item.kind !== "group") ||
      nodes[0];
    return node ? { kind: "node", id: node.id } : SceneStore.defaultSelection();
  }

  registerProject(id, document, version = 12) {
    if (typeof id !== "string" || !id) return false;
    if (!document || !Array.isArray(document.nodes) || !Array.isArray(document.materials)) {
      return false;
    }
    const validNodes = document.nodes.every(
      (node) => node && typeof node.id === "string" && node.transform
    );
    if (!validNodes) return false;
    this.states.set(id, {
      nodes: SceneStore.clone(document.nodes),
      materials: SceneStore.clone(document.materials),
      effects: Array.isArray(document.effects) ? SceneStore.clone(document.effects) : [],
      selection: SceneStore.firstSelectable(document),
      version: Number.isInteger(version) && version > 0 ? version : 12,
      dirty: false,
      effectCounter: Array.isArray(document.effects) ? document.effects.length : 0,
      room: document.room || null,
    });
    return true;
  }

  openProject(id) {
    if (!this.states.has(id) || id === this.projectId) return false;
    this.persist();
    const state = this.states.get(id);
    this.projectId = id;
    this.nodes = state.nodes;
    this.materials = state.materials;
    this.effects = state.effects;
    this.selection = state.selection;
    this.version = state.version;
    this.dirty = state.dirty;
    this.effectCounter = state.effectCounter;
    this.room = state.room;
    this.notify("project");
    return true;
  }

  //: Writes the active view back into its project before another one opens.
  persist() {
    if (!this.projectId) return;
    const state = this.states.get(this.projectId);
    if (!state) return;
    state.nodes = this.nodes;
    state.materials = this.materials;
    state.effects = this.effects;
    state.selection = this.selection;
    state.version = this.version;
    state.dirty = this.dirty;
    state.effectCounter = this.effectCounter;
    state.room = this.room;
  }

  projectIds() {
    return [...this.states.keys()];
  }

  roomOf(id = this.projectId) {
    const state = this.states.get(id);
    return state ? state.room : null;
  }

  // ---- subscription -------------------------------------------------------
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(reason = "change") {
    this.listeners.forEach((listener) => listener(this, reason));
  }

  // ---- hydration ----------------------------------------------------------
  //: Replaces the document with one served by the mock backend. It is
  //: deliberately conservative: a malformed document, or one that arrives
  //: after local edits, is ignored and the local document stays.
  hydrate(document, version = null) {
    if (this.dirty) return false;
    if (!document || !Array.isArray(document.nodes) || !Array.isArray(document.materials)) {
      return false;
    }
    const validNodes = document.nodes.every(
      (node) => node && typeof node.id === "string" && node.transform
    );
    if (!validNodes) return false;
    this.nodes = SceneStore.clone(document.nodes);
    this.materials = SceneStore.clone(document.materials);
    this.effects = Array.isArray(document.effects) ? SceneStore.clone(document.effects) : [];
    this.effectCounter = Math.max(this.effectCounter, this.effects.length);
    if (Number.isInteger(version) && version > 0) this.version = version;
    if (!this.node(this.selection.id)) this.selection = SceneStore.defaultSelection();
    this.notify("hydrate");
    return true;
  }

  // ---- reads --------------------------------------------------------------
  node(id) {
    return this.nodes.find((item) => item.id === id) || null;
  }

  roots() {
    return this.nodes.filter((item) => item.parentId === null);
  }

  material(id) {
    return this.materials.find((item) => item.id === id) || null;
  }

  materialOf(nodeId) {
    const node = this.node(nodeId);
    return node && node.materialId ? this.material(node.materialId) : null;
  }

  selectedNode() {
    return this.selection.kind === "node" ? this.node(this.selection.id) : null;
  }

  effect(id) {
    return this.effects.find((item) => item.id === id) || null;
  }

  enabledEffect(kind) {
    return this.effects.find((item) => item.kind === kind && item.enabled) || null;
  }

  lights() {
    return this.nodes.filter((item) => item.kind === "light" && this.isVisible(item));
  }

  isVisible(node) {
    let current = node;
    while (current) {
      if (!current.visible) return false;
      current = current.parentId ? this.node(current.parentId) : null;
    }
    return true;
  }

  renderables() {
    return this.nodes.filter(
      (item) => this.isVisible(item) && (item.kind === "mesh" || item.kind === "particles")
    );
  }

  // ---- selection ----------------------------------------------------------
  select(id) {
    if (!this.node(id)) return;
    this.selection = { kind: "node", id };
    this.notify("selection");
  }

  cycleSelection(delta) {
    const rows = this.nodes.filter((item) => item.kind !== "group");
    const index = rows.findIndex((item) => item.id === this.selection.id);
    const next = (index + delta + rows.length) % rows.length;
    this.select(rows[next].id);
  }

  // ---- edits --------------------------------------------------------------
  static writePath(target, path, value) {
    const parts = path.split(".");
    let cursor = target;
    for (let index = 0; index < parts.length - 1; index += 1) cursor = cursor[parts[index]];
    cursor[parts[parts.length - 1]] = value;
  }

  static readPath(target, path) {
    return path.split(".").reduce((value, key) => (value == null ? value : value[key]), target);
  }

  setNodeValue(id, path, value) {
    const node = this.node(id);
    if (!node || node.locked) return;
    SceneStore.writePath(node, path, value);
    this.dirty = true;
    this.notify("edit");
  }

  setMaterialValue(id, key, value) {
    const material = this.material(id);
    if (!material) return;
    material[key] = value;
    this.dirty = true;
    this.notify("edit");
  }

  setLightValue(id, key, value) {
    const node = this.node(id);
    if (!node || !node.light || node.locked) return;
    node.light[key] = value;
    this.dirty = true;
    this.notify("edit");
  }

  setCameraValue(id, key, value) {
    const node = this.node(id);
    if (!node || !node.camera || node.locked) return;
    node.camera[key] = value;
    this.dirty = true;
    this.notify("edit");
  }

  toggleVisibility(id) {
    const node = this.node(id);
    if (!node) return;
    node.visible = !node.visible;
    this.dirty = true;
    this.notify("edit");
  }

  toggleLock(id) {
    const node = this.node(id);
    if (!node) return;
    node.locked = !node.locked;
    this.notify("edit");
  }

  // ---- effect stack -------------------------------------------------------
  //: Each effect kind owns its parameters; the mock backend in backend.py
  //: validates against the same table.
  static EFFECT_DEFAULTS = {
    bloom: { strength: 0.6 },
    outline: { width: 1.5 },
    noise: { strength: 0.3 },
    glow: { strength: 0.85 },
    drift: { amplitude: 0.4 },
  };

  addEffect(kind, params = {}) {
    if (this.effects.some((item) => item.kind === kind)) return null;
    this.effectCounter += 1;
    const effect = {
      id: `fx-${this.effectCounter}`,
      kind,
      enabled: true,
      params: { ...(SceneStore.EFFECT_DEFAULTS[kind] || { strength: 0.7 }), ...params },
    };
    this.effects.push(effect);
    this.dirty = true;
    this.notify("effects");
    return effect;
  }

  removeEffect(id) {
    const index = this.effects.findIndex((item) => item.id === id);
    if (index < 0) return;
    this.effects.splice(index, 1);
    this.dirty = true;
    this.notify("effects");
  }

  moveEffect(id, delta) {
    const index = this.effects.findIndex((item) => item.id === id);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= this.effects.length) return;
    const [effect] = this.effects.splice(index, 1);
    this.effects.splice(next, 0, effect);
    this.dirty = true;
    this.notify("effects");
  }

  setEffectEnabled(id, enabled) {
    const effect = this.effect(id);
    if (!effect) return;
    effect.enabled = enabled;
    this.dirty = true;
    this.notify("effects");
  }

  setEffectParam(id, key, value) {
    const effect = this.effect(id);
    if (!effect) return;
    effect.params[key] = value;
    this.dirty = true;
    this.notify("effects");
  }

  // ---- versions -----------------------------------------------------------
  commit() {
    this.version += 1;
    this.dirty = false;
    this.notify("commit");
    return this.version;
  }

  //: Applies the "glow + particle drift" proposal. Returns the typed change
  //: list so the chat can describe it without knowing any copy.
  applyPreset(targetId = null) {
    const changes = [];
    const target = targetId ? this.node(targetId) : this.selectedNode();
    const material =
      (target && target.materialId ? this.material(target.materialId) : null) ||
      this.material("mat-frost");
    ["glow", "drift"].forEach((kind) => {
      const params = kind === "glow" ? { strength: 0.85 } : { amplitude: 0.4 };
      const effect = this.addEffect(kind, params);
      if (effect) changes.push({ op: "add-effect", kind });
    });
    if (material && material.roughness > 0.2) {
      const from = material.roughness;
      material.roughness = 0.2;
      changes.push({
        op: "set-material",
        materialId: material.id,
        materialNameKey: material.nameKey,
        key: "roughness",
        from,
        to: material.roughness,
      });
    }
    const light = this.node("key-light") || this.node("ceiling-light");
    if (light && light.light) {
      const from = light.light.intensity;
      light.light.intensity = Math.min(2, Number((from + 0.3).toFixed(2)));
      changes.push({
        op: "set-light",
        nameKey: light.nameKey,
        key: "intensity",
        from,
        to: light.light.intensity,
      });
    }
    const version = this.commit();
    return { version, changes };
  }

  // ---- typed summary ------------------------------------------------------
  //: What the viewport shows, as data: the description and the snapshot alt
  //: text are both generated from it, never from model prose.
  summary() {
    const nodes = this.nodes.filter((item) => item.kind !== "group");
    const objects = nodes.filter((item) => item.kind === "mesh" || item.kind === "particles");
    const lights = nodes.filter((item) => item.kind === "light");
    const camera = nodes.find((item) => item.kind === "camera");
    const selected = this.selectedNode();
    return {
      objects: objects.length,
      lights: lights.length,
      fov: camera && camera.camera ? camera.camera.fov : 45,
      entries: nodes.map((item) => ({
        id: item.id,
        nameKey: item.nameKey,
        kind: item.kind,
        materialNameKey: this.materialOf(item.id) ? this.materialOf(item.id).nameKey : null,
      })),
      selected: selected
        ? {
            id: selected.id,
            nameKey: selected.nameKey,
            kind: selected.kind,
            materialNameKey: this.materialOf(selected.id)
              ? this.materialOf(selected.id).nameKey
              : null,
          }
        : null,
    };
  }
}
