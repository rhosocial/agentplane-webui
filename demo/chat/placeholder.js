// demo/chat/placeholder.js
// The minimal behaviour of a Copilot placeholder page: language catalogues,
// the presentation axes and the scenario dropdown. Each scenario replaces
// this with its own entry when it is implemented.

import { LANGUAGES } from "../languages.js";
import { WebUII18n } from "../../src/rhosocial/webui/static/js/i18n.js";
import { WebUIMenu } from "../../src/rhosocial/webui/static/js/menu.js";

(() => {
  "use strict";

  const i18n = new WebUII18n({
    languages: LANGUAGES.map((language) => language.tag),
    defaultLanguage: "zh-CN",
  });
  const root = document.documentElement;
  const langSelect = document.getElementById("lang-select");

  LANGUAGES.forEach(({ tag, dir, name }) => {
    if (!langSelect) return;
    const option = document.createElement("option");
    option.value = tag;
    option.dir = dir;
    option.textContent = name;
    langSelect.append(option);
  });

  const read = async (url) => {
    try {
      const response = await fetch(url, { cache: "no-store" });
      return response.ok ? await response.json() : {};
    } catch {
      return {};
    }
  };

  const applyLanguage = async (language) => {
    for (const tag of [i18n.defaultLanguage, language]) {
      if (!i18n.hasCatalog(tag)) {
        const [shared, chat] = await Promise.all([
          read(`/demo/locales/${tag}.json`),
          read(`/demo/chat/locales/${tag}.json`),
        ]);
        i18n.setCatalog(tag, { ...shared, ...chat });
      }
    }
    i18n.apply(language);
  };

  const toggleLinks = (prefix, selected) => {
    document.querySelectorAll(`link[id^="${prefix}-"]`).forEach((link) => {
      link.disabled = link.id !== `${prefix}-${selected}`;
    });
  };

  [
    { id: "theme-select", attribute: "data-theme", key: "chatdemo-theme", links: "theme" },
    { id: "scheme-select", attribute: "data-scheme", key: "chatdemo-scheme" },
    { id: "font-select", attribute: "data-font", key: "chatdemo-font", links: "font" },
    { id: "lang-select", attribute: "lang", key: "chatdemo-lang" },
  ].forEach(({ id, attribute, key, links }) => {
    const control = document.getElementById(id);
    if (!control) return;
    const stored = window.localStorage.getItem(key);
    if (stored !== null && Array.from(control.options).some((option) => option.value === stored)) {
      control.value = stored;
    }
    const apply = () => {
      root.setAttribute(attribute, control.value);
      if (links) toggleLinks(links, control.value);
      if (id === "lang-select") {
        const option = control.selectedOptions[0];
        root.setAttribute("dir", option && option.dir ? option.dir : "ltr");
        void applyLanguage(control.value);
      }
      window.localStorage.setItem(key, control.value);
    };
    control.addEventListener("change", apply);
    apply();
  });

  WebUIMenu.enhanceAll();
})();
