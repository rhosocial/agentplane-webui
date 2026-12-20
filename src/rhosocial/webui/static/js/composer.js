// src/rhosocial/webui/static/js/composer.js
// The prompt composer: auto-growing textarea, send/stop state, keyboard
// conventions and the reference chips attached to the next message. The
// mention menu itself is the application's (it decides what can be mentioned).
//
// Usage:
//   const composer = new WebUIComposer(textarea, {
//     sendButton, stopButton, references, i18n,
//     onSend: (text, references) => send(text, references),
//     onStop: () => cancel(),
//   });

export class WebUIComposer {
  constructor(textarea, {
    form = null,
    sendButton = null,
    stopButton = null,
    references = null,
    i18n = null,
    maxRows = 10,
    onSend = null,
    onStop = null,
    onMention = null,
  } = {}) {
    this.textarea = textarea;
    this.form = form;
    this.sendButton = sendButton;
    this.stopButton = stopButton;
    this.referencesElement = references;
    this.i18n = i18n;
    this.maxRows = maxRows;
    this.onSend = onSend;
    this.onStop = onStop;
    this.onMention = onMention;
    this.items = [];
    this.busy = false;
    this.onInput = this.onInput.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);
    textarea.addEventListener("input", this.onInput);
    textarea.addEventListener("keydown", this.onKeyDown);
    if (stopButton) {
      stopButton.addEventListener("click", () => {
        if (this.onStop) this.onStop();
      });
    }
    if (form) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        this.submit();
      });
    }
    this.resize();
  }

  get value() {
    return this.textarea.value;
  }

  set value(text) {
    this.textarea.value = text;
    this.resize();
  }

  resize() {
    this.textarea.style.blockSize = "auto";
    const line = parseFloat(window.getComputedStyle(this.textarea).lineHeight) || 20;
    const height = Math.min(this.textarea.scrollHeight, line * this.maxRows);
    this.textarea.style.blockSize = `${height}px`;
  }

  onInput() {
    this.resize();
    if (!this.onMention) return;
    const before = this.textarea.value.slice(0, this.textarea.selectionStart);
    const match = /@([\w-]*)$/.exec(before);
    this.onMention(match ? { query: match[1], start: match.index, end: this.textarea.selectionStart } : null);
  }

  insertMention(text) {
    const before = this.textarea.value.slice(0, this.textarea.selectionStart);
    const match = /@([\w-]*)$/.exec(before);
    if (!match) return;
    const start = match.index;
    const end = this.textarea.selectionStart;
    const value = this.textarea.value;
    this.textarea.value = `${value.slice(0, start)}${text}${value.slice(end)}`;
    const caret = start + text.length;
    this.textarea.setSelectionRange(caret, caret);
    this.textarea.dispatchEvent(new Event("input"));
    this.textarea.focus();
  }

  onKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      this.submit();
    } else if (event.key === "Escape" && this.busy) {
      event.preventDefault();
      if (this.onStop) this.onStop();
    }
  }

  submit() {
    const text = this.value.trim();
    if (!text || this.busy) return;
    if (this.onSend) this.onSend(text, this.items.slice());
    this.clear();
  }

  setBusy(busy) {
    this.busy = busy;
    if (this.sendButton) this.sendButton.hidden = busy;
    if (this.stopButton) this.stopButton.hidden = !busy;
    this.textarea.setAttribute("aria-busy", String(busy));
  }

  addReference(reference) {
    const exists = this.items.some(
      (item) => item.kind === reference.kind && item.id === reference.id
    );
    if (exists) return;
    this.items.push(reference);
    this.renderReferences();
  }

  removeReference(index) {
    this.items.splice(index, 1);
    this.renderReferences();
  }

  get references() {
    return this.items.slice();
  }

  clearReferences() {
    this.items = [];
    this.renderReferences();
  }

  renderReferences() {
    if (!this.referencesElement) return;
    this.referencesElement.replaceChildren(
      ...this.items.map((reference, index) => {
        const chip = document.createElement("span");
        chip.className = "reference-chip";
        const title = document.createElement("span");
        title.className = "reference-chip__title";
        title.textContent = reference.title || reference.id;
        chip.append(title);
        if (reference.version) {
          const meta = document.createElement("span");
          meta.className = "reference-chip__meta";
          meta.textContent = `v${reference.version}`;
          chip.append(meta);
        }
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "reference-chip__remove";
        remove.textContent = "✕";
        if (this.i18n) remove.setAttribute("aria-label", this.i18n.t("reference.remove"));
        remove.addEventListener("click", () => this.removeReference(index));
        chip.append(remove);
        return chip;
      })
    );
    this.referencesElement.hidden = this.items.length === 0;
  }

  clear() {
    this.textarea.value = "";
    this.clearReferences();
    this.resize();
  }
}
