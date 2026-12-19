// src/rhosocial/webui/static/js/chat-store.js
// The client-side conversation state, reduced from server events. Events are
// applied once, by sequence number, so an SSE reconnect that replays them is
// harmless. Rendering is a subscriber's business; this class owns no DOM.
//
// Usage:
//   const store = new WebUiChatStore();
//   store.subscribe(() => render(store));
//   store.apply({ seq, name, data });

export class WebUiChatStore {
  constructor() {
    this.listeners = new Set();
    this.reset();
  }

  reset() {
    this.messages = [];
    this.artifacts = new Map();
    this.pending = new Map();
    this.lastSeq = 0;
    this.running = false;
    this.notify();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.listeners.forEach((listener) => listener(this));
  }

  message(id) {
    return this.messages.find((message) => message.id === id) || null;
  }

  artifact(id) {
    return this.artifacts.get(id) || null;
  }

  part(message, predicate) {
    for (let index = message.parts.length - 1; index >= 0; index -= 1) {
      if (predicate(message.parts[index])) return message.parts[index];
    }
    return null;
  }

  apply({ seq, name, data }) {
    if (seq && seq <= this.lastSeq) return;
    if (seq) this.lastSeq = seq;
    switch (name) {
      case "message.started":
        this.onMessageStarted(data);
        break;
      case "part.added":
        this.onPartAdded(data);
        break;
      case "part.updated":
        this.onPartUpdated(data);
        break;
      case "thinking.delta":
        this.onDelta(data, "thinking", "text");
        break;
      case "content.delta":
        this.onDelta(data, "text", "markdown");
        break;
      case "tool.started":
        this.onToolStarted(data);
        break;
      case "tool.updated":
        this.onToolChanged(data);
        break;
      case "tool.finished":
        this.onToolChanged(data, { finished: true });
        break;
      case "elicitation.request":
        this.onElicitationRequest(data);
        break;
      case "elicitation.resolved":
        this.onElicitationResolved(data);
        break;
      case "artifact.created":
      case "artifact.updated":
        this.onArtifact(data);
        break;
      case "message.finished":
        this.onMessageFinished(data);
        break;
      case "run.failed":
        this.running = false;
        break;
      case "done":
        this.running = false;
        break;
      default:
        break;
    }
    this.notify();
  }

  onMessageStarted(data) {
    this.messages.push({
      id: data.messageId,
      role: data.role,
      status: "streaming",
      text: data.text || null,
      references: data.references || [],
      parts: data.text ? [{ type: "text", markdown: data.text }] : [],
      usage: null,
    });
    if (data.role === "assistant") this.running = true;
  }

  onPartAdded(data) {
    const message = this.message(data.messageId);
    if (!message) return;
    message.parts.push(data.part);
    if (data.part.type === "elicitation") {
      this.pending.set(data.part.elicitationId, data.part);
    }
  }

  onPartUpdated(data) {
    const message = this.message(data.messageId);
    if (!message) return;
    const part = this.part(message, (item) => item.type === data.part.type);
    if (part) Object.assign(part, data.part);
  }

  onDelta(data, type, field) {
    const message = this.message(data.messageId);
    if (!message) return;
    const part = this.part(message, (item) => item.type === type);
    if (part) part[field] += data.delta;
    else message.parts.push({ type, [field]: data.delta });
  }

  onToolStarted(data) {
    const message = this.lastAssistant();
    if (!message) return;
    message.parts.push({
      type: "tool",
      callId: data.callId,
      kind: data.kind,
      name: data.name,
      server: data.server || null,
      skill: data.skill || null,
      args: data.args || {},
      state: data.state || "running",
      annotations: data.annotations || {},
      result: null,
      durationMs: null,
    });
  }

  onToolChanged(data, { finished = false } = {}) {
    const message = this.messages.find((item) =>
      item.parts.some((part) => part.type === "tool" && part.callId === data.callId)
    );
    if (!message) return;
    const part = message.parts.find((item) => item.type === "tool" && item.callId === data.callId);
    if (!part) return;
    if (data.state) part.state = data.state;
    if (data.result !== undefined) part.result = data.result;
    if (data.durationMs !== undefined) part.durationMs = data.durationMs;
    if (finished) part.finished = true;
  }

  onElicitationRequest(data) {
    const message = this.message(data.messageId) || this.lastAssistant();
    if (!message) return;
    const part = {
      type: "elicitation",
      elicitationId: data.elicitationId,
      mode: data.mode,
      message: data.message,
      schema: data.schema || null,
      url: data.url || null,
      origin: data.origin || null,
      action: null,
    };
    message.parts.push(part);
    this.pending.set(data.elicitationId, part);
  }

  onElicitationResolved(data) {
    const part = this.pending.get(data.elicitationId);
    if (part) {
      part.action = data.action;
      this.pending.delete(data.elicitationId);
    }
  }

  onArtifact(data) {
    const artifact = this.artifacts.get(data.artifactId) || {
      id: data.artifactId,
      title: data.title || data.artifactId,
      kind: data.kind || "code",
      language: data.language || null,
      versions: [],
    };
    if (data.title) artifact.title = data.title;
    if (data.kind) artifact.kind = data.kind;
    if (data.language) artifact.language = data.language;
    if (data.version && !artifact.versions.some((item) => item.version === data.version)) {
      artifact.versions.push({ version: data.version, content: data.content || null });
    }
    this.artifacts.set(artifact.id, artifact);
  }

  onMessageFinished(data) {
    const message = this.message(data.messageId);
    if (!message) return;
    message.status = data.stopReason === "cancelled" ? "stopped" : "done";
    message.usage = data.usage || null;
  }

  lastAssistant() {
    for (let index = this.messages.length - 1; index >= 0; index -= 1) {
      if (this.messages[index].role === "assistant") return this.messages[index];
    }
    return null;
  }
}
