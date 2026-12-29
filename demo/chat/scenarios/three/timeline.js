// demo/chat/scenarios/three/timeline.js
// The animation timeline: three keyframed tracks (camera orbit, light
// intensity, particle drift), a playhead with slider semantics and transport
// controls. It feeds the viewport through values(); it never renders anything
// itself beyond its own rows.
//
// Playback is always user-initiated. Under prefers-reduced-motion the playhead
// still advances, but only a few discrete steps per second.

export class Timeline {
  static defaultTracks() {
    return [
      {
        id: "camera",
        nameKey: "threejs.track.camera",
        keys: [
          { t: 0, v: -12 },
          { t: 2000, v: 20 },
          { t: 4000, v: -12 },
        ],
      },
      {
        id: "light",
        nameKey: "threejs.track.light",
        keys: [
          { t: 0, v: 1 },
          { t: 1500, v: 1.7 },
          { t: 3000, v: 0.7 },
          { t: 4000, v: 1 },
        ],
      },
      {
        id: "drift",
        nameKey: "threejs.track.drift",
        keys: [
          { t: 0, v: 0 },
          { t: 1000, v: 1.2 },
          { t: 2500, v: -0.8 },
          { t: 4000, v: 0 },
        ],
      },
    ];
  }

  static timecode(milliseconds) {
    const total = Math.max(0, Math.round(milliseconds));
    const minutes = Math.floor(total / 60000);
    const seconds = Math.floor((total % 60000) / 1000);
    const millis = total % 1000;
    const pad = (value, width) => String(value).padStart(width, "0");
    return `${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(millis, 3)}`;
  }

  constructor({ root, store, i18n, announce = null, onChange = null }) {
    this.root = root;
    this.store = store;
    this.i18n = i18n;
    this.announce = announce;
    this.onChange = onChange;
    this.duration = 4000;
    this.time = 1200;
    this.playing = false;
    this.frame = null;
    this.startedAt = 0;
    this.lastPaint = 0;
    this.selectedTrack = "camera";
    this.tracks = Timeline.defaultTracks();
    this.playhead = root.querySelector("#playhead");
    this.timeOutput = root.querySelector("#timeline-time");
    this.playButton = root.querySelector("#play-button");
    this.keyframeButton = root.querySelector("#keyframe-button");
    this.trackList = root.querySelector("#timeline-tracks");
    this.bind();
    i18n.subscribe(() => this.renderTracks());
    this.renderTracks();
    this.setTime(this.time);
  }

  bind() {
    this.playhead.addEventListener("input", () => this.setTime(Number(this.playhead.value)));
    this.playButton.addEventListener("click", () => (this.playing ? this.pause() : this.play()));
    this.keyframeButton.addEventListener("click", () => this.addKeyframe());
    this.trackList.addEventListener("click", (event) => {
      const name = event.target.closest("[data-track-name]");
      if (name) {
        this.selectedTrack = name.dataset.trackName;
        this.renderTracks();
        return;
      }
      const key = event.target.closest("[data-key]");
      if (key) {
        const track = key.closest("[data-track]");
        if (track) this.selectedTrack = track.dataset.track;
        this.setTime(Number(key.dataset.key));
        this.renderTracks();
      }
    });
  }

  // ---- transport ----------------------------------------------------------
  play() {
    if (this.playing) return;
    this.playing = true;
    this.startedAt = window.performance.now() - this.time;
    this.lastPaint = 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = (now) => {
      if (!this.playing) return;
      if (!reduced || now - this.lastPaint > 250) {
        this.lastPaint = now;
        this.setTime((now - this.startedAt) % this.duration);
      }
      this.frame = window.requestAnimationFrame(step);
    };
    this.frame = window.requestAnimationFrame(step);
    this.renderTransport();
  }

  pause() {
    this.playing = false;
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    this.frame = null;
    this.renderTransport();
  }

  setTime(milliseconds) {
    this.time = Math.max(0, Math.min(this.duration, milliseconds));
    if (document.activeElement !== this.playhead) {
      this.playhead.value = String(Math.round(this.time));
    }
    this.timeOutput.textContent = Timeline.timecode(this.time);
    this.root.style.setProperty("--playhead-ratio", String(this.time / this.duration));
    if (this.onChange) this.onChange();
  }

  // ---- sampling -----------------------------------------------------------
  sample(trackId) {
    const track = this.tracks.find((item) => item.id === trackId);
    const keys = track ? track.keys : [];
    if (!keys.length) return 0;
    if (this.time <= keys[0].t) return keys[0].v;
    for (let index = 1; index < keys.length; index += 1) {
      if (this.time <= keys[index].t) {
        const from = keys[index - 1];
        const to = keys[index];
        const ratio = (this.time - from.t) / Math.max(1, to.t - from.t);
        return from.v + (to.v - from.v) * ratio;
      }
    }
    return keys[keys.length - 1].v;
  }

  values() {
    return {
      orbit: this.sample("camera"),
      lightScale: this.sample("light"),
      drift: this.sample("drift"),
    };
  }

  // ---- keyframes ----------------------------------------------------------
  addKeyframe() {
    const track = this.tracks.find((item) => item.id === this.selectedTrack);
    if (!track) return;
    const value = Number(this.sample(track.id).toFixed(2));
    const existing = track.keys.find((key) => Math.abs(key.t - this.time) < 20);
    if (existing) existing.v = value;
    else track.keys.push({ t: Math.round(this.time), v: value });
    track.keys.sort((left, right) => left.t - right.t);
    this.renderTracks();
    const time = Timeline.timecode(this.time);
    if (this.announce) {
      this.announce(this.i18n.t("threejs.announce.keyframe", { time }));
    }
  }

  // ---- rendering ----------------------------------------------------------
  renderTransport() {
    this.playButton.setAttribute("aria-pressed", String(this.playing));
    this.playButton.setAttribute(
      "aria-label",
      this.i18n.t(this.playing ? "threejs.timeline.pause" : "threejs.timeline.play")
    );
    this.playButton.textContent = this.playing ? "❚❚" : "▶";
  }

  renderTracks() {
    this.renderTransport();
    this.trackList.replaceChildren(
      ...this.tracks.map((track) => this.trackRow(track))
    );
  }

  trackRow(track) {
    const row = document.createElement("li");
    row.className = "timeline__track";
    row.dataset.track = track.id;

    const name = document.createElement("button");
    name.type = "button";
    name.className = "timeline__track-name";
    name.dataset.trackName = track.id;
    name.setAttribute("aria-pressed", String(track.id === this.selectedTrack));
    name.textContent = this.i18n.t(track.nameKey);

    const rail = document.createElement("div");
    rail.className = "timeline__rail";
    rail.dir = "ltr";
    track.keys.forEach((key) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "timeline__key";
      button.dataset.key = String(key.t);
      button.style.setProperty("--at", String(key.t / this.duration));
      button.setAttribute(
        "aria-label",
        this.i18n.t("threejs.timeline.keyAt", { time: Timeline.timecode(key.t) })
      );
      rail.append(button);
    });
    row.append(name, rail);
    return row;
  }
}
