// src/rhosocial/webui/static/js/shortcut.js
// Keyboard shortcuts written the way the reader's platform writes them:
// "Mod+K" becomes Ctrl + K on Windows/Linux and ⌘K on Apple devices. The
// spec is data (data-shortcut="Mod+K"), the rendering is localized here.
//
// Usage:
//   WebUIShortcut.format("Mod+K");
//   WebUIShortcut.enhanceAll();          // every [data-shortcut]

export class WebUIShortcut {
  static isApple() {
    const platform =
      (navigator.userAgentData && navigator.userAgentData.platform) ||
      navigator.platform ||
      navigator.userAgent ||
      "";
    return /mac|iphone|ipad|ipod/i.test(platform);
  }

  static tokens(spec) {
    const apple = WebUIShortcut.isApple();
    return String(spec)
      .split("+")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((key) => {
        if (key === "Mod") return apple ? "⌘" : "Ctrl";
        if (key === "Alt") return apple ? "⌥" : "Alt";
        if (key === "Shift") return apple ? "⇧" : "Shift";
        if (key === "Enter") return apple ? "↩" : "Enter";
        if (key === "Escape") return "Esc";
        return key;
      });
  }

  static format(spec) {
    const tokens = WebUIShortcut.tokens(spec);
    return WebUIShortcut.isApple() ? tokens.join("") : tokens.join(" + ");
  }

  static render(element, spec = element.dataset.shortcut) {
    const tokens = WebUIShortcut.tokens(spec);
    const apple = WebUIShortcut.isApple();
    const children = [];
    tokens.forEach((token, index) => {
      if (index > 0) children.push(document.createTextNode(apple ? "" : " + "));
      const cap = document.createElement("kbd");
      cap.textContent = token;
      children.push(cap);
    });
    element.replaceChildren(...children);
  }

  static enhanceAll(root = document) {
    root.querySelectorAll("[data-shortcut]").forEach((element) => {
      WebUIShortcut.render(element);
    });
  }
}
