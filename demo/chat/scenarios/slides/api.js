// demo/chat/scenarios/slides/api.js
// The slides scenario's HTTP client: deck load and save, proposal and apply.
// Every call resolves to null when the demo service is unavailable, so the
// page falls back to its local fixture instead of blocking the editor.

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

  async loadDeck(language) {
    const data = await this.request(`/deck?lang=${encodeURIComponent(language)}`);
    return data && data.deck && Array.isArray(data.deck.slides) ? data : null;
  }

  async saveDeck(deck) {
    return this.request("/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deck }),
    });
  }

  async propose({ slideIds, intent }) {
    const data = await this.request("/propose", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slideIds, intent }),
    });
    return data && data.proposal ? data.proposal : null;
  }

  async apply(id) {
    const data = await this.request("/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    return data && data.deck ? data : null;
  }
}
