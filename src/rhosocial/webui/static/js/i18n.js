// src/rhosocial/webui/static/js/i18n.js
// Framework-free browser i18n: language normalization, RTL direction and a
// gettext-style catalogue keyed by the source string in the markup.
//
// Usage:
//   const i18n = new WebUiI18n({ languages: ["zh-CN", "en", "ar"] });
//   i18n.collect();
//   await i18n.load("en", "locales/en.json");
//   i18n.apply("en");

export const RTL_LANGUAGES = ["ar", "fa", "he", "ur"];

//: Near languages mapped onto a language we actually ship.
const NEIGHBOURS = { pt: "es", gl: "es", ca: "es", uk: "ru", be: "ru", fa: "ar", ur: "ar" };

export class WebUiI18n {
  static TRANSLATABLE_ATTRIBUTES = ["placeholder", "title", "aria-label", "alt"];

  constructor({ languages = [], defaultLanguage = "en", rtlLanguages = RTL_LANGUAGES } = {}) {
    this.languages = [...languages];
    this.defaultLanguage = defaultLanguage;
    this.rtlLanguages = [...rtlLanguages];
    this.catalogs = new Map();
    this.current = defaultLanguage;
    this.textOriginals = new WeakMap();
    this.attributeOriginals = new WeakMap();
    this.keyedOriginals = new WeakMap();
  }

  // ---- language tags ------------------------------------------------------
  static normalize(tag, supported, fallback = "en") {
    if (!tag) return fallback;
    const lower = String(tag).toLowerCase().replace("_", "-");
    const exact = supported.find((item) => item.toLowerCase() === lower);
    if (exact) return exact;
    const primary = lower.split("-")[0];
    const samePrimary = supported.find((item) => item.toLowerCase().split("-")[0] === primary);
    if (primary === "zh") {
      return supported.find((item) => item.toLowerCase() === "zh-cn") || samePrimary || fallback;
    }
    if (NEIGHBOURS[primary]) {
      const near = NEIGHBOURS[primary];
      return supported.find((item) => item.toLowerCase().split("-")[0] === near) || fallback;
    }
    return samePrimary || fallback;
  }

  isRtl(tag = this.current) {
    const primary = String(tag).toLowerCase().split("-")[0];
    return this.rtlLanguages.includes(primary);
  }

  direction(tag = this.current) {
    return this.isRtl(tag) ? "rtl" : "ltr";
  }

  // ---- catalogues ---------------------------------------------------------
  setCatalog(lang, catalog) {
    this.catalogs.set(lang, catalog instanceof Map ? catalog : new Map(Object.entries(catalog)));
  }

  hasCatalog(lang) {
    return this.catalogs.has(lang);
  }

  async load(lang, url) {
    try {
      // Catalogues change while a deployment is being developed: never cache them.
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) return false;
      this.setCatalog(lang, await response.json());
      return true;
    } catch {
      return false;
    }
  }

  catalog(lang = this.current) {
    return this.catalogs.get(lang) || null;
  }

  t(key, params = {}) {
    const catalog = this.catalog();
    const template = (catalog && catalog.get(key)) || key;
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
    );
  }

  // ---- DOM application ----------------------------------------------------
  collect(root = document.body) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (
        parent &&
        parent.tagName !== "SCRIPT" &&
        parent.tagName !== "STYLE" &&
        node.nodeValue.trim() &&
        !this.textOriginals.has(node)
      ) {
        this.textOriginals.set(node, node.nodeValue);
      }
      node = walker.nextNode();
    }
    root.querySelectorAll("*").forEach((element) => {
      if (this.attributeOriginals.has(element)) return;
      const stored = new Map();
      WebUiI18n.TRANSLATABLE_ATTRIBUTES.forEach((name) => {
        const value = element.getAttribute(name);
        if (value && value.trim()) stored.set(name, value);
      });
      if (stored.size) this.attributeOriginals.set(element, stored);
    });
    root.querySelectorAll("[data-i18n]").forEach((element) => {
      if (this.keyedOriginals.has(element)) return;
      const attributes = new Map();
      WebUiI18n.TRANSLATABLE_ATTRIBUTES.forEach((name) => {
        if (element.hasAttribute(`data-i18n-${name}`)) {
          attributes.set(name, element.getAttribute(name) || "");
        }
      });
      this.keyedOriginals.set(element, {
        text: element.textContent,
        attributes,
      });
    });
  }

  translate(lang = this.current, root = document.body) {
    const catalog = this.catalog(lang);
    this.applyKeyed(catalog, root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const original = this.textOriginals.get(node);
      if (original !== undefined) {
        const key = original.trim();
        const target = catalog ? catalog.get(key) : undefined;
        node.nodeValue = target === undefined ? original : original.replace(key, target);
      }
      node = walker.nextNode();
    }
    root.querySelectorAll("*").forEach((element) => {
      const stored = this.attributeOriginals.get(element);
      if (!stored) return;
      stored.forEach((value, name) => {
        const target = catalog ? catalog.get(value.trim()) : undefined;
        element.setAttribute(name, target === undefined ? value : target);
      });
    });
  }

  applyKeyed(catalog, root = document.body) {
    root.querySelectorAll("[data-i18n]").forEach((element) => {
      const stored = this.keyedOriginals.get(element);
      if (!stored) return;
      const key = element.getAttribute("data-i18n");
      const target = catalog ? catalog.get(key) : undefined;
      element.textContent = target === undefined ? stored.text : target;
      stored.attributes.forEach((original, name) => {
        const attributeKey = element.getAttribute(`data-i18n-${name}`);
        const attributeTarget = catalog && attributeKey ? catalog.get(attributeKey) : undefined;
        element.setAttribute(name, attributeTarget === undefined ? original : attributeTarget);
      });
    });
  }

  apply(lang, { root = document.documentElement, body = document.body } = {}) {
    this.current = lang;
    root.setAttribute("lang", lang);
    root.setAttribute("dir", this.direction(lang));
    if (body) this.translate(lang, body);
    return this;
  }
}
