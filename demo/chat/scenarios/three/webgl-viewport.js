// demo/chat/scenarios/three/webgl-viewport.js
// The real three.js viewport for the 3D Copilot demo. It is the only module
// that imports three.js; three.js loads it with a dynamic import() so an
// offline machine keeps the Canvas 2D preview in viewport.js. three.js comes
// from the CDN pinned in the page's import map (see CDN.md); every other asset
// stays local.
//
// The scene mirrors the SceneStore document: nodes become meshes, particle
// emitters and lights; inspector edits flow through the store and are
// re-applied here; the effect stack maps onto renderer, material and particle
// state. The canvas is decoration only (aria-hidden in the markup): the scene
// tree, the inspector and the text description remain the accessible
// equivalent.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export class WebGLViewport {
  //: The three.js revision the import map pins, shown in the renderer status.
  static revision = THREE.REVISION;

  //: Effect parameter fallbacks, matching the 2D preview's behaviour.
  static DEFAULTS = { bloom: 0.6, glow: 0.85, drift: 0.4 };

  //: Camera and interaction limits shared by the keyboard helpers.
  static CAMERA_HOME = { position: [4.6, 3.4, 5.8], target: [0, 0.7, 0] };

  static MIN_DISTANCE = 2.5;

  static MAX_DISTANCE = 16;

  constructor({
    canvas,
    store,
    getView = () => ({ orbit: 0, lightScale: 1, drift: 0 }),
    onStatus = null,
  }) {
    this.canvas = canvas;
    this.store = store;
    this.getView = getView;
    this.onStatus = onStatus;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.entries = new Map();
    this.materials = new Map();
    this.assets = new Map();
    this.effects = { bloom: 0, glow: 0, drift: 0, outline: false, noise: false };
    this.idleTime = 0;
    this.particleClock = 0;
    this.turntable = false;
    this.needsRender = true;
    this.width = 0;
    this.height = 0;
    this.frame = null;
    this.running = false;
    this.tokens = this.readTokens();
    this.clock = new THREE.Clock();
    this.init();
    this.store.subscribe(() => this.sync());
  }

  // ---- setup --------------------------------------------------------------
  init() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.tokens.surface);
    this.scene.fog = new THREE.Fog(this.tokens.surface, 11, 24);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    this.camera.position.fromArray(WebGLViewport.CAMERA_HOME.position);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.fromArray(WebGLViewport.CAMERA_HOME.target);
    this.controls.enableDamping = !this.reducedMotion.matches;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = WebGLViewport.MIN_DISTANCE;
    this.controls.maxDistance = WebGLViewport.MAX_DISTANCE;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.autoRotateSpeed = 0.8;
    this.controls.addEventListener("change", () => {
      this.needsRender = true;
    });

    this.stage = new THREE.Group();
    this.scene.add(this.stage);

    this.hemisphere = new THREE.HemisphereLight("#dfe9ff", "#1a2030", 0.8);
    this.scene.add(this.hemisphere);

    this.grid = new THREE.GridHelper(12, 24, this.tokens.border, this.tokens.border);
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.35;
    this.grid.position.y = 0.005;
    this.scene.add(this.grid);

    this.loader = new GLTFLoader();
    this.proxyGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.proxyMaterial = new THREE.MeshStandardMaterial({ color: "#9aa7b8", roughness: 0.6 });

    this.selectionBounds = new THREE.Box3(
      new THREE.Vector3(-0.5, -0.5, -0.5),
      new THREE.Vector3(0.5, 0.5, 0.5)
    );
    this.selectionBox = new THREE.Box3Helper(
      this.selectionBounds,
      new THREE.Color(this.tokens.accent)
    );
    this.selectionBox.visible = false;
    this.scene.add(this.selectionBox);

    this.sync();
    this.observe();
    this.start();
  }

  readTokens() {
    const style = window.getComputedStyle(this.canvas);
    const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    return {
      surface: read("--surface", "#141a22"),
      border: read("--border", "#2a3340"),
      accent: read("--accent", "#7aa2ff"),
      text: read("--text", "#e7ecf3"),
    };
  }

  observe() {
    if (typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(this.canvas);
    }
    if (typeof MutationObserver !== "undefined") {
      this.themeObserver = new MutationObserver(() => this.applyTheme());
      this.themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "data-scheme", "data-font"],
      });
    }
    this.reducedMotion.addEventListener("change", () => this.applyMotionPreference());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.stop();
      else this.start();
    });
    this.canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.stop();
      if (this.onStatus) this.onStatus("lost");
    });
    this.resize();
  }

  applyTheme() {
    this.tokens = this.readTokens();
    this.scene.background.set(this.tokens.surface);
    this.scene.fog.color.set(this.tokens.surface);
    this.grid.material.color.set(this.tokens.border);
    this.selectionBox.material.color.set(this.tokens.accent);
    this.entries.forEach((entry) => {
      if (entry.edges) entry.edges.material.color.set(this.tokens.text);
    });
    this.needsRender = true;
  }

  applyMotionPreference() {
    const reduced = this.reducedMotion.matches;
    this.controls.enableDamping = !reduced;
    this.controls.autoRotate = !reduced && this.turntable;
    this.needsRender = true;
  }

  // ---- frame loop ---------------------------------------------------------
  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    const tick = () => {
      if (!this.running) return;
      this.frame = window.requestAnimationFrame(tick);
      this.update();
    };
    this.frame = window.requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  update() {
    const reduced = this.reducedMotion.matches;
    const delta = Math.min(this.clock.getDelta(), 0.05);
    if (!reduced) {
      // Idle animation: a gentle stage sway and the particle drift.
      this.idleTime += delta;
      this.particleClock += delta * (0.5 + this.effects.drift * 2);
      this.updateParticles();
      this.updateNoise();
    }
    this.applyView(this.getView());
    const moved = this.controls.update();
    this.syncSelectionBounds();
    if (!reduced || moved || this.needsRender) {
      this.renderer.render(this.scene, this.camera);
      this.needsRender = false;
    }
  }

  applyView(view) {
    const lightScale = Number.isFinite(view.lightScale) ? Math.max(0, view.lightScale) : 1;
    this.entries.forEach((entry) => {
      if (entry.light && typeof entry.baseIntensity === "number") {
        entry.light.intensity = entry.baseIntensity * lightScale;
      }
    });
    const sway = this.reducedMotion.matches ? 0 : Math.sin(this.idleTime * 0.5) * 0.04;
    this.stage.rotation.y = THREE.MathUtils.degToRad(Number(view.orbit) || 0) + sway;
  }

  // ---- store mirror -------------------------------------------------------
  sync() {
    const ids = new Set(this.store.nodes.map((node) => node.id));
    Array.from(this.entries.keys()).forEach((id) => {
      if (!ids.has(id)) this.removeEntry(id);
    });
    this.store.nodes.forEach((node) => this.syncNode(node));
    this.store.materials.forEach((material) => this.syncMaterial(material));
    this.syncEffects();
    this.syncSelectionBounds();
    this.syncCamera();
    this.needsRender = true;
  }

  entry(node) {
    let entry = this.entries.get(node.id);
    if (entry) return entry;
    entry = {
      node,
      object: new THREE.Group(),
      mesh: null,
      edges: null,
      points: null,
      light: null,
      baseIntensity: 0,
      count: 0,
    };
    if (node.kind === "mesh" && node.modelId) {
      entry.model = new THREE.Group();
      entry.modelId = null;
      const edgeGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
      edgeGeometry.translate(0, 0.5, 0);
      entry.edges = new THREE.LineSegments(
        edgeGeometry,
        new THREE.LineBasicMaterial({
          color: this.tokens.text,
          transparent: true,
          opacity: 0.6,
        })
      );
      entry.edges.visible = false;
      entry.object.add(entry.model, entry.edges);
    } else if (node.kind === "mesh") {
      const geometry =
        node.geometry === "sphere"
          ? new THREE.SphereGeometry(0.5, 40, 26)
          : new THREE.BoxGeometry(1, 1, 1);
      entry.mesh = new THREE.Mesh(geometry, this.materialFor(node.materialId));
      entry.edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({
          color: this.tokens.text,
          transparent: true,
          opacity: 0.9,
        })
      );
      entry.edges.visible = false;
      entry.object.add(entry.mesh, entry.edges);
    } else if (node.kind === "particles") {
      entry.count = Math.max(1, Math.min(200, node.count || 20));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(entry.count * 3), 3)
      );
      entry.points = new THREE.Points(
        geometry,
        new THREE.PointsMaterial({
          color: this.materialColor(node.materialId),
          size: 0.08,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      entry.object.add(entry.points);
      this.writeParticlePositions(entry);
    } else if (node.kind === "light") {
      entry.light = this.createLight(node.light);
      entry.object.add(entry.light);
    }
    this.entries.set(node.id, entry);
    return entry;
  }

  //: A node id can survive a project switch while its shape changes (a rug
  //: model in one room, a primitive slab in another), so the entry is rebuilt
  //: whenever the kind or the model/primitive choice differs.
  matches(entry, node) {
    if (entry.node.kind !== node.kind) return false;
    if (node.kind === "mesh") return Boolean(entry.model) === Boolean(node.modelId);
    return true;
  }

  syncNode(node) {
    if (node.kind === "camera") return;
    const existing = this.entries.get(node.id);
    if (existing && !this.matches(existing, node)) this.removeEntry(node.id);
    const entry = this.entry(node);
    const object = entry.object;
    object.position.fromArray(node.transform.position);
    object.rotation.set(
      THREE.MathUtils.degToRad(node.transform.rotation[0] || 0),
      THREE.MathUtils.degToRad(node.transform.rotation[1] || 0),
      THREE.MathUtils.degToRad(node.transform.rotation[2] || 0)
    );
    object.scale.fromArray(node.transform.scale);
    object.visible = this.store.isVisible(node);
    const parentNode = node.parentId ? this.store.node(node.parentId) : null;
    const parentEntry = parentNode ? this.entries.get(parentNode.id) : null;
    const parent = parentEntry
      ? parentEntry.object
      : node.kind === "light"
        ? this.scene
        : this.stage;
    if (object.parent !== parent) parent.add(object);
    if (node.kind === "mesh") this.syncMesh(entry, node);
    else if (node.kind === "particles") this.syncParticles(entry, node);
    else if (node.kind === "light") this.syncLight(entry, node);
  }

  syncMesh(entry, node) {
    if (node.modelId) {
      this.syncModel(entry, node);
      return;
    }
    if (!entry.mesh) return;
    entry.mesh.material = this.materialFor(node.materialId);
  }

  // ---- glTF furniture -----------------------------------------------------
  //: One cached glTF per model id; each node gets a clone normalized to a unit
  //: cube (XZ centred, base at y=0) so the node's transform scale is the real
  //: furniture size in metres.
  asset(modelId) {
    if (!this.assets.has(modelId)) {
      const url = new URL(`assets/models/${modelId}.glb`, import.meta.url).href;
      this.assets.set(modelId, this.loader.loadAsync(url).catch(() => null));
    }
    return this.assets.get(modelId);
  }

  syncModel(entry, node) {
    if (!entry.model || entry.modelId === node.modelId) return;
    entry.modelId = node.modelId;
    void this.attachModel(entry, node);
  }

  async attachModel(entry, node) {
    const modelId = node.modelId;
    const gltf = await this.asset(modelId);
    if (!this.entries.has(node.id) || entry.modelId !== modelId) return;
    entry.model.clear();
    if (!gltf) {
      const proxy = new THREE.Mesh(this.proxyGeometry, this.proxyMaterial);
      proxy.position.y = 0.5;
      entry.model.add(proxy);
      return;
    }
    const model = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const span = (value) => (Math.abs(value) < 1e-4 ? 1 : value);
    const centre = box.getCenter(new THREE.Vector3());
    model.scale.set(1 / span(size.x), 1 / span(size.y), 1 / span(size.z));
    model.position.set(
      -centre.x / span(size.x),
      -box.min.y / span(size.y),
      -centre.z / span(size.z)
    );
    entry.model.add(model);
  }

  syncParticles(entry, node) {
    if (!entry.points) return;
    entry.points.material.color.set(this.materialColor(node.materialId));
    const count = Math.max(1, Math.min(200, node.count || 20));
    if (count !== entry.count) {
      entry.count = count;
      entry.points.geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(count * 3), 3)
      );
      this.writeParticlePositions(entry);
    }
  }

  syncLight(entry, node) {
    if (!entry.light) return;
    const data = node.light;
    entry.light.color.set(data.color);
    entry.baseIntensity =
      data.type === "point" || data.type === "spot" ? data.intensity * 8 : data.intensity;
    entry.light.intensity = entry.baseIntensity;
  }

  createLight(data) {
    if (data.type === "point") return new THREE.PointLight(data.color, 1, 0, 2);
    if (data.type === "ambient") return new THREE.AmbientLight(data.color, 1);
    if (data.type === "hemisphere") return new THREE.HemisphereLight(data.color, "#20242c", 1);
    if (data.type === "spot") return new THREE.SpotLight(data.color, 1);
    return new THREE.DirectionalLight(data.color, 1);
  }

  materialFor(id) {
    let entry = this.materials.get(id);
    if (!entry) {
      const record = this.store.material(id);
      const color = record ? record.color : "#8fa3c0";
      entry = {
        material: new THREE.MeshStandardMaterial({
          color,
          roughness: record ? record.roughness : 0.5,
          metalness: record ? (record.metalness ?? 0.1) : 0.1,
          emissive: new THREE.Color(color),
          emissiveIntensity: 0,
        }),
      };
      this.materials.set(id, entry);
    }
    return entry.material;
  }

  materialColor(id) {
    const record = this.store.material(id);
    return record ? record.color : "#8fa3c0";
  }

  syncMaterial(record) {
    const entry = this.materials.get(record.id);
    if (!entry) return;
    entry.material.color.set(record.color);
    entry.material.emissive.set(record.color);
    entry.material.roughness = record.roughness;
    entry.material.metalness = record.metalness ?? 0.1;
  }

  syncEffects() {
    const find = (kind) => this.store.enabledEffect(kind);
    const bloom = find("bloom");
    const glow = find("glow");
    const drift = find("drift");
    this.effects = {
      bloom: bloom ? Number(bloom.params.strength ?? WebGLViewport.DEFAULTS.bloom) : 0,
      glow: glow ? Number(glow.params.strength ?? WebGLViewport.DEFAULTS.glow) : 0,
      drift: drift ? Number(drift.params.amplitude ?? WebGLViewport.DEFAULTS.drift) : 0,
      outline: Boolean(find("outline")),
      noise: Boolean(find("noise")),
    };
    // A real post-processing bloom would need more addons; the demo maps the
    // effect onto exposure, emissive materials and particle speed instead.
    this.renderer.toneMappingExposure =
      1.05 + this.effects.bloom * 0.5 + this.effects.glow * 0.2;
    this.materials.forEach(({ material }) => {
      material.emissiveIntensity = this.effects.glow * 1.2 + this.effects.bloom * 0.2;
    });
    this.entries.forEach((entry) => {
      if (entry.edges) entry.edges.visible = this.effects.outline;
    });
    if (!this.effects.noise) {
      this.entries.forEach((entry) => {
        if (entry.mesh) entry.mesh.position.set(0, 0, 0);
      });
    }
  }

  syncSelectionBounds() {
    const node = this.store.selectedNode();
    const entry = node ? this.entries.get(node.id) : null;
    if (!entry) {
      this.selectionBox.visible = false;
      return;
    }
    this.selectionBounds.setFromObject(entry.object);
    this.selectionBox.visible = !this.selectionBounds.isEmpty();
  }

  syncCamera() {
    const node = this.store.nodes.find((item) => item.kind === "camera");
    if (!node || !node.camera) return;
    if (this.camera.fov !== node.camera.fov) {
      this.camera.fov = node.camera.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  removeEntry(id) {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.object.parent) entry.object.parent.remove(entry.object);
    entry.object.traverse((child) => {
      // glTF geometries and materials are shared with the asset cache; only
      // the demo's own resources are disposed.
      if (this.insideModel(entry, child)) return;
      if (child.geometry && child.geometry !== this.proxyGeometry) child.geometry.dispose();
      const shared = Array.from(this.materials.values()).some(
        (record) => record.material === child.material
      );
      if (child.material && child.material !== this.proxyMaterial && !shared) {
        child.material.dispose();
      }
    });
    this.entries.delete(id);
  }

  insideModel(entry, child) {
    let current = child;
    while (current) {
      if (current === entry.model) return true;
      current = current.parent;
    }
    return false;
  }

  // ---- particles and noise ------------------------------------------------
  updateParticles() {
    this.entries.forEach((entry) => {
      if (entry.points) this.writeParticlePositions(entry);
    });
  }

  writeParticlePositions(entry) {
    if (!entry.points) return;
    const attribute = entry.points.geometry.getAttribute("position");
    if (!attribute) return;
    const count = Math.min(entry.count || attribute.count, attribute.count);
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2 + this.particleClock;
      const radius = 0.55 + ((index * 37) % 10) / 22;
      const lift = 0.1 + ((index * 13) % 12) / 14;
      attribute.setXYZ(
        index,
        Math.cos(angle) * radius,
        lift + Math.sin(this.particleClock * 0.7 + index) * 0.08,
        Math.sin(angle) * radius
      );
    }
    attribute.needsUpdate = true;
  }

  updateNoise() {
    const amplitude = this.effects.noise ? 0.012 : 0;
    let index = 0;
    this.entries.forEach((entry) => {
      index += 1;
      if (!entry.mesh) return;
      const time = this.particleClock * 17 + index;
      entry.mesh.position.set(
        Math.sin(time) * amplitude,
        Math.cos(time * 1.3) * amplitude,
        Math.sin(time * 0.7) * amplitude
      );
    });
  }

  // ---- public surface shared with the 2D preview ---------------------------
  render() {
    this.needsRender = true;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }

  setTurntable(enabled) {
    this.turntable = Boolean(enabled) && !this.reducedMotion.matches;
    this.controls.autoRotate = this.turntable;
    this.needsRender = true;
  }

  orbit(yaw = 0, pitch = 0) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += THREE.MathUtils.degToRad(yaw);
    spherical.phi = THREE.MathUtils.clamp(
      spherical.phi + THREE.MathUtils.degToRad(pitch),
      0.15,
      Math.PI * 0.49
    );
    this.camera.position
      .copy(this.controls.target)
      .add(new THREE.Vector3().setFromSpherical(spherical));
    this.controls.update();
    this.needsRender = true;
  }

  zoom(factor = 1) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const distance = THREE.MathUtils.clamp(
      offset.length() / factor,
      WebGLViewport.MIN_DISTANCE,
      WebGLViewport.MAX_DISTANCE
    );
    offset.setLength(distance);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    this.needsRender = true;
  }

  resetView() {
    this.camera.position.fromArray(WebGLViewport.CAMERA_HOME.position);
    this.controls.target.fromArray(WebGLViewport.CAMERA_HOME.target);
    this.controls.update();
    this.needsRender = true;
  }

  //: Frames a room from its floor-plan dimensions; a project switch calls it.
  frameRoom(room) {
    const width = room && Number.isFinite(room.width) ? room.width : 4;
    const depth = room && Number.isFinite(room.depth) ? room.depth : 4;
    const height = room && Number.isFinite(room.height) ? room.height : 2.8;
    const extent = Math.max(width, depth, height);
    this.camera.position.set(extent * 0.9, extent * 0.62, extent * 1.05);
    this.controls.target.set(0, Math.min(1.1, height * 0.4), 0);
    this.controls.update();
    this.needsRender = true;
    this.camera.updateMatrixWorld();
    this.entries.forEach((entry, id) => {
      const box = new THREE.Box3().setFromObject(entry.object);
      if (box.isEmpty()) return;
      const centre = box.getCenter(new THREE.Vector3()).project(this.camera);
      const size = box.getSize(new THREE.Vector3());
      console.log(
        "NDC",
        id,
        centre.x.toFixed(2),
        centre.y.toFixed(2),
        size.toArray().map((value) => value.toFixed(1)).join("x")
      );
    });
  }

  focusSelection() {
    const node = this.store.selectedNode();
    const entry = node ? this.entries.get(node.id) : null;
    if (!entry) return;
    const box = new THREE.Box3().setFromObject(entry.object);
    if (box.isEmpty()) return;
    box.getCenter(this.controls.target);
    this.controls.update();
    this.needsRender = true;
  }

  snapshot() {
    if (!this.width || !this.height) return null;
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL("image/png");
  }
}
