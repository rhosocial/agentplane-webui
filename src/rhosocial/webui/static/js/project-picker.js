// src/rhosocial/webui/static/js/project-picker.js
// A labelled project selector over a native select. The projects are data
// ({ id, label, meta }), the caller owns what a switch means, and the control
// stays a plain select for keyboard and form semantics.
//
// Usage:
//   const picker = new WebUiProjectPicker(select, {
//     projects: [{ id: "plan-a", label: "Plan A", meta: "12 rooms" }],
//     onChange: (project) => load(project.id),
//   });

export class WebUiProjectPicker {
  constructor(select, { projects = [], onChange = null, badge = null } = {}) {
    if (!select) throw new Error("WebUiProjectPicker: a select element is required");
    this.select = select;
    this.badge = badge;
    this.onChange = onChange;
    this.projects = [];
    this.setProjects(projects);
    this.select.addEventListener("change", () => {
      this.renderBadge();
      if (this.onChange) this.onChange(this.current);
    });
  }

  setProjects(projects) {
    this.projects = [...projects];
    const previous = this.select.value;
    this.select.replaceChildren(
      ...this.projects.map(({ id, label }) => {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = label;
        return option;
      })
    );
    if (this.projects.some((project) => project.id === previous)) this.select.value = previous;
    this.renderBadge();
  }

  get current() {
    return this.projects.find((project) => project.id === this.select.value) || this.projects[0] || null;
  }

  renderBadge() {
    if (this.badge) this.badge.textContent = this.current ? this.current.meta || "" : "";
  }
}
