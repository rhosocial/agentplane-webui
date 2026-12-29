// demo/chat/scenarios/board/board-artifact-data.js
// Artifact registry and fixtures for the page B workspace. Every artifact
// declares a type; the type decides the icon, editor surface, allowed commands,
// publish state and diff/version behaviour. Visible copy is always a catalogue
// key until a user or agent commits a literal edit.

export const ARTIFACT_TYPES = {
  board: {
    id: "board",
    group: "boards",
    labelKey: "board.type.board",
    icon: "▦",
    editable: true,
    commands: ["summary", "stale", "split", "add"],
  },
  article: {
    id: "article",
    group: "articles",
    labelKey: "board.type.article",
    icon: "✎",
    editable: true,
    commands: ["rewrite-title", "draft-summary", "improve-seo", "polish-body"],
  },
  checklist: {
    id: "checklist",
    group: "other",
    labelKey: "board.type.checklist",
    icon: "☑",
    editable: true,
    commands: ["check-gaps", "toggle-item", "add-item"],
  },
  file: {
    id: "file",
    group: "other",
    labelKey: "board.type.file",
    icon: "▤",
    editable: false,
    commands: ["summarize", "extract"],
  },
};

export const ARTIFACT_GROUPS = ["boards", "articles", "other"];

export const ARTIFACT_GROUP_KEYS = {
  boards: "board.group.boards",
  articles: "board.group.articles",
  other: "board.group.other",
};

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function buildArtifacts() {
  const now = Date.now();
  return {
    rhosocial: [
      {
        id: "art-release-board",
        type: "board",
        topicId: "release",
        titleKey: "board.topic.release",
        status: "published",
        version: 12,
        updatedAt: now - 2 * HOUR,
        createdAt: now - 12 * DAY,
      },
      {
        id: "art-release-notes",
        type: "article",
        titleKey: "board.article.releaseNotes.title",
        status: "draft",
        version: 3,
        updatedAt: now - 40 * MINUTE,
        createdAt: now - 3 * DAY,
        data: {
          slug: "v1-0-release-notes",
          summaryKey: "board.article.releaseNotes.summary",
          bodyKey: "board.article.releaseNotes.body",
          seoTitleKey: "board.article.releaseNotes.seoTitle",
          seoDescriptionKey: "board.article.releaseNotes.seoDescription",
          tags: ["release", "v1.0"],
        },
      },
      {
        id: "art-release-checklist",
        type: "checklist",
        titleKey: "board.checklist.release.title",
        status: "draft",
        version: 5,
        updatedAt: now - 5 * HOUR,
        createdAt: now - 4 * DAY,
        data: {
          items: [
            { id: "rc-1", labelKey: "board.checklist.release.item1", owner: "ada", done: true },
            { id: "rc-2", labelKey: "board.checklist.release.item2", owner: "lin", done: true },
            { id: "rc-3", labelKey: "board.checklist.release.item3", owner: "mei", done: false },
            { id: "rc-4", labelKey: "board.checklist.release.item4", owner: "omar", done: false },
            { id: "rc-5", labelKey: "board.checklist.release.item5", owner: "ada", done: false },
          ],
        },
      },
      {
        id: "art-launch-brief",
        type: "file",
        title: "launch-brief.md",
        status: "readonly",
        version: 2,
        updatedAt: now - DAY,
        createdAt: now - 5 * DAY,
        data: {
          filename: "launch-brief.md",
          contentKey: "board.file.brief.content",
        },
      },
      {
        id: "art-db-board",
        type: "board",
        topicId: "db-opt",
        titleKey: "board.topic.db",
        status: "published",
        version: 5,
        updatedAt: now - DAY,
        createdAt: now - 8 * DAY,
      },
      {
        id: "art-upgrade-guide",
        type: "article",
        titleKey: "board.article.upgrade.title",
        status: "published",
        version: 2,
        updatedAt: now - 2 * DAY,
        createdAt: now - 6 * DAY,
        data: {
          slug: "v1-0-upgrade-guide",
          summaryKey: "board.article.upgrade.summary",
          bodyKey: "board.article.upgrade.body",
          seoTitleKey: "board.article.upgrade.seoTitle",
          seoDescriptionKey: "board.article.upgrade.seoDescription",
          tags: ["guide", "upgrade"],
        },
      },
    ],
    lumen: [
      {
        id: "art-lumen-board",
        type: "board",
        topicId: "lumen-web",
        titleKey: "board.topic.lumenWeb",
        status: "published",
        version: 9,
        updatedAt: now - 3 * HOUR,
        createdAt: now - 4 * DAY,
      },
      {
        id: "art-lumen-homepage",
        type: "article",
        titleKey: "board.article.lumen.title",
        status: "draft",
        version: 1,
        updatedAt: now - HOUR,
        createdAt: now - HOUR,
        data: {
          slug: "homepage-redesign-copy",
          summaryKey: "board.article.lumen.summary",
          bodyKey: "board.article.lumen.body",
          seoTitleKey: "board.article.lumen.seoTitle",
          seoDescriptionKey: "board.article.lumen.seoDescription",
          tags: ["website", "homepage"],
        },
      },
      {
        id: "art-lumen-checklist",
        type: "checklist",
        titleKey: "board.checklist.lumen.title",
        status: "draft",
        version: 2,
        updatedAt: now - 2 * DAY,
        createdAt: now - 3 * DAY,
        data: {
          items: [
            { id: "lc-1", labelKey: "board.checklist.lumen.item1", owner: "ada", done: true },
            { id: "lc-2", labelKey: "board.checklist.lumen.item2", owner: "mei", done: false },
            { id: "lc-3", labelKey: "board.checklist.lumen.item3", owner: "lin", done: false },
          ],
        },
      },
    ],
  };
}
