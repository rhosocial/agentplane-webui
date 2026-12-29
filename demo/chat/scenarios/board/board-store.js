// demo/chat/scenarios/board/board-store.js
// In-memory state for the board demo: one workspace per organisation with
// topics, tasks, the active topic, the resource scope and the selected task.
// Listeners receive (event, detail) after every change; the view, the chat and
// the application each react to the events they care about.

import {
  CURRENT_USER,
  MEMBERS,
  SCOPES,
  STATUS_IDS,
  buildWorkspace,
} from "./board-data.js";

const STALE_MS = 7 * 24 * 60 * 60 * 1000;

export class BoardStore {
  constructor({ fixture = buildWorkspace(), currentUser = CURRENT_USER } = {}) {
    this.workspaces = fixture;
    this.currentUser = currentUser;
    this.listeners = new Set();
    this.log = [];
    this.sequence = 0;
    this.orgId = Object.keys(fixture)[0];
    this.scope = "all";
    this.selectedTaskId = null;
    this.activeTopicId = this.workspace.topics[0].id;
  }

  get workspace() {
    return this.workspaces[this.orgId];
  }

  get topics() {
    return this.workspace.topics;
  }

  get activeTopic() {
    return this.topics.find((item) => item.id === this.activeTopicId) || this.topics[0];
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event, detail = null) {
    this.listeners.forEach((listener) => listener(event, detail));
  }

  // ---- selection / navigation ---------------------------------------------
  setOrg(orgId) {
    if (!this.workspaces[orgId] || orgId === this.orgId) return;
    this.orgId = orgId;
    const workspace = this.workspace;
    this.activeTopicId = workspace.topics[0].id;
    this.scope = "all";
    this.selectedTaskId = null;
    this.emit("org", { orgId });
    this.emit("topic", { topicId: this.activeTopicId });
  }

  setTopic(topicId) {
    if (!this.topics.some((item) => item.id === topicId) || topicId === this.activeTopicId) return;
    this.activeTopicId = topicId;
    this.selectedTaskId = null;
    this.emit("topic", { topicId });
  }

  setScope(scope) {
    if (!SCOPES.includes(scope) || scope === this.scope) return;
    this.scope = scope;
    this.emit("scope", { scope });
  }

  selectTask(taskId) {
    const id = taskId === null || taskId === undefined ? null : Number(taskId);
    const exists = id === null || Boolean(this.findTask(id));
    if (!exists || id === this.selectedTaskId) return;
    this.selectedTaskId = id;
    this.emit("selection", { taskId: id });
  }

  // Show a task wherever it lives: switch topic and scope first, then select
  // it and ask the view to bring its card into sight.
  focusTask(taskId) {
    const id = Number(taskId);
    const found = this.findTask(id);
    if (!found) return false;
    const { topic } = found;
    const topicChanged = topic.id !== this.activeTopicId;
    const hiddenByScope = !this.matchesScope(found.task) && this.scope !== "all";
    if (topicChanged) {
      this.activeTopicId = topic.id;
      this.selectedTaskId = null;
    }
    if (hiddenByScope) this.scope = "all";
    this.selectedTaskId = id;
    if (topicChanged || hiddenByScope) this.emit("topic", { topicId: topic.id });
    this.emit("selection", { taskId: id });
    this.emit("focus", { taskId: id });
    return true;
  }

  // ---- lookups -------------------------------------------------------------
  findTask(taskId) {
    for (const topic of this.topics) {
      const task = topic.tasks.find((item) => item.id === Number(taskId));
      if (task) return { topic, task };
    }
    return null;
  }

  matchesScope(task, scope = this.scope) {
    if (scope === "mine") return task.assignee === this.currentUser;
    if (scope === "inbox") return task.status === "review";
    return true;
  }

  scopedTasks(topic, scope = this.scope) {
    return topic.tasks.filter((task) => this.matchesScope(task, scope));
  }

  overdue(task, now = Date.now()) {
    return now - task.updatedAt > STALE_MS;
  }

  counts(topic, scope = this.scope) {
    const tasks = this.scopedTasks(topic, scope);
    const byStatus = {};
    STATUS_IDS.forEach((id) => {
      byStatus[id] = tasks.filter((task) => task.status === id).length;
    });
    const done = byStatus.done || 0;
    return {
      total: tasks.length,
      todo: byStatus.todo || 0,
      doing: byStatus.doing || 0,
      review: byStatus.review || 0,
      done,
      stale: tasks.filter((task) => this.overdue(task)).length,
    };
  }

  scopeCounts(topic) {
    return {
      all: this.scopedTasks(topic, "all").length,
      mine: this.scopedTasks(topic, "mine").length,
      inbox: this.scopedTasks(topic, "inbox").length,
    };
  }

  // ---- mutations -----------------------------------------------------------
  record(entry) {
    this.sequence += 1;
    const record = { seq: this.sequence, at: Date.now(), ...entry };
    this.log.push(record);
    return record;
  }

  logMark() {
    return this.sequence;
  }

  entriesSince(mark, source = null) {
    return this.log.filter(
      (entry) => entry.seq > mark && (source === null || entry.source === source)
    );
  }

  addTopic({ title, source = "board" } = {}) {
    const topic = {
      id: `topic-${Date.now().toString(36)}`,
      titleKey: null,
      title: title || null,
      pinned: false,
      tasks: [],
      createdAt: Date.now(),
    };
    this.topics.push(topic);
    this.activeTopicId = topic.id;
    this.selectedTaskId = null;
    this.emit("topic", { topicId: topic.id });
    return topic;
  }

  togglePin(topicId) {
    const topic = this.topics.find((item) => item.id === topicId);
    if (!topic) return;
    topic.pinned = !topic.pinned;
    this.emit("tasks", { topicId });
  }

  addTask({
    topicId = this.activeTopicId,
    title,
    status = "todo",
    assignee = null,
    tags = [],
    source = "board",
  }) {
    const topic = this.topics.find((item) => item.id === topicId);
    if (!topic || !STATUS_IDS.includes(status)) return null;
    this.workspace.seq += 1;
    const task = {
      id: this.workspace.seq,
      titleKey: null,
      title,
      status,
      assignee,
      tags,
      updatedAt: Date.now(),
    };
    topic.tasks.unshift(task);
    this.record({ type: "added", taskId: task.id, title, source });
    this.emit("tasks", { topicId });
    return task;
  }

  updateStatus(taskId, status, { source = "board" } = {}) {
    const found = this.findTask(taskId);
    if (!found || !STATUS_IDS.includes(status)) return { ok: false };
    const { topic, task } = found;
    if (task.status === status) return { ok: true, same: true, task, topic };
    const from = task.status;
    task.status = status;
    task.updatedAt = Date.now();
    this.record({ type: "status", taskId: task.id, from, to: status, source });
    this.emit("tasks", { topicId: topic.id });
    return { ok: true, same: false, task, topic, from };
  }

  assignTask(taskId, assignee, { source = "board" } = {}) {
    const found = this.findTask(taskId);
    if (!found) return false;
    const { topic, task } = found;
    if (assignee !== null && !MEMBERS.some((member) => member.id === assignee)) return false;
    task.assignee = assignee;
    task.updatedAt = Date.now();
    this.record({ type: "assigned", taskId: task.id, assignee, source });
    this.emit("tasks", { topicId: topic.id });
    return true;
  }

  deleteTask(taskId, { source = "board" } = {}) {
    const found = this.findTask(taskId);
    if (!found) return false;
    const { topic, task } = found;
    const index = topic.tasks.findIndex((item) => item.id === task.id);
    if (index >= 0) topic.tasks.splice(index, 1);
    this.record({ type: "deleted", taskId: task.id, title: task.title, source });
    if (this.selectedTaskId === task.id) {
      this.selectedTaskId = null;
      this.emit("selection", { taskId: null });
    }
    this.emit("tasks", { topicId: topic.id });
    return true;
  }
}
