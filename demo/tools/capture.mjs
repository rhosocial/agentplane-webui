// demo/tools/capture.mjs
// Headless Chrome captures of the console features in en, zh-CN and ar (RTL).
// No dependency: the DevTools protocol is spoken over Node's built-in
// WebSocket, so the demo is verified with the Chrome already on the machine.
//
//   node demo/tools/capture.mjs
//   DEMO_URL=http://127.0.0.1:8765/demo/chat-console.html node demo/tools/capture.mjs

import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const CHROME =
  process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const DEMO_URL = process.env.DEMO_URL || "http://127.0.0.1:8765/demo/chat-console.html";
const OUT = fileURLToPath(new URL("../captures/", import.meta.url));
const LANGUAGES = ["en", "zh-CN", "ar"];
const SCENES = new Set(
  (process.env.CAPTURE_SCENES || "console,search")
    .split(",")
    .map((scene) => scene.trim())
    .filter(Boolean)
);

class DevTools {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener("message", (event) => this.receive(event));
    socket.addEventListener("close", () => this.pending.clear());
  }

  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    return new DevTools(socket);
  }

  static async pageTarget(port) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        const targets = await response.json();
        const page = targets.find((target) => target.type === "page");
        if (page) return page;
      } catch {
        // Chrome is still starting; retry.
      }
      await sleep(100);
    }
    throw new Error("DevTools: no page target appeared");
  }

  receive(event) {
    const message = JSON.parse(event.data);
    if (message.id && this.pending.has(message.id)) {
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
      return;
    }
    if (!message.method) return;
    const listeners = this.listeners.get(message.method) || [];
    listeners.slice().forEach((listener) => listener(message.params));
  }

  send(method, params = {}) {
    const id = (this.nextId += 1);
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) || [];
    this.listeners.set(method, [...listeners, listener]);
    return () => this.off(method, listener);
  }

  off(method, listener) {
    const listeners = this.listeners.get(method) || [];
    this.listeners.set(
      method,
      listeners.filter((item) => item !== listener)
    );
  }

  once(method) {
    return new Promise((resolve) => {
      const listener = (params) => {
        this.off(method, listener);
        resolve(params);
      };
      this.on(method, listener);
    });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`DevTools: ${result.exceptionDetails.text} in ${expression}`);
    }
    return result.result ? result.result.value : undefined;
  }

  async waitFor(expression, timeout = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await this.evaluate(expression)) return true;
      await sleep(100);
    }
    throw new Error(`DevTools: timed out waiting for ${expression}`);
  }

  async screenshot(path) {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    await writeFile(path, Buffer.from(data, "base64"));
    console.log(`captured ${path}`);
  }

  async navigate(url) {
    const loaded = this.once("Page.loadEventFired");
    await this.send("Page.navigate", { url });
    await loaded;
  }
}

class Chrome {
  constructor(process, profile, port) {
    this.process = process;
    this.profile = profile;
    this.port = port;
  }

  static async launch(executable) {
    const profile = await mkdtemp(join(tmpdir(), "agentplane-capture-"));
    const process = spawn(executable, [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${profile}`,
      "--remote-debugging-port=0",
      "--window-size=1280,900",
      "about:blank",
    ]);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const text = await readFile(join(profile, "DevToolsActivePort"), "utf8");
        const port = Number(text.split("\n")[0]);
        if (port) return new Chrome(process, profile, port);
      } catch {
        // The port file appears once Chrome is ready.
      }
      await sleep(100);
    }
    throw new Error("Chrome: DevToolsActivePort never appeared");
  }

  async close() {
    const exited = new Promise((resolve) => this.process.once("exit", resolve));
    this.process.kill();
    await Promise.race([exited, sleep(5000)]);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        await rm(this.profile, { recursive: true, force: true });
        return;
      } catch {
        // Windows keeps the profile's files locked for a moment after exit.
        await sleep(250);
      }
    }
  }
}

class ConsoleScenes {
  constructor(devtools, out) {
    this.devtools = devtools;
    this.out = out;
  }

  async run(language) {
    const page = this.devtools;
    await page.navigate(DEMO_URL);
    await page.waitFor(
      `document.querySelector('#lang-select option[value="${language}"]') !== null`
    );
    // The page's own stored language is applied asynchronously on load;
    // changing it before that settles lets the late apply win the race.
    await page.waitFor(`document.querySelector(".composer-presets .chip") !== null`);
    await sleep(300);
    const applied = await page.evaluate(`(() => {
      const select = document.getElementById("lang-select");
      select.value = ${JSON.stringify(language)};
      select.dispatchEvent(new Event("change"));
      return select.value;
    })()`);
    console.log(`${language}: select=${applied}`);
    await page.waitFor(`document.documentElement.lang === ${JSON.stringify(language)}`);
    await sleep(300);
    await page.waitFor(`document.documentElement.lang === ${JSON.stringify(language)}`);
    const direction = await page.evaluate(`document.documentElement.dir`);
    console.log(`${language}: dir=${direction}`);
    if (SCENES.has("console")) {
      await this.working(page, language);
      await this.settle(page);
      await this.secondTurn(page);
      await this.stopped(page, language);
      await this.context(page, language);
      await this.capabilities(page, language);
    }
    if (SCENES.has("search")) await this.search(page, language);
  }

  async working(page, language) {
    await page.evaluate(`document.querySelector(".composer-presets .chip").click()`);
    await page.waitFor(`document.getElementById("run-status").dataset.state === "working"`);
    await page.waitFor(
      `document.querySelector('[data-session="console"]').dataset.state === "working"`
    );
    await sleep(250);
    await page.screenshot(join(this.out, `${language}-working.png`));
  }

  async settle(page) {
    await page.waitFor(
      `document.getElementById("run-status").dataset.state !== "working"`,
      40000
    );
  }

  async secondTurn(page) {
    await page.waitFor(`document.querySelector(".follow-ups__item") !== null`);
    await page.evaluate(`document.querySelector(".follow-ups__item").click()`);
    await page.waitFor(`document.getElementById("run-status").dataset.state === "working"`);
    await this.settle(page);
  }

  // The last run is stopped on purpose: the badge must say so and the stop
  // button must hand the composer back to send.
  async stopped(page, language) {
    await page.waitFor(`document.querySelector(".follow-ups__item") !== null`);
    await page.evaluate(`document.querySelector(".follow-ups__item").click()`);
    await page.waitFor(`document.getElementById("run-status").dataset.state === "working"`);
    await page.evaluate(`document.getElementById("stop-button").click()`);
    await page.waitFor(
      `document.getElementById("run-status").dataset.state === "stopped"`,
      20000
    );
    await sleep(200);
    await page.screenshot(join(this.out, `${language}-stopped.png`));
  }

  async context(page, language) {
    await page.evaluate(`document.getElementById("context-button").click()`);
    await page.waitFor(`document.getElementById("context-dialog").open`);
    await sleep(250);
    await page.screenshot(join(this.out, `${language}-context.png`));
    await page.evaluate(`document.getElementById("context-dialog").close()`);
  }

  async capabilities(page, language) {
    const tools = await page.evaluate(
      `document.querySelectorAll('.tool-call[data-server="filesystem"]').length`
    );
    await page.evaluate(`document.getElementById("capability-button").click()`);
    await page.waitFor(
      `document.getElementById("capability-popover").matches(":popover-open")`
    );
    await this.toggleServer(page, "filesystem", false);
    await page.waitFor(
      `document.querySelector('.tool-call[data-server="filesystem"][data-disabled="true"]')` +
        ` !== null`
    );
    console.log(`${language}: ${tools} filesystem tool calls greyed when the server is off`);
    await this.toggleServer(page, "filesystem", true);
    await sleep(250);
    await page.screenshot(join(this.out, `${language}-capability.png`));
    await page.evaluate(`document.getElementById("capability-popover").hidePopover()`);
  }

  async toggleServer(page, server, checked) {
    await page.evaluate(`(() => {
      const input = document.querySelector('[data-mcp-server="${server}"]');
      input.checked = ${checked};
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
  }

  // ---- conversation search ------------------------------------------------
  // The overlay is driven exactly as a keyboard user would: open from the
  // rail trigger, arrows over the listbox, typing, Escape, then Enter.
  async search(page, language) {
    await this.openSearch(page);
    const focused = await page.evaluate(`document.activeElement.id`);
    console.log(`${language}: search focus=${focused}`);
    await page.screenshot(join(this.out, `${language}-search-open.png`));

    await this.press(page, "ArrowDown");
    const active = await page.evaluate(
      `document.getElementById("search-input").getAttribute("aria-activedescendant")`
    );
    console.log(`${language}: search active=${active}`);
    await page.screenshot(join(this.out, `${language}-search-keyboard.png`));

    await this.tab(page);
    const trapped = await page.evaluate(
      `document.getElementById("search-dialog").contains(document.activeElement)`
    );
    console.log(`${language}: search focus trapped=${trapped}`);
    await page.evaluate(`document.getElementById("search-input").focus()`);

    const query = await page.evaluate(`(() => {
      const titles = [...document.querySelectorAll("#conversation-list .conversation-item__title")]
        .map((node) => node.textContent.trim());
      for (const character of [...titles[0]]) {
        if (titles.filter((title) => title.includes(character)).length > 1) return character;
      }
      return [...titles[0]][0];
    })()`);
    await this.type(page, query);
    await page.waitFor(`document.querySelectorAll(".search-option mark").length > 0`);
    console.log(`${language}: search query=${JSON.stringify(query)}`);
    await page.screenshot(join(this.out, `${language}-search-typed.png`));

    await this.type(page, "__no_match__");
    await page.waitFor(`!document.getElementById("search-empty").hidden`);
    await page.screenshot(join(this.out, `${language}-search-empty.png`));

    await this.press(page, "Escape");
    await page.waitFor(`!document.getElementById("search-dialog").open`);
    const returned = await page.evaluate(`document.activeElement.id`);
    console.log(`${language}: search escape focus=${returned}`);

    await this.shortcut(page);
    await this.press(page, "ArrowDown");
    await this.press(page, "Enter");
    await page.waitFor(`!document.getElementById("search-dialog").open`);
    await page.waitFor(
      `document.querySelector('#conversation-list [data-session][aria-current="true"]')` +
        ` !== null`
    );
    await sleep(600);
    await page.screenshot(join(this.out, `${language}-search-jump.png`));
  }

  async openSearch(page) {
    await page.evaluate(`document.getElementById("session-search").click()`);
    await page.waitFor(`document.getElementById("search-dialog").open`);
    await sleep(200);
  }

  async shortcut(page) {
    await page.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", {
      key: "k", ctrlKey: true, bubbles: true, cancelable: true,
    }))`);
    await page.waitFor(`document.getElementById("search-dialog").open`);
    await sleep(150);
  }

  async press(page, key) {
    await page.evaluate(`(() => {
      const input = document.getElementById("search-input");
      input.dispatchEvent(new KeyboardEvent("keydown", {
        key: ${JSON.stringify(key)}, bubbles: true, cancelable: true,
      }));
      return true;
    })()`);
    await sleep(100);
  }

  async type(page, value) {
    await page.evaluate(`(() => {
      const input = document.getElementById("search-input");
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return input.value;
    })()`);
    await sleep(150);
  }

  async tab(page, shift = false) {
    const modifiers = shift ? 8 : 0;
    const key = {
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
      modifiers,
    };
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
    await sleep(100);
  }
}

const chrome = await Chrome.launch(CHROME);
try {
  await mkdir(OUT, { recursive: true });
  const target = await DevTools.pageTarget(chrome.port);
  const devtools = await DevTools.connect(target.webSocketDebuggerUrl);
  await devtools.send("Page.enable");
  await devtools.send("Runtime.enable");
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const scenes = new ConsoleScenes(devtools, OUT);
  for (const language of LANGUAGES) await scenes.run(language);
} finally {
  await chrome.close();
}
