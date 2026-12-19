// demo/chat/scenarios/cad/dom.js
// Small DOM helpers shared by the CAD scenario modules: elements and buttons
// built from text nodes only, never from HTML strings.

export class CadDom {
  static el(tag, className = null, text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
  }

  static button(className, label, onClick = null) {
    const button = CadDom.el("button", className, label);
    button.type = "button";
    if (onClick) button.addEventListener("click", onClick);
    return button;
  }
}
