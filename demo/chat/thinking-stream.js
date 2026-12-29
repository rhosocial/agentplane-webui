// demo/chat/thinking-stream.js
// Sectioned thinking text: the streamed text is split at sentence, clause and
// blank-line boundaries, finished sections are rendered once and the last one
// stays live. Titles come from each section's leading clause, so every
// language works without new catalogue entries.

import { StreamText } from "./stream-text.js";

export class ThinkingStream {
  //: Characters that end a sentence.
  static SENTENCES = ".!?。！？";

  //: Characters that end a clause (a comma only when a space follows).
  static CLAUSES = ";:，、；：";

  constructor(container, { onSection = null } = {}) {
    this.container = container;
    this.onSection = onSection;
    this.text = "";
    this.count = 0;
    this.live = null;
    this.liveText = "";
    this.title = "";
    this.finished = false;
  }

  update(text) {
    if (this.finished) return;
    this.text = String(text ?? "");
    const ranges = ThinkingStream.ranges(this.text);
    const completed = ranges.slice(0, -1);
    while (this.count < completed.length) {
      if (this.live) this.freeze();
      else this.append(ranges[this.count]);
      this.count += 1;
    }
    const last = ranges[ranges.length - 1];
    if (last) this.show(last);
  }

  finish() {
    // The stream is over: the last section is frozen and its title announced.
    if (this.live) this.freeze();
    this.finished = true;
  }

  static ranges(text) {
    // A boundary only counts once the character after it exists, so a
    // punctuation mark at the end of the buffer never cuts early.
    const ranges = [];
    let start = 0;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      const next = text[index + 1];
      if (!next) continue;
      const sentence = ThinkingStream.SENTENCES.includes(char);
      const clause = ThinkingStream.CLAUSES.includes(char) || (char === "," && next === " ");
      const blank = char === "\n" && next === "\n";
      if (!sentence && !clause && !blank) continue;
      if (index + 1 <= start + 1) continue;
      ranges.push({ start, end: index + 1, text: text.slice(start, index + 1) });
      start = index + 1;
    }
    if (start < text.length) {
      ranges.push({ start, end: text.length, text: text.slice(start) });
    }
    return ranges;
  }

  static title(text) {
    // The leading clause is the title: heading marks are stripped, then the
    // text is cut at the first separator and kept short enough for a ticker.
    let title = text.trim().replace(/^#{1,6}\s+/, "").replace(/\s+#+$/, "");
    const cut = title.search(/[,;:，、；：]/);
    if (cut > 0) title = title.slice(0, cut);
    title = title.replace(/\s+/g, " ").trim();
    return title.length > 48 ? `${title.slice(0, 47)}…` : title;
  }

  static settled(text) {
    // The leading clause is final once a separator or sentence end is seen.
    return /[,;:，、；：.!?。！？]/.test(text);
  }

  section(className) {
    const section = document.createElement("section");
    section.className = className;
    const title = document.createElement("p");
    title.className = "thinking-section__title";
    const text = document.createElement("p");
    text.className = "thinking-section__text";
    section.append(title, text);
    return { section, title, text };
  }

  append(range) {
    const built = this.section("thinking-section");
    built.title.textContent = ThinkingStream.title(range.text);
    built.text.textContent = range.text.trim();
    this.container.append(built.section);
  }

  show(range) {
    if (!this.live) {
      const built = this.section("thinking-section thinking-section--live");
      this.container.append(built.section);
      this.live = { ...built, stream: new StreamText(built.text) };
    }
    this.liveText = range.text;
    this.live.title.textContent = ThinkingStream.title(range.text);
    // A title is announced once it is final for its section: after a
    // separator, or at a sentence end. Until then it would roll per chunk.
    if (ThinkingStream.settled(range.text)) {
      this.announce(ThinkingStream.title(range.text));
    }
    this.live.stream.update(range.text);
  }

  announce(title) {
    if (!title || title === this.title) return;
    this.title = title;
    if (this.onSection) this.onSection(title);
  }

  freeze() {
    this.announce(ThinkingStream.title(this.liveText));
    this.live.section.classList.remove("thinking-section--live");
    this.live = null;
    this.liveText = "";
  }
}
