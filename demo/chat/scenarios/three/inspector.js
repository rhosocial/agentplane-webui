// demo/chat/scenarios/three/inspector.js
// Binds the current selection to the inspector fields: transform, material,
// light, camera and the ordered effect stack. It reads typed values from the
// SceneStore and writes every edit back through it; no DOM state is kept here
// beyond the elements it owns.

import { SceneStore } from "./scene-store.js";

export class Inspector {
  constructor({ root, store, i18n, onEffect = null }) {
    this.root = root;
    this.store = store;
    this.i18n = i18n;
    this.onEffect = onEffect;
    this.effectSignature = null;
    this.selectionName = root.querySelector("#selection-name");
    this.selectionKind = root.querySelector("#selection-kind");
    this.selectionLocked = root.querySelector("#selection-locked");
    this.materialName = root.querySelector("#material-name");
    this.materialColorValue = root.querySelector("#material-color-value");
    this.materialRoughnessValue = root.querySelector("#material-roughness-value");
    this.lightName = root.querySelector("#light-name");
    this.lightIntensityValue = root.querySelector("#light-intensity-value");
    this.lightColorValue = root.querySelector("#light-color-value");
    this.cameraFovValue = root.querySelector("#camera-fov-value");
    this.effectStack = root.querySelector("#effect-stack");
    this.effectCount = root.querySelector("#effect-count");
    this.effectForm = root.querySelector("#effect-add");
    this.effectKind = root.querySelector("#effect-kind");
    this.bind();
    store.subscribe((current, reason) => {
      if (reason === "project") this.effectSignature = null;
      this.render();
    });
    i18n.subscribe(() => {
      this.effectSignature = null;
      this.render();
    });
    this.render();
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  section(name) {
    return this.root.querySelector(`[data-section="${name}"]`);
  }

  bind() {
    this.root.addEventListener("input", (event) => this.onInput(event));
    this.effectStack.addEventListener("change", (event) => this.onEffectChange(event));
    this.effectStack.addEventListener("click", (event) => this.onEffectClick(event));
    this.effectForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const effect = this.store.addEffect(this.effectKind.value);
      if (effect && this.onEffect) this.onEffect(effect);
    });
  }

  onInput(event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const node = this.store.selectedNode();
    if (!node) return;
    const numeric = input.type === "number" || input.type === "range";
    const value = numeric ? Number.parseFloat(input.value) : input.value;
    if (numeric && Number.isNaN(value)) return;
    if (input.dataset.prop) {
      this.store.setNodeValue(node.id, input.dataset.prop, value);
    } else if (input.dataset.material) {
      const material = this.store.materialOf(node.id);
      if (material) this.store.setMaterialValue(material.id, input.dataset.material, value);
    } else if (input.dataset.light) {
      this.store.setLightValue(node.id, input.dataset.light, value);
    } else if (input.dataset.camera) {
      this.store.setCameraValue(node.id, input.dataset.camera, value);
    }
  }

  onEffectChange(event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.dataset.effectAction !== "enable") {
      return;
    }
    const row = input.closest("[data-effect]");
    if (row) this.store.setEffectEnabled(row.dataset.effect, input.checked);
  }

  onEffectClick(event) {
    const button = event.target.closest("[data-effect-action]");
    if (!button || button.dataset.effectAction === "enable") return;
    const row = button.closest("[data-effect]");
    if (!row) return;
    const action = button.dataset.effectAction;
    if (action === "up") this.store.moveEffect(row.dataset.effect, -1);
    else if (action === "down") this.store.moveEffect(row.dataset.effect, 1);
    else if (action === "remove") this.store.removeEffect(row.dataset.effect);
  }

  // ---- rendering ----------------------------------------------------------
  render() {
    const node = this.store.selectedNode();
    if (!node) return;
    const material = this.store.materialOf(node.id);
    const light = node.light || null;
    const camera = node.camera || null;
    const locked = Boolean(node.locked);

    this.selectionName.textContent = this.t(node.nameKey);
    this.selectionKind.textContent = this.t(`threejs.kind.${node.kind}`);
    this.selectionLocked.hidden = !locked;

    this.section("material").hidden = !material;
    this.section("light").hidden = !light;
    this.section("camera").hidden = !camera;

    this.root.querySelectorAll("[data-prop]").forEach((input) => {
      input.disabled = locked;
      this.sync(input, SceneStore.readPath(node, input.dataset.prop));
    });
    this.root.querySelectorAll("[data-material], [data-light], [data-camera]").forEach((input) => {
      input.disabled = locked;
    });
    if (material) {
      this.materialName.textContent = this.t(material.nameKey);
      this.sync(this.root.querySelector('[data-material="color"]'), material.color);
      this.sync(this.root.querySelector('[data-material="roughness"]'), material.roughness);
      this.materialColorValue.textContent = material.color.toUpperCase();
      this.materialRoughnessValue.textContent = this.i18n.number(material.roughness, {
        maximumFractionDigits: 2,
      });
    }
    if (light) {
      this.lightName.textContent = this.t(node.nameKey);
      this.sync(this.root.querySelector('[data-light="intensity"]'), light.intensity);
      this.sync(this.root.querySelector('[data-light="color"]'), light.color);
      this.lightIntensityValue.textContent = this.i18n.number(light.intensity, {
        maximumFractionDigits: 2,
      });
      this.lightColorValue.textContent = light.color.toUpperCase();
    }
    if (camera) {
      this.sync(this.root.querySelector('[data-camera="fov"]'), camera.fov);
      this.cameraFovValue.textContent = this.i18n.number(camera.fov);
    }
    this.renderEffects();
  }

  sync(input, value) {
    if (!input) return;
    if (input === document.activeElement) return;
    if (input.type === "checkbox") input.checked = Boolean(value);
    else input.value = String(value);
  }

  renderEffects() {
    const signature = JSON.stringify(
      this.store.effects.map((effect) => [effect.id, effect.kind, effect.enabled, effect.params])
    );
    this.effectCount.textContent = this.t("threejs.effects.count", {
      count: this.store.effects.length,
    });
    if (signature === this.effectSignature) return;
    this.effectSignature = signature;
    this.effectStack.replaceChildren(
      ...this.store.effects.map((effect, index) => this.effectRow(effect, index))
    );
  }

  effectRow(effect, index) {
    const t = (key) => this.t(key);
    const row = document.createElement("li");
    row.className = "effect-stack__item";
    row.dataset.effect = effect.id;

    const toggle = document.createElement("label");
    toggle.className = "switch switch--sm";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = effect.enabled;
    checkbox.dataset.effectAction = "enable";
    const track = document.createElement("span");
    track.className = "switch__track";
    track.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "effect-stack__name";
    name.textContent = t(`threejs.effect.${effect.kind}`);
    toggle.append(checkbox, track, name);

    const params = Object.entries(effect.params)
      .map(([key, value]) => {
        const label = this.i18n.raw(`threejs.param.${key}`) ? t(`threejs.param.${key}`) : key;
        return `${label} ${this.i18n.number(value, { maximumFractionDigits: 2 })}`;
      })
      .join(" · ");
    const summary = document.createElement("span");
    summary.className = "effect-stack__params numeric";
    summary.textContent = params;

    const actions = document.createElement("span");
    actions.className = "effect-stack__actions";
    [
      ["up", "↑", "threejs.effects.up"],
      ["down", "↓", "threejs.effects.down"],
      ["remove", "✕", "threejs.effects.remove"],
    ].forEach(([action, glyph, key]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "icon-button";
      button.dataset.effectAction = action;
      button.setAttribute("aria-label", t(key));
      button.textContent = glyph;
      const disabled =
        (action === "up" && index === 0) ||
        (action === "down" && index === this.store.effects.length - 1);
      button.disabled = disabled;
      actions.append(button);
    });

    row.append(toggle, summary, actions);
    return row;
  }
}
