// src/rhosocial/webui/static/js/pending-elicitation.js
// The typed state of an elicitation a run is waiting on, plus the typed
// outcome it ends with. A pending elicitation is either a form (a flat JSON
// schema) or a URL: a delegated link the user opens in their browser, whose
// content is never shown to or read by the model - only the URL and a label
// travel through the protocol.
//
// One state, two delivery paths:
//   mcp  the MCP server returns request() to its client; the caller's loop
//        decides how to present it and sends the answer back.
//   web  the run view and its observable web link read the same state when
//        someone watches the run.
// A sealed (query) app never renders the request inside its own loop. A
// headless run has no shell to answer, so it returns needsInput() instead.
//
// Usage:
//   const pending = WebUIPendingElicitation.fromPart(part);
//   pending.deliveries();               // { mcp: { method, params }, web: {...} }
//   pending.needsInput("headless");     // typed result, not a rendered card
//   pending.outcome("accept", values);  // { status: "answered", ... }
//   pending.outcome("decline");        // { status: "declined", reason: ... }

/**
 * @typedef {"form" | "url"} ElicitationKind
 * @typedef {"accept" | "decline" | "cancel"} ElicitationAction
 * @typedef {"answered" | "declined" | "cancelled" | "needs-input"} ElicitationStatus
 * @typedef {"headless" | "timeout" | "user-declined" | "user-cancelled"} ElicitationReason
 * @typedef {{
 *   id: string,
 *   kind?: ElicitationKind,
 *   message: string,
 *   url?: string | null,
 *   label?: string | null,
 *   origin?: string | null,
 *   schema?: object | null,
 *   runId?: string | null,
 *   webUrl?: string | null,
 * }} PendingElicitationOptions
 * @typedef {{
 *   status: ElicitationStatus,
 *   id: string,
 *   content?: object,
 *   reason?: ElicitationReason | null,
 *   elicitation?: object | null,
 * }} ElicitationOutcomeOptions
 */

export class WebUIPendingElicitation {
  static KINDS = Object.freeze(["form", "url"]);

  static ACTIONS = Object.freeze(["accept", "decline", "cancel"]);

  static DELIVERY_PATHS = Object.freeze(["mcp", "web"]);

  /** @param {PendingElicitationOptions} options */
  constructor({
    id,
    kind = "form",
    message,
    url = null,
    label = null,
    origin = null,
    schema = null,
    runId = null,
    webUrl = null,
  } = {}) {
    const identifier = String(id ?? "").trim();
    if (!identifier) throw new Error("WebUIPendingElicitation: an id is required");
    const text = String(message ?? "").trim();
    if (!text) throw new Error("WebUIPendingElicitation: a message is required");
    if (!WebUIPendingElicitation.KINDS.includes(kind)) {
      throw new Error(`WebUIPendingElicitation: unknown kind "${kind}"`);
    }
    this.id = identifier;
    this.kind = kind;
    this.message = text;
    this.url = url === null ? null : WebUIPendingElicitation.link(url);
    if (kind === "url" && this.url === null) {
      throw new Error("WebUIPendingElicitation: a url elicitation needs a url");
    }
    this.label = label === null ? null : String(label);
    this.origin = origin === null ? null : String(origin);
    this.schema = kind === "form" ? schema || { type: "object", properties: {} } : null;
    this.runId = runId === null ? null : String(runId);
    this.webUrl = webUrl === null ? null : WebUIPendingElicitation.link(webUrl);
    Object.freeze(this);
  }

  /** A URL the browser may open: no other scheme ever reaches an href. */
  static link(value) {
    const text = String(value).trim();
    let parsed;
    try {
      parsed = new URL(text);
    } catch {
      throw new Error(`WebUIPendingElicitation: not a URL: ${text}`);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(`WebUIPendingElicitation: unsupported scheme: ${parsed.protocol}`);
    }
    return parsed.href;
  }

  /** Accept the store's part shape (elicitationId/mode) as well as this one. */
  static fromPart(part) {
    if (part instanceof WebUIPendingElicitation) return part;
    const value = part || {};
    return new WebUIPendingElicitation({
      id: value.id ?? value.elicitationId,
      kind: value.kind ?? value.mode ?? "form",
      message: value.message,
      url: value.url ?? null,
      label: value.label ?? null,
      origin: value.origin ?? null,
      schema: value.schema ?? null,
      runId: value.runId ?? null,
      webUrl: value.webUrl ?? null,
    });
  }

  get requiresUrl() {
    return this.kind === "url";
  }

  toJSON() {
    return {
      id: this.id,
      kind: this.kind,
      message: this.message,
      url: this.url,
      label: this.label,
      origin: this.origin,
      schema: this.schema,
      runId: this.runId,
      webUrl: this.webUrl,
    };
  }

  /** Path one: the MCP request the caller's loop answers. */
  request() {
    return { method: "elicitation/create", params: this.toJSON() };
  }

  /** Both delivery paths of the same state. */
  deliveries() {
    return { mcp: this.request(), web: this.toJSON() };
  }

  /** A headless run (or a timeout) cannot wait for a shell: return the state. */
  needsInput(reason = "headless") {
    return new WebUIElicitationOutcome({
      status: "needs-input",
      id: this.id,
      reason,
      elicitation: this.toJSON(),
    });
  }

  /** The run's typed end: answered, or ended by a decline/cancel reason. */
  outcome(action, content = {}) {
    if (!WebUIPendingElicitation.ACTIONS.includes(action)) {
      throw new Error(`WebUIPendingElicitation: unknown action "${action}"`);
    }
    if (action === "accept") {
      return new WebUIElicitationOutcome({
        status: "answered",
        id: this.id,
        content,
      });
    }
    return new WebUIElicitationOutcome({
      status: action === "decline" ? "declined" : "cancelled",
      id: this.id,
      reason: action === "decline" ? "user-declined" : "user-cancelled",
    });
  }
}

export class WebUIElicitationOutcome {
  static STATUSES = Object.freeze(["answered", "declined", "cancelled", "needs-input"]);

  static REASONS = Object.freeze(["headless", "timeout", "user-declined", "user-cancelled"]);

  /** @param {ElicitationOutcomeOptions} options */
  constructor({ status, id, content = {}, reason = null, elicitation = null } = {}) {
    if (!WebUIElicitationOutcome.STATUSES.includes(status)) {
      throw new Error(`WebUIElicitationOutcome: unknown status "${status}"`);
    }
    const identifier = String(id ?? "").trim();
    if (!identifier) throw new Error("WebUIElicitationOutcome: an id is required");
    if (reason !== null && !WebUIElicitationOutcome.REASONS.includes(reason)) {
      throw new Error(`WebUIElicitationOutcome: unknown reason "${reason}"`);
    }
    this.status = status;
    this.id = identifier;
    this.content = Object.freeze({ ...content });
    this.reason = reason;
    this.elicitation = elicitation === null ? null : Object.freeze({ ...elicitation });
    Object.freeze(this);
  }

  /** Whether the run can continue: a needs-input result still waits. */
  get settled() {
    return this.status !== "needs-input";
  }

  toJSON() {
    const value = {
      status: this.status,
      id: this.id,
      content: { ...this.content },
      reason: this.reason,
    };
    if (this.elicitation !== null) value.elicitation = { ...this.elicitation };
    return value;
  }
}
