// demo/chat/scenarios/slides/api.js
// The slides scenario's HTTP client: deck load and save, proposal and apply,
// one project at a time. Every call resolves to null when the demo service is
// unavailable, so the page falls back to its local fixture instead of
// blocking the editor.

const BASE = "/scenarios/api/slides";
const TIMEOUT = 4000;

export class SlidesApi {
  constructor({ base = BASE, timeout = TIMEOUT, fetchImpl = null } = {}) {
    this.base = base;
    this.timeout = timeout;
    this.fetchImpl = fetchImpl || ((url, options) => fetch(url, options));
  }

  async request(path, options = {}) {
    const request = { cache: "no-store", ...options };
    if (!request.signal && typeof AbortSignal !== "undefined" && AbortSignal.timeout) {
      request.signal = AbortSignal.timeout(this.timeout);
    }
    try {
      const response = await this.fetchImpl(`${this.base}${path}`, request);
      if (!response.ok) return null;
      const data = await response.json();
      return data && typeof data === "object" ? data : null;
    } catch {
      return null;
    }
  }

  post(path, payload) {
    return this.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  async loadDeck(language, project) {
    const query = `lang=${encodeURIComponent(language)}&project=${encodeURIComponent(project)}`;
    const data = await this.request(`/deck?${query}`);
    return data && data.deck && Array.isArray(data.deck.slides) ? data : null;
  }

  saveDeck(deck, project) {
    return this.post("/save", { project, deck });
  }

  async propose({ project, slideIds, intent }) {
    const data = await this.post("/propose", { project, slideIds, intent });
    return data && data.proposal ? data.proposal : null;
  }

  async apply(project, id) {
    const data = await this.post("/apply", { project, id });
    return data && data.deck ? data : null;
  }
}
