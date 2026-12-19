// demo/chat/chat.js
// Bootstraps the Tessera chat & artifact demo: the two modes (Console and
// Copilot), the presentation axes, the SSE client, the composer with its
// references and the artifact panel. Text is always a catalogue key.

import { LANGUAGES } from "../languages.js";
import { WebUiArtifactPanel } from "../../src/rhosocial/webui/static/js/artifact-panel.js";
import { WebUiChatClient } from "../../src/rhosocial/webui/static/js/chat-client.js";
import { WebUiChatStore } from "../../src/rhosocial/webui/static/js/chat-store.js";
import { WebUiComposer } from "../../src/rhosocial/webui/static/js/composer.js";
import { WebUiI18n } from "../../src/rhosocial/webui/static/js/i18n.js";
import { WebUiSplit } from "../../src/rhosocial/webui/static/js/split.js";
import { ChatRenderer } from "./render.js";

(() => {
  "use strict";

  const i18n = new WebUiI18n({
    languages: LANGUAGES.map((language) => language.tag),
    defaultLanguage: "zh-CN",
  });
  const root = document.documentElement;
  const shell = document.getElementById("chat-main");
  const messages = document.getElementById("messages");
  const empty = document.getElementById("chat-empty");
  const status = document.getElementById("run-status");
  const title = document.getElementById("conversation-title");
  const langSelect = document.getElementById("lang-select");
  const roleSelect = document.getElementById("role-select");
  const themeSelect = document.getElementById("theme-select");
  const schemeSelect = document.getElementById("scheme-select");
  const thinkingToggle = document.getElementById("thinking-toggle");
  const mentionMenu = document.getElementById("mentions");
  const input = document.getElementById("composer-input");
  const store = new WebUiChatStore();
  let client = null;
  let mode = "console";
  let mentions = [];
  let mentionIndex = 0;
  const contextItems = [];

  // ---- language select and catalogues -------------------------------------
  LANGUAGES.forEach(({ tag, dir, name }) => {
    const option = document.createElement("option");
    option.value = tag;
    option.dir = dir;
    option.textContent = name;
    langSelect.append(option);
  });

  const catalogs = new Map();

  const loadCatalog = async (language) => {
    if (catalogs.has(language)) return catalogs.get(language);
    const read = async (url) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        return response.ok ? await response.json() : {};
      } catch {
        return {};
      }
    };
    const [shared, chat] = await Promise.all([
      read(`/demo/locales/${language}.json`),
      read(`/demo/chat/locales/${language}.json`),
    ]);
    const merged = { ...shared, ...chat };
    catalogs.set(language, merged);
    return merged;
  };

  const applyLanguage = async (language) => {
    i18n.setCatalog(language, await loadCatalog(language));
    i18n.apply(language);
    if (client && client.sessionId) void client.setLanguage(language);
  };

  // ---- presentation axes --------------------------------------------------
  const toggleLinks = (prefix, selected) => {
    document.querySelectorAll(`link[id^="${prefix}-"]`).forEach((link) => {
      link.disabled = link.id !== `${prefix}-${selected}`;
    });
  };

  const syncSchemes = () => {
    const option = themeSelect.selectedOptions[0];
    const supported = (option && option.dataset.schemes ? option.dataset.schemes : "light dark").split(" ");
    Array.from(schemeSelect.options).forEach((item) => {
      item.disabled = item.value !== "auto" && !supported.includes(item.value);
    });
    if (schemeSelect.selectedOptions[0] && schemeSelect.selectedOptions[0].disabled) {
      schemeSelect.value = "auto";
    }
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
      if (id === "theme-select") {
        const before = schemeSelect.value;
        syncSchemes();
        if (schemeSelect.value !== before) schemeSelect.dispatchEvent(new Event("change"));
      }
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

  // ---- client and session -------------------------------------------------
  const createSession = async () => {
    if (client) client.disconnect();
    store.reset();
    client = new WebUiChatClient({ store, base: "/chat/api" });
    panel.client = client;
    await client.createSession({ scenario: mode, lang: i18n.current, role: roleSelect.value });
    client.connect();
    document.getElementById("composer-input").focus();
  };

  const renderer = new ChatRenderer({
    i18n,
    store,
    onArtifact: (artifactId, action) => {
      if (action === "open") panel.open(artifactId);
      else if (action === "reference") referenceArtifact(artifactId);
    },
    onDecision: (callId, decision) => {
      void client.decide(callId, decision);
    },
    onAnswer: (elicitationId, action, content) => {
      void client.answer(elicitationId, action, content);
    },
    onClarify: (labels) => {
      composer.value = `${labels.join(" ")} `;
      composer.textarea.focus();
    },
    onRetry: () => {
      if (input.value.trim()) composer.submit();
    },
  });

  // ---- composer -----------------------------------------------------------
  const composer = new WebUiComposer(input, {
    form: document.getElementById("composer"),
    sendButton: document.getElementById("send-button"),
    stopButton: document.getElementById("stop-button"),
    references: document.getElementById("references"),
    i18n,
    onSend: (text, references) => {
      if (!client) return;
      void client.send(text, references, {
        thinking: thinkingToggle.getAttribute("aria-pressed") === "true",
      });
    },
    onStop: () => {
      if (client) void client.cancel();
    },
    onMention: (mention) => showMentions(mention),
  });

  const pickMention = (item) => {
    composer.insertMention(item.title);
    composer.addReference(item);
    mentionMenu.hidden = true;
  };

  const renderMentions = () => {
    mentionMenu.hidden = mentions.length === 0;
    mentionMenu.replaceChildren(
      ...mentions.map((item, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "mention";
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", String(index === mentionIndex));
        button.append(document.createTextNode(item.title));
        const kind = document.createElement("span");
        kind.className = "mention__kind";
        kind.textContent = item.kind;
        button.append(kind);
        button.addEventListener("click", () => pickMention(item));
        return button;
      })
    );
  };

  const showMentions = (mention) => {
    if (!mention) {
      mentionMenu.hidden = true;
      return;
    }
    const query = mention.query.toLowerCase();
    const artifacts = Array.from(store.artifacts.values()).map((artifact) => ({
      kind: "artifact",
      id: artifact.id,
      title: artifact.title,
      version: artifact.versions.length,
    }));
    mentions = [...artifacts, ...contextItems].filter((item) =>
      `${item.title} ${item.id}`.toLowerCase().includes(query)
    );
    mentionIndex = 0;
    renderMentions();
  };

  input.addEventListener(
    "keydown",
    (event) => {
      if (mentionMenu.hidden) return;
      if (event.key === "ArrowDown") {
        mentionIndex = (mentionIndex + 1) % mentions.length;
        renderMentions();
      } else if (event.key === "ArrowUp") {
        mentionIndex = (mentionIndex - 1 + mentions.length) % mentions.length;
        renderMentions();
      } else if (event.key === "Enter" && mentions.length) {
        pickMention(mentions[mentionIndex]);
      } else if (event.key === "Escape") {
        mentionMenu.hidden = true;
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    },
    true
  );

  thinkingToggle.addEventListener("click", () => {
    const pressed = thinkingToggle.getAttribute("aria-pressed") === "true";
    thinkingToggle.setAttribute("aria-pressed", String(!pressed));
  });

  // ---- artifact panel -----------------------------------------------------
  const referenceArtifact = (artifactId) => {
    const artifact = store.artifact(artifactId);
    if (!artifact) return;
    composer.addReference({
      kind: "artifact",
      id: artifact.id,
      version: artifact.versions.length,
      title: artifact.title,
    });
  };

  const panel = new WebUiArtifactPanel({
    panel: document.getElementById("artifact-panel"),
    tabs: document.getElementById("artifact-tabs"),
    version: document.getElementById("artifact-version"),
    view: document.getElementById("artifact-view"),
    store,
    i18n,
    client,
    editor: document.getElementById("artifact-editor"),
    editArea: document.getElementById("artifact-edit-area"),
    saveButton: document.getElementById("artifact-save"),
    cancelButton: document.getElementById("artifact-cancel"),
    editButton: document.getElementById("artifact-edit"),
    referenceButton: document.getElementById("artifact-reference"),
    closeButton: document.getElementById("artifact-close"),
    onReference: (reference) => composer.addReference(reference),
    onOpen: () => { shell.dataset.artifact = "open"; },
    onClose: () => { shell.dataset.artifact = "closed"; },
  });
  shell.dataset.artifact = "closed";

  // ---- mode & role --------------------------------------------------------
  const setMode = async (next) => {
    if (next === mode) return;
    mode = next;
    shell.dataset.mode = mode;
    document.querySelectorAll("[data-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    });
    title.setAttribute("data-i18n", `chatdemo.session.${mode}`);
    i18n.localize(shell);
    document.querySelectorAll("[data-session]").forEach((button) => {
      const active = (button.dataset.session === "copilot") === (mode === "copilot");
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-current", active ? "true" : "false");
    });
    await createSession();
  };

  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.addEventListener("click", () => void setMode(button.dataset.mode));
  });

  document.querySelectorAll("[data-session]").forEach((button) => {
    button.addEventListener("click", () => {
      void setMode(button.dataset.session === "copilot" ? "copilot" : "console");
    });
  });

  document.getElementById("new-chat").addEventListener("click", () => {
    void (async () => {
      client.disconnect();
      await client.reset();
      store.reset();
      client.connect();
    })();
  });

  roleSelect.addEventListener("change", () => {
    if (client) void client.setRole(roleSelect.value);
  });

  document.querySelectorAll("[data-context]").forEach((button) => {
    button.addEventListener("click", () => {
      const [kind, id] = button.dataset.context.split(":");
      const item = { kind, id, title: button.textContent.trim() };
      contextItems.push(item);
      composer.addReference(item);
    });
  });

  const search = document.getElementById("session-search");
  search.addEventListener("input", () => {
    const query = search.value.trim().toLowerCase();
    document.querySelectorAll("#conversation-list [data-session]").forEach((button) => {
      const matches = !query || button.textContent.toLowerCase().includes(query);
      button.closest("li").hidden = !matches;
    });
  });

  // ---- store → DOM --------------------------------------------------------
  store.subscribe(() => {
    const nearBottom =
      messages.scrollHeight - messages.scrollTop - messages.clientHeight < 140;
    renderer.render(messages);
    empty.hidden = store.messages.length > 0;
    status.textContent = store.running ? i18n.t("chatdemo.status.generating") : "";
    composer.setBusy(store.running);
    if (nearBottom) messages.scrollTop = messages.scrollHeight;
  });

  i18n.subscribe(() => {
    renderer.render(messages);
  });

  new WebUiSplit({
    root: shell,
    handle: document.getElementById("chat-resizer"),
    storageKey: "chatdemo-artifact-width",
  });

  void createSession();
})();
