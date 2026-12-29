// demo/chat/stream-text.js
// Fading chunked text for a streaming block: every delta is one span with a
// short fade-in, and all but the newest spans are merged into a single text
// node, so a long reply keeps a handful of nodes instead of one per chunk.
// The fade itself is CSS (.stream-chunk) and disappears under
// prefers-reduced-motion.

export class StreamText {
  //: Spans kept for the fade; older ones are merged into the settled node.
  static MAX_CHUNKS = 12;

  constructor(container, { maxChunks = StreamText.MAX_CHUNKS } = {}) {
    this.container = container;
    this.maxChunks = maxChunks;
    this.settled = document.createTextNode("");
    this.chunks = [];
    this.text = "";
    container.append(this.settled);
  }

  update(text) {
    const next = String(text ?? "");
    if (next === this.text) return;
    if (next.startsWith(this.text)) {
      this.append(next.slice(this.text.length));
    } else {
      this.reset(next);
    }
    this.text = next;
  }

  append(delta) {
    if (!delta) return;
    const chunk = document.createElement("span");
    chunk.className = "stream-chunk";
    chunk.textContent = delta;
    this.container.append(chunk);
    this.chunks.push(chunk);
    while (this.chunks.length > this.maxChunks) {
      const oldest = this.chunks.shift();
      this.settled.appendData(oldest.textContent);
      oldest.remove();
    }
  }

  reset(text) {
    this.chunks.forEach((chunk) => chunk.remove());
    this.chunks = [];
    this.settled.data = text;
    this.text = text;
  }
}
