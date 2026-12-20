// src/rhosocial/webui/static/js/pagination.js
// The text, range arithmetic and disabled state of a pagination control.
// The page owns the markup; this class owns the strings and re-renders when
// the language changes. Every message it uses is declared in MESSAGES.
//
// Usage:
//   const pagination = new WebUIPagination({
//     root: document.getElementById("executions-pagination"),
//     i18n,
//     total: 42,
//     pageSize: 3,
//   });

export class WebUIPagination {
  static MESSAGES = {
    status: "pagination.status",
    loading: "pagination.loading",
    previous: "pagination.previous",
    next: "pagination.next",
    page: "pagination.page",
  };

  constructor({ root, i18n = null, total = 0, pageSize = 10, page = 1, pages = null, onChange = null, beforeChange = null } = {}) {
    if (!root) throw new Error("WebUIPagination: a root element is required");
    this.root = root;
    this.i18n = i18n;
    this.total = total;
    this.pageSize = pageSize;
    this.pages = pages ?? Math.max(1, Math.ceil(total / pageSize));
    this.page = Math.min(Math.max(1, page), this.pages);
    this.onChange = onChange;
    this.beforeChange = beforeChange;
    this.busy = false;
    this.status = root.querySelector("[data-pagination-status]");
    this.previous = root.querySelector("[data-pagination-previous]");
    this.next = root.querySelector("[data-pagination-next]");
    if (this.previous) this.previous.addEventListener("click", () => this.go(-1));
    if (this.next) this.next.addEventListener("click", () => this.go(1));
    this.unsubscribe = this.i18n ? this.i18n.subscribe(() => this.render()) : () => {};
    this.render();
  }

  get range() {
    const start =
      this.total === 0 ? 0 : Math.min((this.page - 1) * this.pageSize + 1, this.total);
    const end = Math.min(this.page * this.pageSize, this.total);
    return { start, end };
  }

  message(key, params = {}) {
    return this.i18n ? this.i18n.t(key, params) : key;
  }

  value(number) {
    return this.i18n ? this.i18n.number(number) : String(number);
  }

  render() {
    const { start, end } = this.range;
    if (this.status) {
      this.status.textContent = this.busy
        ? this.message(WebUIPagination.MESSAGES.loading)
        : this.message(WebUIPagination.MESSAGES.status, {
            start: this.value(start),
            end: this.value(end),
            total: this.value(this.total),
          });
    }
    if (this.previous) {
      this.previous.disabled = this.busy || this.page <= 1;
      this.previous.setAttribute("aria-label", this.message(WebUIPagination.MESSAGES.previous));
    }
    if (this.next) {
      this.next.disabled = this.busy || this.page >= this.pages;
      this.next.setAttribute("aria-label", this.message(WebUIPagination.MESSAGES.next));
    }
    this.root.querySelectorAll("[data-pagination-page]").forEach((button) => {
      const number = Number(button.getAttribute("data-pagination-page"));
      if (number === this.page) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
      button.setAttribute(
        "aria-label",
        this.message(WebUIPagination.MESSAGES.page, { page: this.value(number) })
      );
    });
    return this;
  }

  setBusy(busy) {
    this.busy = busy;
    return this.render();
  }

  setPage(page) {
    const next = Math.min(Math.max(1, page), this.pages);
    if (next === this.page) return this;
    this.page = next;
    this.render();
    if (this.onChange) this.onChange(this.page);
    return this;
  }

  go(delta) {
    if (this.busy) return this;
    if (this.beforeChange) {
      this.beforeChange(this.page + delta, this);
      return this;
    }
    return this.setPage(this.page + delta);
  }

  destroy() {
    this.unsubscribe();
  }
}
