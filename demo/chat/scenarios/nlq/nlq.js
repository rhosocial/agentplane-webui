// demo/chat/scenarios/nlq/nlq.js
// Enhances the NLQ Copilot work surface on demo/chat-copilot.html: the project
// picker, saved query picker, execution filtering, the receipt dialog and the
// CSV export. The shared chat modules stay untouched; this file only reads
// their DOM.

import { WebUIDialog } from "../../../../src/rhosocial/webui/static/js/dialog.js";
import { WebUII18n } from "../../../../src/rhosocial/webui/static/js/i18n.js";
import { WebUIProjectPicker } from "../../../../src/rhosocial/webui/static/js/project-picker.js";

const SHIPPED_LANGUAGES = ["zh-CN", "en"];
const SOURCE_LANGUAGE = "zh-CN";

// One entry per preset project. The mock backend (backend.py) serves the same
// data; labels are catalogue keys, values are domain data.
const PROJECTS = [
  {
    id: "analytics-prod",
    connection: "analytics-prod",
    labelKey: "nlq.project.analytics.label",
    executions: [
      { id: "1042", status: "succeeded", rows: 3, latencyMs: 412,
        query: "quarterly-failures", started: "2026-12-19T09:41:00+08:00" },
      { id: "1041", status: "rate_limited", rows: 0, latencyMs: 88,
        query: "provider-health", started: "2026-12-19T09:38:00+08:00" },
      { id: "1040", status: "failed", rows: 0, latencyMs: 1200,
        query: "quarterly-failures", started: "2026-12-19T09:35:00+08:00" },
    ],
    result: {
      captionKey: "nlq.project.analytics.caption",
      columnKeys: ["nlq.column.subject", "nlq.column.status", "nlq.column.count"],
      rows: [
        ["service-billing", "failed", 18],
        ["user-2", "failed", 6],
        ["user-1", "rate_limited", 4],
      ],
    },
  },
  {
    id: "billing-prod",
    connection: "billing-prod",
    labelKey: "nlq.project.billing.label",
    executions: [
      { id: "2031", status: "succeeded", rows: 12, latencyMs: 640,
        query: "monthly-revenue", started: "2026-12-19T10:12:00+08:00" },
      { id: "2030", status: "failed", rows: 0, latencyMs: 980,
        query: "refund-backlog", started: "2026-12-19T10:08:00+08:00" },
      { id: "2029", status: "succeeded", rows: 5, latencyMs: 305,
        query: "monthly-revenue", started: "2026-12-19T10:02:00+08:00" },
    ],
    result: {
      captionKey: "nlq.project.billing.caption",
      columnKeys: ["nlq.column.month", "nlq.column.gross", "nlq.column.refunds"],
      rows: [
        ["2026-10", 128400, 2300],
        ["2026-11", 141900, 1870],
        ["2026-12", 153200, 960],
      ],
    },
  },
  {
    id: "support-prod",
    connection: "support-prod",
    labelKey: "nlq.project.support.label",
    executions: [
      { id: "3050", status: "succeeded", rows: 8, latencyMs: 290,
        query: "ticket-volume", started: "2026-12-19T11:05:00+08:00" },
      { id: "3049", status: "rate_limited", rows: 0, latencyMs: 75,
        query: "csat-summary", started: "2026-12-19T11:01:00+08:00" },
      { id: "3048", status: "succeeded", rows: 4, latencyMs: 340,
        query: "sla-breaches", started: "2026-12-19T10:57:00+08:00" },
    ],
    result: {
      captionKey: "nlq.project.support.caption",
      columnKeys: ["nlq.column.queue", "nlq.column.open", "nlq.column.breached"],
      rows: [
        ["tier-1", 42, 3],
        ["tier-2", 18, 1],
        ["billing", 7, 0],
      ],
    },
  },
];

// The scenario's own catalogue. It never localizes the whole document: the
// shared chat bootstrap owns its keys, this one only owns [data-nlq-scope].
class NlqCatalog {
  constructor() {
    this.i18n = new WebUII18n({
      languages: SHIPPED_LANGUAGES,
      defaultLanguage: SOURCE_LANGUAGE,
    });
    this.pending = new Map();
    this.language = SOURCE_LANGUAGE;
  }

  get pageLanguage() {
    return document.documentElement.lang || SOURCE_LANGUAGE;
  }

  // Concurrent callers share one request: a second sync can start while the
  // first catalogue fetch is still in flight.
  async load(language) {
    const tag = SHIPPED_LANGUAGES.includes(language) ? language : SOURCE_LANGUAGE;
    if (!this.pending.has(tag)) this.pending.set(tag, this.read(tag));
    await this.pending.get(tag);
  }

  async read(tag) {
    try {
      const response = await fetch(`chat/scenarios/nlq/locales/${tag}.json`, {
        cache: "no-store",
      });
      if (!response.ok) return;
      this.i18n.setCatalog(tag, await response.json());
    } catch {
      // An unshipped language keeps the source catalogue as its fallback.
    }
  }

  async apply() {
    const language = this.pageLanguage;
    await this.load(SOURCE_LANGUAGE);
    await this.load(language);
    this.language = language;
    document.querySelectorAll("[data-nlq-scope]").forEach((scope) => this.localize(scope));
  }

  t(key, params = {}) {
    return this.i18n.t(key, params, this.language);
  }

  number(value) {
    return this.i18n.number(value, {}, this.language);
  }

  date(value) {
    return this.i18n.date(
      value,
      { dateStyle: "medium", timeStyle: "short" },
      this.language
    );
  }

  params(element) {
    const raw = element.getAttribute("data-nlq-params");
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  localize(scope) {
    scope.querySelectorAll("[data-nlq-text]").forEach((element) => {
      element.textContent = this.t(
        element.getAttribute("data-nlq-text"),
        this.params(element)
      );
    });
    [
      ["aria-label", "data-nlq-aria-label"],
      ["title", "data-nlq-title"],
      ["placeholder", "data-nlq-placeholder"],
    ].forEach(([attribute, source]) => {
      scope.querySelectorAll(`[${source}]`).forEach((element) => {
        element.setAttribute(
          attribute,
          this.t(element.getAttribute(source), this.params(element))
        );
      });
    });
  }
}

class NlqSurface {
  constructor({ catalog }) {
    this.catalog = catalog;
    this.projectId = PROJECTS[0].id;
    this.projectState = new Map();
    this.started = false;
    this.input = document.getElementById("workspace-input");
    this.result = document.getElementById("workspace-result");
    this.named = document.getElementById("nlq-named-query");
    this.namedField = this.named ? this.named.closest(".nlq-field") : null;
    this.queryStatus = document.getElementById("nlq-query-status");
    this.exportButton = document.getElementById("nlq-export");
    this.exportStatus = document.getElementById("nlq-export-status");
    this.search = document.getElementById("nlq-execution-search");
    this.status = document.getElementById("nlq-execution-status");
    this.executions = document.getElementById("nlq-executions-body");
    this.executionCount = document.getElementById("nlq-execution-count");
    this.projectSelect = document.getElementById("project-select");
    this.projectMeta = document.getElementById("project-meta");
    this.projectStatus = document.getElementById("nlq-project-status");
    this.workspaceConnection = document.getElementById("workspace-connection");
    this.railConnection = document.getElementById("rail-connection");
    this.receipt = document.getElementById("nlq-receipt");
    this.receiptTitle = document.getElementById("nlq-receipt-title");
    this.receiptFields = document.getElementById("nlq-receipt-fields");
    this.receiptData = null;
    this.picker = null;
    this.dialog = this.receipt ? new WebUIDialog(this.receipt) : null;
    if (this.input) this.bind();
  }

  get executionRows() {
    if (!this.executions) return [];
    return Array.from(this.executions.querySelectorAll("tr[data-execution]"));
  }

  project(id = this.projectId) {
    return PROJECTS.find((item) => item.id === id) || PROJECTS[0];
  }

  // ---- wiring ------------------------------------------------------------
  bind() {
    if (this.projectSelect) {
      this.picker = new WebUIProjectPicker(this.projectSelect, {
        projects: [],
        badge: this.projectMeta,
        onChange: (project) => {
          if (project) this.activateProject(project.id);
        },
      });
    }
    if (this.named) {
      this.named.addEventListener("change", () => this.pickNamedQuery());
    }
    document.querySelectorAll(".chat-rail__copilot [data-context]").forEach((button) => {
      button.addEventListener("click", () => this.useContext(button));
    });
    if (this.search) this.search.addEventListener("input", () => this.filterExecutions());
    if (this.status) this.status.addEventListener("change", () => this.filterExecutions());
    if (this.executions) {
      this.executions.addEventListener("click", (event) => {
        const button = event.target.closest("[data-receipt]");
        if (button) this.openReceipt(button);
      });
    }
    if (this.exportButton) {
      this.exportButton.addEventListener("click", () => this.exportCsv());
    }
    if (this.result && this.exportButton) {
      new MutationObserver(() => this.syncExport()).observe(this.result, {
        childList: true,
        subtree: true,
      });
    }
  }

  // ---- language ----------------------------------------------------------
  refresh() {
    if (this.projectStatus) this.projectStatus.textContent = "";
    this.renderProjectPicker();
    const project = this.project();
    this.renderConnection(project);
    this.toggleSavedQueries(project);
    this.renderExecutions(project);
    const fixture = this.result ? this.result.querySelector(".nlq-fixture") : null;
    if (!this.started || fixture) this.renderFixture(project);
    this.started = true;
    this.syncNamedQueries();
    this.syncStatusOptions();
    this.filterExecutions();
    this.syncExport();
    if (this.receiptData) this.renderReceipt();
  }

  renderProjectPicker() {
    if (!this.picker) return;
    this.picker.setProjects(
      PROJECTS.map((project) => ({
        id: project.id,
        label: this.catalog.t(project.labelKey),
        meta: this.catalog.t("nlq.project.meta", {
          count: this.savedQueries(project).length,
        }),
      }))
    );
    this.projectSelect.value = this.projectId;
    this.picker.renderBadge();
  }

  // ---- project switch ----------------------------------------------------
  activateProject(id, { announce = true } = {}) {
    const project = PROJECTS.find((item) => item.id === id);
    if (!project || project.id === this.projectId) return;
    this.saveProjectState();
    this.projectId = project.id;
    this.renderConnection(project);
    this.toggleSavedQueries(project);
    this.renderExecutions(project);
    this.renderFixture(project);
    this.syncNamedQueries();
    this.syncStatusOptions();
    this.restoreProjectState();
    this.filterExecutions();
    this.syncExport();
    if (this.picker) this.picker.renderBadge();
    if (announce && this.projectStatus) {
      this.projectStatus.textContent = this.catalog.t("nlq.project.switched", {
        name: this.catalog.t(project.labelKey),
      });
    }
  }

  saveProjectState() {
    this.projectState.set(this.projectId, {
      query: this.input ? this.input.value : "",
      search: this.search ? this.search.value : "",
      status: this.status ? this.status.value : "",
    });
  }

  restoreProjectState() {
    const state = this.projectState.get(this.projectId) || {
      query: "",
      search: "",
      status: "",
    };
    if (this.input) this.input.value = state.query;
    if (this.search) this.search.value = state.search;
    if (this.status) this.status.value = state.status;
  }

  renderConnection(project) {
    [this.workspaceConnection, this.railConnection].forEach((badge) => {
      if (badge) badge.textContent = project.connection;
    });
  }

  // Saved query items are prerendered; a switch only shows its project's.
  toggleSavedQueries(project) {
    document.querySelectorAll("#saved-query-list > li[data-project]").forEach((item) => {
      item.hidden = item.dataset.project !== project.id;
    });
  }

  savedQueries(project) {
    return Array.from(
      document.querySelectorAll(
        `#saved-query-list > li[data-project="${project.id}"] [data-context^="query:"]`
      )
    ).map((button) => button.dataset.context.split(":")[1]);
  }

  // ---- saved queries and context chips -----------------------------------
  syncNamedQueries() {
    if (!this.named) return;
    const current = this.named.value;
    const saved = Array.from(
      document.querySelectorAll('.chat-rail__copilot [data-context^="query:"]')
    ).filter((button) => {
      const item = button.closest("li");
      return !item || !item.hidden;
    });
    if (this.namedField) this.namedField.hidden = saved.length === 0;
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = this.catalog.t("nlq.named.placeholder");
    const options = saved.map((button) => {
      const id = button.dataset.context.split(":")[1];
      const option = document.createElement("option");
      option.value = id;
      option.textContent = id;
      return option;
    });
    this.named.replaceChildren(placeholder, ...options);
    if (options.some((option) => option.value === current)) this.named.value = current;
  }

  pickNamedQuery() {
    const id = this.named.value;
    if (!id) return;
    this.prefill("nlq.named.prompt", { name: id });
  }

  useContext(button) {
    const [kind, id] = (button.dataset.context || "").split(":");
    if (!kind || !id) return;
    if (this.named && kind === "query") this.named.value = id;
    const key = kind === "entity" ? "nlq.context.entityPrompt" : "nlq.context.queryPrompt";
    this.prefill(key, { name: id });
  }

  prefill(key, params) {
    if (!this.input) return;
    this.input.value = this.catalog.t(key, params);
    this.input.classList.remove("is-prefilled");
    void this.input.offsetWidth;
    this.input.classList.add("is-prefilled");
    if (this.queryStatus) {
      this.queryStatus.textContent = this.catalog.t("nlq.query.prefilled");
    }
  }

  // ---- execution list ----------------------------------------------------
  renderExecutions(project) {
    if (!this.executions) return;
    const rows = project.executions.map((execution) => this.executionRow(execution, project));
    const empty = document.createElement("tr");
    empty.className = "nlq-no-match";
    empty.hidden = true;
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.textContent = this.catalog.t("nlq.executions.empty");
    empty.append(cell);
    this.executions.replaceChildren(...rows, empty);
  }

  executionRow(execution, project) {
    const row = document.createElement("tr");
    row.dataset.execution = execution.id;
    row.dataset.status = execution.status;
    row.dataset.rows = String(execution.rows);
    row.dataset.latencyMs = String(execution.latencyMs);
    row.dataset.query = execution.query;
    row.dataset.connection = project.connection;
    row.dataset.readOnly = "true";
    row.dataset.started = execution.started;
    const id = document.createElement("th");
    id.scope = "row";
    id.className = "numeric";
    id.textContent = `#${execution.id}`;
    const status = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = `badge ${this.statusClass(execution.status)}`.trim();
    badge.textContent = execution.status;
    status.append(badge);
    const rows = document.createElement("td");
    rows.className = "numeric";
    rows.textContent = this.catalog.number(execution.rows);
    const latency = document.createElement("td");
    latency.className = "numeric";
    latency.textContent = this.catalog.t("nlq.receipt.ms", {
      value: this.catalog.number(execution.latencyMs),
    });
    const actions = document.createElement("td");
    const details = document.createElement("button");
    details.type = "button";
    details.className = "button button--ghost button--sm";
    details.dataset.receipt = `#${execution.id}`;
    details.textContent = this.catalog.t("nlq.executions.details");
    details.setAttribute(
      "aria-label",
      this.catalog.t("nlq.executions.detailsFor", { id: `#${execution.id}` })
    );
    actions.append(details);
    row.append(id, status, rows, latency, actions);
    return row;
  }

  syncStatusOptions() {
    if (!this.status) return;
    const current = this.status.value;
    const statuses = Array.from(
      new Set(this.executionRows.map((row) => row.dataset.status))
    );
    const all = document.createElement("option");
    all.value = "";
    all.textContent = this.catalog.t("nlq.executions.allStatuses");
    const options = statuses.map((status) => {
      const option = document.createElement("option");
      option.value = status;
      option.textContent = this.catalog.t(`nlq.status.${status}`);
      return option;
    });
    this.status.replaceChildren(all, ...options);
    this.status.value = statuses.includes(current) ? current : "";
  }

  filterExecutions() {
    const rows = this.executionRows;
    const text = this.search ? this.search.value.trim().toLowerCase() : "";
    const status = this.status ? this.status.value : "";
    let shown = 0;
    rows.forEach((row) => {
      const cells = Array.from(row.cells)
        .slice(0, -1)
        .map((cell) => cell.textContent)
        .join(" ");
      const haystack = `${row.dataset.query || ""} ${cells}`.toLowerCase();
      const visible =
        (!status || row.dataset.status === status) && (!text || haystack.includes(text));
      row.hidden = !visible;
      if (visible) shown += 1;
    });
    const empty = this.executions
      ? this.executions.querySelector(".nlq-no-match")
      : null;
    if (empty) empty.hidden = shown > 0;
    if (this.executionCount) {
      this.executionCount.textContent = this.catalog.t("nlq.executions.count", {
        shown: this.catalog.number(shown),
        total: this.catalog.number(rows.length),
      });
    }
  }

  // ---- result fixture ----------------------------------------------------
  renderFixture(project) {
    if (!this.result) return;
    const fixture = project.result;
    const wrapper = document.createElement("div");
    wrapper.className = "table-scroll nlq-fixture";
    wrapper.tabIndex = 0;
    wrapper.setAttribute("role", "region");
    wrapper.setAttribute("aria-label", this.catalog.t(fixture.captionKey));
    const table = document.createElement("table");
    table.className = "table";
    const caption = document.createElement("caption");
    caption.className = "sr-only";
    caption.textContent = this.catalog.t(fixture.captionKey);
    table.append(caption);
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    fixture.columnKeys.forEach((key) => {
      const cell = document.createElement("th");
      cell.scope = "col";
      cell.textContent = this.catalog.t(key);
      headRow.append(cell);
    });
    head.append(headRow);
    const body = document.createElement("tbody");
    fixture.rows.forEach((values) => {
      const row = document.createElement("tr");
      values.forEach((value) => {
        const cell = document.createElement("td");
        if (typeof value === "number") {
          cell.className = "numeric";
          cell.textContent = this.catalog.number(value);
        } else {
          cell.textContent = String(value);
        }
        row.append(cell);
      });
      body.append(row);
    });
    table.append(head, body);
    wrapper.append(table);
    this.result
      .querySelectorAll(":scope > :not(#workspace-empty)")
      .forEach((node) => node.remove());
    const empty = this.result.querySelector("#workspace-empty");
    if (empty) empty.hidden = true;
    this.result.append(wrapper);
  }

  // ---- receipt dialog ----------------------------------------------------
  openReceipt(button) {
    const row = button.closest("tr");
    if (!row || !this.dialog) return;
    this.receiptData = this.readReceipt(row);
    this.renderReceipt();
    this.dialog.open(button);
  }

  readReceipt(row) {
    return {
      id: `#${row.dataset.execution}`,
      status: row.dataset.status,
      rows: Number(row.dataset.rows),
      latencyMs: Number(row.dataset.latencyMs),
      query: row.dataset.query,
      connection: row.dataset.connection,
      readOnly: row.dataset.readOnly === "true",
      started: row.dataset.started,
    };
  }

  renderReceipt() {
    const data = this.receiptData;
    if (!data || !this.receiptTitle || !this.receiptFields) return;
    this.receiptTitle.textContent = this.catalog.t("nlq.receipt.title", { id: data.id });
    const entries = [
      this.field("nlq.receipt.execution", data.id, "nlq-code"),
      this.field("nlq.receipt.status", this.statusBadge(data.status)),
      this.field("nlq.receipt.rows", this.catalog.number(data.rows), "numeric"),
      this.field(
        "nlq.receipt.latency",
        this.catalog.t("nlq.receipt.ms", { value: this.catalog.number(data.latencyMs) }),
        "numeric"
      ),
      this.field("nlq.receipt.query", data.query || "—", "nlq-code"),
      this.field("nlq.receipt.connection", data.connection || "—", "nlq-code"),
      this.field(
        "nlq.receipt.mode",
        this.catalog.t(data.readOnly ? "nlq.receipt.readOnly" : "nlq.receipt.readWrite")
      ),
      this.field("nlq.receipt.started", data.started ? this.catalog.date(data.started) : "—"),
    ];
    this.receiptFields.replaceChildren(...entries.flat());
  }

  field(labelKey, value, className = "") {
    const term = document.createElement("dt");
    term.textContent = this.catalog.t(labelKey);
    const detail = document.createElement("dd");
    if (className) detail.className = className;
    if (value instanceof Node) detail.append(value);
    else detail.textContent = value;
    return [term, detail];
  }

  statusBadge(status) {
    const badge = document.createElement("span");
    badge.className = `badge ${this.statusClass(status)}`.trim();
    badge.textContent = this.catalog.t(`nlq.status.${status}`);
    return badge;
  }

  statusClass(status) {
    if (status === "succeeded") return "badge--ok";
    if (status === "failed") return "badge--error";
    if (status === "rate_limited") return "badge--warn";
    return "";
  }

  // ---- CSV export --------------------------------------------------------
  syncExport() {
    if (!this.exportButton || !this.result) return;
    this.exportButton.disabled = !this.result.querySelector("table");
  }

  exportCsv() {
    const table = this.result ? this.result.querySelector("table") : null;
    if (!table) {
      this.announce("nlq.result.noTable");
      return;
    }
    const header = table.tHead && table.tHead.rows[0];
    const columns = header ? header.cells.length : 0;
    const lines = [];
    if (header) {
      lines.push(Array.from(header.cells, (cell) => this.csvCell(cell.textContent)).join(","));
    }
    const rows = [];
    Array.from(table.tBodies).forEach((body) => {
      Array.from(body.rows).forEach((row) => {
        if (row.classList.contains("nlq-no-match")) return;
        rows.push(row);
        lines.push(Array.from(row.cells, (cell) => this.csvCell(cell.textContent)).join(","));
      });
    });
    const name = "nlq-result.csv";
    const blob = new Blob(["\uFEFF", `${lines.join("\r\n")}\r\n`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.announce("nlq.result.exported", {
      name,
      rows: this.catalog.number(rows.length),
      columns: this.catalog.number(columns),
    });
  }

  csvCell(value) {
    const text = String(value).trim();
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  announce(key, params = {}) {
    if (!this.exportStatus) return;
    this.exportStatus.textContent = this.catalog.t(key, params);
  }
}

(() => {
  "use strict";

  const catalog = new NlqCatalog();
  const surface = new NlqSurface({ catalog });
  let generation = 0;

  const sync = async () => {
    const current = ++generation;
    await catalog.apply();
    if (current !== generation) return;
    surface.refresh();
  };

  new MutationObserver(() => {
    void sync();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  void sync();
})();
