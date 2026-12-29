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
import { buildArtifacts } from "./board-artifact-data.js";

const STALE_MS = 7 * 24 * 60 * 60 * 1000;
const CONTENT_SURFACES = ["board", "diff", "chart", "preview"];
const DATA_KEY_FIELDS = {
  summary: "summaryKey",
  body: "bodyKey",
  seoTitle: "seoTitleKey",
  seoDescription: "seoDescriptionKey",
};

export class BoardStore {
  constructor({
    fixture = buildWorkspace(),
    artifacts = buildArtifacts(),
    currentUser = CURRENT_USER,
  } = {}) {
    this.workspaces = fixture;
    this.artifactSets = artifacts;
    this.currentUser = currentUser;
    this.listeners = new Set();
    this.log = [];
    this.sequence = 0;
    this.orgId = Object.keys(fixture)[0];
    this.scope = "all";
    this.surface = "board";
    this.selectedTaskId = null;
    this.activeTopicId = this.workspace.topics[0].id;
    this.activeArtifactId = this.artifacts[0] ? this.artifacts[0].id : null;
    this.proposals = new Map();
    this.proposalSeq = 0;
  }

  get workspace() {
    return this.workspaces[this.orgId];
  }

  get topics() {
    return this.workspace.topics;
  }

  get artifacts() {
    return this.artifactSets[this.orgId] || [];
  }

  get activeArtifact() {
    return this.artifacts.find((item) => item.id === this.activeArtifactId) || this.artifacts[0] || null;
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
    const artifact = this.artifacts[0] || null;
    this.activeArtifactId = artifact ? artifact.id : null;
    const boardTopic = artifact && artifact.type === "board"
      ? this.topics.find((item) => item.id === artifact.topicId)
      : null;
    this.activeTopicId = boardTopic ? boardTopic.id : this.topics[0].id;
    this.scope = "all";
    this.selectedTaskId = null;
    this.emit("org", { orgId });
    this.emit("artifact", { artifactId: this.activeArtifactId });
    this.emit("topic", { topicId: this.activeTopicId });
  }

  setTopic(topicId) {
    if (!this.topics.some((item) => item.id === topicId) || topicId === this.activeTopicId) return;
    this.activeTopicId = topicId;
    this.selectedTaskId = null;
    this.emit("topic", { topicId });
  }

  // ---- artifacts (page B) --------------------------------------------------
  findArtifact(artifactId) {
    return this.artifacts.find((item) => item.id === artifactId) || null;
  }

  setArtifact(artifactId) {
    const artifact = this.findArtifact(artifactId);
    if (!artifact || artifact.id === this.activeArtifactId) return;
    const previousArtifactId = this.activeArtifactId;
    this.activeArtifactId = artifact.id;
    this.scope = "all";
    const hadSelection = this.selectedTaskId !== null;
    this.selectedTaskId = null;
    if (artifact.type === "board") {
      const topic = this.topics.find((item) => item.id === artifact.topicId);
      if (topic) this.activeTopicId = topic.id;
    }
    this.emit("artifact", { artifactId: artifact.id, previousArtifactId });
    if (hadSelection) this.emit("selection", { taskId: null });
  }

  // ---- content surfaces (page A) ------------------------------------------
  setSurface(surface) {
    if (!CONTENT_SURFACES.includes(surface) || surface === this.surface) return;
    this.surface = surface;
    this.emit("surface", { surface });
  }

  createArticle({ source = "board" } = {}) {
    const now = Date.now();
    const artifact = {
      id: `art-${now.toString(36)}-${(this.artifacts.length + 1).toString(36)}`,
      type: "article",
      title: null,
      titleKey: null,
      status: "draft",
      version: 1,
      updatedAt: now,
      createdAt: now,
      data: {
        slug: "untitled-article",
        summary: "",
        body: "",
        seoTitle: "",
        seoDescription: "",
        tags: [],
      },
    };
    const previousArtifactId = this.activeArtifactId;
    const hadSelection = this.selectedTaskId !== null;
    this.artifacts.unshift(artifact);
    this.activeArtifactId = artifact.id;
    this.scope = "all";
    this.selectedTaskId = null;
    this.record({ type: "artifact-created", artifactId: artifact.id, title: "", source });
    this.emit("artifact", { artifactId: artifact.id, previousArtifactId });
    if (hadSelection) this.emit("selection", { taskId: null });
    return artifact;
  }

  deleteArtifact(artifactId, { source = "board" } = {}) {
    const index = this.artifacts.findIndex((item) => item.id === artifactId);
    if (index < 0) return false;
    const [artifact] = this.artifacts.splice(index, 1);
    this.proposals.delete(artifactId);
    this.record({
      type: "artifact-deleted",
      artifactId,
      title: artifact.title || "",
      titleKey: artifact.titleKey || null,
      source,
    });
    const wasActive = this.activeArtifactId === artifactId;
    if (!wasActive) {
      this.emit("artifact", {
        artifactId: this.activeArtifactId,
        previousArtifactId: this.activeArtifactId,
        deleted: artifactId,
      });
      return true;
    }
    const next = this.artifacts[Math.min(index, this.artifacts.length - 1)] || null;
    const hadSelection = this.selectedTaskId !== null;
    this.activeArtifactId = next ? next.id : null;
    this.scope = "all";
    this.selectedTaskId = null;
    if (next && next.type === "board") {
      const topic = this.topics.find((item) => item.id === next.topicId);
      if (topic) this.activeTopicId = topic.id;
    }
    if (!next) this.emit("proposal", { artifactId, proposal: null, reason: "artifact-deleted" });
    this.emit("artifact", {
      artifactId: this.activeArtifactId,
      previousArtifactId: artifactId,
      deleted: artifactId,
    });
    if (hadSelection) this.emit("selection", { taskId: null });
    return true;
  }

  getProposal(artifactId = this.activeArtifactId) {
    return this.proposals.get(artifactId) || null;
  }

  setProposal(artifactId, proposal) {
    const artifact = this.findArtifact(artifactId);
    if (!artifact) return null;
    const record = {
      id: `proposal-${(this.proposalSeq += 1)}`,
      artifactId,
      baseVersion: artifact.version,
      ...proposal,
    };
    this.proposals.set(artifactId, record);
    this.emit("proposal", { artifactId, proposal: record });
    return record;
  }

  clearProposal(artifactId, { reason = "discarded" } = {}) {
    if (!this.proposals.has(artifactId)) return;
    this.proposals.delete(artifactId);
    this.emit("proposal", { artifactId, proposal: null, reason });
  }

  resolveProposal(artifactId, accepted, { source = "confirm" } = {}) {
    const proposal = this.proposals.get(artifactId);
    const artifact = this.findArtifact(artifactId);
    if (!proposal || !artifact) return { ok: false, applied: false };
    this.proposals.delete(artifactId);
    if (!accepted) {
      this.record({
        type: "proposal-rejected",
        artifactId,
        title: proposal.title || "",
        source,
      });
      this.emit("proposal", { artifactId, proposal: null, reason: "rejected" });
      return { ok: true, applied: false, artifact };
    }
    const fields = proposal.fields || {};
    artifact.data = { ...(artifact.data || {}) };
    Object.entries(fields).forEach(([field, value]) => {
      artifact.data[field] = value;
      if (DATA_KEY_FIELDS[field]) delete artifact.data[DATA_KEY_FIELDS[field]];
    });
    if (typeof fields.title === "string") {
      artifact.title = fields.title;
      delete artifact.titleKey;
    }
    artifact.version += 1;
    artifact.updatedAt = Date.now();
    artifact.history = artifact.history || [];
    artifact.history.push({
      version: artifact.version,
      at: artifact.updatedAt,
      source,
      reasonKey: proposal.reasonKey || "board.history.edit",
      changes: (proposal.changes || []).map((change) => ({
        field: change.field,
        before: change.before,
        after: change.after,
      })),
    });
    this.record({
      type: "artifact-updated",
      artifactId,
      title: proposal.title || "",
      version: artifact.version,
      fields: Object.keys(fields),
      source,
    });
    this.emit("proposal", { artifactId, proposal: null, reason: "applied" });
    this.emit("artifact-updated", { artifactId, version: artifact.version, source });
    return { ok: true, applied: true, artifact, proposal };
  }

  applyArtifactFields(artifactId, fields, { source = "editor", reasonKey = "board.history.edit" } = {}) {
    const artifact = this.findArtifact(artifactId);
    if (!artifact || !fields || typeof fields !== "object") return null;
    artifact.data = { ...(artifact.data || {}) };
    Object.entries(fields).forEach(([field, value]) => {
      artifact.data[field] = value;
      if (DATA_KEY_FIELDS[field]) delete artifact.data[DATA_KEY_FIELDS[field]];
    });
    if (typeof fields.title === "string") {
      artifact.title = fields.title;
      delete artifact.titleKey;
    }
    artifact.version += 1;
    artifact.updatedAt = Date.now();
    artifact.history = artifact.history || [];
    artifact.history.push({
      version: artifact.version,
      at: artifact.updatedAt,
      source,
      reasonKey,
      fields: Object.keys(fields),
    });
    this.record({
      type: "artifact-updated",
      artifactId,
      title: typeof fields.title === "string" ? fields.title : "",
      version: artifact.version,
      fields: Object.keys(fields),
      source,
    });
    this.emit("artifact-updated", { artifactId, version: artifact.version, source });
    return artifact;
  }

  toggleChecklistItem(artifactId, itemId, done, { source = "board" } = {}) {
    const artifact = this.findArtifact(artifactId);
    const item = artifact && artifact.data
      ? (artifact.data.items || []).find((entry) => entry.id === itemId)
      : null;
    if (!artifact || !item) return null;
    const next = done === undefined ? !item.done : Boolean(done);
    if (item.done === next) return { artifact, item, changed: false };
    item.done = next;
    artifact.version += 1;
    artifact.updatedAt = Date.now();
    this.record({
      type: "checklist-toggle",
      artifactId,
      itemId,
      label: item.label || "",
      done: next,
      source,
    });
    this.emit("artifact-updated", { artifactId, version: artifact.version, source });
    return { artifact, item, changed: true };
  }

  addChecklistItem(artifactId, { label, owner = null, source = "board" } = {}) {
    const artifact = this.findArtifact(artifactId);
    const text = String(label || "").trim();
    if (!artifact || !text) return null;
    artifact.data = artifact.data || {};
    artifact.data.items = artifact.data.items || [];
    const item = {
      id: `item-${Date.now().toString(36)}`,
      label: text,
      owner,
      done: false,
    };
    artifact.data.items.push(item);
    artifact.version += 1;
    artifact.updatedAt = Date.now();
    this.record({
      type: "checklist-add",
      artifactId,
      itemId: item.id,
      label: text,
      source,
    });
    this.emit("artifact-updated", { artifactId, version: artifact.version, source });
    return { artifact, item };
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
    const record = { seq: this.sequence, at: Date.now(), orgId: this.orgId, ...entry };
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
    this.record({ type: "added", taskId: task.id, title, source, topicId: topic.id });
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
    this.record({ type: "status", taskId: task.id, from, to: status, source, topicId: topic.id });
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
    this.record({ type: "assigned", taskId: task.id, assignee, source, topicId: topic.id });
    this.emit("tasks", { topicId: topic.id });
    return true;
  }

  deleteTask(taskId, { source = "board" } = {}) {
    const found = this.findTask(taskId);
    if (!found) return false;
    const { topic, task } = found;
    const index = topic.tasks.findIndex((item) => item.id === task.id);
    if (index >= 0) topic.tasks.splice(index, 1);
    this.record({ type: "deleted", taskId: task.id, title: task.title, source, topicId: topic.id });
    if (this.selectedTaskId === task.id) {
      this.selectedTaskId = null;
      this.emit("selection", { taskId: null });
    }
    this.emit("tasks", { topicId: topic.id });
    return true;
  }
}
