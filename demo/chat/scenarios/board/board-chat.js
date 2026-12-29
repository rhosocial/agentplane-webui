// demo/chat/scenarios/board/board-chat.js
// The conversation surface of the board demo. It runs a local scripted agent:
// a message is parsed into an intent, the thinking part streams, the intent
// mutates the shared store mid-run, and the reply and a change card appear
// once the text finishes. Page A scopes conversations by topic; page B binds
// each conversation to the active artifact and lets the agent propose edits
// that must be reviewed and accepted in the artifact panel.

import { WebUIComposer } from "../../../../src/rhosocial/webui/static/js/composer.js";
import { WebUIMarkdown } from "../../../../src/rhosocial/webui/static/js/markdown.js";
import {
  PRESETS,
  SEEDED_CONVERSATIONS,
} from "./board-data.js";
import { BoardRunner } from "./board-runner.js";
import {
  artifactField,
  artifactTitle,
  artifactType,
  checklistItemLabel,
} from "./board-artifacts.js";
import {
  memberName,
  relativeTime,
  statusLabel,
  taskTitle,
  topicTitle,
} from "./board-view.js";

const TASK_OR_ID = /(?:#|(?:task|任务)\s*#?)(\d{2,5})\b/i;

const ADD_PATTERNS = [
  /(?:^|\b)(?:add|create|new)\s+(?:a\s+)?(?:task|todo)\s*[:：-]\s*(.+)$/i,
  /(?:^|\b)(?:add|create)\s+(?:a\s+)?task\s+(.+)$/i,
  /(?:添加|新增|新建)任务\s*[:：]\s*(.+)$/,
  /(?:添加|新增|新建)任务\s+(.+)$/,
];

const STATUS_PATTERNS = [
  ["todo", /\b(?:todo|to\s+do|not\s+started|backlog)\b|待开始|未开始|待办/i],
  ["doing", /\b(?:doing|in\s+progress|started|start)\b|执行中|进行中|正在做/i],
  ["review", /\b(?:review|in\s+review)\b|待确认|待审核|评审/i],
  ["done", /\b(?:done|complete|completed|finished)\b|已完成|完成/i],
];

const SPLIT_PATTERN = /\b(?:split|break\s+down|decompose)\b|拆解|拆分|分解/i;
const STALE_PATTERN = /\b(?:stale|inactive)\b|未活跃|长期未动|超过\s*7\s*天|7\s*天以上/i;
const SUMMARY_PATTERN =
  /\b(?:summary|summarize|summarise|overview|progress|standup)\b|汇总|进展|概览|总结/i;

const SURFACE_PATTERNS = [
  [
    "diff",
    /\bdiff\b|\bchange\s*log\b|\bchangeset\b|(?:show|open|view|see|display)[^\n]*(?:changes|history|变更|差异)|差异|变更记录|修改记录/i,
  ],
  [
    "chart",
    /\b(?:chart|graph)\b|(?:show|open|view|see|display)[^\n]*(?:progress|chart|stats|statistics)|图表|统计图|进度图/i,
  ],
  [
    "preview",
    /\bpreview\b|(?:show|open|view|see|display)[^\n]*preview|预览/i,
  ],
  [
    "board",
    /(?:show|open|back\s+to|return\s+to)[^\n]*\bboard\b|回到看板|打开看板|查看看板/i,
  ],
];

// Every registry command an artifact may run maps to one conversation preset,
// so the type decides what the composer offers. Board presets come from
// board-data.js; the other types are defined here next to their intents.
const COMMAND_PRESETS = new Map([
  ...PRESETS.map((preset) => [preset.id, preset]),
  [
    "rewrite-title",
    {
      id: "title",
      intent: "rewrite-title",
      labelKey: "board.preset.title.label",
      promptKey: "board.preset.title.prompt",
    },
  ],
  [
    "draft-summary",
    {
      id: "summary",
      intent: "draft-summary",
      labelKey: "board.preset.summaryDraft.label",
      promptKey: "board.preset.summaryDraft.prompt",
    },
  ],
  [
    "improve-seo",
    {
      id: "seo",
      intent: "improve-seo",
      labelKey: "board.preset.seo.label",
      promptKey: "board.preset.seo.prompt",
    },
  ],
  [
    "polish-body",
    {
      id: "body",
      intent: "polish-body",
      labelKey: "board.preset.body.label",
      promptKey: "board.preset.body.prompt",
    },
  ],
  [
    "check-gaps",
    {
      id: "gaps",
      intent: "gaps",
      labelKey: "board.preset.gaps.label",
      promptKey: "board.preset.gaps.prompt",
    },
  ],
  [
    "add-item",
    {
      id: "add",
      intent: "add-item",
      labelKey: "board.preset.addItem.label",
      promptKey: "board.preset.addItem.prompt",
    },
  ],
  [
    "toggle-item",
    {
      id: "complete",
      intent: "toggle-next",
      labelKey: "board.preset.complete.label",
      promptKey: "board.preset.complete.prompt",
    },
  ],
  [
    "summarize",
    {
      id: "summarize",
      intent: "summarize",
      labelKey: "board.preset.fileSummary.label",
      promptKey: "board.preset.fileSummary.prompt",
    },
  ],
  [
    "extract",
    {
      id: "extract",
      intent: "extract",
      labelKey: "board.preset.extract.label",
      promptKey: "board.preset.extract.prompt",
    },
  ],
]);

const SEEDED_ARTIFACT_TYPES = {
  board: "board.chat.seed.board",
  article: "board.chat.seed.article",
  checklist: "board.chat.seed.checklist",
  file: "board.chat.seed.file",
};

export function parseIntent(raw) {
  const text = String(raw || "").trim();
  for (const pattern of ADD_PATTERNS) {
    const match = pattern.exec(text);
    if (!match || !match[1]) continue;
    const title = match[1].trim().replace(/^["“]|["”]$/g, "").trim();
    if (title) return { type: "add", title };
  }
  const idMatch = TASK_OR_ID.exec(text);
  const id = idMatch ? Number(idMatch[1]) : null;
  if (SPLIT_PATTERN.test(text)) return { type: "split", id };
  if (id !== null) {
    for (const [status, pattern] of STATUS_PATTERNS) {
      if (pattern.test(text)) return { type: "status", id, status };
    }
  }
  for (const [surface, pattern] of SURFACE_PATTERNS) {
    if (pattern.test(text)) return { type: "surface", surface };
  }
  if (STALE_PATTERN.test(text)) return { type: "stale" };
  if (SUMMARY_PATTERN.test(text)) return { type: "summary" };
  return { type: "unknown" };
}

export function parseArtifactIntent(raw, artifact) {
  if (!artifact) return null;
  const text = String(raw || "").trim();
  if (artifact.type === "article") {
    if (/\b(?:seo|meta)\b|SEO|搜索优化/i.test(text)) return { type: "improve-seo" };
    if (/\b(?:summary|summarize|summarise|abstract|excerpt)\b|摘要|简介|总结/i.test(text)) {
      return { type: "draft-summary" };
    }
    if (/\b(?:title|headline)\b|标题/i.test(text)) return { type: "rewrite-title" };
    if (/\b(?:rewrite|polish|improve|edit|body|copy|draft)\b|润色|改写|正文|优化|起草/i.test(text)) {
      return { type: "polish-body" };
    }
    return null;
  }
  if (artifact.type === "checklist") {
    if (/\b(?:gaps?|missing|incomplete)\b|缺项|遗漏/i.test(text)) return { type: "gaps" };
    if (/\b(?:add|new)\b[^\n]*\b(?:item|entry|task)\b|(?:添加|新增|加一项)/i.test(text)) {
      const colon = /[:：]\s*(.+)$/.exec(text);
      return { type: "add-item", label: colon ? colon[1].trim() : null };
    }
    if (/\b(?:next|toggle|mark|complete|done|finish)\b|下一项|完成|勾选|标记/i.test(text)) {
      return { type: "toggle-next" };
    }
    return null;
  }
  if (artifact.type === "file") {
    if (/\b(?:extract|fields?|metadata|entities)\b|提取|字段/i.test(text)) return { type: "extract" };
    if (/\b(?:summary|summarize|summarise|overview|brief)\b|摘要|总结|概括/i.test(text)) {
      return { type: "summarize" };
    }
    return null;
  }
  return null;
}

export class BoardChat {
  constructor({ i18n, store, mode = "a", live = null, elements }) {
    this.i18n = i18n;
    this.store = store;
    this.mode = mode;
    this.live = live;
    this.elements = elements;
    this.messages = elements.messages;
    this.empty = elements.empty;
    this.status = elements.status;
    this.presetsElement = elements.presets;
    this.runner = new BoardRunner();
    this.conversations = new Map();
    this.currentKey = null;
    this.record = null;
    this.activeMessage = null;
    this.runToken = 0;
    this.follow = true;
    this.pendingIntent = null;

    this.messages.addEventListener("scroll", () => {
      const distance =
        this.messages.scrollHeight - this.messages.scrollTop - this.messages.clientHeight;
      this.follow = distance < 80;
    });

    this.composer = new WebUIComposer(elements.input, {
      form: elements.form,
      sendButton: elements.send,
      stopButton: elements.stop,
      references: elements.references,
      i18n: this.i18n,
      onSend: (text, references) => this.handleSend(text, references),
      onStop: () => this.stop(),
    });

    this.store.subscribe((event) => {
      if (this.mode === "b") {
        if (event === "artifact" || event === "org") this.switchContext();
        else if (event === "artifact-updated") this.refreshBinding();
        else if (event === "selection") this.syncReference();
      } else if (event === "topic" || event === "org") {
        this.switchContext();
      }
    });

    this.renderPresets();
    this.switchContext();
  }

  t(key, params = {}) {
    return this.i18n.t(key, params);
  }

  node(tag, className = null, text = null) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== null) element.textContent = text;
    return element;
  }

  get busy() {
    return this.runner.running;
  }

  contextKey() {
    if (this.mode === "b") {
      return `${this.store.orgId}:artifact:${this.store.activeArtifactId}`;
    }
    return `${this.store.orgId}:${this.store.activeTopicId}`;
  }

  artifactReference(artifact) {
    const typeLabel = this.t(artifactType(artifact).labelKey);
    return {
      kind: "artifact",
      id: artifact.id,
      title: this.t("board.ref.artifact", {
        type: typeLabel,
        title: artifactTitle(artifact, this.i18n),
      }),
      version: artifact.version,
    };
  }

  taskReference(found) {
    return {
      kind: "task",
      id: found.task.id,
      title: this.t("board.ref.task", {
        id: found.task.id,
        title: taskTitle(found.task, this.i18n),
      }),
    };
  }

  // ---- references (page B: the artifact and selected task are the context) --
  syncReference() {
    if (this.mode !== "b") return;
    const wanted = [];
    const artifact = this.store.activeArtifact;
    if (artifact) wanted.push(this.artifactReference(artifact));
    const selectedId = this.store.selectedTaskId;
    if (selectedId !== null) {
      const found = this.store.findTask(selectedId);
      if (found) wanted.push(this.taskReference(found));
    }
    const extra = this.composer.items.filter(
      (item) => item.kind !== "artifact" && item.kind !== "task"
    );
    const next = [...wanted, ...extra];
    const same =
      next.length === this.composer.items.length &&
      next.every((item, index) => {
        const current = this.composer.items[index];
        return (
          current.kind === item.kind &&
          current.id === item.id &&
          current.title === item.title &&
          current.version === item.version
        );
      });
    if (same) return;
    this.composer.items = next;
    this.composer.renderReferences();
  }

  // ---- conversation contexts ----------------------------------------------
  seedForContext() {
    if (this.mode === "b") {
      const artifact = this.store.activeArtifact;
      if (!artifact) return null;
      const key = SEEDED_ARTIFACT_TYPES[artifact.type];
      if (!key) return null;
      return { key, params: { artifact: artifactTitle(artifact, this.i18n) } };
    }
    const key = SEEDED_CONVERSATIONS[`${this.store.orgId}:${this.store.activeTopicId}`];
    return key ? { key, params: {} } : null;
  }

  switchContext() {
    const key = this.contextKey();
    if (key === this.currentKey) {
      this.refreshBinding();
      return;
    }
    this.abortRun();
    this.currentKey = key;
    this.messages.replaceChildren();
    let record = this.conversations.get(key);
    if (!record) {
      record = { nodes: [], seeded: false };
      this.conversations.set(key, record);
    }
    this.record = record;
    if (record.nodes.length > 0) this.messages.append(...record.nodes);
    if (!record.seeded) {
      record.seeded = true;
      const seed = this.seedForContext();
      if (seed) this.pushSeed(seed);
    }
    this.empty.hidden = record.nodes.length > 0;
    this.updateHeader();
    this.syncReference();
    this.renderPresets();
    this.scroll(true);
  }

  refreshBinding() {
    this.updateHeader();
    this.syncReference();
  }

  updateHeader() {
    const title = this.elements.title;
    const context = this.elements.context;
    if (this.mode === "b") {
      const artifact = this.store.activeArtifact;
      if (artifact) {
        const typeLabel = this.t(artifactType(artifact).labelKey);
        const status = this.t(`board.artifact.status.${artifact.status}`);
        if (title) title.textContent = artifactTitle(artifact, this.i18n);
        if (context) {
          context.textContent = this.t("board.chat.boundContext", {
            type: typeLabel,
            version: artifact.version,
            status,
          });
        }
        if (this.elements.input) {
          this.elements.input.placeholder = this.t("board.chat.composer.placeholder.bound", {
            type: typeLabel,
          });
        }
      } else {
        if (title) title.textContent = this.t("board.chat.noArtifact.title");
        if (context) context.textContent = "";
        if (this.elements.input) {
          this.elements.input.placeholder = this.t("board.chat.composer.placeholder.noArtifact");
        }
      }
    } else {
      if (title) title.textContent = topicTitle(this.store.activeTopic, this.i18n);
      if (context) context.textContent = "";
      if (this.elements.input) {
        this.elements.input.placeholder = this.t("board.chat.composer.placeholder");
      }
    }
    this.updateEmptyCopy();
  }

  updateEmptyCopy() {
    if (!this.empty) return;
    const title = this.empty.querySelector(".chat-empty__title") || this.empty.children[0];
    const hint = this.empty.querySelectorAll("span")[1] || this.empty.children[1];
    if (this.mode === "b") {
      const hasArtifact = Boolean(this.store.activeArtifact);
      if (title) {
        title.textContent = this.t(
          hasArtifact ? "board.chat.empty.bound.title" : "board.chat.empty.noArtifact.title"
        );
      }
      if (hint) {
        hint.textContent = this.t(
          hasArtifact ? "board.chat.empty.bound.hint" : "board.chat.empty.noArtifact.hint"
        );
      }
    } else {
      if (title) title.textContent = this.t("board.chat.empty.title");
      if (hint) hint.textContent = this.t("board.chat.empty.hint");
    }
  }

  presetsForContext() {
    if (this.mode !== "b") return PRESETS;
    const artifact = this.store.activeArtifact;
    if (!artifact) return [];
    const commands = artifactType(artifact).commands || [];
    const presets = commands.map((command) => COMMAND_PRESETS.get(command)).filter(Boolean);
    return presets.length ? presets : PRESETS;
  }

  renderPresets() {
    if (!this.presetsElement) return;
    const presets = this.presetsForContext();
    const buttons = presets.map((preset) => {
      const chip = this.node("button", "chip", this.t(preset.labelKey));
      chip.type = "button";
      chip.dataset.preset = preset.id;
      chip.addEventListener("click", () => {
        if (this.busy) return;
        const prompt = this.t(preset.promptKey);
        this.composer.value = prompt;
        this.pendingIntent = null;
        if (this.mode === "b" && this.store.activeArtifact && this.store.activeArtifact.type !== "board") {
          this.pendingIntent =
            parseArtifactIntent(prompt, this.store.activeArtifact) || { type: preset.intent };
        }
        this.composer.submit();
      });
      return chip;
    });
    this.presetsElement.replaceChildren(...buttons);
    this.presetsElement.hidden = presets.length === 0;
  }

  refresh() {
    this.updateHeader();
    this.renderPresets();
    this.syncReference();
    if (this.busy) {
      this.status.textContent = this.t(
        this.mode === "b" ? "board.chat.working" : "board.chat.running"
      );
    }
    this.empty.hidden = Boolean(this.record && this.record.nodes.length > 0);
  }

  // ---- message primitives --------------------------------------------------
  appendNode(item) {
    this.messages.append(item);
    if (this.record) this.record.nodes.push(item);
    this.empty.hidden = true;
    this.scroll();
  }

  linkTaskRefs(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    const pattern = /#(\d{2,5})\b/g;
    textNodes.forEach((node) => {
      const text = node.nodeValue || "";
      if (!pattern.test(text)) return;
      pattern.lastIndex = 0;
      const fragment = document.createDocumentFragment();
      let index = 0;
      let match = pattern.exec(text);
      while (match) {
        if (match.index > index) {
          fragment.append(document.createTextNode(text.slice(index, match.index)));
        }
        const id = Number(match[1]);
        const button = this.node("button", "task-ref", `#${id}`);
        button.type = "button";
        button.dataset.taskId = String(id);
        button.addEventListener("click", () => {
          if (!this.focusTask(id)) {
            this.announce(this.t("board.chat.task.notFound", { id }));
          }
        });
        fragment.append(button);
        index = match.index + match[0].length;
        match = pattern.exec(text);
      }
      if (index < text.length) fragment.append(document.createTextNode(text.slice(index)));
      node.replaceWith(fragment);
    });
  }

  focusTask(taskId) {
    const found = this.store.findTask(taskId);
    if (!found) return false;
    if (this.mode === "b") {
      const board = this.store.artifacts.find(
        (artifact) => artifact.type === "board" && artifact.topicId === found.topic.id
      );
      if (board && board.id !== this.store.activeArtifactId) {
        this.store.setArtifact(board.id);
      }
    }
    return this.store.focusTask(taskId);
  }

  rich(text) {
    const wrapper = document.createElement("div");
    wrapper.append(WebUIMarkdown.render(text));
    this.linkTaskRefs(wrapper);
    const fragment = document.createDocumentFragment();
    while (wrapper.firstChild) fragment.append(wrapper.firstChild);
    return fragment;
  }

  inlineRefs(text) {
    const span = document.createElement("span");
    span.textContent = text;
    this.linkTaskRefs(span);
    return span;
  }

  pushSeed({ key, params = {} } = {}) {
    const item = this.node("li");
    const article = this.node("article", "message message--assistant");
    article.dataset.state = "done";
    const meta = this.node("div", "message__meta");
    meta.append(
      this.node(
        "span",
        "message__time numeric",
        this.i18n.date(new Date(), { timeStyle: "short" })
      )
    );
    const body = this.node("div", "message__body");
    body.append(this.rich(this.t(key, params)));
    article.append(meta, body);
    item.append(article);
    this.appendNode(item);
  }

  pushUser(text, references) {
    const item = this.node("li");
    const article = this.node("article", "message message--user");
    const meta = this.node("div", "message__meta");
    meta.append(
      this.node(
        "span",
        "message__time numeric",
        this.i18n.date(new Date(), { timeStyle: "short" })
      )
    );
    const body = this.node("div", "message__body");
    body.append(this.node("p", "message__text", text));
    (references || []).forEach((reference) => {
      const chip = this.node("span", "reference-chip");
      chip.append(this.node("span", "reference-chip__title", reference.title || reference.id));
      if (reference.version) {
        chip.append(this.node("span", "reference-chip__meta", `v${reference.version}`));
      }
      body.append(chip);
    });
    article.append(meta, body);
    item.append(article);
    this.appendNode(item);
    return item;
  }

  pushAssistant() {
    const item = this.node("li");
    const article = this.node("article", "message message--assistant");
    article.dataset.state = "streaming";
    const meta = this.node("div", "message__meta");
    const cursor = this.node("span", "cursor");
    cursor.setAttribute("aria-hidden", "true");
    meta.append(cursor);
    const body = this.node("div", "message__body");
    article.append(meta, body);
    item.append(article);
    this.appendNode(item);
    return { item, article, body, cursor };
  }

  // ---- sending -------------------------------------------------------------
  handleSend(text, references) {
    if (this.busy) return;
    if (this.mode === "b" && !this.store.activeArtifact) {
      this.announce(this.t("board.chat.noArtifact.alert"));
      return;
    }
    const pendingIntent = this.pendingIntent;
    this.pendingIntent = null;
    const artifact = this.mode === "b" ? this.store.activeArtifact : null;
    const context = {
      topicId: this.store.activeTopicId,
      artifactId: artifact ? artifact.id : null,
    };
    let messageReferences = references || [];
    if (this.mode === "b" && artifact) {
      messageReferences = messageReferences.filter((item) => item.kind !== "artifact");
      messageReferences.unshift(this.artifactReference(artifact));
    }
    this.pushUser(text, messageReferences);
    const message = this.pushAssistant();
    let intent;
    if (pendingIntent) {
      intent = pendingIntent;
    } else if (this.mode === "b" && artifact && artifact.type !== "board") {
      intent = parseArtifactIntent(text, artifact) || parseIntent(text);
    } else {
      intent = parseIntent(text);
    }
    const result = {
      answer: "",
      changes: [],
      surfaces: [],
      topicId: context.topicId,
      artifactId: context.artifactId,
    };
    const thinkingKey =
      this.mode === "b" && artifact && artifact.type !== "board"
        ? "board.chat.thinking.artifact"
        : "board.chat.thinking";
    const steps = [
      { type: "thinking", text: this.t(thinkingKey) },
      { type: "effect", run: () => this.applyIntent(intent, result, context) },
      { type: "text", text: () => result.answer },
    ];
    this.run(steps, message, result);
    if (this.mode === "b") {
      // WebUIComposer clears its items right after onSend; the active artifact
      // remains the bound context, so restore its chip immediately.
      queueMicrotask(() => this.syncReference());
    }
  }

  applyIntent(intent, result, context) {
    const mark = this.store.logMark();
    if (this.mode === "b") {
      const artifact = context.artifactId
        ? this.store.findArtifact(context.artifactId)
        : this.store.activeArtifact;
      if (!artifact) {
        result.answer = this.t("board.chat.unknown");
      } else if (artifact.type === "board") {
        this.applyBoardIntent(intent, result, artifact.topicId, context);
      } else {
        this.applyArtifactIntent(intent, result, artifact);
      }
    } else {
      this.applyBoardIntent(intent, result, context.topicId, context);
    }
    result.changes = this.store.entriesSince(mark, "agent");
  }

  setSurfaceFeedback(surface, result, extra = []) {
    if (this.mode !== "a") return;
    this.store.setSurface(surface);
    result.surfaces = [surface, ...extra];
  }

  applyBoardIntent(intent, result, topicId, context) {
    const topic = this.store.topics.find((item) => item.id === topicId) || this.store.activeTopic;
    if (intent.type === "surface" && this.mode === "a") {
      this.store.setSurface(intent.surface);
      result.answer = this.t("board.chat.surface.reply", {
        surface: this.t(`board.surface.${intent.surface}`),
      });
      result.surfaces = [intent.surface];
      return;
    }
    if (intent.type === "status") {
      const found = this.store.findTask(intent.id);
      if (!found) {
        result.answer = this.t("board.chat.task.notFound", { id: intent.id });
      } else {
        const updated = this.store.updateStatus(intent.id, intent.status, { source: "agent" });
        if (updated.same) {
          result.answer = this.t("board.chat.status.same", {
            id: intent.id,
            status: statusLabel(intent.status, this.i18n),
          });
        } else {
          result.answer = this.t("board.chat.status.reply", {
            id: intent.id,
            from: statusLabel(updated.from, this.i18n),
            to: statusLabel(intent.status, this.i18n),
          });
        }
      }
    } else if (intent.type === "add") {
      const task = this.store.addTask({
        topicId: topic.id,
        title: intent.title,
        status: "todo",
        tags: [],
        source: "agent",
      });
      result.answer = task
        ? this.t("board.chat.add.reply", {
            id: task.id,
            title: task.title,
            status: statusLabel("todo", this.i18n),
          })
        : this.t("board.chat.unknown");
    } else if (intent.type === "split") {
      let baseTitle = topicTitle(topic, this.i18n);
      let parentId = intent.id;
      if (parentId !== null) {
        const found = this.store.findTask(parentId);
        if (!found) {
          result.answer = this.t("board.chat.task.notFound", { id: parentId });
          return;
        }
        baseTitle = taskTitle(found.task, this.i18n);
        if (found.task.status === "todo") {
          this.store.updateStatus(parentId, "doing", { source: "agent" });
        }
      }
      const created = [];
      for (let index = 1; index <= 3; index += 1) {
        const title = this.t("board.chat.split.item", { title: baseTitle, index });
        const task = this.store.addTask({
          topicId: topic.id,
          title,
          status: "todo",
          tags: [],
          source: "agent",
        });
        if (task) created.push(task);
      }
      const lines = created.map((task) => `- #${task.id} ${task.title}`).join("\n");
      result.answer =
        this.t("board.chat.split.reply", { count: created.length, title: baseTitle }) +
        (lines ? `\n\n${lines}` : "");
    } else if (intent.type === "summary") {
      const counts = this.store.counts(topic, "all");
      result.answer = this.t("board.chat.summary.reply", {
        topic: topicTitle(topic, this.i18n),
        total: counts.total,
        todo: counts.todo,
        doing: counts.doing,
        review: counts.review,
        done: counts.done,
        stale: counts.stale,
      });
      const open = topic.tasks.filter((task) => task.status !== "done").slice(0, 6);
      if (open.length) {
        result.answer +=
          "\n\n" +
          open
            .map(
              (task) =>
                `- #${task.id} ${taskTitle(task, this.i18n)} · ${statusLabel(task.status, this.i18n)}`
            )
            .join("\n");
      }
      this.setSurfaceFeedback("chart", result, ["preview"]);
    } else if (intent.type === "stale") {
      const stale = topic.tasks.filter((task) => this.store.overdue(task));
      if (stale.length === 0) {
        result.answer = this.t("board.chat.stale.none");
      } else {
        result.answer =
          this.t("board.chat.stale.reply", { count: stale.length }) +
          "\n\n" +
          stale
            .map(
              (task) =>
                `- #${task.id} ${taskTitle(task, this.i18n)} · ${statusLabel(task.status, this.i18n)}`
            )
            .join("\n");
      }
      this.setSurfaceFeedback("chart", result);
    } else {
      result.answer = this.t("board.chat.unknown");
    }
    if (["status", "add", "split"].includes(intent.type)) {
      this.setSurfaceFeedback("diff", result);
    }
  }

  applyArtifactIntent(intent, result, artifact) {
    if (artifact.type === "article") {
      this.applyArticleIntent(intent, result, artifact);
      return;
    }
    if (artifact.type === "checklist") {
      this.applyChecklistIntent(intent, result, artifact);
      return;
    }
    if (artifact.type === "file") {
      this.applyFileIntent(intent, result, artifact);
      return;
    }
    result.answer = this.t("board.chat.unknown");
  }

  submitProposal(artifact, changes, { reasonKey = "board.history.agent" } = {}) {
    if (!changes.length) return null;
    const fields = {};
    changes.forEach((change) => {
      fields[change.field] = change.after;
    });
    return this.store.setProposal(artifact.id, {
      title: artifactTitle(artifact, this.i18n),
      reasonKey,
      fields,
      changes,
    });
  }

  applyArticleIntent(intent, result, artifact) {
    const title = artifactTitle(artifact, this.i18n);
    const value = (field) => artifactField(artifact, field, this.i18n);
    const brand = this.t("board.brand.name");
    let changes = [];
    if (intent.type === "rewrite-title") {
      const after = this.t("board.proposal.article.titleValue", { title });
      changes = [{ field: "title", before: title, after }];
    } else if (intent.type === "draft-summary") {
      const after = this.t("board.proposal.article.summaryValue", { title });
      changes = [{ field: "summary", before: value("summary"), after }];
    } else if (intent.type === "improve-seo") {
      const seoTitle = this.t("board.proposal.article.seoTitleValue", { title, brand });
      const seoDescription = this.t("board.proposal.article.seoDescriptionValue", {
        title,
        brand,
      });
      changes = [
        { field: "seoTitle", before: value("seoTitle"), after: seoTitle },
        { field: "seoDescription", before: value("seoDescription"), after: seoDescription },
      ].filter((change) => change.before !== change.after);
    } else if (intent.type === "polish-body") {
      const current = value("body");
      const addendum = this.t("board.proposal.article.bodyAddendum");
      const after = current.includes(addendum)
        ? current
        : current
          ? `${current}\n\n${addendum}`
          : addendum;
      changes = [{ field: "body", before: current, after }];
    } else {
      result.answer = this.t("board.chat.unknown.article");
      return;
    }
    changes = changes.filter((change) => change.before !== change.after);
    if (!changes.length) {
      const fields = {
        "rewrite-title": ["title"],
        "draft-summary": ["summary"],
        "improve-seo": ["seoTitle", "seoDescription"],
        "polish-body": ["body"],
      };
      const fieldLabel = (fields[intent.type] || [])
        .map((field) => this.t(`board.field.${field}`))
        .join(", ");
      result.answer = this.t("board.chat.proposal.noChange", { fields: fieldLabel });
      return;
    }
    const proposal = this.submitProposal(artifact, changes);
    if (!proposal) {
      result.answer = this.t("board.chat.unknown.article");
      return;
    }
    result.answer = this.t("board.chat.proposal.ready", {
      fields: changes.map((change) => this.t(`board.field.${change.field}`)).join(", "),
      version: artifact.version,
    });
    result.proposalCreated = true;
    result.artifactId = artifact.id;
  }

  applyChecklistIntent(intent, result, artifact) {
    const items = artifact.data && Array.isArray(artifact.data.items) ? artifact.data.items : [];
    const done = items.filter((item) => item.done).length;
    if (intent.type === "gaps") {
      const next = items.find((item) => !item.done);
      result.answer = next
        ? this.t("board.chat.checklist.gaps", {
            done,
            total: items.length,
            remaining: items.length - done,
            item: checklistItemLabel(next, this.i18n),
          })
        : this.t("board.chat.checklist.allDone");
      return;
    }
    if (intent.type === "add-item") {
      const label = intent.label || this.t("board.chat.checklist.defaultItem");
      const added = this.store.addChecklistItem(artifact.id, {
        label,
        owner: this.store.currentUser,
        source: "agent",
      });
      result.answer = added
        ? this.t("board.chat.checklist.added", { item: label })
        : this.t("board.chat.unknown.checklist");
      return;
    }
    if (intent.type === "toggle-next") {
      const next = items.find((item) => !item.done);
      if (!next) {
        result.answer = this.t("board.chat.checklist.allDone");
        return;
      }
      const label = checklistItemLabel(next, this.i18n);
      this.store.toggleChecklistItem(artifact.id, next.id, true, { source: "agent" });
      result.answer = this.t("board.chat.checklist.toggled", { item: label });
      return;
    }
    result.answer = this.t("board.chat.unknown.checklist");
  }

  applyFileIntent(intent, result, artifact) {
    const title = artifactTitle(artifact, this.i18n);
    if (intent.type === "extract") {
      result.answer = this.t("board.chat.file.extracted", { title });
      return;
    }
    if (intent.type === "summarize") {
      result.answer = this.t("board.chat.file.summary", { title });
      return;
    }
    result.answer = this.t("board.chat.unknown.file");
  }

  run(steps, message, result) {
    const token = (this.runToken += 1);
    this.activeMessage = message;
    this.setBusy(true);
    this.runner.run(steps, {
      partStarted: (part) => {
        if (token === this.runToken) this.startPart(message, part);
      },
      partDelta: (part) => {
        if (token === this.runToken) this.updatePart(part);
      },
      partFinished: (part) => {
        if (token === this.runToken) this.finishPart(part);
      },
      runFinished: ({ cancelled }) => {
        if (token !== this.runToken) return;
        this.activeMessage = null;
        this.finishRun(message, { cancelled, result });
      },
    });
  }

  stop() {
    const message = this.activeMessage;
    this.activeMessage = null;
    this.runToken += 1;
    this.runner.cancel();
    this.runner.running = false;
    if (message) this.finishRun(message, { cancelled: true });
    else this.setBusy(false);
  }

  abortRun() {
    const message = this.activeMessage;
    this.activeMessage = null;
    this.runToken += 1;
    this.runner.cancel();
    this.runner.running = false;
    if (message) this.finishRun(message, { cancelled: true });
    else this.setBusy(false);
  }

  setBusy(busy) {
    this.composer.setBusy(busy);
    if (this.status) {
      this.status.textContent = busy
        ? this.t(this.mode === "b" ? "board.chat.working" : "board.chat.running")
        : "";
      this.status.dataset.state = busy ? "working" : "idle";
    }
  }

  // ---- streaming parts -----------------------------------------------------
  startPart(message, part) {
    if (part.type === "thinking") {
      const details = this.node("details", "part part--thinking");
      details.open = true;
      const summary = this.node("summary", "thinking__summary");
      summary.append(this.node("span", "thinking__shimmer", this.t("board.chat.thinking.running")));
      const body = this.node("div", "thinking__body");
      details.append(summary, body);
      part.element = details;
      part.summary = summary;
      part.body = body;
      message.body.append(details);
    } else if (part.type === "text") {
      const container = this.node("div", "part");
      const plain = this.node("div", "part__stream");
      plain.setAttribute("dir", "auto");
      container.append(plain);
      part.element = container;
      part.plain = plain;
      message.body.append(container);
    }
    this.scroll();
  }

  updatePart(part) {
    if (part.type === "thinking" && part.body) part.body.textContent = part.text;
    else if (part.type === "text" && part.plain) part.plain.textContent = part.text;
    this.scroll();
  }

  finishPart(part) {
    if (part.type === "thinking" && part.summary) {
      const seconds = Math.max(1, Math.round((part.durationMs || 0) / 1000));
      part.summary.replaceChildren(
        this.node(
          "span",
          null,
          this.t("board.chat.thinking.done", { seconds: this.i18n.number(seconds) })
        )
      );
    } else if (part.type === "text" && part.plain) {
      const rendered = this.rich(part.text);
      part.plain.replaceWith(rendered);
      part.plain = null;
    }
  }

  changeTitle(entry) {
    if (entry.title) return entry.title;
    if (entry.titleKey && this.i18n.raw(entry.titleKey) !== undefined) {
      return this.t(entry.titleKey);
    }
    const artifact = entry.artifactId ? this.store.findArtifact(entry.artifactId) : null;
    if (artifact) return artifactTitle(artifact, this.i18n);
    return this.t("board.artifact.untitled");
  }

  describeChange(entry) {
    if (entry.type === "status") {
      return this.t("board.change.status", {
        id: entry.taskId,
        from: statusLabel(entry.from, this.i18n),
        to: statusLabel(entry.to, this.i18n),
      });
    }
    if (entry.type === "added") {
      return this.t("board.change.added", { id: entry.taskId, title: entry.title });
    }
    if (entry.type === "deleted") {
      return this.t("board.change.deleted", { id: entry.taskId, title: entry.title });
    }
    if (entry.type === "assigned") {
      return this.t("board.change.assigned", {
        id: entry.taskId,
        name: entry.assignee ? memberName(entry.assignee, this.i18n) : this.t("board.card.unassigned"),
      });
    }
    if (entry.type === "artifact-updated") {
      const artifact = entry.artifactId ? this.store.findArtifact(entry.artifactId) : null;
      const title = entry.title || (artifact ? artifactTitle(artifact, this.i18n) : this.t("board.artifact.untitled"));
      const fields = (entry.fields || [])
        .map((field) => {
          const key = `board.field.${field}`;
          return this.i18n.raw(key) !== undefined ? this.t(key) : field;
        })
        .join(", ");
      return this.t("board.change.artifactUpdated", {
        title,
        fields,
        version: entry.version,
      });
    }
    if (entry.type === "artifact-created") {
      return this.t("board.change.artifactCreated", { title: this.changeTitle(entry) });
    }
    if (entry.type === "artifact-deleted") {
      return this.t("board.change.artifactDeleted", { title: this.changeTitle(entry) });
    }
    if (entry.type === "checklist-add") {
      return this.t("board.change.checklistAdded", { item: entry.label });
    }
    if (entry.type === "checklist-toggle") {
      let label = entry.label;
      if (!label) {
        const artifact = entry.artifactId ? this.store.findArtifact(entry.artifactId) : null;
        const item =
          artifact && artifact.data && Array.isArray(artifact.data.items)
            ? artifact.data.items.find((candidate) => candidate.id === entry.itemId)
            : null;
        label = item ? checklistItemLabel(item, this.i18n) : this.t("board.checklist.untitledItem");
      }
      return this.t(
        entry.done ? "board.change.checklistDone" : "board.change.checklistReopened",
        { item: label }
      );
    }
    if (entry.type === "proposal-rejected") {
      return this.t("board.change.proposalRejected", { title: this.changeTitle(entry) });
    }
    return "";
  }

  appendChangeCard(body, changes) {
    const card = this.node("div", "change-card");
    const head = this.node("div", "change-card__head");
    head.append(
      this.node("span", "change-card__dot"),
      this.node("strong", "change-card__title", this.t("board.change.title")),
      this.node("span", "badge badge--info change-card__count", this.t("board.change.count", {
        count: changes.length,
      }))
    );
    const list = this.node("ul", "change-card__list");
    changes.forEach((entry) => {
      const item = this.node("li", "change-card__item");
      const text = this.describeChange(entry);
      if (text) item.append(this.inlineRefs(text));
      list.append(item);
    });
    card.append(head, list);
    body.append(card);
    this.scroll();
  }

  appendSurfaceActions(body, surfaces) {
    const row = this.node("div", "surface-actions");
    surfaces.forEach((surface) => {
      const button = this.node("button", "button button--sm surface-action");
      button.type = "button";
      button.dataset.surface = surface;
      button.textContent = this.t("board.chat.openSurface", {
        surface: this.t(`board.surface.${surface}`),
      });
      button.addEventListener("click", () => {
        this.store.setSurface(surface);
        this.announce(
          this.t("board.announce.surface", {
            surface: this.t(`board.surface.${surface}`),
          })
        );
      });
      row.append(button);
    });
    body.append(row);
    this.scroll();
  }

  appendReviewAction(body, artifactId) {
    const row = this.node("div", "surface-actions");
    const button = this.node("button", "button button--sm surface-action", this.t("board.chat.reviewProposal"));
    button.type = "button";
    button.addEventListener("click", () => {
      this.store.emit("focus-proposal", { artifactId });
    });
    row.append(button);
    body.append(row);
    this.scroll();
  }

  finishRun(message, { cancelled = false, result = null } = {}) {
    this.setBusy(false);
    if (!message) return;
    message.article.dataset.state = cancelled ? "stopped" : "done";
    if (message.cursor) {
      message.cursor.remove();
      message.cursor = null;
    }
    if (cancelled) {
      const meta = message.article.querySelector(".message__meta");
      if (meta) meta.append(this.node("span", "badge", this.t("board.chat.stopped")));
      return;
    }
    if (result && result.changes && result.changes.length > 0) {
      this.appendChangeCard(message.body, result.changes);
    }
    if (result && result.surfaces && result.surfaces.length > 0 && this.mode === "a") {
      this.appendSurfaceActions(message.body, result.surfaces);
    }
    if (result && result.proposalCreated && this.mode === "b") {
      this.appendReviewAction(message.body, result.artifactId);
    }
    this.announce(this.t("board.chat.replyReady"));
  }

  scroll(force = false) {
    if (!force && !this.follow) return;
    this.messages.scrollTop = this.messages.scrollHeight;
  }

  announce(message) {
    if (!this.live) return;
    this.live.textContent = "";
    window.setTimeout(() => {
      this.live.textContent = message;
    }, 30);
  }
}
