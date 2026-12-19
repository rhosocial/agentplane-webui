// demo/chat/scenarios/article/article-data.js
// The article demo's own metadata: the canonical component-demo article's
// identity, locale, tags and seeded version history, plus the project catalogue
// the picker offers. The document blocks and their prepared suggestions live in
// document.json (Quiet Web) or documents/<project>.<locale>.json, so the page,
// the static fallback and the mock backend read the same sources.

export const ARTICLE_DATA = Object.freeze({
  id: "art-2026-0417",
  slug: "the-quiet-web",
  locale: "en",
  translationLocale: "zh-CN",
  status: "draft",
  summary: "Why a multilingual design system starts with tokens, not pages.",
  tags: ["design systems", "i18n", "accessibility"],
  updatedAt: "2026-12-19T09:42:00Z",
  history: [
    { version: 3, key: "article.history.metadata", at: "2026-12-19T09:42:00Z" },
    { version: 2, key: "article.history.headings", at: "2026-12-18T16:10:00Z" },
    { version: 1, key: "article.history.initial", at: "2026-12-18T15:02:00Z" },
  ],
});

//: One entry per project the picker offers. `locale` is the variant opened
//: first; `locales` lists the content variants that exist on disk. Quiet Web
//: keeps its single canonical document.json; every other project reads its
//: variants from documents/<project>.<locale>.json.
export const PROJECTS = Object.freeze([
  Object.freeze({
    id: "quiet-web",
    labelKey: "article.project.quiet",
    metaKey: "article.project.quiet.meta",
    locale: "en",
    locales: Object.freeze(["en"]),
    document: "chat/scenarios/article/document.json",
  }),
  Object.freeze({
    id: "oval-floor",
    labelKey: "article.project.oval",
    metaKey: "article.project.oval.meta",
    locale: "zh-CN",
    locales: Object.freeze(["zh-CN", "en"]),
    document: null,
  }),
  Object.freeze({
    id: "three-storey",
    labelKey: "article.project.threeStorey",
    metaKey: "article.project.threeStorey.meta",
    locale: "zh-CN",
    locales: Object.freeze(["zh-CN", "en"]),
    document: null,
  }),
  Object.freeze({
    id: "three-bedroom",
    labelKey: "article.project.threeBedroom",
    metaKey: "article.project.threeBedroom.meta",
    locale: "zh-CN",
    locales: Object.freeze(["zh-CN", "en"]),
    document: null,
  }),
]);

export class ProjectCatalog {
  static ALL = PROJECTS;

  static first() {
    return PROJECTS[0];
  }

  static find(id) {
    return PROJECTS.find((project) => project.id === id) || null;
  }

  static supports(project, locale) {
    return Boolean(project) && project.locales.includes(locale);
  }

  static staticDocument(project, locale) {
    if (!project) return null;
    if (project.document) return project.document;
    return `chat/scenarios/article/documents/${project.id}.${locale}.json`;
  }
}
