// demo/chat/scenarios/article/article-data.js
// The article's own metadata: identity, locale, tags and the seeded version
// history. The document blocks and their prepared suggestions live in
// document.json so the page and the mock backend read the same source.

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
