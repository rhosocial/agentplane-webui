// demo/chat/scenarios/board/board-data.js
// Fixtures for the three-column board demo: organisations, members, statuses
// and the topics with their tasks. All visible copy is a catalogue key; time
// stamps are offsets from the moment the page loads so the relative labels
// stay truthful.

export const ORGANIZATIONS = [
  { id: "rhosocial", labelKey: "board.org.rhosocial" },
  { id: "lumen", labelKey: "board.org.lumen" },
];

export const MEMBERS = [
  { id: "ada", initials: "AC", nameKey: "board.member.ada" },
  { id: "lin", initials: "LL", nameKey: "board.member.lin" },
  { id: "mei", initials: "MW", nameKey: "board.member.mei" },
  { id: "omar", initials: "OF", nameKey: "board.member.omar" },
];

export const CURRENT_USER = "ada";

export const STATUSES = [
  {
    id: "todo",
    labelKey: "board.status.todo",
    badgeClass: "badge--muted",
    dot: "var(--muted)",
  },
  {
    id: "doing",
    labelKey: "board.status.doing",
    badgeClass: "badge--info",
    dot: "var(--accent)",
  },
  {
    id: "review",
    labelKey: "board.status.review",
    badgeClass: "badge--warn",
    dot: "var(--warn)",
  },
  {
    id: "done",
    labelKey: "board.status.done",
    badgeClass: "badge--ok",
    dot: "var(--ok)",
  },
];

export const STATUS_IDS = STATUSES.map((status) => status.id);

export const SCOPES = ["all", "mine", "inbox"];

export const PRESETS = [
  { id: "summary", labelKey: "board.preset.summary.label", promptKey: "board.preset.summary.prompt" },
  { id: "stale", labelKey: "board.preset.stale.label", promptKey: "board.preset.stale.prompt" },
  { id: "split", labelKey: "board.preset.split.label", promptKey: "board.preset.split.prompt" },
  { id: "add", labelKey: "board.preset.add.label", promptKey: "board.preset.add.prompt" },
];

//: Topics whose conversation starts with a seeded welcome message.
export const SEEDED_CONVERSATIONS = {
  "rhosocial:release": "board.chat.seed.welcome",
};

const MINUTE = 60 * 1000;
const HOUR = 60;
const DAY = 24 * HOUR;

const task = (id, titleKey, status, assignee, ageMinutes, tags) => ({
  id,
  titleKey,
  status,
  assignee,
  tags,
  updatedAt: Date.now() - ageMinutes * MINUTE,
});

const topic = (id, titleKey, pinned, tasks, ageMinutes = 0) => ({
  id,
  titleKey,
  title: null,
  pinned,
  tasks,
  createdAt: Date.now() - ageMinutes * MINUTE,
});

export function buildWorkspace() {
  return {
    rhosocial: {
      seq: 171,
      topics: [
        topic(
          "release",
          "board.topic.release",
          true,
          [
            task(124, "board.task.124", "todo", "lin", 2 * HOUR, ["board.tag.qa", "board.tag.release"]),
            task(129, "board.task.129", "todo", "mei", DAY, ["board.tag.docs", "board.tag.release"]),
            task(132, "board.task.132", "todo", "omar", 3 * DAY, ["board.tag.release", "board.tag.qa"]),
            task(125, "board.task.125", "doing", "ada", 40, ["board.tag.backend", "board.tag.release"]),
            task(130, "board.task.130", "doing", "lin", 5 * HOUR, ["board.tag.bug", "board.tag.backend"]),
            task(126, "board.task.126", "doing", "mei", DAY, ["board.tag.docs", "board.tag.api"]),
            task(127, "board.task.127", "review", "omar", 8 * HOUR, ["board.tag.infra", "board.tag.qa"]),
            task(133, "board.task.133", "review", "ada", 2 * DAY, ["board.tag.docs", "board.tag.release"]),
            task(134, "board.task.134", "done", "lin", 4 * HOUR, ["board.tag.ci", "board.tag.release"]),
            task(131, "board.task.131", "done", "ada", 9 * DAY, ["board.tag.ci", "board.tag.infra"]),
            task(128, "board.task.128", "done", "omar", 10 * DAY, ["board.tag.infra"]),
          ],
          12 * DAY
        ),
        topic(
          "db-opt",
          "board.topic.db",
          true,
          [
            task(118, "board.task.118", "doing", "ada", DAY, ["board.tag.backend", "board.tag.api"]),
            task(119, "board.task.119", "todo", "lin", 3 * DAY, ["board.tag.backend"]),
            task(120, "board.task.120", "review", "mei", DAY, ["board.tag.api", "board.tag.qa"]),
            task(121, "board.task.121", "done", "omar", 5 * DAY, ["board.tag.backend", "board.tag.docs"]),
          ],
          8 * DAY
        ),
        topic(
          "mobile-2-4",
          "board.topic.mobile",
          false,
          [
            task(140, "board.task.140", "doing", "ada", 2 * HOUR, ["board.tag.mobile", "board.tag.bug"]),
            task(141, "board.task.141", "todo", "mei", 2 * DAY, ["board.tag.mobile", "board.tag.content"]),
            task(142, "board.task.142", "done", "lin", 3 * DAY, ["board.tag.mobile", "board.tag.release"]),
          ],
          5 * DAY
        ),
        topic(
          "design-v2",
          "board.topic.design",
          false,
          [
            task(150, "board.task.150", "review", "ada", 10 * HOUR, ["board.tag.design"]),
            task(151, "board.task.151", "doing", "mei", 15 * HOUR, ["board.tag.design", "board.tag.docs"]),
            task(152, "board.task.152", "todo", "omar", 4 * DAY, ["board.tag.design"]),
          ],
          6 * DAY
        ),
        topic(
          "export-timeout",
          "board.topic.export",
          false,
          [
            task(160, "board.task.160", "doing", "lin", 12 * HOUR, ["board.tag.bug", "board.tag.backend"]),
            task(161, "board.task.161", "todo", "ada", 4 * DAY, ["board.tag.backend", "board.tag.api"]),
          ],
          4 * DAY
        ),
        topic(
          "docs-migrate",
          "board.topic.docs",
          false,
          [
            task(170, "board.task.170", "done", "omar", 8 * DAY, ["board.tag.docs"]),
            task(171, "board.task.171", "todo", "mei", 2 * DAY, ["board.tag.docs", "board.tag.content"]),
          ],
          9 * DAY
        ),
      ],
    },
    lumen: {
      seq: 205,
      topics: [
        topic(
          "lumen-web",
          "board.topic.lumenWeb",
          true,
          [
            task(201, "board.task.201", "doing", "ada", 90, ["board.tag.content", "board.tag.design"]),
            task(202, "board.task.202", "review", "lin", 5 * HOUR, ["board.tag.design"]),
            task(203, "board.task.203", "todo", "mei", 3 * DAY, ["board.tag.content"]),
          ],
          4 * DAY
        ),
        topic(
          "lumen-brand",
          "board.topic.lumenBrand",
          false,
          [
            task(204, "board.task.204", "todo", "omar", 2 * DAY, ["board.tag.design"]),
          ],
          3 * DAY
        ),
      ],
    },
  };
}

export function member(id) {
  return MEMBERS.find((item) => item.id === id) || null;
}

export function status(id) {
  return STATUSES.find((item) => item.id === id) || null;
}
