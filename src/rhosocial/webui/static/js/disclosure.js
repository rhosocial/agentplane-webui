// src/rhosocial/webui/static/js/disclosure.js
// APG disclosure: a button with aria-expanded controls a region by id.
//
// Usage:
//   const disclosure = new WebUiDisclosure(trigger);
//   WebUiDisclosure.enhanceAll();        // every [data-disclosure] trigger

export class WebUiDisclosure {
  constructor(trigger, { open = null } = {}) {
    if (!trigger) throw new Error("WebUiDisclosure: a trigger element is required");
    const controls = trigger.getAttribute("aria-controls");
    const panel = controls ? document.getElementById(controls) : null;
    if (!panel) {
      throw new Error("WebUiDisclosure: the trigger needs aria-controls pointing at a panel");
    }
    this.trigger = trigger;
    this.panel = panel;
    this.onClick = this.onClick.bind(this);
    trigger.addEventListener("click", this.onClick);
    const initial = open === null ? trigger.getAttribute("aria-expanded") === "true" : open;
    this.setOpen(initial);
  }

  static enhanceAll(root = document) {
    return Array.from(root.querySelectorAll("[data-disclosure]"), (trigger) =>
      new WebUiDisclosure(trigger)
    );
  }

  get open() {
    return this.trigger.getAttribute("aria-expanded") === "true";
  }

  setOpen(open, { focus = false } = {}) {
    this.trigger.setAttribute("aria-expanded", String(open));
    this.panel.hidden = !open;
    if (open && focus) this.panel.focus();
  }

  toggle() {
    this.setOpen(!this.open);
  }

  onClick() {
    this.toggle();
  }

  destroy() {
    this.trigger.removeEventListener("click", this.onClick);
  }
}
