// demo/chat/chat.js
// Bootstraps the Tessera chat & artifact demo: the two modes (Console and
// Copilot), the presentation axes, the SSE client, the composer with its
// references and the artifact panel. Text is always a catalogue key.

import { LANGUAGES } from "../languages.js";
import { WebUIAgentPolicy } from "../../src/rhosocial/webui/static/js/agent-policy.js";
import { WebUIArtifactPanel } from "../../src/rhosocial/webui/static/js/artifact-panel.js";
import { WebUIChatClient } from "../../src/rhosocial/webui/static/js/chat-client.js";
import { WebUIChatStore } from "../../src/rhosocial/webui/static/js/chat-store.js";
import { WebUIComposer } from "../../src/rhosocial/webui/static/js/composer.js";
import { WebUIDialog } from "../../src/rhosocial/webui/static/js/dialog.js";
import { WebUIDisclosure } from "../../src/rhosocial/webui/static/js/disclosure.js";
import { WebUII18n } from "../../src/rhosocial/webui/static/js/i18n.js";
import { WebUIMenu } from "../../src/rhosocial/webui/static/js/menu.js";
import { WebUIShortcut } from "../../src/rhosocial/webui/static/js/shortcut.js";
import { WebUISplit } from "../../src/rhosocial/webui/static/js/split.js";
import { WebUITabs } from "../../src/rhosocial/webui/static/js/tabs.js";
import { WebUITooltip } from "../../src/rhosocial/webui/static/js/tooltip.js";
import { CapabilityPopover } from "./capability-popover.js";
import { ContextView } from "./context-view.js";
import { ConversationPresence } from "./conversation-presence.js";
import { ChatDisplayOptions } from "./display-options.js";
import { ChatRenderer } from "./render.js";
import { RunStatus } from "./run-status.js";
import { enhanceSchemeToggle } from "./scheme-toggle.js";
import { ConversationSearch } from "./search-overlay.js";
import { ChatTimeline } from "./timeline.js";

(() => {
  "use strict";

  const i18n = new WebUII18n({
    languages: LANGUAGES.map((language) => language.tag),
    defaultLanguage: "zh-CN",
  });
  // The toggle needs the page's i18n so its label follows the page language;
  // the scheme select itself stays the source of truth.
  enhanceSchemeToggle(i18n);
  const root = document.documentElement;
  const shell = document.getElementById("chat-main");
  const messages = document.getElementById("messages");
  const empty = document.getElementById("chat-empty");
  const status = document.getElementById("run-status");
  const langSelect = document.getElementById("lang-select");
  const roleSelect = document.getElementById("role-select");
  const themeSelect = document.getElementById("theme-select");
  const schemeSelect = document.getElementById("scheme-select");
  const thinkingToggle = document.getElementById("thinking-toggle");
  const mentionMenu = document.getElementById("mentions");
  const input = document.getElementById("composer-input");
  const store = new WebUIChatStore();
  let client = null;
  const mode = shell.dataset.mode || "console";
  let mentions = [];
  let mentionIndex = 0;
  let presets = [];
  const contextItems = [];
  const runStatus = new RunStatus(status, { i18n });
  const presence = new ConversationPresence({
    list: document.getElementById("conversation-list"),
  });
  presence.start();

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
    if (!i18n.hasCatalog(i18n.defaultLanguage)) {
      i18n.setCatalog(i18n.defaultLanguage, await loadCatalog(i18n.defaultLanguage));
    }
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
  // The stream's own events (handshake, resync, end) are outside the chat
  // client's fixed event list, so the demo listens for them on the source.
  const connectStream = () => {
    const source = client.connect();
    source.addEventListener("stream.ready", (event) => {
      const ready = JSON.parse(event.data);
      shell.dataset.generation = String(ready.generation);
      void presence.refresh();
    });
    source.addEventListener("context.updated", (event) => {
      try {
        applyContext(JSON.parse(event.data));
      } catch {
        // A malformed context event is ignored; the next one replaces it.
      }
    });
    source.addEventListener("resync", () => {
      // Last-Event-ID is no longer replayable: rebuild from the replay that
      // follows this event, on the same connection.
      store.reset();
    });
    source.addEventListener("stream.end", () => {
      client.disconnect();
    });
    return source;
  };

  const createSession = async () => {
    if (client) client.disconnect();
    store.reset();
    client = new WebUIChatClient({ store, base: "/chat/api" });
    panel.client = client;
    const session = await client.createSession({
      scenario: mode,
      lang: i18n.current,
      role: roleSelect.value,
    });
    presets = session.presets || [];
    renderPresets();
    applyContext(session.context);
    connectStream();
    syncMotion();
    document.getElementById("composer-input").focus();
  };

  // prefers-reduced-motion: the server skips its typewriter pacing entirely.
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const syncMotion = () => {
    if (!client || !client.sessionId) return;
    void fetch(`/chat/api/sessions/${client.sessionId}/motion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reduced: motionQuery.matches }),
    });
  };
  motionQuery.addEventListener("change", syncMotion);

  // A scenario overrides the presentation through data attributes on the
  // message list or the query string; the defaults are the quiet layout.
  const display = ChatDisplayOptions.fromDataset(messages, window.location.search).apply(
    messages
  );

  // MCP servers switched off in the capability panel only grey their tool
  // calls out: the demo keeps replaying the same script.
  const disabledServers = new Set();
  const renderer = new ChatRenderer({
    i18n,
    store,
    display,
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
    // The follow-ups component only reports the pick; the demo sends it.
    onFollowUp: (text) => {
      composer.value = text;
      composer.submit();
    },
    toolEnabled: (server) => !disabledServers.has(server),
  });

  // ---- context and capabilities -------------------------------------------
  const contextDialog = document.getElementById("context-dialog");
  const contextBody = document.getElementById("context-body");
  const contextView =
    contextDialog && contextBody
      ? new ContextView({
          dialog: contextDialog,
          body: contextBody,
          opener: document.getElementById("context-button"),
          i18n,
        })
      : null;

  const capabilityTrigger = document.getElementById("capability-button");
  const capabilityElement = document.getElementById("capability-popover");
  const capability =
    capabilityTrigger && capabilityElement
      ? new CapabilityPopover({
          trigger: capabilityTrigger,
          popover: capabilityElement,
          i18n,
          onContext: () => {
            if (contextView) contextView.open();
          },
          onServerChange: (server, enabled) => {
            if (enabled) disabledServers.delete(server);
            else disabledServers.add(server);
            renderer.render(messages);
          },
        })
      : null;

  // One payload feeds every place the percentage appears: the context sheet,
  // the capability chip and the header meter.
  const applyContext = (payload) => {
    if (!payload) return;
    if (contextView) contextView.update(payload);
    if (capability) capability.setContext(payload.percent);
    const fill = document.getElementById("context-meter-fill");
    if (fill) {
      fill.style.setProperty("--context-share", `${Math.min(100, payload.percent)}%`);
    }
  };

  // ---- composer -----------------------------------------------------------
  const composer = new WebUIComposer(input, {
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

  // ---- starter prompts ----------------------------------------------------
  const presetsElement = document.getElementById("composer-presets");

  const renderPresets = () => {
    if (!presetsElement) return;
    presetsElement.setAttribute("aria-label", i18n.t("chatdemo.presets.label"));
    presetsElement.replaceChildren(
      ...presets.map((preset) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.textContent = i18n.t(preset.labelKey);
        chip.addEventListener("click", () => {
          composer.value = i18n.t(preset.promptKey);
          composer.submit();
        });
        return chip;
      })
    );
    presetsElement.hidden = presets.length === 0 || store.messages.length > 0;
  };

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

  // ---- workspace (Copilot): the work surface is primary -------------------
  const workspaceForm = document.getElementById("workspace-query");
  const workspaceInput = document.getElementById("workspace-input");
  const workspaceResult = document.getElementById("workspace-result");
  const workspaceEmpty = document.getElementById("workspace-empty");

  if (workspaceForm && workspaceInput) {
    workspaceForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = workspaceInput.value.trim();
      if (!text || !client) return;
      void client.send(text, [], { thinking: false });
      workspaceInput.value = "";
    });
  }

  // The work surface mirrors the conversation's latest result: the chat is
  // the timeline, the workspace is where the answer is actually used. It is
  // rebuilt only when the source parts change, not on every streamed chunk.
  let workspaceKey = null;
  const renderWorkspace = () => {
    if (!workspaceResult) return;
    let latest = null;
    for (let index = store.messages.length - 1; index >= 0 && !latest; index -= 1) {
      const message = store.messages[index];
      const parts = message.parts.filter((part) => ["result-table", "receipt"].includes(part.type));
      if (parts.length) latest = { message, parts };
    }
    const key = latest
      ? `${latest.message.id}:${latest.parts.map((part) => latest.message.parts.indexOf(part)).join(",")}`
      : "";
    if (key === workspaceKey) return;
    workspaceKey = key;
    workspaceResult.querySelectorAll(":scope > :not(#workspace-empty)").forEach((node) => node.remove());
    if (workspaceEmpty) workspaceEmpty.hidden = Boolean(latest);
    if (latest) {
      latest.parts.forEach((part) => workspaceResult.append(renderer.part(part, latest.message)));
    }
  };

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

  const panel = new WebUIArtifactPanel({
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

  // ---- role and session reset --------------------------------------------
  roleSelect.addEventListener("change", () => {
    if (client) void client.setRole(roleSelect.value);
  });

  const resetSession = async (conversation = null) => {
    if (!client) return;
    client.disconnect();
    const response = await client.reset(conversation ? { conversation } : {});
    store.reset();
    const data = response && response.data ? response.data : {};
    applyContext(data.context);
    connectStream();
  };

  document.getElementById("new-chat").addEventListener("click", () => {
    void resetSession();
  });

  const conversationTitle = document.getElementById("conversation-title");
  const railItems = () => document.querySelectorAll("#conversation-list [data-session]");

  // One activation path for the rail and the search overlay, so the active
  // item, the heading and the loaded conversation always move together.
  const activateSession = (sessionId) => {
    const button = Array.from(railItems()).find((item) => item.dataset.session === sessionId);
    if (!button) return;
    railItems().forEach((item) => {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-current", active ? "true" : "false");
    });
    if (conversationTitle) {
      const key = `chatdemo.session.${sessionId}`;
      conversationTitle.dataset.i18n = key;
      conversationTitle.textContent = i18n.t(key);
    }
    void resetSession(sessionId);
  };

  railItems().forEach((button) => {
    button.addEventListener("click", () => activateSession(button.dataset.session));
  });

  document.querySelectorAll("[data-context]").forEach((button) => {
    button.addEventListener("click", () => {
      const [kind, id] = button.dataset.context.split(":");
      const item = { kind, id, title: button.textContent.trim() };
      contextItems.push(item);
      composer.addReference(item);
    });
  });

  // The console page turns the rail search into an overlay; a page that keeps
  // the plain input (the Copilot rail) filters the list in place as before.
  const searchControl = document.getElementById("session-search");
  const searchDialog = document.getElementById("search-dialog");
  if (searchControl instanceof HTMLInputElement) {
    searchControl.addEventListener("input", () => {
      const query = searchControl.value.trim().toLowerCase();
      document.querySelectorAll("#conversation-list [data-session]").forEach((button) => {
        const matches = !query || button.textContent.toLowerCase().includes(query);
        button.closest("li").hidden = !matches;
      });
    });
  } else if (searchControl && searchDialog) {
    new ConversationSearch({
      trigger: searchControl,
      dialog: searchDialog,
      input: document.getElementById("search-input"),
      listbox: document.getElementById("search-listbox"),
      heading: document.getElementById("search-heading"),
      empty: document.getElementById("search-empty"),
      clear: document.getElementById("search-clear"),
      source: document.getElementById("conversation-list"),
      i18n,
      onSelect: activateSession,
    });
  }

  // ---- store → DOM --------------------------------------------------------
  // Events arrive faster than the screen refreshes, so a frame coalesces them:
  // one DOM pass per animation frame, and only the streaming text changes.
  const NEAR_BOTTOM = 48;
  let pinned = true;
  let frame = 0;
  let running = false;

  // The mini-timeline needs a positioned box exactly around the scrolling
  // list, so the list is wrapped here instead of in every chat page.
  const conversation = document.createElement("div");
  conversation.className = "chat-conversation";
  messages.parentNode.insertBefore(conversation, messages);
  conversation.append(messages);
  const timeline = new ChatTimeline({ container: conversation, list: messages, i18n });

  messages.addEventListener("scroll", () => {
    pinned =
      messages.scrollHeight - messages.scrollTop - messages.clientHeight < NEAR_BOTTOM;
  });

  const paint = () => {
    frame = 0;
    renderer.update(messages);
    timeline.sync(store.messages);
    renderWorkspace();
    empty.hidden = store.messages.length > 0;
    if (presetsElement) presetsElement.hidden = presets.length === 0 || store.messages.length > 0;
    runStatus.update(store);
    if (store.running !== running) {
      running = store.running;
      void presence.refresh();
    }
    composer.setBusy(store.running);
    if (!store.messages.length) pinned = true;
    if (pinned) messages.scrollTop = messages.scrollHeight;
  };

  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(paint);
  };

  store.subscribe(schedule);

  i18n.subscribe(() => {
    renderer.render(messages);
    renderPresets();
    runStatus.render();
    workspaceKey = null;
    renderWorkspace();
  });

  // ---- shared interactive components --------------------------------------
  WebUIDisclosure.enhanceAll();
  WebUITooltip.enhanceAll(document, { i18n });
  WebUIMenu.enhanceAll();
  WebUIDialog.enhanceAll();
  WebUITabs.enhanceAll();
  WebUIShortcut.enhanceAll();

  new WebUISplit({
    root: shell,
    handle: document.getElementById("chat-resizer"),
    storageKey: "chatdemo-artifact-width",
  });

  new WebUIAgentPolicy({ mode: mode === "console" ? "console" : "query" }).apply(shell);

  void createSession();
})();
