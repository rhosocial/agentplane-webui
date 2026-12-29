// demo/chat/scenarios/board/board-view.js
// Renders the topic rail and the board surface from the store. Every change
// to tasks, topic, scope or selection re-renders from the same state, so the
// counts, groups and cards can never drift apart.

import { STATUSES, member, status as statusOf } from "./board-data.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function relativeTime(date, i18n, now = Date.now()) {
  const diff = Math.max(0, now - date);
  if (diff < MINUTE) return i18n.relative(0, "second");
  if (diff < HOUR) return i18n.relative(-Math.round(diff / MINUTE), "minute");
  if (diff < DAY) return i18n.relative(-Math.round(diff / HOUR), "hour");
  if (diff < 30 * DAY) return i18n.relative(-Math.round(diff / DAY), "day");
  return i18n.relative(-Math.round(diff / (30 * DAY)), "month");
}

export function topicTitle(topic, i18n) {
  if (topic.titleKey) return i18n.t(topic.titleKey);
  return topic.title || i18n.t("board.topic.new");
}

export function taskTitle(task, i18n) {
  if (task.titleKey) return i18n.t(task.titleKey);
  return task.title || i18n.t("board.task.untitled");
}

export function memberName(id, i18n) {
  const person = member(id);
  return person ? i18n.t(person.nameKey) : "";
}

export function statusLabel(id, i18n) {
  const item = statusOf(id);
  return item ? i18n.t(item.labelKey) : id;
}

export class BoardView {
  constructor({ store, i18n, mode = "a", elements }) {
    this.store = store;
    this.i18n = i18n;
    this.mode = mode;
    this.elements = elements;
    this.collapsedGroups = new Set();
    this.collapsedStale = new Set();
    this.openMenuId = null;
    this.adding = false;
    this.pendingFocus = null;
    this.dragTaskId = null;
    this.flashTimers = new Map();
    this.onDocumentPointer = this.onDocumentPointer.bind(this);
    this.bind();
    this.store.subscribe((event, detail) => this.onStoreEvent(event, detail));
    this.render();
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

  bind() {
    const { elements } = this;
    document.addEventListener("pointerdown", this.onDocumentPointer);

    (elements.scopeButtons || []).forEach((button) => {
      button.addEventListener("click", () => this.store.setScope(button.dataset.scope));
    });

    if (elements.addTaskToggle) {
      elements.addTaskToggle.addEventListener("click", () => {
        if (this.adding) this.closeAdd();
        else this.openAdd();
      });
    }
    if (elements.addTaskCancel) {
      elements.addTaskCancel.addEventListener("click", () => this.closeAdd());
    }
    if (elements.addTaskForm) {
      elements.addTaskForm.addEventListener("submit", (event) => {
        event.preventDefault();
        this.submitAdd();
      });
      elements.addTaskForm.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          this.closeAdd();
          if (elements.addTaskToggle) elements.addTaskToggle.focus();
        }
      });
    }

    const groups = elements.boardGroups;
    if (!groups) return;
    groups.addEventListener("click", (event) => this.onGroupClick(event));
    groups.addEventListener("keydown", (event) => {
      if (this.openMenuId === null) return;
      const id = this.openMenuId;
      const menu = groups.querySelector(`#task-menu-${id}`);
      const items = menu ? Array.from(menu.querySelectorAll('[role="menuitem"]')) : [];
      if (event.key === "Escape") {
        this.openMenuId = null;
        this.render();
        const more = groups.querySelector(`.task-card[data-task-id="${id}"] .task-card__more`);
        if (more) more.focus();
        return;
      }
      if (!items.length || !menu.contains(event.target)) return;
      const position = items.indexOf(document.activeElement);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const next = (Math.max(position, 0) + delta + items.length) % items.length;
        items[next].focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1].focus();
      }
    });
    groups.addEventListener("dragstart", (event) => this.onDragStart(event));
    groups.addEventListener("dragover", (event) => this.onDragOver(event));
    groups.addEventListener("dragleave", (event) => this.onDragLeave(event));
    groups.addEventListener("drop", (event) => this.onDrop(event));
    groups.addEventListener("dragend", () => this.clearDrag());
  }

  onStoreEvent(event, detail) {
    if (event === "topic" || event === "org") {
      this.resetEphemeral();
    }
    if (event === "focus" && detail && detail.taskId !== undefined) {
      const found = this.store.findTask(detail.taskId);
      if (found) {
        this.collapsedGroups.delete(found.task.status);
        if (this.store.overdue(found.task)) this.collapsedStale.delete(found.task.status);
      }
      this.pendingFocus = Number(detail.taskId);
    }
    this.render();
  }

  resetEphemeral() {
    this.openMenuId = null;
    this.pendingFocus = null;
    this.adding = false;
    if (this.elements.addTaskForm) this.elements.addTaskForm.hidden = true;
    if (this.elements.addTaskToggle) this.elements.addTaskToggle.setAttribute("aria-expanded", "false");
  }

  refresh() {
    this.render();
  }

  // ---- rendering -----------------------------------------------------------
  render() {
    const topic = this.store.activeTopic;
    this.renderTopics(topic);
    this.renderScope(topic);
    this.renderBoard(topic);
    if (this.pendingFocus !== null) {
      const id = this.pendingFocus;
      this.pendingFocus = null;
      this.flash(id);
    }
  }

  renderTopics(activeTopic) {
    const { elements } = this;
    if (!elements.topicsPinned || !elements.topicsRecent) return;
    const pinned = this.store.topics.filter((topic) => topic.pinned);
    const recent = this.store.topics.filter((topic) => !topic.pinned);
    elements.topicsPinned.replaceChildren(...pinned.map((topic) => this.topicItem(topic, activeTopic)));
    elements.topicsRecent.replaceChildren(...recent.map((topic) => this.topicItem(topic, activeTopic)));
    if (elements.pinnedSection) elements.pinnedSection.hidden = pinned.length === 0;
    if (elements.recentSection) elements.recentSection.hidden = recent.length === 0;
  }

  topicItem(topic, activeTopic) {
    const active = topic.id === activeTopic.id;
    const item = document.createElement("li");
    const button = this.node("button", "topic-item");
    button.type = "button";
    button.dataset.topicId = topic.id;
    if (active) button.setAttribute("aria-current", "true");
    const title = this.node("span", "topic-item__title", topicTitle(topic, this.i18n));
    const activity = topic.tasks.reduce(
      (latest, task) => Math.max(latest, task.updatedAt),
      topic.createdAt
    );
    const count = this.store.scopedTasks(topic, this.store.scope).length;
    const meta = this.node("span", "topic-item__meta");
    const time = this.node("span", "topic-item__time", relativeTime(activity, this.i18n));
    const tally = this.node("span", "topic-item__count", this.t("board.topic.meta", { count }));
    meta.append(time, tally);
    button.append(title, meta);
    button.addEventListener("click", () => this.store.setTopic(topic.id));
    item.append(button);
    return item;
  }

  renderScope(topic) {
    const counts = this.store.scopeCounts(topic);
    (this.elements.scopeButtons || []).forEach((button) => {
      const scope = button.dataset.scope;
      button.setAttribute("aria-pressed", String(scope === this.store.scope));
      const badge = button.querySelector(".scope-button__count");
      if (badge) badge.textContent = String(counts[scope] ?? 0);
    });
  }

  renderBoard(topic) {
    const { elements } = this;
    if (!elements.boardGroups) return;
    const scope = this.store.scope;
    const visible = this.store.scopedTasks(topic, scope);
    const counts = this.store.counts(topic, scope);
    if (elements.boardTitle) elements.boardTitle.textContent = topicTitle(topic, this.i18n);
    if (elements.boardMeta) {
      elements.boardMeta.textContent =
        scope === "all"
          ? this.t("board.board.meta", { count: counts.total, done: counts.done })
          : this.t("board.board.metaScoped", {
              count: counts.total,
              done: counts.done,
              scope: this.t(`board.scope.${scope}`),
            });
    }
    if (elements.selectHint) {
      elements.selectHint.hidden = this.mode !== "b" || this.store.selectedTaskId === null;
    }
    const empty = visible.length === 0;
    elements.boardGroups.hidden = empty;
    if (elements.boardEmpty) elements.boardEmpty.hidden = !empty;
    if (empty) {
      elements.boardGroups.replaceChildren();
      return;
    }
    const now = Date.now();
    const sections = [];
    STATUSES.forEach((status) => {
      const inStatus = visible.filter((task) => task.status === status.id);
      if (scope !== "all" && inStatus.length === 0) return;
      const active = inStatus.filter((task) => !this.store.overdue(task, now));
      const stale = inStatus.filter((task) => this.store.overdue(task, now));
      sections.push(this.groupSection(status, active, stale));
    });
    elements.boardGroups.replaceChildren(...sections);
  }

  groupSection(status, active, stale) {
    const collapsed = this.collapsedGroups.has(status.id);
    const section = this.node("section", "board-group");
    section.dataset.status = status.id;

    const head = this.node("button", "board-group__head");
    head.type = "button";
    head.setAttribute("aria-expanded", String(!collapsed));
    head.setAttribute("aria-controls", `group-body-${status.id}`);
    head.append(
      this.node("span", "board-group__chevron", "▾"),
      this.node("span", "board-group__dot"),
      this.node("span", "board-group__name", this.t(status.labelKey)),
      this.node("span", "board-group__count", String(active.length + stale.length))
    );
    head.querySelector(".board-group__chevron").setAttribute("aria-hidden", "true");
    head.querySelector(".board-group__dot").setAttribute("aria-hidden", "true");
    head.addEventListener("click", () => {
      if (this.collapsedGroups.has(status.id)) this.collapsedGroups.delete(status.id);
      else this.collapsedGroups.add(status.id);
      this.render();
    });
    section.append(head);

    const body = this.node("div", "board-group__body");
    body.id = `group-body-${status.id}`;
    if (collapsed) body.hidden = true;

    if (active.length === 0 && stale.length === 0) {
      body.append(this.node("p", "board-group__empty", this.t("board.board.noTasks")));
    } else {
      active.forEach((task) => body.append(this.taskCard(task)));
    }

    if (stale.length > 0) {
      const staleGroup = this.node("section", "board-subgroup");
      staleGroup.dataset.staleGroup = status.id;
      const staleCollapsed = this.collapsedStale.has(status.id);
      const staleHead = this.node("button", "board-subgroup__head");
      staleHead.type = "button";
      staleHead.setAttribute("aria-expanded", String(!staleCollapsed));
      staleHead.setAttribute("aria-controls", `stale-body-${status.id}`);
      staleHead.append(
        this.node("span", "board-subgroup__chevron", "▾"),
        this.node("span", "board-subgroup__name", this.t("board.board.stale")),
        this.node("span", "board-subgroup__count", String(stale.length))
      );
      staleHead.querySelector(".board-subgroup__chevron").setAttribute("aria-hidden", "true");
      staleHead.addEventListener("click", () => {
        if (this.collapsedStale.has(status.id)) this.collapsedStale.delete(status.id);
        else this.collapsedStale.add(status.id);
        this.render();
      });
      staleGroup.append(staleHead);
      const staleBody = this.node("div", "board-subgroup__body");
      staleBody.id = `stale-body-${status.id}`;
      if (staleCollapsed) staleBody.hidden = true;
      stale.forEach((task) => staleBody.append(this.taskCard(task)));
      staleGroup.append(staleBody);
      body.append(staleGroup);
    }

    section.append(body);
    return section;
  }

  taskCard(task) {
    const selected = this.store.selectedTaskId === task.id;
    const stale = this.store.overdue(task);
    const card = document.createElement("article");
    card.className = "task-card";
    if (selected) card.classList.add("is-selected");
    if (stale) card.classList.add("task-card--stale");
    card.dataset.taskId = String(task.id);
    card.dataset.status = task.status;
    card.draggable = true;

    const head = this.node("header", "task-card__head");
    const title = this.node("button", "task-card__title");
    title.type = "button";
    title.dataset.action = "select";
    title.append(
      this.node("span", "task-card__id", `#${task.id}`),
      this.node("span", "task-card__name", taskTitle(task, this.i18n))
    );
    const menuWrap = this.node("div", "task-card__menu-wrap");
    const more = this.node("button", "icon-button task-card__more");
    more.type = "button";
    more.dataset.action = "toggle-menu";
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", String(this.openMenuId === task.id));
    more.setAttribute("aria-controls", `task-menu-${task.id}`);
    more.setAttribute(
      "aria-label",
      this.t("board.card.menu", { id: task.id, title: taskTitle(task, this.i18n) })
    );
    more.append(this.node("span", null, "⋯"));
    more.firstChild.setAttribute("aria-hidden", "true");

    const menu = this.node("div", "task-menu");
    menu.id = `task-menu-${task.id}`;
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", this.t("board.card.menu", { id: task.id, title: taskTitle(task, this.i18n) }));
    menu.hidden = this.openMenuId !== task.id;
    menu.append(this.node("div", "task-menu__label", this.t("board.board.moveTo")));
    STATUSES.filter((status) => status.id !== task.status).forEach((status) => {
      const item = this.node("button", "task-menu__item", this.t("board.move.to", {
        status: this.t(status.labelKey),
      }));
      item.type = "button";
      item.setAttribute("role", "menuitem");
      item.dataset.action = "status";
      item.dataset.status = status.id;
      menu.append(item);
    });
    menu.append(this.node("div", "task-menu__separator"));
    const remove = this.node("button", "task-menu__item task-menu__item--danger", this.t("board.card.delete"));
    remove.type = "button";
    remove.setAttribute("role", "menuitem");
    remove.dataset.action = "delete";
    menu.append(remove);
    menuWrap.append(more, menu);

    head.append(title, menuWrap);

    const meta = this.node("div", "task-card__meta");
    const tags = this.node("div", "task-card__tags");
    (task.tags || []).forEach((key) => tags.append(this.node("span", "task-tag", this.t(key))));
    const people = this.node("div", "task-card__people");
    if (task.assignee) {
      const person = member(task.assignee);
      const avatar = this.node("span", "avatar avatar--sm", person ? person.initials : "?");
      avatar.setAttribute("aria-hidden", "true");
      const name = this.node("span", "task-card__assignee", memberName(task.assignee, this.i18n));
      people.append(avatar, name);
    } else {
      people.append(this.node("span", "task-card__unassigned", this.t("board.card.unassigned")));
    }
    const time = this.node("time", "task-card__time", relativeTime(task.updatedAt, this.i18n));
    time.dateTime = new Date(task.updatedAt).toISOString();
    meta.append(tags, people, time);

    card.append(head, meta);
    return card;
  }

  // ---- interactions --------------------------------------------------------
  onDocumentPointer(event) {
    if (this.openMenuId === null) return;
    const target = event.target;
    if (target.closest && (target.closest(".task-menu") || target.closest(".task-card__more"))) {
      return;
    }
    this.openMenuId = null;
    this.render();
  }

  onGroupClick(event) {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const card = target.closest(".task-card");
    const taskId = card ? Number(card.dataset.taskId) : null;
    const action = target.dataset.action;

    if (action === "toggle-menu") {
      this.openMenuId = this.openMenuId === taskId ? null : taskId;
      this.render();
      if (this.openMenuId !== null) {
        const first = this.elements.boardGroups.querySelector(
          `#task-menu-${taskId} [role="menuitem"]`
        );
        if (first) first.focus();
      }
      return;
    }
    if (taskId === null) return;
    if (action === "select") {
      this.store.selectTask(this.store.selectedTaskId === taskId ? null : taskId);
      const again = this.elements.boardGroups.querySelector(
        `.task-card[data-task-id="${taskId}"] .task-card__title`
      );
      if (again) again.focus();
      return;
    }
    if (action === "status") {
      this.openMenuId = null;
      this.applyStatus(taskId, target.dataset.status, "board");
      return;
    }
    if (action === "delete") {
      this.openMenuId = null;
      const found = this.store.findTask(taskId);
      if (!found) return;
      const title = taskTitle(found.task, this.i18n);
      if (this.store.deleteTask(taskId, { source: "board" })) {
        this.announce(this.t("board.announce.deleted", { id: taskId, title }));
      }
    }
  }

  applyStatus(taskId, status, source = "board") {
    const result = this.store.updateStatus(taskId, status, { source });
    if (!result.ok) return;
    if (result.same) return;
    this.announce(
      this.t("board.announce.moved", {
        id: taskId,
        title: taskTitle(result.task, this.i18n),
        status: statusLabel(status, this.i18n),
      })
    );
  }

  openAdd() {
    const { addTaskForm, addTaskToggle, addTaskInput } = this.elements;
    if (!addTaskForm) return;
    this.adding = true;
    addTaskForm.hidden = false;
    if (addTaskToggle) addTaskToggle.setAttribute("aria-expanded", "true");
    if (addTaskInput) {
      addTaskInput.value = "";
      addTaskInput.focus();
    }
  }

  closeAdd() {
    const { addTaskForm, addTaskToggle } = this.elements;
    this.adding = false;
    if (addTaskForm) addTaskForm.hidden = true;
    if (addTaskToggle) addTaskToggle.setAttribute("aria-expanded", "false");
  }

  submitAdd() {
    const input = this.elements.addTaskInput;
    if (!input) return;
    const title = input.value.trim();
    if (!title) {
      input.focus();
      return;
    }
    const task = this.store.addTask({ title, status: "todo", tags: [], source: "board" });
    this.closeAdd();
    if (task) this.announce(this.t("board.announce.added", { id: task.id, title }));
  }

  // ---- drag and drop -------------------------------------------------------
  onDragStart(event) {
    const card = event.target.closest(".task-card");
    if (!card) return;
    this.dragTaskId = Number(card.dataset.taskId);
    card.classList.add("is-dragging");
    if (event.dataTransfer) {
      event.dataTransfer.setData("text/plain", String(this.dragTaskId));
      event.dataTransfer.effectAllowed = "move";
    }
  }

  onDragOver(event) {
    if (this.dragTaskId === null) return;
    const group = event.target.closest(".board-group");
    if (!group) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    this.elements.boardGroups.querySelectorAll(".board-group.is-dragover").forEach((item) => {
      if (item !== group) item.classList.remove("is-dragover");
    });
    group.classList.add("is-dragover");
  }

  onDragLeave(event) {
    const group = event.target.closest(".board-group");
    if (!group) return;
    if (event.relatedTarget && group.contains(event.relatedTarget)) return;
    group.classList.remove("is-dragover");
  }

  onDrop(event) {
    const group = event.target.closest(".board-group");
    if (!group) return;
    event.preventDefault();
    const id = this.dragTaskId ?? Number(event.dataTransfer ? event.dataTransfer.getData("text/plain") : NaN);
    this.clearDrag();
    if (!Number.isFinite(id)) return;
    this.applyStatus(id, group.dataset.status, "board");
  }

  clearDrag() {
    this.dragTaskId = null;
    if (!this.elements.boardGroups) return;
    this.elements.boardGroups.querySelectorAll(".is-dragover, .is-dragging").forEach((item) => {
      item.classList.remove("is-dragover", "is-dragging");
    });
  }

  // ---- feedback ------------------------------------------------------------
  flash(taskId) {
    if (!this.elements.boardGroups) return;
    const card = this.elements.boardGroups.querySelector(`.task-card[data-task-id="${taskId}"]`);
    if (!card) return;
    const previous = this.flashTimers.get(taskId);
    if (previous) window.clearTimeout(previous);
    card.classList.remove("is-flash");
    void card.offsetWidth;
    card.classList.add("is-flash");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    const timer = window.setTimeout(() => {
      card.classList.remove("is-flash");
      this.flashTimers.delete(taskId);
    }, 1800);
    this.flashTimers.set(taskId, timer);
  }

  announce(message) {
    const live = this.elements.statusLive;
    if (!live) return;
    live.textContent = "";
    window.setTimeout(() => {
      live.textContent = message;
    }, 30);
  }
}
