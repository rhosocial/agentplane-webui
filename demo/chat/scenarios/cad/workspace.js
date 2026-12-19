// demo/chat/scenarios/cad/workspace.js
// The drawing rail: layer list, the entity listbox (the accessible
// equivalent of the SVG canvas) and the property inspector. Selection is
// owned by the app; this module only renders it and turns list gestures into
// selection changes.

import { WebUiTabs } from "../../../../src/rhosocial/webui/static/js/tabs.js";
import { CadDom } from "./dom.js";

export class CadWorkspace {
  constructor({ app, tablist, layerList, entityList, inspector }) {
    this.app = app;
    this.tablist = tablist;
    this.layerList = layerList;
    this.entityList = entityList;
    this.inspector = inspector;
    this.tabs = new WebUiTabs(tablist);
    this.activeId = app.selection.anchorId || app.selection.list()[0] || null;
    entityList.addEventListener("keydown", (event) => this.onListKeyDown(event));
  }

  render() {
    this.renderLayers();
    this.renderEntities();
    this.renderInspector();
  }

  // ---- layers -------------------------------------------------------------
  renderLayers() {
    const rows = this.app.drawing.layers.map((layer) => this.layerRow(layer));
    this.layerList.replaceChildren(...rows);
  }

  layerRow(layer) {
    const name = this.app.t(layer.nameKey);
    const active = this.app.activeLayer === layer.id;
    const item = CadDom.el("li", "cad-layer");
    item.dataset.layerId = layer.id;
    item.dataset.active = String(active);

    const select = CadDom.el("button", "cad-layer__select");
    select.type = "button";
    select.setAttribute("aria-pressed", String(active));
    select.append(
      CadDom.el("span", `cad-swatch cad-swatch--${layer.colorId}`),
      CadDom.el("span", "cad-layer__name", name),
      CadDom.el("span", "badge badge--muted numeric", this.app.units.integer(
        this.app.drawing.entityCount(layer.id)
      ))
    );
    select.addEventListener("click", () => {
      this.app.setActiveLayer(active ? null : layer.id);
    });
    item.append(select);

    const visibility = CadDom.button("icon-button cad-layer__toggle", layer.visible ? "◉" : "◌");
    visibility.setAttribute("aria-pressed", String(layer.visible));
    this.labelToggle(
      visibility,
      layer.visible ? "cad.layer.hide" : "cad.layer.show",
      name
    );
    visibility.addEventListener("click", () => this.app.toggleLayer(layer.id, "visible"));
    item.append(visibility);

    const lock = CadDom.button("icon-button cad-layer__toggle", layer.locked ? "🔒" : "🔓");
    lock.setAttribute("aria-pressed", String(layer.locked));
    this.labelToggle(lock, layer.locked ? "cad.layer.unlock" : "cad.layer.lock", name);
    lock.addEventListener("click", () => this.app.toggleLayer(layer.id, "locked"));
    item.append(lock);
    return item;
  }

  labelToggle(button, key, name) {
    const label = this.app.t(key, { name });
    button.setAttribute("aria-label", label);
    button.title = label;
  }

  // ---- entity listbox -----------------------------------------------------
  selectableIds() {
    return this.app.drawing.selectableEntities().map((entity) => entity.id);
  }

  renderEntities() {
    const entities = this.app.drawing.entities;
    if (!entities.length) {
      this.entityList.replaceChildren(
        CadDom.el("li", "muted", this.app.t("cad.list.empty"))
      );
      return;
    }
    this.entityList.replaceChildren(...entities.map((entity) => this.entityRow(entity)));
    if (!this.selectableIds().includes(this.activeId)) {
      this.activeId = this.selectableIds()[0] || null;
    }
    this.syncSelection();
  }

  entityRow(entity) {
    const view = this.app.entityView(entity.id);
    const row = CadDom.el("li", "cad-entity");
    row.setAttribute("role", "option");
    row.id = `entity-option-${entity.id}`;
    row.dataset.entityId = entity.id;
    row.tabIndex = -1;
    if (!view.selectable) row.setAttribute("aria-disabled", "true");

    const layer = CadDom.el("span", "cad-entity__layer", view.layerName);
    if (view.locked) layer.append(document.createTextNode(" 🔒"));
    if (view.hidden) layer.append(document.createTextNode(" ◌"));
    row.append(
      CadDom.el("span", "cad-entity__kind", view.kindLabel),
      CadDom.el("span", "cad-entity__id", entity.id),
      layer,
      CadDom.el("span", "cad-entity__summary numeric", view.summary)
    );

    row.addEventListener("click", (event) => {
      if (!view.selectable) {
        this.app.announce(
          view.hidden ? "cad.announce.hiddenLayer" : "cad.announce.lockedLayer"
        );
        return;
      }
      this.activeId = entity.id;
      const mode = event.shiftKey
        ? "add"
        : event.ctrlKey || event.metaKey
          ? "toggle"
          : "replace";
      this.app.select([entity.id], mode);
      row.focus();
    });
    return row;
  }

  syncSelection() {
    this.entityList.querySelectorAll('[role="option"]').forEach((row) => {
      row.setAttribute(
        "aria-selected",
        String(this.app.selection.has(row.dataset.entityId))
      );
      row.tabIndex = row.dataset.entityId === this.activeId ? 0 : -1;
    });
  }

  focusRow(id) {
    const row = this.entityList.querySelector(`[data-entity-id="${id}"]`);
    if (row) row.focus();
  }

  onListKeyDown(event) {
    const ids = this.selectableIds();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      this.moveActive(event.key === "ArrowDown" ? 1 : -1, event);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const target = event.key === "Home" ? ids[0] : ids[ids.length - 1];
      if (!target) return;
      this.activeId = target;
      this.app.select([target], "replace");
      this.focusRow(target);
    } else if (event.key === " ") {
      event.preventDefault();
      if (!this.activeId) return;
      this.app.selection.set([this.activeId], {
        mode: "toggle",
        anchorId: this.activeId,
      });
    } else if (event.key === "Enter") {
      if (!this.activeId) return;
      event.preventDefault();
      this.tabs.activate(2);
      this.inspector.tabIndex = -1;
      this.inspector.focus();
    } else if (event.key === "Escape") {
      this.app.selection.clear();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      if (!ids.length) return;
      this.app.selection.set(ids, { anchorId: ids[0] });
    }
  }

  moveActive(delta, event) {
    const ids = this.selectableIds();
    if (!ids.length) return;
    const current = ids.includes(this.activeId) ? this.activeId : ids[0];
    const index = ids.indexOf(current);
    const next = ids[Math.min(Math.max(index + delta, 0), ids.length - 1)];
    this.activeId = next;
    if (event.shiftKey) {
      const anchor = this.app.selection.anchorId || current;
      const anchorIndex = Math.max(ids.indexOf(anchor), 0);
      const nextIndex = ids.indexOf(next);
      const range = ids.slice(
        Math.min(anchorIndex, nextIndex),
        Math.max(anchorIndex, nextIndex) + 1
      );
      this.app.selection.set(range, { anchorId: anchor });
    } else if (!(event.ctrlKey || event.metaKey)) {
      this.app.select([next], "replace");
    }
    this.syncSelection();
    this.focusRow(next);
  }

  // ---- inspector ----------------------------------------------------------
  renderInspector() {
    const ids = this.app.selection.list();
    if (!ids.length) {
      this.inspector.replaceChildren(
        CadDom.el("p", "muted", this.app.t("cad.inspector.empty"))
      );
      return;
    }
    const view = this.app.entityView(ids[0]);
    const nodes = [];
    if (ids.length > 1) {
      nodes.push(
        CadDom.el(
          "p",
          "small muted",
          this.app.t("cad.inspector.multi", {
            count: this.app.i18n.number(ids.length),
          })
        )
      );
    }
    const list = CadDom.el("dl", "cad-kv");
    view.fields.forEach((field) => {
      list.append(CadDom.el("dt", null, this.app.t(field.labelKey)));
      list.append(CadDom.el("dd", field.numeric ? "numeric" : null, field.value));
    });
    nodes.push(list);
    this.inspector.replaceChildren(...nodes);
  }
}
