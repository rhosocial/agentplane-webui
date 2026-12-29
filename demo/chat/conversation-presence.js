// demo/chat/conversation-presence.js
// Per-session working state in the rail. The list comes from the demo
// backend, which aggregates the running flag of every live session by
// conversation id, so a run started in another tab shows up here too. The
// rail markup is static; only the state attributes are written.

export class ConversationPresence {
  constructor({ list, endpoint = "/chat/api/sessions", interval = 2000 } = {}) {
    if (!list) throw new Error("ConversationPresence: a conversation list is required");
    this.list = list;
    this.endpoint = endpoint;
    this.interval = interval;
    this.timer = 0;
    this.pending = false;
    this.onVisibility = this.onVisibility.bind(this);
  }

  start() {
    this.stop();
    void this.refresh();
    this.timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void this.refresh();
    }, this.interval);
    document.addEventListener("visibilitychange", this.onVisibility);
    return this;
  }

  stop() {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
    document.removeEventListener("visibilitychange", this.onVisibility);
  }

  onVisibility() {
    if (document.visibilityState === "visible") void this.refresh();
  }

  async refresh() {
    if (this.pending) return;
    this.pending = true;
    try {
      const response = await fetch(this.endpoint, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = await response.json();
      this.apply(Array.isArray(data.conversations) ? data.conversations : []);
    } catch {
      // A stopped demo server keeps the last known state; no dot is a fine
      // default and the next poll retries.
    } finally {
      this.pending = false;
    }
  }

  apply(conversations) {
    const running = new Set(
      conversations.filter((entry) => entry.running).map((entry) => entry.id)
    );
    this.list.querySelectorAll("[data-session]").forEach((button) => {
      const working = running.has(button.dataset.session);
      button.dataset.state = working ? "working" : "idle";
      button.setAttribute("aria-busy", String(working));
    });
  }
}
