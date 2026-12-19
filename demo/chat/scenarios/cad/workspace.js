// demo/chat/scenarios/cad/workspace.js
// The drawing rail: layer list, the entity listbox (the accessible
// equivalent of the SVG canvas) and the property inspector. Entities are
// grouped by layer so a full apartment plan stays navigable; groups collapse
// from their header (mouse) or with ArrowLeft / ArrowRight on an option
// (keyboard). Selection is owned by the app; this module only renders it and
// turns list gestures into selection changes.

import { WebUiTabs } from "../../../../src/rhosocial/webui/static/js/tabs.js";
import { CadDom } from "./dom.js";

export class CadWorkspace {
  constructor({ app, tablist, layerList, entityList, inspector, filterInput = null }) {
    this.app = app;
    this.tablist = tablist;
    this.layerList = layerList;
    this.entityList = entityList;
    this.inspector = inspector;
    this.filterInput = filterInput;
    this.query = "";
    this.tabs = new WebUiTabs(tablist);
    this.activeId = app.selection.anchorId || app.selection.list()[0] || null;
    this.collapsed = new Set();
    entityList.addEventListener("keydown", (event) => this.onListKeyDown(event));
    if (filterInput) {
      filterInput.addEventListener("input", () => {
        this.query = filterInput.value;
        this.renderEntities();
      });
    }
  }

  render() {
    this.renderLayers();
    this.renderEntities();
    this.renderInspector();
  }

  // A project or floor switch starts a fresh rail: groups expanded, no row,
  // no filter.
  reset() {
    this.collapsed.clear();
    this.activeId = null;
    this.query = "";
    if (this.filterInput) this.filterInput.value = "";
    this.render();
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
      CadDom.el(
        "span",
        "badge badge--muted numeric",
        this.app.units.integer(this.app.drawing.entityCount(layer.id))
      )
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
  matches(entity) {
    const query = this.query.trim().toLowerCase();
    if (!query) return true;
    const view = this.app.entityView(entity.id);
    const haystack = [
      entity.id,
      entity.kind,
      view ? view.layerName : "",
      view ? view.summary : "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  }

  // The ids a keyboard user can reach: selectable, matching, expanded groups.
  selectableIds() {
    return this.app.drawing.entities
      .filter((entity) => !this.collapsed.has(entity.layerId))
      .filter((entity) => this.matches(entity))
      .filter((entity) => this.app.drawing.isSelectable(entity))
      .map((entity) => entity.id);
  }

  groupEntities() {
    const groups = [];
    this.app.drawing.layers.forEach((layer) => {
      const entities = this.app.drawing.entities.filter(
        (entity) => entity.layerId === layer.id && this.matches(entity)
      );
      if (entities.length) groups.push({ layer, entities });
    });
    return groups;
  }

  renderEntities() {
    const groups = this.groupEntities();
    if (!groups.length) {
      this.entityList.replaceChildren(
        CadDom.el("li", "muted", this.app.t("cad.list.empty"))
      );
      return;
    }
    this.entityList.replaceChildren(...groups.map((group) => this.groupNode(group)));
    if (!this.selectableIds().includes(this.activeId)) {
      this.activeId = this.selectableIds()[0] || null;
    }
    this.syncSelection();
  }

  groupNode({ layer, entities }) {
    const name = this.app.t(layer.nameKey);
    const expanded = !this.collapsed.has(layer.id);
    const count = this.app.units.integer(entities.length);
    const item = CadDom.el("li", "cad-entity-group");
    item.setAttribute("role", "group");
    const headId = `entity-group-label-${layer.id}`;
    item.setAttribute("aria-labelledby", headId);

    const head = CadDom.el("button", "cad-entity-group__head");
    head.type = "button";
    head.id = headId;
    head.tabIndex = -1;
    head.dataset.group = layer.id;
    head.setAttribute("aria-expanded", String(expanded));
    head.setAttribute("aria-controls", `entity-group-${layer.id}`);
    const chevron = CadDom.el("span", "cad-entity-group__chevron", expanded ? "▾" : "▸");
    chevron.setAttribute("aria-hidden", "true");
    head.append(
      CadDom.el("span", `cad-swatch cad-swatch--${layer.colorId}`),
      CadDom.el("span", "cad-entity-group__name", name),
      CadDom.el("span", "badge badge--muted numeric", count),
      chevron
    );
    head.addEventListener("click", () => this.toggleGroup(layer.id));
    head.addEventListener("keydown", (event) => this.onGroupKeyDown(event, layer.id));
    item.append(head);

    // Presentation on the inner list keeps the options owned by the group.
    const options = CadDom.el("ul", "cad-entity-group__options");
    options.id = `entity-group-${layer.id}`;
    options.setAttribute("role", "presentation");
    options.hidden = !expanded;
    entities.forEach((entity) => options.append(this.entityRow(entity)));
    item.append(options);
    return item;
  }

  toggleGroup(layerId) {
    const collapsing = !this.collapsed.has(layerId);
    if (collapsing) this.collapsed.add(layerId);
    else this.collapsed.delete(layerId);
    this.renderEntities();
    if (collapsing) {
      // Collapsed options are unreachable: the header takes the focus.
      const head = this.entityList.querySelector(`[data-group="${layerId}"]`);
      if (head) head.focus();
    } else {
      this.focusFirstOption(layerId);
    }
    this.app.announce(
      collapsing ? "cad.announce.groupCollapsed" : "cad.announce.groupExpanded",
      { name: this.app.t(this.app.drawing.layer(layerId).nameKey) }
    );
  }

  focusFirstOption(layerId) {
    const row = this.entityList.querySelector(
      `#entity-group-${layerId} [role="option"]:not([aria-disabled="true"])`
    );
    if (!row) return;
    this.activeId = row.dataset.entityId;
    this.syncSelection();
    row.focus();
  }

  // The group header stays reachable after a collapse: Right or Enter opens,
  // Left closes, Down enters the options.
  onGroupKeyDown(event, layerId) {
    if (event.key === "ArrowRight" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (this.collapsed.has(layerId)) this.toggleGroup(layerId);
      else this.focusFirstOption(layerId);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (!this.collapsed.has(layerId)) this.toggleGroup(layerId);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      this.focusFirstOption(layerId);
    }
  }

  entityRow(entity) {
    const view = this.app.entityView(entity.id);
    const row = CadDom.el("li", "cad-entity");
    row.setAttribute("role", "option");
    row.id = `entity-option-${entity.id}`;
    row.dataset.entityId = entity.id;
    row.dataset.layerId = entity.layerId;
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

  // A selection change (canvas click, chat link) reopens the groups it lands
  // in; routine re-renders never fight a group the user collapsed.
  selectionChanged() {
    this.syncSelection();
    let expanded = false;
    this.app.selection.list().forEach((id) => {
      const entity = this.app.drawing.entity(id);
      if (entity && this.collapsed.has(entity.layerId)) {
        this.collapsed.delete(entity.layerId);
        expanded = true;
      }
    });
    if (expanded) this.renderEntities();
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
    } else if (event.key === "ArrowLeft") {
      const entity = this.activeId ? this.app.drawing.entity(this.activeId) : null;
      if (!entity) return;
      event.preventDefault();
      this.toggleGroup(entity.layerId);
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
