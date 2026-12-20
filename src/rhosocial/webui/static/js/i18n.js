// src/rhosocial/webui/static/js/i18n.js
// Framework-free browser i18n. The markup names the text it needs
// (data-i18n="key"), never a source string; catalogues map keys to messages,
// and a message may use placeholders, plural and select forms:
//
//   { "pagination.status": "Showing {start}-{end} of {total}" }
//   { "table.items": "{count, plural, one {# item} other {# items}}" }
//
// Usage:
//   const i18n = new WebUII18n({ languages: ["en", "zh-CN"], defaultLanguage: "en" });
//   await i18n.load("zh-CN", "locales/zh-CN.json");
//   i18n.apply("zh-CN");
//
// Locale-aware values (numbers, dates, currency, lists, relative time) go
// through Intl with the active language, so each surface formats the same way.

import { WebUIMessage } from "./message.js";

export const RTL_LANGUAGES = ["ar", "fa", "he", "ur"];

//: Near languages mapped onto a language we actually ship.
const NEIGHBOURS = { pt: "es", gl: "es", ca: "es", uk: "ru", be: "ru", fa: "ar", ur: "ar" };

export class WebUII18n {
  static TRANSLATABLE_ATTRIBUTES = ["placeholder", "title", "aria-label", "alt"];

  constructor({
    languages = [],
    defaultLanguage = "en",
    rtlLanguages = RTL_LANGUAGES,
    currency = "CNY",
    catalogs = {},
  } = {}) {
    this.languages = [...languages];
    this.defaultLanguage = defaultLanguage;
    this.rtlLanguages = [...rtlLanguages];
    this.currencyCode = currency;
    this.catalogs = new Map();
    Object.entries(catalogs).forEach(([language, catalog]) => {
      this.setCatalog(language, catalog);
    });
    this.current = defaultLanguage;
    this.listeners = new Set();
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
  setCatalog(language, catalog) {
    this.catalogs.set(
      language,
      catalog instanceof Map ? catalog : new Map(Object.entries(catalog))
    );
    return this;
  }

  hasCatalog(language) {
    return this.catalogs.has(language);
  }

  catalog(language = this.current) {
    return this.catalogs.get(language) || null;
  }

  async load(language, url) {
    try {
      // Catalogues change while a deployment is being developed: never cache.
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) return false;
      this.setCatalog(language, await response.json());
      return true;
    } catch {
      return false;
    }
  }

  // ---- messages -----------------------------------------------------------
  raw(key, language = this.current) {
    const catalog = this.catalog(language);
    const value = catalog ? catalog.get(key) : undefined;
    if (value !== undefined) return value;
    if (language !== this.defaultLanguage) {
      const fallback = this.catalog(this.defaultLanguage);
      if (fallback && fallback.has(key)) return fallback.get(key);
    }
    return undefined;
  }

  t(key, params = {}, language = this.current) {
    const template = this.raw(key, language);
    if (template === undefined) return key;
    return new WebUIMessage(template).format(params, this.formatters(language));
  }

  formatters(language) {
    return {
      plural: (count) => new Intl.PluralRules(language).select(count),
      number: (value) => this.number(value, {}, language),
      date: (value) => this.date(value, { dateStyle: "medium" }, language),
      time: (value) => this.date(value, { timeStyle: "short" }, language),
      currency: (value) => this.currency(value, {}, language),
    };
  }

  // ---- locale-aware formatting -------------------------------------------
  number(value, options = {}, language = this.current) {
    return new Intl.NumberFormat(language, options).format(value);
  }

  date(value, options = { dateStyle: "medium" }, language = this.current) {
    const date = value instanceof Date ? value : new Date(value);
    return new Intl.DateTimeFormat(language, options).format(date);
  }

  currency(value, options = {}, language = this.current) {
    return new Intl.NumberFormat(language, {
      style: "currency",
      currency: this.currencyCode,
      ...options,
    }).format(value);
  }

  relative(value, unit, options = { numeric: "auto" }, language = this.current) {
    return new Intl.RelativeTimeFormat(language, options).format(value, unit);
  }

  list(items, options = {}, language = this.current) {
    return new Intl.ListFormat(language, options).format(items);
  }

  // ---- change notification ------------------------------------------------
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(language = this.current) {
    this.listeners.forEach((listener) => listener(language));
  }

  // ---- DOM application ----------------------------------------------------
  params(element) {
    const raw = element.getAttribute("data-i18n-params");
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  localize(root = document.body, language = this.current) {
    root.querySelectorAll("[data-i18n]").forEach((element) => {
      element.textContent = this.t(element.getAttribute("data-i18n"), this.params(element), language);
    });
    WebUII18n.TRANSLATABLE_ATTRIBUTES.forEach((attribute) => {
      root.querySelectorAll(`[data-i18n-${attribute}]`).forEach((element) => {
        element.setAttribute(
          attribute,
          this.t(element.getAttribute(`data-i18n-${attribute}`), this.params(element), language)
        );
      });
    });
    root.querySelectorAll("[data-i18n-number]").forEach((element) => {
      element.textContent = this.number(Number(element.getAttribute("data-i18n-number")), {}, language);
    });
    root.querySelectorAll("[data-i18n-date]").forEach((element) => {
      element.textContent = this.date(element.getAttribute("data-i18n-date"), undefined, language);
    });
    root.querySelectorAll("[data-i18n-currency]").forEach((element) => {
      element.textContent = this.currency(
        Number(element.getAttribute("data-i18n-currency")),
        {},
        language
      );
    });
  }

  apply(language, { root = document.documentElement, scope = document.documentElement } = {}) {
    this.current = language;
    root.setAttribute("lang", language);
    root.setAttribute("dir", this.direction(language));
    if (scope) this.localize(scope, language);
    this.notify(language);
    return this;
  }

  // ---- pseudo-localization ------------------------------------------------
  static PSEUDO_ACCENTS = {
    a: "á", b: "ƀ", c: "ç", d: "ð", e: "é", f: "ƒ", g: "ĝ", h: "ĥ", i: "í",
    j: "ĵ", k: "ķ", l: "ļ", m: "ɱ", n: "ñ", o: "ó", p: "þ", q: "ǫ", r: "ŕ",
    s: "š", t: "ţ", u: "ú", v: "ṽ", w: "ŵ", x: "ẋ", y: "ý", z: "ž",
  };

  //: Accented and ~35% longer, to expose untranslated strings and overflow.
  static pseudo(text, { expansion = 1.35 } = {}) {
    const source = String(text);
    const mapped = source.replace(/[A-Za-z]/g, (letter) => {
      const lower = letter.toLowerCase();
      const accent = WebUII18n.PSEUDO_ACCENTS[lower] || letter;
      return letter === lower ? accent : accent.toUpperCase();
    });
    const padding = Math.max(0, Math.round(source.length * (expansion - 1)));
    return `⟦${mapped}${"·".repeat(padding)}⟧`;
  }
}
