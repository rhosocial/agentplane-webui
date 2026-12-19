// demo/chat/scenarios/three/api.js
// Best-effort client for this scenario's mock service (backend.py). The demo
// server routes /scenarios/api/three/* to it; when the server is not running
// (or was started before the backend existed) every call resolves to null and
// the editor keeps its local state.

export class ScenarioApi {
  constructor({ base = "/scenarios/api/three", fetchImpl = null } = {}) {
    this.base = base;
    this.fetchImpl = fetchImpl || ((...args) => window.fetch(...args));
  }

  async request(path, { method = "GET", body = null } = {}) {
    try {
      const response = await this.fetchImpl(`${this.base}${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }

  scene(projectId = null) {
    const query = projectId ? `?project=${encodeURIComponent(projectId)}` : "";
    return this.request(`/scene${query}`);
  }

  commit(projectId, version) {
    return this.request("/commit", { method: "POST", body: { project: projectId, version } });
  }

  effect(projectId, { kind, targetId, params }) {
    return this.request("/effect", {
      method: "POST",
      body: { project: projectId, kind, targetId, params },
    });
  }
}
