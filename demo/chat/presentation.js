// demo/chat/presentation.js
// Completes the demo's presentation controls with every shipped theme and
// font pack: the pages keep their existing selects and <link>s, this module
// adds the missing options and stylesheet links before the page's own axis
// code runs. The data mirrors ThemeRegistry and FontRegistry.

import { WebUiSelectMenu } from "../../src/rhosocial/webui/static/js/select-menu.js";

export const THEMES = [
  { id: "default", schemes: ["light", "dark"] },
  { id: "terminal", schemes: ["dark"] },
  { id: "synthwave", schemes: ["dark"] },
  { id: "paper", schemes: ["light"] },
  { id: "nord", schemes: ["dark"] },
  { id: "solarized", schemes: ["light", "dark"] },
  { id: "dracula", schemes: ["dark"] },
  { id: "gruvbox", schemes: ["light", "dark"] },
  { id: "rose-pine", schemes: ["light", "dark"] },
  { id: "tokyo-night", schemes: ["dark"] },
  { id: "catppuccin", schemes: ["light", "dark"] },
  { id: "monokai", schemes: ["dark"] },
  { id: "github", schemes: ["light", "dark"] },
  { id: "high-contrast", schemes: ["light", "dark"] },
  { id: "editorial", schemes: ["light"] },
  { id: "brutalist", schemes: ["light"] },
  { id: "aurora", schemes: ["dark"] },
  { id: "sumi", schemes: ["light"] },
  { id: "blueprint", schemes: ["dark"] },
  { id: "noir", schemes: ["dark"] },
  { id: "riso", schemes: ["light"] },
  { id: "nordic", schemes: ["light"] },
  { id: "solarpunk", schemes: ["light"] },
  { id: "mocha", schemes: ["light"] },
  { id: "wireframe", schemes: ["light"] },
  { id: "anderson", schemes: ["light"] },
  { id: "tokyo", schemes: ["dark"] },
  { id: "memphis", schemes: ["light"] },
  { id: "chalkboard", schemes: ["dark"] },
  { id: "matrix", schemes: ["dark"] },
  { id: "steel", schemes: ["dark"] },
  { id: "frutiger", schemes: ["light"] },
  { id: "newsprint", schemes: ["light"] },
  { id: "candy", schemes: ["light"] },
  { id: "botanical", schemes: ["dark"] },
  { id: "cyberpunk", schemes: ["dark"] },
  { id: "parchment", schemes: ["light"] },
  { id: "glassmorphism", schemes: ["light"] },
];

export const FONTS = ["sans", "serif", "mono", "display", "humanist", "geometric", "rounded", "slab", "condensed", "handwriting", "tight", "heavy", "allmono", "reader", "display-serif", "neo-future", "plex", "playful", "classic-serif", "pixel", "monumental", "expressive", "deco", "stencil", "rubik", "bricolage", "gloock", "crimson", "dm", "outfit", "literata"];

(() => {
  "use strict";
  const base = "../src/rhosocial/webui/static";

  const ensureLink = (prefix, kind, id) => {
    if (document.getElementById(`${prefix}-${id}`)) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `${base}/${kind}/${id}.css`;
    link.id = `${prefix}-${id}`;
    link.disabled = true;
    document.head.append(link);
  };

  const ensureOption = (select, id, key, schemes = null) => {
    if (!select || Array.from(select.options).some((option) => option.value === id)) return;
    const option = document.createElement("option");
    option.value = id;
    option.dataset.i18n = key;
    if (schemes) option.dataset.schemes = schemes.join(" ");
    select.append(option);
  };

  const themeSelect = document.getElementById("theme-select");
  THEMES.forEach(({ id, schemes }) => {
    ensureLink("theme", "themes", id);
    ensureOption(themeSelect, id, `theme.${id}`, schemes);
  });

  const fontSelect = document.getElementById("font-select");
  FONTS.forEach((id) => {
    if (id !== "sans") ensureLink("font", "fonts", id);
    ensureOption(fontSelect, id, `font.${id}`);
  });

  // The selects stay the source of truth; the menu is the styled surface.
  WebUiSelectMenu.enhanceAll(
    document,
    "#theme-select, #font-select, #lang-select, #role-select, .project-picker select"
  );
})();
