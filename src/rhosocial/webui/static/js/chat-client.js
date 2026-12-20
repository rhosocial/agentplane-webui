// src/rhosocial/webui/static/js/chat-client.js
// The browser half of the chat protocol: POST the user's actions, consume the
// SSE stream, and feed each event into a WebUIChatStore. EventSource handles
// reconnection and Last-Event-ID; the store makes the replay idempotent.
//
// Usage:
//   const client = new WebUIChatClient({ store });
//   await client.createSession({ scenario: "console", lang: "en" });
//   client.connect();
//   await client.send("Hello", []);

export class WebUIChatClient {
  static EVENTS = [
    "message.started",
    "part.added",
    "part.updated",
    "thinking.delta",
    "content.delta",
    "tool.started",
    "tool.updated",
    "tool.finished",
    "elicitation.request",
    "elicitation.resolved",
    "artifact.created",
    "artifact.updated",
    "message.finished",
    "run.failed",
    "done",
  ];

  constructor({ store, base = "/chat/api", onEvent = null } = {}) {
    if (!store) throw new Error("WebUIChatClient: a store is required");
    this.store = store;
    this.base = base;
    this.onEvent = onEvent;
    this.sessionId = null;
    this.source = null;
  }

  async request(path, { method = "POST", payload = null } = {}) {
    const options = { method, headers: { Accept: "application/json" } };
    if (payload !== null) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(payload);
    }
    const response = await fetch(`${this.base}${path}`, options);
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data };
  }

  async createSession({ scenario = "console", lang = "zh-CN", role = "analyst" } = {}) {
    const { ok, data } = await this.request("/sessions", {
      payload: { scenario, lang, role },
    });
    if (!ok) throw new Error("WebUIChatClient: could not create a session");
    this.sessionId = data.sessionId;
    return data;
  }

  connect() {
    if (!this.sessionId) throw new Error("WebUIChatClient: create a session first");
    if (this.source) this.source.close();
    this.source = new EventSource(`${this.base}/sessions/${this.sessionId}/events`);
    WebUIChatClient.EVENTS.forEach((name) => {
      this.source.addEventListener(name, (event) => this.receive(name, event));
    });
    return this.source;
  }

  receive(name, event) {
    let data = {};
    try {
      data = JSON.parse(event.data);
    } catch {
      data = {};
    }
    const seq = Number(event.lastEventId) || 0;
    this.store.apply({ seq, name, data });
    if (this.onEvent) this.onEvent(name, data);
  }

  disconnect() {
    if (this.source) this.source.close();
    this.source = null;
  }

  async send(text, references = [], { thinking = false } = {}) {
    return this.request(`/sessions/${this.sessionId}/messages`, {
      payload: { text, references, thinking },
    });
  }

  async cancel() {
    return this.request(`/sessions/${this.sessionId}/cancel`, { payload: {} });
  }

  async decide(callId, decision) {
    return this.request(`/sessions/${this.sessionId}/tool-calls/${callId}`, {
      payload: { decision },
    });
  }

  async answer(elicitationId, action, content = {}) {
    return this.request(`/sessions/${this.sessionId}/elicitations/${elicitationId}`, {
      payload: { action, content },
    });
  }

  async saveArtifact(artifactId, baseVersion, content) {
    return this.request(`/sessions/${this.sessionId}/artifacts/${artifactId}`, {
      payload: { baseVersion, content },
    });
  }

  async setRole(role) {
    return this.request(`/sessions/${this.sessionId}/role`, { payload: { role } });
  }

  async setLanguage(lang) {
    return this.request(`/sessions/${this.sessionId}/language`, { payload: { lang } });
  }

  async reset(payload = {}) {
    return this.request(`/sessions/${this.sessionId}/reset`, { payload });
  }
}
