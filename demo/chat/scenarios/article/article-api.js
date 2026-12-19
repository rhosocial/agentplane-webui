// demo/chat/scenarios/article/article-api.js
// The article scenario's mock service client. The demo server routes
// /scenarios/api/article/* to the ScenarioBackend subclass in backend.py; the
// page keeps working when that route is absent (static document.json fallback),
// so every method returns a plain result instead of throwing. Each request
// names its project, so saves and suggestions never cross between articles.

export class ArticleApi {
  static BASE = "/scenarios/api/article";

  constructor({ base = ArticleApi.BASE } = {}) {
    this.base = base;
  }

  async request(path, { method = "GET", body = null } = {}) {
    try {
      const response = await fetch(`${this.base}${path}`, {
        method,
        cache: "no-store",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await response.json().catch(() => ({}));
      return { ok: response.ok, status: response.status, data };
    } catch {
      return { ok: false, status: 0, data: {} };
    }
  }

  async document(project = null, locale = null) {
    const params = new URLSearchParams();
    if (project) params.set("project", project);
    if (locale) params.set("locale", locale);
    const query = params.toString();
    const result = await this.request(`/document${query ? `?${query}` : ""}`);
    return result.ok && Array.isArray(result.data.blocks) ? result.data : null;
  }

  async save(payload) {
    return this.request("/save", { method: "POST", body: payload });
  }

  async suggest(payload) {
    const result = await this.request("/suggest", { method: "POST", body: payload });
    return result.ok && result.data.suggestion ? result.data.suggestion : null;
  }
}
