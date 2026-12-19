// demo/chat/scenarios/article/article-runner.js
// A tiny scripted agent for the static demo. It replays a list of steps
// (thinking, text, suggestion, pause) with small delays so the timeline behaves
// like a streaming run without a backend. Cancelling clears the pending timer,
// so a stopped run leaves nothing behind.

export class ScriptedRunner {
  static CHUNK = { thinking: 6, text: 8 };
  static DELAY = { thinking: 18, text: 20 };

  constructor({ reducedMotion = null } = {}) {
    this.reducedMotion = reducedMotion;
    this.cancelled = false;
    this.running = false;
    this.generation = 0;
    this.timer = null;
    this.resolveSleep = null;
  }

  get motionReduced() {
    if (this.reducedMotion !== null) return this.reducedMotion;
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
      } else if (step.type === "suggestion") {
        const part = { type: "suggestion", suggestion: step.suggestion, state: "proposed" };
        if (listener.partStarted) listener.partStarted(part, step);
        if (listener.partFinished) listener.partFinished(part);
      } else if (step.type === "pause") {
        await this.sleep(this.motionReduced ? 0 : step.delay || 200);
      }
    }
    if (generation !== this.generation) return;
    this.running = false;
    if (listener.runFinished) listener.runFinished({ cancelled: this.cancelled });
  }

  async stream(step, listener, generation = this.generation) {
    const part = { type: step.type, text: "", state: "streaming" };
    const startedAt = Date.now();
    if (listener.partStarted) listener.partStarted(part, step);
    const characters = Array.from(step.text || "");
    const chunk = this.motionReduced
      ? Math.max(characters.length, 1)
      : step.chunk || ScriptedRunner.CHUNK[step.type] || 6;
    for (let index = 0; index < characters.length; index += chunk) {
      if (generation !== this.generation) return;
      const delta = characters.slice(index, index + chunk).join("");
      part.text += delta;
      if (listener.partDelta) listener.partDelta(part, delta);
      const delay = this.motionReduced
        ? 0
        : step.delay || ScriptedRunner.DELAY[step.type] || 18;
      await this.sleep(delay);
    }
    if (generation !== this.generation) return;
    part.state = this.cancelled ? "stopped" : "done";
    part.durationMs = Date.now() - startedAt;
    if (listener.partFinished) listener.partFinished(part);
  }
}
