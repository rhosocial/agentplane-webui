// demo/chat/scenarios/board/board-artifacts.js
// Page B surfaces: the workspace artifact tree and the artifact editor. Every
// artifact type is resolved through the registry in board-artifact-data.js;
// the editor renders the registry surface and the chat binds to the active
// artifact through the store.

import { WebUIMarkdown } from "../../../../src/rhosocial/webui/static/js/markdown.js";
import {
  ARTIFACT_GROUPS,
  ARTIFACT_GROUP_KEYS,
  ARTIFACT_TYPES,
} from "./board-artifact-data.js";
import { member } from "./board-data.js";
import { memberName, relativeTime } from "./board-view.js";

export function artifactType(artifact) {
  return ARTIFACT_TYPES[artifact.type] || ARTIFACT_TYPES.file;
}

export function artifactTitle(artifact, i18n) {
  if (!artifact) return "";
  if (artifact.title) return artifact.title;
  if (artifact.titleKey && i18n.raw(artifact.titleKey) !== undefined) {
    return i18n.t(artifact.titleKey);
  }
  if (artifact.type === "article") return i18n.t("board.artifact.untitledArticle");
  return i18n.t("board.artifact.untitled");
}

export function artifactField(artifact, field, i18n) {
  const data = (artifact && artifact.data) || {};
  if (typeof data[field] === "string") return data[field];
  const key = `${field}Key`;
  if (typeof data[key] === "string" && i18n.raw(data[key]) !== undefined) {
    return i18n.t(data[key]);
  }
  return "";
}

export function checklistItemLabel(item, i18n) {
  if (!item) return "";
  if (item.label) return item.label;
  if (item.labelKey && i18n.raw(item.labelKey) !== undefined) return i18n.t(item.labelKey);
  return i18n.t("board.checklist.untitledItem");
}

export class ArtifactTree {
  constructor({ store, i18n, live = null, elements }) {
    this.store = store;
    this.i18n = i18n;
    this.live = live;
    this.elements = elements;
    this.collapsed = new Set();
    this.store.subscribe((event) => {
      if (["artifact", "artifact-updated", "org", "tasks"].includes(event)) this.render();
    });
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

  refresh() {
    this.render();
  }

  render() {
    const root = this.elements.root;
    if (!root) return;
    const active = this.store.activeArtifactId;
    const sections = ARTIFACT_GROUPS.map((group) => {
      const items = this.store.artifacts.filter(
        (artifact) => artifactType(artifact).group === group
      );
      if (!items.length) return null;
      const section = this.node("section", "artifact-group");
      const collapsed = this.collapsed.has(group);
      const head = this.node("button", "artifact-group__head");
      head.type = "button";
      head.setAttribute("aria-expanded", String(!collapsed));
      head.append(
        this.node("span", "artifact-group__chevron", "▾"),
        this.node("span", "artifact-group__name", this.t(ARTIFACT_GROUP_KEYS[group])),
        this.node("span", "artifact-group__count", String(items.length))
      );
      head.querySelector(".artifact-group__chevron").setAttribute("aria-hidden", "true");
      head.addEventListener("click", () => {
        if (this.collapsed.has(group)) this.collapsed.delete(group);
        else this.collapsed.add(group);
        this.render();
      });
      section.append(head);
      const list = this.node("ul", "artifact-list");
      if (collapsed) list.hidden = true;
      items.forEach((artifact) => list.append(this.item(artifact, artifact.id === active)));
      section.append(list);
      return section;
    }).filter(Boolean);
    if (!sections.length) {
      root.replaceChildren(this.node("p", "artifact-empty", this.t("board.artifacts.empty")));
      return;
    }
    root.replaceChildren(...sections);
  }

  item(artifact, active) {
    const meta = artifactType(artifact);
    const li = this.node("li", "artifact-list__item");
    const button = this.node("button", "artifact-item");
    button.type = "button";
    button.dataset.artifactId = artifact.id;
    button.dataset.artifactType = artifact.type;
    if (active) button.setAttribute("aria-current", "true");
    const icon = this.node("span", "artifact-item__icon", meta.icon);
    icon.setAttribute("aria-hidden", "true");
    const body = this.node("span", "artifact-item__body");
    const title = this.node("span", "artifact-item__title", artifactTitle(artifact, this.i18n));
    const metaLine = this.node("span", "artifact-item__meta");
    const status = this.t(`board.artifact.status.${artifact.status}`);
    metaLine.append(
      this.node("span", "artifact-item__version", `v${artifact.version}`),
      this.node("span", null, ` · ${status} · ${relativeTime(artifact.updatedAt, this.i18n)}`)
    );
    body.append(title, metaLine);
    const dot = this.node("span", `artifact-status-dot artifact-status-dot--${artifact.status}`);
    dot.setAttribute("aria-hidden", "true");
    button.append(icon, body, dot);
    button.addEventListener("click", () => {
      this.store.setArtifact(artifact.id);
      if (this.live) {
        this.live.textContent = "";
        window.setTimeout(() => {
          this.live.textContent = this.t("board.announce.artifact", {
            artifact: artifactTitle(artifact, this.i18n),
          });
        }, 30);
      }
    });
    li.append(button);
    return li;
  }
}

export class ArtifactEditor {
  constructor({ store, i18n, live = null, elements }) {
    this.store = store;
    this.i18n = i18n;
    this.live = live;
    this.elements = elements;
    this.pendingFocus = false;
    if (elements.deleteButton) {
      elements.deleteButton.addEventListener("click", () => this.deleteActive());
    }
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

  onStoreEvent(event, detail) {
    if (event === "focus-proposal") {
      if (detail && detail.artifactId === this.store.activeArtifactId) this.pendingFocus = true;
      this.render();
      return;
    }
    if (["artifact", "artifact-updated", "org", "proposal", "tasks", "scope"].includes(event)) {
      this.render();
    }
  }

  refresh() {
    this.render();
  }

  announce(message) {
    if (!this.live) return;
    this.live.textContent = "";
    window.setTimeout(() => {
      this.live.textContent = message;
    }, 30);
  }

  render() {
    const { elements } = this;
    const artifact = this.store.activeArtifact;
    if (!artifact) {
      elements.panel.dataset.artifactType = "empty";
      if (elements.eyebrow) elements.eyebrow.textContent = this.t("board.artifact.eyebrow.empty");
      if (elements.title) elements.title.textContent = this.t("board.artifact.empty.title");
      if (elements.meta) elements.meta.textContent = this.t("board.artifact.empty.hint");
      if (elements.addTaskToggle) elements.addTaskToggle.hidden = true;
      if (elements.deleteButton) elements.deleteButton.hidden = true;
      if (elements.workspace) elements.workspace.hidden = true;
      if (elements.surface) {
        elements.surface.hidden = false;
        elements.surface.replaceChildren(
          this.node("p", "board-panel__empty", this.t("board.artifact.empty.hint"))
        );
      }
      return;
    }
    const meta = artifactType(artifact);
    const typeLabel = this.t(meta.labelKey);
    const title = artifactTitle(artifact, this.i18n);
    const status = this.t(`board.artifact.status.${artifact.status}`);
    const isBoard = artifact.type === "board";
    elements.panel.dataset.artifactType = artifact.type;
    if (elements.eyebrow) {
      elements.eyebrow.textContent = this.t("board.artifact.eyebrow", { type: typeLabel });
    }
    if (elements.title) elements.title.textContent = title;
    if (elements.meta) {
      let metaText;
      if (isBoard) {
        const topic = this.store.topics.find((item) => item.id === artifact.topicId);
        const count = topic ? topic.tasks.length : 0;
        metaText = this.t("board.artifact.metaBoard", {
          version: artifact.version,
          status,
          count,
          time: relativeTime(artifact.updatedAt, this.i18n),
        });
      } else {
        metaText = this.t("board.artifact.meta", {
          version: artifact.version,
          status,
          time: relativeTime(artifact.updatedAt, this.i18n),
        });
      }
      elements.meta.textContent = metaText;
    }
    if (elements.addTaskToggle) elements.addTaskToggle.hidden = !isBoard;
    if (elements.deleteButton) elements.deleteButton.hidden = false;
    if (isBoard) {
      if (elements.workspace) elements.workspace.hidden = false;
      if (elements.surface) {
        elements.surface.hidden = true;
        elements.surface.replaceChildren();
      }
    } else {
      if (elements.workspace) elements.workspace.hidden = true;
      if (elements.surface) {
        elements.surface.hidden = false;
        const nodes = [];
        const proposal = this.store.getProposal(artifact.id);
        if (proposal) nodes.push(this.proposalBanner(artifact, proposal));
        nodes.push(this.surfaceFor(artifact));
        elements.surface.replaceChildren(...nodes);
      }
    }
    if (this.pendingFocus) {
      this.pendingFocus = false;
      const banner = elements.surface
        ? elements.surface.querySelector(".proposal-banner")
        : null;
      if (banner) {
        banner.scrollIntoView({ block: "nearest" });
        banner.focus();
      }
    }
  }

  deleteActive() {
    const artifact = this.store.activeArtifact;
    if (!artifact) return;
    const title = artifactTitle(artifact, this.i18n);
    if (this.store.deleteArtifact(artifact.id, { source: "board" })) {
      this.announce(this.t("board.announce.artifactDeleted", { artifact: title }));
    }
  }

  // ---- registry surfaces ---------------------------------------------------
  surfaceFor(artifact) {
    if (artifact.type === "article") return this.articleEditor(artifact);
    if (artifact.type === "checklist") return this.checklistEditor(artifact);
    return this.filePreview(artifact);
  }

  articleEditor(artifact) {
    const wrapper = this.node("div", "artifact-editor");
    wrapper.append(this.node("p", "editor-note", this.t("board.editor.article.note")));
    const fields = [
      { field: "title", labelKey: "board.field.title", value: artifactTitle(artifact, this.i18n) },
      { field: "slug", labelKey: "board.field.slug", value: artifactField(artifact, "slug", this.i18n) },
      {
        field: "summary",
        labelKey: "board.field.summary",
        value: artifactField(artifact, "summary", this.i18n),
        multiline: true,
        rows: 2,
      },
      {
        field: "body",
        labelKey: "board.field.body",
        value: artifactField(artifact, "body", this.i18n),
        multiline: true,
        rows: 6,
      },
      {
        field: "seoTitle",
        labelKey: "board.field.seoTitle",
        value: artifactField(artifact, "seoTitle", this.i18n),
      },
      {
        field: "seoDescription",
        labelKey: "board.field.seoDescription",
        value: artifactField(artifact, "seoDescription", this.i18n),
        multiline: true,
        rows: 2,
      },
    ];
    fields.forEach((item) => wrapper.append(this.fieldControl(artifact, item)));
    const tags = artifact.data && Array.isArray(artifact.data.tags) ? artifact.data.tags : [];
    if (tags.length) {
      const row = this.node("div", "article-tags");
      row.append(this.node("span", "article-tags__label", this.t("board.field.tags")));
      tags.forEach((tag) => row.append(this.node("span", "task-tag", `#${tag}`)));
      wrapper.append(row);
    }
    wrapper.append(this.historyList(artifact));
    return wrapper;
  }

  fieldControl(artifact, item) {
    const label = this.node("label", "form-field");
    label.append(this.node("span", "form-field__label", this.t(item.labelKey)));
    const control = item.multiline
      ? this.node("textarea", "input form-field__control")
      : this.node("input", "input form-field__control");
    if (item.multiline) control.rows = item.rows || 3;
    else control.type = "text";
    control.value = item.value;
    control.dataset.field = item.field;
    control.spellcheck = false;
    control.addEventListener("change", () => {
      const value = control.value;
      if (item.field === "title") {
        if (value.trim() === artifactTitle(artifact, this.i18n)) return;
        if (!value.trim()) {
          control.value = artifactTitle(artifact, this.i18n);
          return;
        }
      } else if (value === item.value) {
        return;
      }
      this.store.applyArtifactFields(
        artifact.id,
        { [item.field]: value },
        { source: "editor", reasonKey: "board.history.editor" }
      );
      this.announce(this.t("board.editor.saved", { version: artifact.version }));
    });
    label.append(control);
    return label;
  }

  historyList(artifact) {
    const history = Array.isArray(artifact.history) ? artifact.history.slice(-3).reverse() : [];
    if (!history.length) return this.node("span", "sr-only");
    const section = this.node("section", "artifact-history");
    section.append(this.node("h3", "artifact-history__title", this.t("board.history.title")));
    const list = this.node("ol", "artifact-history__list");
    history.forEach((entry) => {
      const item = this.node("li", "artifact-history__item");
      const reason = entry.reasonKey
        ? this.t(entry.reasonKey)
        : this.t("board.history.edit");
      item.textContent = this.t("board.history.entry", {
        version: entry.version,
        reason,
        time: relativeTime(entry.at, this.i18n),
      });
      list.append(item);
    });
    section.append(list);
    return section;
  }

  checklistEditor(artifact) {
    const wrapper = this.node("div", "artifact-editor");
    const items = artifact.data && Array.isArray(artifact.data.items) ? artifact.data.items : [];
    const done = items.filter((item) => item.done).length;
    const progress = this.node("div", "checklist-progress");
    progress.append(
      this.node("span", "checklist-progress__label", this.t("board.checklist.progress", {
        done,
        total: items.length,
      })),
      this.node("span", "badge badge--info", this.t("board.checklist.badge"))
    );
    const bar = this.node("div", "progress-bar");
    const fill = this.node("span", "progress-bar__fill");
    fill.style.inlineSize = items.length ? `${Math.round((done / items.length) * 100)}%` : "0%";
    bar.append(fill);
    progress.append(bar);
    wrapper.append(progress);

    const list = this.node("ul", "checklist");
    items.forEach((item) => {
      const row = this.node("li", "checklist__item");
      if (item.done) row.classList.add("is-done");
      const label = this.node("label", "checklist__label");
      const checkbox = this.node("input", "checklist__checkbox");
      checkbox.type = "checkbox";
      checkbox.checked = Boolean(item.done);
      checkbox.addEventListener("change", () => {
        this.store.toggleChecklistItem(artifact.id, item.id, checkbox.checked, { source: "board" });
        this.announce(this.t(checkbox.checked ? "board.announce.checklistDone" : "board.announce.checklistOpen", {
          item: checklistItemLabel(item, this.i18n),
        }));
      });
      label.append(checkbox, this.node("span", "checklist__text", checklistItemLabel(item, this.i18n)));
      const meta = this.node("span", "checklist__owner");
      if (item.owner) {
        const person = member(item.owner);
        const avatar = this.node("span", "avatar avatar--sm", person ? person.initials : "?");
        avatar.setAttribute("aria-hidden", "true");
        meta.append(avatar, this.node("span", null, memberName(item.owner, this.i18n)));
      } else {
        meta.textContent = this.t("board.card.unassigned");
      }
      row.append(label, meta);
      list.append(row);
    });
    wrapper.append(list);

    const form = this.node("form", "checklist-add");
    const input = this.node("input", "input");
    input.type = "text";
    input.autocomplete = "off";
    input.placeholder = this.t("board.checklist.add.placeholder");
    input.setAttribute("aria-label", this.t("board.checklist.add.label"));
    const submit = this.node("button", "button button--sm button--primary", this.t("board.checklist.add.submit"));
    submit.type = "submit";
    form.append(input, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) {
        input.focus();
        return;
      }
      const result = this.store.addChecklistItem(artifact.id, {
        label: value,
        owner: this.store.currentUser,
        source: "board",
      });
      if (result) {
        this.announce(this.t("board.announce.checklistAdded", { item: value }));
      }
    });
    wrapper.append(form);
    return wrapper;
  }

  filePreview(artifact) {
    const wrapper = this.node("div", "artifact-editor file-preview");
    const bar = this.node("div", "file-preview__bar");
    const name = artifactField(artifact, "filename", this.i18n) || artifactTitle(artifact, this.i18n);
    bar.append(
      this.node("span", "file-preview__name", name),
      this.node("span", "badge", this.t("board.file.readonly"))
    );
    const note = this.node("p", "editor-note", this.t("board.file.note"));
    const body = this.node("article", "file-preview__body");
    body.append(WebUIMarkdown.render(artifactField(artifact, "content", this.i18n)));
    wrapper.append(bar, note, body);
    return wrapper;
  }

  // ---- proposal diff (propose -> review -> commit) -------------------------
  proposalBanner(artifact, proposal) {
    const banner = this.node("section", "proposal-banner");
    banner.id = "artifact-proposal";
    banner.tabIndex = -1;
    banner.setAttribute("aria-labelledby", "artifact-proposal-title");
    const head = this.node("header", "proposal-banner__head");
    const titles = this.node("div");
    const badge = this.node("span", "badge badge--warn", this.t("board.proposal.badge", {
      version: proposal.baseVersion,
    }));
    const title = this.node("h3", "proposal-banner__title", this.t("board.proposal.title"));
    title.id = "artifact-proposal-title";
    titles.append(badge, title);
    head.append(titles);
    const summary = this.node("p", "proposal-banner__hint", this.t("board.proposal.hint", {
      next: artifact.version + 1,
    }));
    const list = this.node("div", "proposal-diff");
    (proposal.changes || []).forEach((change) => {
      const row = this.node("div", "proposal-diff__row");
      row.dataset.field = change.field;
      row.append(
        this.node("span", "proposal-diff__field", this.t(`board.field.${change.field}`)),
        this.node("del", "proposal-diff__before", change.before || this.t("board.proposal.empty")),
        this.node("ins", "proposal-diff__after", change.after || this.t("board.proposal.empty"))
      );
      list.append(row);
    });
    const actions = this.node("footer", "proposal-banner__actions");
    const accept = this.node("button", "button button--sm button--primary", this.t("board.proposal.accept", {
      version: artifact.version + 1,
    }));
    accept.type = "button";
    const reject = this.node("button", "button button--sm button--ghost", this.t("board.proposal.reject"));
    reject.type = "button";
    accept.addEventListener("click", () => {
      const result = this.store.resolveProposal(artifact.id, true, { source: "confirm" });
      if (result.ok) {
        this.announce(this.t("board.announce.proposalApplied", {
          title: artifactTitle(artifact, this.i18n),
          version: artifact.version,
        }));
      }
    });
    reject.addEventListener("click", () => {
      this.store.resolveProposal(artifact.id, false, { source: "confirm" });
      this.announce(this.t("board.announce.proposalRejected"));
    });
    actions.append(accept, reject);
    banner.append(head, summary, list, actions);
    return banner;
  }
}
