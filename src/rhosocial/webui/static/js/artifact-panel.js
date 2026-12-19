// src/rhosocial/webui/static/js/artifact-panel.js
// The side panel that holds generated artifacts: tabs, version selection,
// read/edit modes, a sandboxed HTML preview and references back into the
// prompt. It renders from a WebUiChatStore and saves through a client with a
// base version, so a concurrent change surfaces as a conflict instead of a
// silent overwrite.
//
// Usage:
//   new WebUiArtifactPanel({ panel, tabs, version, view, store, i18n, client,
//     editor, editArea, saveButton, cancelButton, editButton,
//     referenceButton, closeButton, onReference, onClose });

export class WebUiArtifactPanel {
  constructor({
    panel,
    tabs,
    version,
    view,
    store,
    i18n,
    client = null,
    editor = null,
    editArea = null,
    saveButton = null,
    cancelButton = null,
    editButton = null,
    referenceButton = null,
    closeButton = null,
    onReference = null,
    onOpen = null,
    onClose = null,
  }) {
    this.panel = panel;
    this.tabs = tabs;
    this.version = version;
    this.view = view;
    this.store = store;
    this.i18n = i18n;
    this.client = client;
    this.editor = editor;
    this.editArea = editArea;
    this.saveButton = saveButton;
    this.cancelButton = cancelButton;
    this.editButton = editButton;
    this.referenceButton = referenceButton;
    this.closeButton = closeButton;
    this.onReference = onReference;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.activeId = null;
    this.editing = false;
    this.conflict = null;
    this.store.subscribe(() => this.render());
    this.bind();
  }

  t(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  bind() {
    if (this.closeButton) this.closeButton.addEventListener("click", () => this.close());
    if (this.version) this.version.addEventListener("change", () => this.renderContent());
    if (this.editButton) this.editButton.addEventListener("click", () => this.edit());
    if (this.saveButton) this.saveButton.addEventListener("click", () => void this.save());
    if (this.cancelButton) this.cancelButton.addEventListener("click", () => this.cancel());
    if (this.referenceButton) this.referenceButton.addEventListener("click", () => this.reference());
  }

  get artifacts() {
    return Array.from(this.store.artifacts.values());
  }

  get active() {
    return this.activeId ? this.store.artifact(this.activeId) : this.artifacts[0] || null;
  }

  get selectedVersion() {
    const artifact = this.active;
    if (!artifact) return null;
    const number = Number(this.version ? this.version.value : 0);
    return artifact.versions.find((item) => item.version === number) || artifact.versions[artifact.versions.length - 1];
  }

  open(artifactId) {
    this.trigger = document.activeElement;
    this.activeId = artifactId;
    this.editing = false;
    this.panel.hidden = false;
    this.render();
    if (this.onOpen) this.onOpen();
    const tab = this.tabs.querySelector(`[data-artifact="${artifactId}"]`);
    if (tab) tab.focus();
  }

  close() {
    this.panel.hidden = true;
    if (this.trigger && this.trigger.isConnected) this.trigger.focus();
    this.trigger = null;
    if (this.onClose) this.onClose();
  }

  render() {
    if (this.panel.hidden && !this.activeId) return;
    if (!this.artifacts.length) {
      this.close();
      return;
    }
    if (!this.activeId || !this.store.artifact(this.activeId)) {
      this.activeId = this.artifacts[0].id;
    }
    this.renderTabs();
    this.renderVersions();
    this.renderContent();
  }

  renderTabs() {
    if (!this.tabs) return;
    this.tabs.replaceChildren(
      ...this.artifacts.map((artifact) => {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.setAttribute("role", "tab");
        tab.dataset.artifact = artifact.id;
        tab.setAttribute("aria-selected", String(artifact.id === this.activeId));
        tab.tabIndex = artifact.id === this.activeId ? 0 : -1;
        tab.textContent = artifact.title;
        tab.addEventListener("click", () => {
          this.activeId = artifact.id;
          this.editing = false;
          this.render();
        });
        tab.addEventListener("keydown", (event) => {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          const list = this.artifacts;
          const position = list.findIndex((item) => item.id === artifact.id);
          const delta = event.key === "ArrowRight" ? 1 : -1;
          const next = list[(position + delta + list.length) % list.length];
          this.open(next.id);
        });
        return tab;
      })
    );
  }

  renderVersions() {
    if (!this.version || !this.active) return;
    const current = this.version.value;
    this.version.replaceChildren(
      ...this.active.versions.map((item) => {
        const option = document.createElement("option");
        option.value = String(item.version);
        option.textContent = this.t("artifact.version", { version: item.version });
        return option;
      })
    );
    const known = Array.from(this.version.options).some((option) => option.value === current);
    this.version.value = known ? current : String(this.active.versions.length);
  }

  renderContent() {
    const artifact = this.active;
    if (!artifact || !this.view) return;
    this.editArea.hidden = true;
    this.view.hidden = false;
    const entry = this.selectedVersion;
    const content = entry ? entry.content : "";
    this.view.replaceChildren();
    if (artifact.kind === "html") {
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.setAttribute("title", artifact.title);
      frame.srcdoc = content || "";
      this.view.append(frame);
      return;
    }
    const pre = document.createElement("pre");
    pre.className = "artifact__body";
    const code = document.createElement("code");
    code.textContent = content || this.t("artifact.empty");
    pre.append(code);
    this.view.append(pre);
  }

  edit() {
    const artifact = this.active;
    if (!artifact || !this.editor || !this.editArea) return;
    const entry = this.selectedVersion;
    this.editor.value = entry ? entry.content || "" : "";
    this.editing = true;
    this.view.hidden = true;
    this.editArea.hidden = false;
    this.editor.focus();
  }

  cancel() {
    this.editing = false;
    this.editArea.hidden = true;
    this.view.hidden = false;
  }

  async save() {
    const artifact = this.active;
    if (!artifact || !this.client || !this.editor) return;
    const base = artifact.versions.length;
    const response = await this.client.saveArtifact(artifact.id, base, this.editor.value);
    if (!response.ok) {
      this.conflict = response.data;
      if (this.version) this.version.value = String(this.conflict.latest || base);
      this.editArea.hidden = true;
      this.view.hidden = false;
      this.renderContent();
      return;
    }
    this.cancel();
  }

  reference() {
    const artifact = this.active;
    if (!artifact || !this.onReference) return;
    const entry = this.selectedVersion;
    this.onReference({
      kind: "artifact",
      id: artifact.id,
      version: entry ? entry.version : artifact.versions.length,
      title: artifact.title,
    });
  }

  animate() {
    if (!this.view || !this.view.animate) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    this.view.animate(
      [{ opacity: 0.35, transform: "translateY(2px)" }, { opacity: 1, transform: "none" }],
      { duration: 180, easing: "ease-out" }
    );
  }
}
