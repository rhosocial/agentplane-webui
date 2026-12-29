// demo/chat/scenarios/board/board-runner.js
// A tiny scripted agent for the static board demo. It replays thinking, text
// and effect steps with small delays so the conversation streams while the
// board updates in the middle of a run. Cancelling clears the pending timer.

export class BoardRunner {
  static CHUNK = { thinking: 7, text: 5 };
  static DELAY = { thinking: 16, text: 18 };

  constructor() {
    this.running = false;
    this.cancelled = false;
    this.generation = 0;
    this.timer = null;
    this.resolveSleep = null;
  }

  get motionReduced() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  sleep(milliseconds) {
    if (!milliseconds) return Promise.resolve();
    return new Promise((resolve) => {
      this.resolveSleep = resolve;
      this.timer = window.setTimeout(() => {
        this.timer = null;
        this.resolveSleep = null;
        resolve();
      }, milliseconds);
    });
  }

  cancel() {
    this.cancelled = true;
    this.generation += 1;
    if (this.timer === null) return;
    window.clearTimeout(this.timer);
    this.timer = null;
    const resolve = this.resolveSleep;
    this.resolveSleep = null;
    if (resolve) resolve();
  }

  async run(steps, listener = {}) {
    const generation = (this.generation += 1);
    this.cancelled = false;
    this.running = true;
    for (const step of steps) {
      if (generation !== this.generation) return;
      if (step.type === "thinking" || step.type === "text") {
        await this.stream(step, listener, generation);
      } else if (step.type === "effect") {
        if (step.run) step.run();
      } else if (step.type === "pause") {
        await this.sleep(this.motionReduced ? 0 : step.delay || 180);
      }
    }
    if (generation !== this.generation) return;
    this.running = false;
    if (listener.runFinished) listener.runFinished({ cancelled: this.cancelled });
  }

  async stream(step, listener, generation) {
    const part = { type: step.type, text: "", state: "streaming" };
    const startedAt = Date.now();
    if (listener.partStarted) listener.partStarted(part, step);
    const source = typeof step.text === "function" ? step.text() : step.text || "";
    const characters = Array.from(source);
    const chunk = this.motionReduced
      ? Math.max(characters.length, 1)
      : step.chunk || BoardRunner.CHUNK[step.type] || 5;
    for (let index = 0; index < characters.length; index += chunk) {
      if (generation !== this.generation) return;
      const delta = characters.slice(index, index + chunk).join("");
      part.text += delta;
      if (listener.partDelta) listener.partDelta(part, delta);
      const delay = this.motionReduced
        ? 0
        : step.delay || BoardRunner.DELAY[step.type] || 16;
      await this.sleep(delay);
    }
    if (generation !== this.generation) return;
    part.state = "done";
    part.durationMs = Date.now() - startedAt;
    if (listener.partFinished) listener.partFinished(part);
  }
}
