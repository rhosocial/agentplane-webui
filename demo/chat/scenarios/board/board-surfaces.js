// demo/chat/scenarios/board/board-surfaces.js
// Page A's inline-end content surface. The conversation drives it: the panel
// switches between the live board, a release-notes diff, a computed chart and
// a sandboxed HTML preview without changing the attention order.

import { STATUSES } from "./board-data.js";
import {
  memberName,
  statusLabel,
  taskTitle,
  topicTitle,
} from "./board-view.js";

export const SURFACES = ["board", "diff", "chart", "preview"];

export class ContentSurfaces {
  constructor({ store, i18n, elements }) {
    this.store = store;
    this.i18n = i18n;
    this.elements = elements;
    this.active = store.surface || "board";
    this.store.subscribe((event, detail) => this.onStoreEvent(event, detail));
    if (elements.tabs) {
      elements.tabs.addEventListener("keydown", (event) => this.onTabKey(event));
    }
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

  onStoreEvent(event, detail) {
    if (event === "surface" && detail && SURFACES.includes(detail.surface)) {
      this.active = detail.surface;
    }
    if (["surface", "topic", "org", "tasks", "scope", "selection", "artifact"].includes(event)) {
      this.render();
    }
  }

  refresh() {
    this.render();
  }

  setSurface(id, { focus = false } = {}) {
    if (!SURFACES.includes(id)) return;
    this.store.setSurface(id);
    if (id !== this.active) {
      this.active = id;
      this.render();
    } else if (focus) {
      this.focusTab(id);
    }
  }

  focusTab(id) {
    const tab = this.elements.tabs
      ? this.elements.tabs.querySelector(`#surface-tab-${id}`)
      : null;
    if (tab) tab.focus();
  }

  onTabKey(event) {
    const index = SURFACES.indexOf(this.active);
    if (index < 0) return;
    const rtl = window.getComputedStyle(this.elements.tabs).direction === "rtl";
    let next = null;
    if (event.key === "ArrowRight") next = index + (rtl ? -1 : 1);
    else if (event.key === "ArrowLeft") next = index + (rtl ? 1 : -1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = SURFACES.length - 1;
    if (next === null) return;
    event.preventDefault();
    const wrapped = (next + SURFACES.length) % SURFACES.length;
    this.setSurface(SURFACES[wrapped], { focus: true });
  }

  render() {
    this.renderTabs();
    this.renderHeader();
    this.renderPanels();
    const boardActive = this.active === "board";
    if (this.elements.addTaskToggle) this.elements.addTaskToggle.hidden = !boardActive;
  }

  renderTabs() {
    const tabs = this.elements.tabs;
    if (!tabs) return;
    tabs.replaceChildren(
      ...SURFACES.map((id) => {
        const active = id === this.active;
        const tab = this.node("button", "surface-tab");
        tab.type = "button";
        tab.id = `surface-tab-${id}`;
        tab.dataset.surface = id;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(active));
        tab.setAttribute("aria-controls", `surface-${id}`);
        tab.tabIndex = active ? 0 : -1;
        const icon = this.node("span", "surface-tab__icon", this.t(`board.surface.${id}.icon`));
        icon.setAttribute("aria-hidden", "true");
        tab.append(icon, this.node("span", "surface-tab__label", this.t(`board.surface.${id}`)));
        tab.addEventListener("click", () => this.setSurface(id));
        return tab;
      })
    );
  }

  renderHeader() {
    const { title, meta, eyebrow } = this.elements;
    const topic = this.store.activeTopic;
    if (!topic) return;
    if (eyebrow) eyebrow.textContent = this.t("board.surface.eyebrow");
    if (!title || !meta) return;
    if (this.active === "board") {
      const counts = this.store.counts(topic, this.store.scope);
      title.textContent = topicTitle(topic, this.i18n);
      meta.textContent = this.store.scope === "all"
        ? this.t("board.board.meta", { count: counts.total, done: counts.done })
        : this.t("board.board.metaScoped", {
            count: counts.total,
            done: counts.done,
            scope: this.t(`board.scope.${this.store.scope}`),
          });
    } else if (this.active === "diff") {
      const entries = this.topicLog(topic.id);
      title.textContent = this.t("board.surface.diff.title");
      meta.textContent = this.t("board.surface.diff.meta", {
        topic: topicTitle(topic, this.i18n),
        count: entries.length,
      });
    } else if (this.active === "chart") {
      title.textContent = this.t("board.surface.chart.title");
      meta.textContent = this.t("board.surface.chart.meta", {
        scope: this.t(`board.scope.${this.store.scope}`),
        topic: topicTitle(topic, this.i18n),
      });
    } else {
      title.textContent = this.t("board.surface.preview.title");
      meta.textContent = this.t("board.surface.preview.meta", {
        topic: topicTitle(topic, this.i18n),
      });
    }
  }

  renderPanels() {
    const panels = this.elements.panels || {};
    Object.entries(panels).forEach(([id, panel]) => {
      if (panel) panel.hidden = id !== this.active;
    });
    if (this.active === "diff") this.renderDiff();
    else if (this.active === "chart") this.renderChart();
    else if (this.active === "preview") this.renderPreview();
  }

  topicLog(topicId) {
    return this.store.log.filter(
      (entry) =>
        entry.orgId === this.store.orgId &&
        entry.topicId === topicId &&
        ["added", "status", "deleted", "assigned"].includes(entry.type)
    );
  }

  changedTaskTitle(entry) {
    const found = this.store.findTask(entry.taskId);
    if (found) return taskTitle(found.task, this.i18n);
    return entry.title || this.t("board.task.untitled");
  }

  diffLines(entries) {
    const lines = [];
    entries.forEach((entry) => {
      const title = this.changedTaskTitle(entry);
      if (entry.type === "added") {
        lines.push({ kind: "add", text: `+ #${entry.taskId} ${title}` });
      } else if (entry.type === "deleted") {
        lines.push({ kind: "remove", text: `- #${entry.taskId} ${title}` });
      } else if (entry.type === "assigned") {
        const person = entry.assignee
          ? memberName(entry.assignee, this.i18n)
          : this.t("board.card.unassigned");
        lines.push({
          kind: "change",
          text: `~ #${entry.taskId} ${title} · ${this.t("board.diff.assignedTo", { name: person })}`,
        });
      } else if (entry.type === "status") {
        const from = statusLabel(entry.from, this.i18n);
        const to = statusLabel(entry.to, this.i18n);
        if (entry.to === "done") {
          lines.push({ kind: "add", text: `+ #${entry.taskId} ${title} · ${to}` });
        } else if (entry.from === "done") {
          lines.push({ kind: "remove", text: `- #${entry.taskId} ${title} · ${from}` });
        } else {
          lines.push({
            kind: "change",
            text: `~ #${entry.taskId} ${title} · ${from} → ${to}`,
          });
        }
      }
    });
    return lines;
  }

  renderDiff() {
    const panel = this.elements.panels && this.elements.panels.diff;
    if (!panel) return;
    const topic = this.store.activeTopic;
    const entries = this.topicLog(topic.id);
    const wrapper = this.node("div", "content-surface diff-surface");

    const head = this.node("div", "surface-doc__head");
    head.append(
      this.node("span", "badge badge--info", this.t("board.diff.badge")),
      this.node("p", "surface-doc__hint", this.t("board.diff.hint"))
    );
    wrapper.append(head);

    const changes = this.node("section", "diff-section");
    changes.append(this.node("h3", "diff-section__title", this.t("board.diff.changes.title")));
    const lines = this.diffLines(entries);
    if (!lines.length) {
      changes.append(this.node("p", "diff-empty", this.t("board.diff.changes.empty")));
    } else {
      const list = this.node("div", "diff-lines");
      lines.forEach((line) => {
        list.append(this.node("code", `diff-line diff-line--${line.kind}`, line.text));
      });
      changes.append(list);
    }
    wrapper.append(changes);

    const draft = this.node("section", "diff-section");
    draft.append(this.node("h3", "diff-section__title", this.t("board.diff.draft.title")));
    const doneTasks = topic.tasks.filter((task) => task.status === "done");
    if (!doneTasks.length) {
      draft.append(this.node("p", "diff-empty", this.t("board.diff.draft.empty")));
    } else {
      const list = this.node("div", "diff-lines");
      doneTasks.forEach((task) => {
        list.append(
          this.node(
            "code",
            "diff-line diff-line--add",
            `+ - #${task.id} ${taskTitle(task, this.i18n)}`
          )
        );
      });
      draft.append(list);
    }
    wrapper.append(draft);
    wrapper.append(this.node("p", "diff-footnote", this.t("board.diff.footnote")));
    panel.replaceChildren(wrapper);
  }

  renderChart() {
    const panel = this.elements.panels && this.elements.panels.chart;
    if (!panel) return;
    const topic = this.store.activeTopic;
    const counts = this.store.counts(topic, this.store.scope);
    const percent = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
    const wrapper = this.node("div", "content-surface chart-surface");

    const overview = this.node("div", "chart-overview");
    const score = this.node("div", "chart-score");
    score.append(
      this.node("strong", "chart-score__value", `${percent}%`),
      this.node("span", "chart-score__label", this.t("board.chart.completed", {
        done: counts.done,
        total: counts.total,
      }))
    );
    const bar = this.node("div", "progress-bar progress-bar--lg");
    const fill = this.node("span", "progress-bar__fill");
    fill.style.inlineSize = `${percent}%`;
    bar.append(fill);
    overview.append(score, bar);
    wrapper.append(overview);

    const rows = this.node("div", "chart-rows");
    STATUSES.forEach((status) => {
      const count = counts[status.id] || 0;
      const share = counts.total ? Math.round((count / counts.total) * 100) : 0;
      const row = this.node("div", "chart-row");
      row.dataset.status = status.id;
      const label = this.node("div", "chart-row__head");
      label.append(
        this.node("span", "chart-row__name", this.t(status.labelKey)),
        this.node("span", "chart-row__value", this.t("board.chart.count", { count, share }))
      );
      const track = this.node("div", "chart-row__track");
      const width = this.node("span", "chart-row__bar");
      width.style.inlineSize = `${share}%`;
      track.append(width);
      row.append(label, track);
      rows.append(row);
    });
    wrapper.append(rows);

    const stale = this.node("p", "chart-note", this.t("board.chart.stale", { count: counts.stale }));
    wrapper.append(stale);
    panel.replaceChildren(wrapper);
  }

  renderPreview() {
    const panel = this.elements.panels && this.elements.panels.preview;
    if (!panel) return;
    const topic = this.store.activeTopic;
    const counts = this.store.counts(topic, "all");
    const percent = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
    const title = topicTitle(topic, this.i18n);
    const dir = this.i18n.direction();
    const lang = this.i18n.current;
    const sections = STATUSES.map((status) => {
      const tasks = topic.tasks.filter((task) => task.status === status.id);
      if (!tasks.length) return "";
      const rows = tasks
        .map(
          (task) =>
            `<li><span class="id">#${task.id}</span><span>${this.escape(
              taskTitle(task, this.i18n)
            )}</span></li>`
        )
        .join("");
      return `<section><h2>${this.escape(this.t(status.labelKey))} <em>${tasks.length}</em></h2><ul>${rows}</ul></section>`;
    }).join("");
    const html = `<!doctype html><html lang="${this.escape(lang)}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      :root{color-scheme:light dark;font-family:system-ui,sans-serif}
      body{margin:0;padding:1.25rem;line-height:1.5;background:#f7f7f8;color:#1c1c1f}
      main{max-width:48rem;margin:0 auto;background:#fff;border:1px solid #d8d8de;border-radius:12px;padding:1.25rem 1.5rem}
      .eyebrow{margin:0;color:#62626b;font-size:.72rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
      h1{margin:.25rem 0 .5rem;font-size:1.5rem}
      .meta{margin:0 0 1rem;color:#62626b;font-size:.85rem}
      .bar{height:.55rem;border-radius:999px;background:#e7e7ec;overflow:hidden;margin:.75rem 0 1.25rem}
      .bar>span{display:block;height:100%;background:#3f63d8;border-radius:inherit}
      section{margin-block-start:1rem}
      h2{display:flex;justify-content:space-between;margin:0 0 .35rem;font-size:.9rem}
      h2 em{color:#62626b;font-style:normal;font-weight:500}
      ul{margin:0;padding:0;list-style:none;display:grid;gap:.3rem}
      li{display:flex;gap:.6rem;padding:.4rem .55rem;border:1px solid #e2e2e8;border-radius:8px;font-size:.85rem}
      .id{color:#62626b;font-family:ui-monospace,monospace}
    </style></head><body><main><p class="eyebrow">${this.escape(
      this.t("board.preview.eyebrow")
    )}</p><h1>${this.escape(title)}</h1><p class="meta">${this.escape(
      this.t("board.preview.progress", { done: counts.done, total: counts.total, percent })
    )}</p><div class="bar"><span style="width:${percent}%"></span></div>${sections}</main></body></html>`;

    const wrapper = this.node("div", "content-surface preview-surface");
    const bar = this.node("div", "preview-bar");
    bar.append(
      this.node("span", "preview-bar__dots", "● ● ●"),
      this.node("span", "preview-bar__label", this.t("board.preview.bar"))
    );
    const frame = document.createElement("iframe");
    frame.className = "preview-frame";
    frame.setAttribute("sandbox", "");
    frame.setAttribute("title", this.t("board.preview.frameTitle"));
    frame.srcdoc = html;
    wrapper.append(bar, frame);
    panel.replaceChildren(wrapper);
  }

  escape(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
}
