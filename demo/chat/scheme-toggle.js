// demo/chat/scheme-toggle.js
// Replaces the demo's scheme select with the cycling button. One script tag
// per page; the select and the code that owns it stay untouched.

import { WebUiSchemeToggle } from "../../src/rhosocial/webui/static/js/scheme-toggle.js";

(() => {
  "use strict";
  const select = document.getElementById("scheme-select");
  if (select) new WebUiSchemeToggle(select);
})();
