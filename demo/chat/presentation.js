// demo/chat/presentation.js
// Completes the demo's presentation controls with every shipped theme and
// font pack: the pages keep their existing selects and <link>s, this module
// adds the missing options and stylesheet links before the page's own axis
// code runs, then decorates the font and theme menus with specimens. The data
// mirrors ThemeRegistry and FontRegistry.

import { WebUISelectMenu } from "../../src/rhosocial/webui/static/js/select-menu.js";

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

class CssTokens {
  // Just enough CSS reading for the demo: declarations of one block, and the
  // blocks of a file with their enclosing @media context.
  static declarations(css) {
    const values = new Map();
    for (const match of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      values.set(match[1], match[2].trim());
    }
    return values;
  }

  static blocks(css) {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const blocks = [];
    const stack = [];
    let start = 0;
    for (let index = 0; index < clean.length; index += 1) {
      const char = clean[index];
      if (char === "{") {
        stack.push(clean.slice(start, index).trim());
        start = index + 1;
      } else if (char === "}") {
        const selector = stack.pop() || "";
        const body = clean.slice(start, index);
        if (!selector.startsWith("@")) {
          blocks.push({ selector, body, context: stack.filter((item) => item.startsWith("@")) });
        }
        start = index + 1;
      }
    }
    return blocks;
  }
}

class FontFamilies {
  // Resolves the font stack each font pack sets: the pack's own --font-sans
  // wins, tokens.css is the base, and a var() reference is followed once.
  constructor(select) {
    this.select = select;
    this.byId = new Map();
    this.base = new Map();
  }

  async load() {
    this.base = CssTokens.declarations(await this.text("../src/rhosocial/webui/static/tokens.css"));
    await Promise.all(
      Array.from(this.select.options, async (option) => {
        const link = document.getElementById(`font-${option.value}`);
        const declarations = link
          ? CssTokens.declarations(await this.text(link.getAttribute("href")))
          : new Map();
        const stack = this.resolve("--font-sans", [declarations, this.base]);
        if (stack) this.byId.set(option.value, stack);
      })
    );
    return this;
  }

  family(value) {
    return this.byId.get(value) || "";
  }

  async text(path) {
    const response = await fetch(path);
    return response.ok ? response.text() : "";
  }

  resolve(name, layers) {
    for (const layer of layers) {
      let value = layer.get(name);
      while (value) {
        const reference = /^var\((--[\w-]+)\)$/.exec(value);
        if (!reference) return value;
        const next = layers.map((item) => item.get(reference[1])).find(Boolean);
        if (!next || next === value) return null;
        value = next;
      }
    }
    return null;
  }
}

class FontPicker {
  // A font entry is its own specimen: the option renders in its font stack
  // with an "Aa" sample, re-applied whenever the select menu re-renders.
  constructor(select) {
    this.select = select;
    this.families = new FontFamilies(select);
    const holder = select.closest("label");
    this.wrapper = holder ? holder.nextElementSibling : select.nextElementSibling;
    this.menu = this.wrapper ? this.wrapper.querySelector(".select-menu__menu") : null;
    this.value = this.wrapper ? this.wrapper.querySelector(".select-menu__value") : null;
    if (!this.menu) return;
    this.observer = new MutationObserver(() => this.decorate());
    this.observer.observe(this.menu, { childList: true });
    select.addEventListener("change", () => this.paintValue());
  }

  async start() {
    await this.families.load();
    this.decorate();
  }

  decorate() {
    if (!this.menu) return;
    for (const item of this.menu.querySelectorAll(".select-menu__option")) {
      if (item.dataset.specimen) continue;
      const family = this.families.family(item.dataset.value);
      if (!family) continue;
      item.dataset.specimen = "true";
      item.style.fontFamily = family;
      const sample = document.createElement("span");
      sample.className = "font-specimen";
      sample.setAttribute("aria-hidden", "true");
      sample.textContent = "Aa 0123";
      item.append(sample);
    }
    this.paintValue();
  }

  paintValue() {
    if (this.value) this.value.style.fontFamily = this.families.family(this.select.value);
  }
}

class ThemePalettes {
  // Reads each theme stylesheet into a light and a dark token map: explicit
  // data-scheme blocks win over prefers-color-scheme media blocks, and
  // tokens.css is the base for whatever a theme does not set.
  constructor(select, schemeSelect) {
    this.select = select;
    this.schemeSelect = schemeSelect;
    this.byId = new Map();
    this.base = { light: new Map(), dark: new Map() };
  }

  async load() {
    this.base = ThemePalettes.palette(
      await this.text("../src/rhosocial/webui/static/tokens.css")
    );
    await Promise.all(
      Array.from(this.select.options, async (option) => {
        const link = document.getElementById(`theme-${option.value}`);
        if (!link) return;
        const css = await this.text(link.getAttribute("href"));
        this.byId.set(option.value, ThemePalettes.palette(css));
      })
    );
    return this;
  }

  scheme() {
    const value = this.schemeSelect ? this.schemeSelect.value : "auto";
    if (value === "light" || value === "dark") return value;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  values(id) {
    const scheme = this.scheme();
    const base = this.base[scheme];
    const palette = this.byId.get(id);
    return new Map([...base, ...(palette ? palette[scheme] : new Map())]);
  }

  async text(path) {
    const response = await fetch(path);
    return response.ok ? response.text() : "";
  }

  static palette(css) {
    const light = new Map();
    const dark = new Map();
    for (const block of CssTokens.blocks(css)) {
      const context = block.context.join(" ");
      const selector = block.selector;
      const isLight =
        selector.includes('data-scheme="light"') ||
        context.includes("prefers-color-scheme: light");
      const isDark =
        selector.includes('data-scheme="dark"') ||
        context.includes("prefers-color-scheme: dark");
      const scheme = isLight ? "light" : isDark ? "dark" : "both";
      for (const [name, value] of CssTokens.declarations(block.body)) {
        if (scheme !== "dark") light.set(name, value);
        if (scheme !== "light") dark.set(name, value);
      }
    }
    return { light, dark };
  }
}

class ThemePicker {
  // A theme entry previews its own palette under the name: five swatches plus
  // a bordered sample, so border width and radius are visible as shape too.
  constructor(select, palettes) {
    this.select = select;
    this.palettes = palettes;
    const holder = select.closest("label");
    this.wrapper = holder ? holder.nextElementSibling : select.nextElementSibling;
    this.menu = this.wrapper ? this.wrapper.querySelector(".select-menu__menu") : null;
    if (!this.menu) return;
    this.observer = new MutationObserver(() => this.decorate());
    this.observer.observe(this.menu, { childList: true });
  }

  async start() {
    await this.palettes.load();
    this.decorate();
  }

  redecorate() {
    for (const item of this.menu.querySelectorAll("[data-theme-preview]")) {
      delete item.dataset.themePreview;
      item.classList.remove("select-menu__option--preview");
      const preview = item.querySelector(".theme-preview");
      if (preview) preview.remove();
    }
    this.decorate();
  }

  decorate() {
    if (!this.menu) return;
    const scheme = this.palettes.scheme();
    for (const item of this.menu.querySelectorAll(".select-menu__option")) {
      if (item.dataset.themePreview) continue;
      item.dataset.themePreview = "true";
      item.classList.add("select-menu__option--preview");
      item.append(this.preview(item.dataset.value, scheme));
    }
  }

  preview(id, scheme) {
    const values = this.palettes.values(id);
    const token = (name) => values.get(name) || this.fallback(name);
    const preview = document.createElement("span");
    preview.className = "theme-preview";
    preview.setAttribute("aria-hidden", "true");
    const swatches = document.createElement("span");
    swatches.className = "theme-preview__swatches";
    for (const name of ["--bg", "--surface", "--text", "--accent", "--border"]) {
      const swatch = document.createElement("span");
      swatch.className = "theme-preview__swatch";
      swatch.style.backgroundColor = token(name);
      swatches.append(swatch);
    }
    const sample = document.createElement("span");
    sample.className = "theme-preview__sample";
    sample.textContent = "Aa";
    sample.style.color = token("--text");
    sample.style.backgroundColor = token("--surface");
    sample.style.borderColor = token("--border");
    sample.style.borderWidth = token("--border-width");
    sample.style.borderRadius = token("--radius-control");
    preview.append(swatches, sample);
    return preview;
  }

  fallback(name) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (value) return value;
    return name === "--border-width" ? "1px" : "currentColor";
  }
}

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
  WebUISelectMenu.enhanceAll(
    document,
    "#theme-select, #font-select, #lang-select, #role-select, .project-picker select"
  );

  // The menus re-render on every i18n change, so the specimens and the theme
  // previews are reapplied by their own observers rather than once here.
  if (fontSelect) void new FontPicker(fontSelect).start();

  const schemeSelect = document.getElementById("scheme-select");
  if (themeSelect) {
    const palettes = new ThemePalettes(themeSelect, schemeSelect);
    const picker = new ThemePicker(themeSelect, palettes);
    void picker.start();
    if (schemeSelect) {
      schemeSelect.addEventListener("change", () => picker.redecorate());
      window
        .matchMedia("(prefers-color-scheme: dark)")
        .addEventListener("change", () => picker.redecorate());
    }
  }
})();
