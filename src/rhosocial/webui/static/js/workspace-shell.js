// src/rhosocial/webui/static/js/workspace-shell.js
// The shell around a workspace: a rail, the main column, the resizer handle
// and the artifact panel. It owns the artifact state (data-artifact="open" or
// "closed") and delegates the panel width to WebUiSplit, so the resizer keeps
// its pointer, keyboard and persistence behaviour. The layout half is
// 50-patterns/workspace-shell.css.
//
// Usage:
//   const shell = new WebUiWorkspaceShell({
//     root: document.querySelector("[data-workspace-shell]"),
//     resizer: document.querySelector("[data-workspace-resizer]"),
//     artifact: document.querySelector("[data-workspace-artifact]"),
//     storageKey: "demo-artifact-width",
//   });
//   shell.openArtifact();    // show the panel and its resizer
//   shell.closeArtifact();
//   shell.toggleArtifact();
//   shell.setWidth(420);
//   // root emits "workspace:artifact" with { open } in event.detail
//
//   WebUiWorkspaceShell.enhanceAll(document, { storageKey: "demo-width" });

import { WebUiSplit } from "./split.js";

export class WebUiWorkspaceShell {
  static SELECTOR = "[data-workspace-shell]";

  static RESIZER_SELECTOR = "[data-workspace-resizer]";

  static ARTIFACT_SELECTOR = "[data-workspace-artifact]";

  static enhanceAll(root = document, options = {}) {
    return Array.from(root.querySelectorAll(WebUiWorkspaceShell.SELECTOR), (element) =>
      new WebUiWorkspaceShell({
        ...options,
        root: element,
        resizer: element.querySelector(WebUiWorkspaceShell.RESIZER_SELECTOR),
        artifact: element.querySelector(WebUiWorkspaceShell.ARTIFACT_SELECTOR),
      })
    );
  }

  constructor({
    root,
    resizer = null,
    artifact = null,
    storageKey = null,
    min = 260,
    max = 720,
    initial = 360,
    onArtifactChange = null,
  } = {}) {
    if (!root) throw new Error("WebUiWorkspaceShell: root is required");
    this.root = root;
    this.artifact = artifact;
    this.onArtifactChange = onArtifactChange;
    this.split = resizer
      ? new WebUiSplit({ root, handle: resizer, storageKey, min, max, initial })
      : null;
    if (this.artifact) {
      this.root.dataset.artifact = this.artifact.hidden ? "closed" : "open";
    } else if (!this.root.dataset.artifact) {
      this.root.dataset.artifact = "closed";
    }
  }

  get artifactOpen() {
    return this.root.dataset.artifact === "open";
  }

  get width() {
    return this.split ? this.split.width : null;
  }

  setWidth(width) {
    if (this.split) this.split.setWidth(width);
  }

  openArtifact() {
    this.setArtifact(true);
  }

  closeArtifact() {
    this.setArtifact(false);
  }

  toggleArtifact() {
    this.setArtifact(!this.artifactOpen);
  }

  setArtifact(open) {
    const value = open ? "open" : "closed";
    if (this.root.dataset.artifact === value) return;
    this.root.dataset.artifact = value;
    if (this.artifact) this.artifact.hidden = !open;
    if (this.onArtifactChange) this.onArtifactChange(open);
    this.root.dispatchEvent(
      new CustomEvent("workspace:artifact", { detail: { open }, bubbles: true })
    );
  }
}
