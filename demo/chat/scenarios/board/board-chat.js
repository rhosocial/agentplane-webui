// demo/chat/scenarios/board/board-chat.js
// The conversation surface of the board demo. It runs a local scripted agent:
// a message is parsed into an intent, the thinking part streams, the intent
// mutates the shared board store mid-run, and the reply and a change card
// appear once the text finishes. Each topic keeps its own timeline.

import { WebUIComposer } from "../../../../src/rhosocial/webui/static/js/composer.js";
import { WebUIMarkdown } from "../../../../src/rhosocial/webui/static/js/markdown.js";
import {
  PRESETS,
  SEEDED_CONVERSATIONS,
} from "./board-data.js";
import { BoardRunner } from "./board-runner.js";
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
  if (STALE_PATTERN.test(text)) return { type: "stale" };
  if (SUMMARY_PATTERN.test(text)) return { type: "summary" };
  return { type: "unknown" };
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
      if (event === "topic" || event === "org") this.switchTopic();
      else if (event === "selection") this.syncReference();
    });

    this.renderPresets();
    this.switchTopic();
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

  // ---- references (page B: the selected card is the conversation context) --
  syncReference() {
    if (this.mode !== "b") return;
    const selectedId = this.store.selectedTaskId;
    const index = this.composer.items.findIndex((item) => item.kind === "task");
    const found = selectedId === null ? null : this.store.findTask(selectedId);
    if (!found) {
      if (index >= 0) this.composer.removeReference(index);
      return;
    }
    const title = this.t("board.ref.task", {
      id: found.task.id,
      title: taskTitle(found.task, this.i18n),
    });
    const reference = { kind: "task", id: found.task.id, title };
    if (index >= 0) {
      const existing = this.composer.items[index];
      if (existing.id === reference.id && existing.title === reference.title) return;
      this.composer.items[index] = reference;
      this.composer.renderReferences();
      return;
    }
    this.composer.addReference(reference);
  }

  // ---- topics --------------------------------------------------------------
  switchTopic() {
    const key = `${this.store.orgId}:${this.store.activeTopicId}`;
    if (key === this.currentKey) {
      this.updateTitle();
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
      const seedKey = SEEDED_CONVERSATIONS[key];
      if (seedKey) this.pushSeed(seedKey);
    }
    this.empty.hidden = record.nodes.length > 0;
    this.updateTitle();
    this.syncReference();
    this.renderPresets();
    this.scroll(true);
  }

  updateTitle() {
    if (this.elements.title) {
      this.elements.title.textContent = topicTitle(this.store.activeTopic, this.i18n);
    }
  }

  renderPresets() {
    if (!this.presetsElement) return;
    const buttons = PRESETS.map((preset) => {
      const chip = this.node("button", "chip", this.t(preset.labelKey));
      chip.type = "button";
      chip.dataset.preset = preset.id;
      chip.addEventListener("click", () => {
        if (this.busy) return;
        this.composer.value = this.t(preset.promptKey);
        this.composer.submit();
      });
      return chip;
    });
    this.presetsElement.replaceChildren(...buttons);
    this.presetsElement.hidden = false;
  }

  refresh() {
    this.updateTitle();
    this.renderPresets();
    this.syncReference();
    if (this.busy) this.status.textContent = this.t("board.chat.running");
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
          if (!this.store.focusTask(id)) {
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

  pushSeed(key) {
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
    body.append(this.rich(this.t(key)));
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
    const topicId = this.store.activeTopicId;
    this.pushUser(text, references);
    const message = this.pushAssistant();
    const intent = parseIntent(text);
    const result = { answer: "", changes: [], topicId };
    const steps = [
      { type: "thinking", text: this.t("board.chat.thinking") },
      { type: "effect", run: () => this.applyIntent(intent, result, topicId) },
      { type: "text", text: () => result.answer },
    ];
    this.run(steps, message, result);
    if (this.mode === "b") {
      // WebUIComposer clears its items right after onSend; in page B the
      // selected card is still the conversation context, so keep its chip.
      queueMicrotask(() => this.syncReference());
    }
  }

  applyIntent(intent, result, topicId) {
    const mark = this.store.logMark();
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
        topicId,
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
      let baseTitle = topicTitle(this.store.activeTopic, this.i18n);
      let parentId = intent.id;
      if (parentId !== null) {
        const found = this.store.findTask(parentId);
        if (!found) {
          result.answer = this.t("board.chat.task.notFound", { id: parentId });
          result.changes = this.store.entriesSince(mark, "agent");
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
          topicId,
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
      const topic = this.store.activeTopic;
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
    } else if (intent.type === "stale") {
      const stale = this.store.activeTopic.tasks.filter((task) => this.store.overdue(task));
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
    } else {
      result.answer = this.t("board.chat.unknown");
    }
    result.changes = this.store.entriesSince(mark, "agent");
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
      this.status.textContent = busy ? this.t("board.chat.running") : "";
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
