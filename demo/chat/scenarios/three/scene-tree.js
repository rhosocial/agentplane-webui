// demo/chat/scenarios/three/scene-tree.js
// The scene graph as an APG treeview. It is the accessible equivalent of the
// viewport: arrow keys move, Right/Left expand and collapse, Home/End jump,
// Enter/Space select, and V/L toggle visibility and lock without leaving the
// tree (the toggle buttons themselves stay out of the tab order).
//
// Usage:
//   const tree = new SceneTree({ root, store, i18n, announce });

export class SceneTree {
  static ICONS = {
    group: "▣",
    mesh: "◈",
    particles: "✦",
    light: "☀",
    camera: "▤",
  };

  constructor({ root, store, i18n, announce = null }) {
    this.root = root;
    this.store = store;
    this.i18n = i18n;
    this.announce = announce;
    this.expanded = new Set();
    this.activeId = store.selection.id;
    this.typeBuffer = "";
    this.typeTimer = null;
    root.addEventListener("keydown", (event) => this.onKeyDown(event));
    root.addEventListener("focusin", (event) => this.onFocusIn(event));
    root.addEventListener("click", (event) => this.onClick(event));
    store.subscribe((current, reason) => {
      if (reason === "project") this.resetExpanded();
      this.render();
    });
    i18n.subscribe(() => this.render());
    this.resetExpanded();
    this.render();
  }

  //: A new project brings a new graph: expand its root groups and follow its
  //: selection, keeping the tree a single tab stop.
  resetExpanded() {
    this.expanded = new Set(
      this.store
        .roots()
        .filter((node) => node.children && node.children.length)
        .map((node) => node.id)
    );
    this.activeId = this.store.selection.id;
  }

  // ---- data ---------------------------------------------------------------
  rows() {
    const rows = [];
    const walk = (node, depth, siblings, index) => {
      rows.push({ node, depth, setSize: siblings.length, posInSet: index + 1 });
      const children = node.children || [];
      if (this.expanded.has(node.id)) {
        children.forEach((id, childIndex) => {
          const child = this.store.node(id);
          if (child) walk(child, depth + 1, children, childIndex);
        });
      }
    };
    const roots = this.store.roots();
    roots.forEach((node, index) => walk(node, 1, roots, index));
    return rows;
  }

  item(id) {
    return this.root.querySelector(`[role="treeitem"][data-node="${id}"]`);
  }

  // ---- rendering ----------------------------------------------------------
  render() {
    const hadFocus = this.root.contains(document.activeElement);
    const rows = this.rows();
    const items = rows.map((row) => this.row(row));
    this.root.replaceChildren(...items);
    if (hadFocus) {
      const target = this.item(this.activeId);
      if (target) target.focus();
    }
  }

  row({ node, depth, setSize, posInSet }) {
    const t = (key) => this.i18n.t(key);
    const item = document.createElement("div");
    item.className = "tree__item";
    item.setAttribute("role", "treeitem");
    item.setAttribute("aria-level", String(depth));
    item.setAttribute("aria-setsize", String(setSize));
    item.setAttribute("aria-posinset", String(posInSet));
    item.setAttribute(
      "aria-selected",
      String(this.store.selection.kind === "node" && this.store.selection.id === node.id)
    );
    item.dataset.node = node.id;
    item.tabIndex = node.id === this.activeId ? 0 : -1;
    item.setAttribute("aria-label", t(node.nameKey));
    item.style.setProperty("--tree-depth", String(depth - 1));
    const hasChildren = Boolean(node.children && node.children.length);
    if (hasChildren) {
      item.setAttribute("aria-expanded", String(this.expanded.has(node.id)));
    }

    const twisty = document.createElement("span");
    twisty.className = "tree__twisty";
    twisty.setAttribute("aria-hidden", "true");
    twisty.textContent = hasChildren ? (this.expanded.has(node.id) ? "▾" : "▸") : "";

    const icon = document.createElement("span");
    icon.className = "tree__icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = SceneTree.ICONS[node.kind] || "•";

    const label = document.createElement("span");
    label.className = "tree__label";
    label.textContent = t(node.nameKey);

    const toggles = document.createElement("span");
    toggles.className = "tree__toggles";
    toggles.append(this.toggle(node, "visible"), this.toggle(node, "locked"));
    if (node.locked) item.dataset.locked = "true";

    item.append(twisty, icon, label, toggles);
    return item;
  }

  toggle(node, property) {
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.className = "tree__toggle";
    button.dataset.toggle = property;
    const on = property === "visible" ? node.visible : node.locked;
    button.setAttribute("aria-pressed", String(on));
    const labelKey =
      property === "visible"
        ? on
          ? "threejs.tree.hide"
          : "threejs.tree.show"
        : on
          ? "threejs.tree.unlock"
          : "threejs.tree.lock";
    button.setAttribute("aria-label", this.i18n.t(labelKey, { name: this.i18n.t(node.nameKey) }));
    button.textContent = property === "visible" ? (on ? "◉" : "○") : on ? "🔒" : "🔓";
    return button;
  }

  // ---- interaction --------------------------------------------------------
  onFocusIn(event) {
    const item = event.target.closest('[role="treeitem"]');
    if (!item) return;
    this.activeId = item.dataset.node;
    this.root.querySelectorAll('[role="treeitem"]').forEach((row) => {
      row.tabIndex = row === item ? 0 : -1;
    });
  }

  onClick(event) {
    const item = event.target.closest('[role="treeitem"]');
    if (!item) return;
    const id = item.dataset.node;
    const toggle = event.target.closest("[data-toggle]");
    if (toggle) {
      if (toggle.dataset.toggle === "visible") this.store.toggleVisibility(id);
      else this.store.toggleLock(id);
      this.activeId = id;
      return;
    }
    this.activeId = id;
    this.store.select(id);
  }

  focusAndSelect(id) {
    this.activeId = id;
    const item = this.item(id);
    if (item) item.focus();
  }

  onKeyDown(event) {
    const item = event.target.closest('[role="treeitem"]');
    if (!item) return;
    const rows = this.rows();
    const index = rows.findIndex((row) => row.node.id === item.dataset.node);
    if (index < 0) return;
    const row = rows[index];
    const id = row.node.id;
    const hasChildren = Boolean(row.node.children && row.node.children.length);
    const expanded = this.expanded.has(id);
    let handled = true;
    switch (event.key) {
      case "ArrowDown":
        if (rows[index + 1]) this.focusAndSelect(rows[index + 1].node.id);
        break;
      case "ArrowUp":
        if (rows[index - 1]) this.focusAndSelect(rows[index - 1].node.id);
        break;
      case "ArrowRight":
        if (hasChildren && !expanded) {
          this.expanded.add(id);
          this.render();
          this.focusAndSelect(id);
        } else if (hasChildren && rows[index + 1]) {
          this.focusAndSelect(rows[index + 1].node.id);
        }
        break;
      case "ArrowLeft":
        if (hasChildren && expanded) {
          this.expanded.delete(id);
          this.render();
          this.focusAndSelect(id);
        } else if (row.node.parentId) {
          this.focusAndSelect(row.node.parentId);
        }
        break;
      case "Home":
        this.focusAndSelect(rows[0].node.id);
        break;
      case "End":
        this.focusAndSelect(rows[rows.length - 1].node.id);
        break;
      case "Enter":
      case " ":
        this.store.select(id);
        break;
      default: {
        const key = event.key.toLowerCase();
        if (key === "v") {
          this.store.toggleVisibility(id);
        } else if (key === "l") {
          this.store.toggleLock(id);
        } else if (key.length === 1 && /\S/.test(key)) {
          this.typeAhead(key);
        } else {
          handled = false;
        }
      }
    }
    if (handled) event.preventDefault();
  }

  typeAhead(letter) {
    window.clearTimeout(this.typeTimer);
    this.typeBuffer += letter;
    this.typeTimer = window.setTimeout(() => {
      this.typeBuffer = "";
    }, 600);
    const prefix = this.typeBuffer.toLowerCase();
    const match = this.rows().find((row) =>
      this.i18n.t(row.node.nameKey).toLowerCase().startsWith(prefix)
    );
    if (match) this.focusAndSelect(match.node.id);
  }
}
