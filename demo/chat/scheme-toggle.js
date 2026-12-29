// demo/chat/scheme-toggle.js
// Replaces the demo's scheme select with the cycling button. The page's own
// WebUII18n is passed in so the button label follows the page language; the
// select and the code that owns it stay untouched.

import { WebUISchemeToggle } from "../../src/rhosocial/webui/static/js/scheme-toggle.js";

export const enhanceSchemeToggle = (i18n) => {
  const select = document.getElementById("scheme-select");
  return select ? new WebUISchemeToggle(select, { i18n }) : null;
};
