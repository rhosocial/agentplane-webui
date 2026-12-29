// demo/chat/capability-popover.js
// The capability panel behind the header's percentage chip: the workspace
// name, the MCP/plugins/skills counts, the MCP server switches and the two
// footer actions. The panel is a native popover, so light dismiss, Escape and
// the top layer come from the platform; this class only places it under the
// trigger and keeps its demo state (switches, labels, copied feedback).

import { WebUICopy } from "../../src/rhosocial/webui/static/js/copy.js";
import { WebUIToast } from "../../src/rhosocial/webui/static/js/toast.js";

export class CapabilityPopover {
  constructor({ trigger, popover, i18n = null, onContext = null, onServerChange = null }) {
    if (!trigger || !popover) {
      throw new Error("CapabilityPopover: a trigger and a popover are required");
    }
    this.trigger = trigger;
    this.popover = popover;
    this.i18n = i18n;
    this.onContext = onContext;
    this.onServerChange = onServerChange;
    this.servers = new Map();
    this.percent = 0;
    this.mcpRow = popover.querySelector("#mcp-row");
    this.serverList = popover.querySelector("#mcp-servers");
    this.contextButton = popover.querySelector("#capability-context");
    this.contextPercent = popover.querySelector("#capability-context-percent");
    this.triggerPercent = trigger.querySelector("#capability-percent");
    this.copyButton = popover.querySelector("#copy-config");
    this.copyTarget = popover.querySelector("#mcp-config-path");
    this.manageButton = popover.querySelector("#manage-mcp");
    this.inputs = Array.from(popover.querySelectorAll("[data-mcp-server]"));
    this.copy = this.copyButton
      ? new WebUICopy(this.copyButton, { target: this.copyTarget })
      : null;
    this.toast = new WebUIToast(null, { i18n: this.i18n });
    this.bind();
    if (this.i18n) this.i18n.subscribe(() => this.renderStates());
    this.renderStates();
  }

  t(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  bind() {
    this.popover.addEventListener("toggle", (event) => {
      const open = event.newState === "open";
      this.trigger.setAttribute("aria-expanded", String(open));
      if (open) this.place();
    });
    if (this.mcpRow && this.serverList) {
      this.mcpRow.addEventListener("click", () => this.toggleServers());
    }
    this.inputs.forEach((input) => {
      this.servers.set(input.dataset.mcpServer, input.checked);
      input.addEventListener("change", () => this.toggleServer(input));
    });
    if (this.contextButton) {
      this.contextButton.addEventListener("click", () => {
        this.close();
        if (this.onContext) this.onContext();
      });
    }
    if (this.manageButton) {
      this.manageButton.addEventListener("click", () => {
        this.toast.show(this.t("chatdemo.capability.managed"));
      });
    }
    window.addEventListener("resize", () => this.close());
    document.addEventListener("scroll", () => this.close(), true);
  }

  // A popover in the top layer is not anchored by the platform: put it under
  // the trigger with logical insets, so it mirrors with the page direction.
  place() {
    const rect = this.trigger.getBoundingClientRect();
    const rtl = window.getComputedStyle(this.trigger).direction === "rtl";
    const inlineEnd = rtl ? rect.left : window.innerWidth - rect.right;
    this.popover.style.insetBlockStart = `${Math.round(rect.bottom + 6)}px`;
    this.popover.style.insetInlineStart = "auto";
    this.popover.style.insetInlineEnd = `${Math.round(inlineEnd)}px`;
  }

  isOpen() {
    return this.popover.matches(":popover-open");
  }

  close() {
    if (this.isOpen()) this.popover.hidePopover();
  }

  toggleServers() {
    const expanded = this.mcpRow.getAttribute("aria-expanded") !== "false";
    this.mcpRow.setAttribute("aria-expanded", String(!expanded));
    this.serverList.hidden = expanded;
  }

  toggleServer(input) {
    const server = input.dataset.mcpServer;
    this.servers.set(server, input.checked);
    this.renderState(input);
    if (this.onServerChange) this.onServerChange(server, input.checked);
  }

  renderStates() {
    this.inputs.forEach((input) => this.renderState(input));
    this.setContext(this.percent || 0);
  }

  renderState(input) {
    const row = input.closest(".capability-server");
    const label = row ? row.querySelector(".capability-server__state") : null;
    if (!row) return;
    row.dataset.enabled = String(input.checked);
    if (!label || input.disabled) return;
    label.textContent = this.t(
      input.checked ? "chatdemo.capability.on" : "chatdemo.capability.off"
    );
  }

  setContext(percent) {
    const value = Math.round(Number(percent) || 0);
    this.percent = value;
    const text = this.t("chatdemo.context.percent", { value });
    if (this.contextPercent) this.contextPercent.textContent = text;
    if (this.triggerPercent) this.triggerPercent.textContent = text;
    this.trigger.dataset.context = String(value);
  }
}
