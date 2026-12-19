// src/rhosocial/webui/static/js/menu.js
// APG menu button: aria-expanded on the button, roving focus in the menu,
// ArrowUp/ArrowDown, Home/End, Escape to close and focus return, Tab to leave.
// The markup owns the roles:
//
//   <button data-menu aria-controls="actions" aria-expanded="false">Actions</button>
//   <div class="menu" id="actions" role="menu" hidden>
//     <button role="menuitem">Rename</button>
//   </div>

export class WebUiMenu {
  constructor(button) {
    if (!button) throw new Error("WebUiMenu: a button element is required");
    const controls = button.getAttribute("aria-controls");
    const menu = controls ? document.getElementById(controls) : null;
    if (!menu) {
      throw new Error("WebUiMenu: the button needs aria-controls pointing at a menu");
    }
    this.button = button;
    this.menu = menu;
    this.button.setAttribute("aria-haspopup", "menu");
    this.button.setAttribute("aria-expanded", "false");
    this.menu.hidden = true;
    this.onButtonKeyDown = this.onButtonKeyDown.bind(this);
    this.onMenuKeyDown = this.onMenuKeyDown.bind(this);
    this.onDocumentPointer = this.onDocumentPointer.bind(this);
    button.addEventListener("click", () => (this.isOpen ? this.close() : this.open()));
    button.addEventListener("keydown", this.onButtonKeyDown);
    menu.addEventListener("keydown", this.onMenuKeyDown);
    menu.querySelectorAll('[role="menuitem"]').forEach((item) => {
      item.addEventListener("click", () => this.close());
    });
    document.addEventListener("pointerdown", this.onDocumentPointer);
  }

  static enhanceAll(root = document) {
    return Array.from(root.querySelectorAll("[data-menu]"), (button) => new WebUiMenu(button));
  }

  get isOpen() {
    return this.button.getAttribute("aria-expanded") === "true";
  }

  get items() {
    return Array.from(this.menu.querySelectorAll('[role="menuitem"]')).filter(
      (item) => !item.disabled && item.getAttribute("aria-disabled") !== "true"
    );
  }

  open({ focus = "first" } = {}) {
    this.menu.hidden = false;
    this.button.setAttribute("aria-expanded", "true");
    const items = this.items;
    if (!items.length) return this;
    const target = focus === "last" ? items[items.length - 1] : items[0];
    target.focus();
    return this;
  }

  close({ focus = true } = {}) {
    if (!this.isOpen) return this;
    this.menu.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
    if (focus) this.button.focus();
    return this;
  }

  move(current, delta) {
    const items = this.items;
    if (!items.length) return;
    const position = items.indexOf(current);
    const next = (position + delta + items.length) % items.length;
    items[next].focus();
  }

  onButtonKeyDown(event) {
    switch (event.key) {
      case "ArrowDown":
      case "Enter":
      case " ":
        event.preventDefault();
        this.open({ focus: "first" });
        break;
      case "ArrowUp":
        event.preventDefault();
        this.open({ focus: "last" });
        break;
      default:
        break;
    }
  }

  onMenuKeyDown(event) {
    const items = this.items;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this.move(document.activeElement, 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        this.move(document.activeElement, -1);
        break;
      case "Home":
        event.preventDefault();
        if (items[0]) items[0].focus();
        break;
      case "End":
        event.preventDefault();
        if (items.length) items[items.length - 1].focus();
        break;
      case "Escape":
        event.preventDefault();
        this.close();
        break;
      case "Tab":
        this.close({ focus: false });
        break;
      default:
        break;
    }
  }

  onDocumentPointer(event) {
    if (!this.isOpen) return;
    if (this.menu.contains(event.target) || this.button.contains(event.target)) return;
    this.close({ focus: false });
  }

  destroy() {
    this.button.removeEventListener("keydown", this.onButtonKeyDown);
    this.menu.removeEventListener("keydown", this.onMenuKeyDown);
    document.removeEventListener("pointerdown", this.onDocumentPointer);
  }
}
