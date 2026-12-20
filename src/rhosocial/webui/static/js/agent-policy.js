// src/rhosocial/webui/static/js/agent-policy.js
// The capabilities of an agent surface as one typed value. A console surface
// lets the user drive the loop (edit the prompt, pick tools, switch model, use
// slash commands); a query surface seals the loop around a template and shows
// where its answer comes from. apply() reflects the policy on a surface root
// and touches only elements marked with data-agent-affordance.
//
// Usage:
//   const policy = new WebUiAgentPolicy({
//     mode: "query",
//     template: { id: "quarterly-report", name: "Quarterly report", version: 3 },
//     dataSources: [{ id: "analytics", name: "analytics-prod", kind: "postgres" }],
//   });
//   policy.allows("canEditPrompt");        // false
//   policy.apply(document.getElementById("surface"));

/**
 * @typedef {"console" | "query"} AgentMode
 * @typedef {"canEditPrompt" | "canSelectTools" | "canSwitchModel"
 *   | "canUseSlashCommands"} AgentCapability
 * @typedef {{ id: string, name: string, version: string | number }} AgentTemplate
 * @typedef {{ id: string, name: string, kind?: string }} AgentDataSource
 * @typedef {{
 *   mode?: AgentMode,
 *   capabilities?: Partial<Record<AgentCapability, boolean>>,
 *   template?: AgentTemplate | null,
 *   dataSources?: AgentDataSource[],
 * }} AgentPolicyOptions
 */

export class WebUiAgentPolicy {
  static MODES = Object.freeze(["console", "query"]);

  static CAPABILITIES = Object.freeze([
    "canEditPrompt",
    "canSelectTools",
    "canSwitchModel",
    "canUseSlashCommands",
  ]);

  //: The capability that gates an affordance named in the markup.
  static AFFORDANCES = Object.freeze({
    prompt: "canEditPrompt",
    send: "canEditPrompt",
    tools: "canSelectTools",
    model: "canSwitchModel",
    slash: "canUseSlashCommands",
  });

  /** @param {AgentPolicyOptions} options */
  constructor({ mode = "console", capabilities = {}, template = null, dataSources = [] } = {}) {
    if (!WebUiAgentPolicy.MODES.includes(mode)) {
      throw new Error(`WebUiAgentPolicy: unknown mode "${mode}"`);
    }
    this.mode = mode;
    const defaults = WebUiAgentPolicy.defaults(mode);
    this.capabilities = Object.freeze(
      Object.fromEntries(
        WebUiAgentPolicy.CAPABILITIES.map((name) => {
          const value = capabilities[name];
          if (value !== undefined && typeof value !== "boolean") {
            throw new Error(`WebUiAgentPolicy: ${name} must be a boolean`);
          }
          return [name, value ?? defaults[name]];
        })
      )
    );
    this.template = template === null ? null : WebUiAgentPolicy.template(template);
    this.dataSources = Object.freeze(
      Array.from(dataSources, (source) => WebUiAgentPolicy.dataSource(source))
    );
  }

  /** The capabilities of a mode before explicit overrides. */
  static defaults(mode) {
    if (!WebUiAgentPolicy.MODES.includes(mode)) {
      throw new Error(`WebUiAgentPolicy: unknown mode "${mode}"`);
    }
    const open = mode === "console";
    return Object.freeze({
      canEditPrompt: open,
      canSelectTools: open,
      canSwitchModel: open,
      canUseSlashCommands: open,
    });
  }

  static template(value) {
    if (typeof value !== "object") {
      throw new Error("WebUiAgentPolicy: template must be an object");
    }
    const id = String(value.id ?? "").trim();
    const name = String(value.name ?? "").trim();
    if (!id || !name) {
      throw new Error("WebUiAgentPolicy: template needs an id and a name");
    }
    const version = value.version;
    const versioned =
      typeof version === "string" || (typeof version === "number" && Number.isFinite(version));
    if (!versioned) {
      throw new Error("WebUiAgentPolicy: template version must be a string or a number");
    }
    return Object.freeze({ id, name, version });
  }

  static dataSource(value) {
    if (typeof value !== "object") {
      throw new Error("WebUiAgentPolicy: a data source must be an object");
    }
    const id = String(value.id ?? "").trim();
    const name = String(value.name ?? "").trim();
    if (!id || !name) {
      throw new Error("WebUiAgentPolicy: a data source needs an id and a name");
    }
    const kind = value.kind === undefined ? undefined : String(value.kind);
    return Object.freeze(kind === undefined ? { id, name } : { id, name, kind });
  }

  //: Query mode answers from a template: the loop is sealed.
  get sealed() {
    return this.mode === "query";
  }

  allows(capability) {
    if (!WebUiAgentPolicy.CAPABILITIES.includes(capability)) {
      throw new Error(`WebUiAgentPolicy: unknown capability "${capability}"`);
    }
    return this.capabilities[capability];
  }

  apply(root) {
    if (!root || typeof root.querySelectorAll !== "function") {
      throw new Error("WebUiAgentPolicy: a surface root element is required");
    }
    root.dataset.agentMode = this.mode;
    root.querySelectorAll("[data-agent-affordance]").forEach((element) => {
      const name = element.dataset.agentAffordance;
      const capability = WebUiAgentPolicy.AFFORDANCES[name];
      const enabled = capability ? this.allows(capability) : true;
      element.toggleAttribute("data-agent-disabled", !enabled);
      element.setAttribute("aria-disabled", String(!enabled));
      if ("disabled" in element) element.disabled = !enabled;
    });
    root.querySelectorAll("[data-agent-sealed]").forEach((element) => {
      element.hidden = !this.sealed;
    });
    this.renderTemplate(root);
    this.renderSources(root);
    return this;
  }

  renderTemplate(root) {
    root.querySelectorAll("[data-agent-template]").forEach((element) => {
      element.hidden = this.template === null;
      if (this.template === null) return;
      const name = element.querySelector("[data-agent-template-name]");
      if (name) name.textContent = this.template.name;
      const version = element.querySelector("[data-agent-template-version]");
      if (version) version.textContent = String(this.template.version);
    });
  }

  renderSources(root) {
    root.querySelectorAll("[data-agent-sources]").forEach((element) => {
      element.hidden = this.dataSources.length === 0;
      const list = element.querySelector("[data-agent-sources-list]");
      if (!list) return;
      list.replaceChildren(
        ...this.dataSources.map((source) => {
          const item = document.createElement("span");
          item.className = "agent-sources__item";
          if (source.kind) item.dataset.kind = source.kind;
          item.textContent = source.name;
          return item;
        })
      );
    });
  }
}
