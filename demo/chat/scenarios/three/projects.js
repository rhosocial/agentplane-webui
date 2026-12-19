// demo/chat/scenarios/three/projects.js
// The four room projects and their loader. Each project is a scene document
// served from scenes/<id>.json; the mock backend can serve the same document
// with its version, so the loader prefers the API and falls back to the static
// file when the server does not know the scenario yet.
//
// The room dimensions come from the floor plan (three-bedroom.jpg): the living
// room, bedroom A, bathroom and kitchen, with their printed areas.

export class ProjectCatalog {
  static ENTRIES = [
    {
      id: "living-room",
      nameKey: "threejs.project.livingRoom",
      descriptionKey: "threejs.project.livingRoom.desc",
    },
    {
      id: "bedroom",
      nameKey: "threejs.project.bedroom",
      descriptionKey: "threejs.project.bedroom.desc",
    },
    {
      id: "bathroom",
      nameKey: "threejs.project.bathroom",
      descriptionKey: "threejs.project.bathroom.desc",
    },
    {
      id: "kitchen",
      nameKey: "threejs.project.kitchen",
      descriptionKey: "threejs.project.kitchen.desc",
    },
  ];

  constructor({ api = null } = {}) {
    this.api = api;
    this.projects = [];
  }

  async load() {
    const loaded = await Promise.all(
      ProjectCatalog.ENTRIES.map((entry) => this.loadOne(entry))
    );
    this.projects = loaded.filter(Boolean);
    return this.projects;
  }

  async loadOne(entry) {
    if (this.api) {
      const remote = await this.api.scene(entry.id);
      if (remote && remote.scene) {
        return { ...entry, document: remote.scene, version: remote.sceneVersion };
      }
    }
    try {
      const url = new URL(`scenes/${entry.id}.json`, import.meta.url);
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) return null;
      const document = await response.json();
      return { ...entry, document, version: document.version || 12 };
    } catch {
      return null;
    }
  }

  //: The picker's metadata line: the printed area and the room's footprint.
  static meta(project, i18n) {
    const room = project.document.room;
    if (!room) return "";
    const metres = { maximumFractionDigits: 2 };
    return i18n.t("threejs.project.meta", {
      area: i18n.number(room.area, { maximumFractionDigits: 1 }),
      width: i18n.number(room.width, metres),
      depth: i18n.number(room.depth, metres),
    });
  }
}
