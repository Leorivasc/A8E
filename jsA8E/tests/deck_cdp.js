"use strict";

// Shared harness of the Neon Deck page tests (index.html) in a real headless Chrome:
// a static server, Chrome with the DevTools protocol, and a page with evaluate, waitFor
// and click. It uses only Node's standard library (Node 22 or newer, for the built-in
// WebSocket). openDeck() returns null when there is no Chrome (the caller prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure).
const childProcess = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".wasm": "application/wasm" };

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const names = process.platform === "win32"
    ? [path.join(process.env.ProgramFiles || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
      path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe")]
    : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
  for (const name of names) {
    if (path.isAbsolute(name)) {
      if (fs.existsSync(name)) return name;
      continue;
    }
    const found = childProcess.spawnSync("sh", ["-c", "command -v " + name], { encoding: "utf8" });
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  }
  return null;
}

function startServer() {
  const server = http.createServer(function (req, res) {
    const urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    // A folder serves its index.html, as a web server does (the deck is the main view).
    const file = path.normalize(path.join(ROOT, urlPath.endsWith("/") ? urlPath + "index.html" : urlPath));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () { resolve(server); });
  });
}

function startChrome(binary, userDir) {
  const proc = childProcess.spawn(binary, [
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + userDir,
    "--no-first-run", "--no-default-browser-check", "--window-size=1200,900",
    "--disable-gpu", "--mute-audio", "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  return new Promise(function (resolve, reject) {
    let text = "";
    const timer = setTimeout(function () { reject(new Error("Chrome did not start")); }, 20000);
    proc.stderr.on("data", function (chunk) {
      text += chunk;
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(text);
      if (match) {
        clearTimeout(timer);
        resolve({ proc: proc, url: match[1] });
      }
    });
    proc.on("exit", function () { reject(new Error("Chrome exited: " + text)); });
  });
}

function connect(url) {
  const ws = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  ws.onmessage = function (event) {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message));
      else entry.resolve(message.result);
    }
  };
  function call(method, params, sessionId) {
    const id = nextId++;
    return new Promise(function (resolve, reject) {
      pending.set(id, { resolve: resolve, reject: reject });
      ws.send(JSON.stringify({ id: id, method: method, params: params || {}, sessionId: sessionId }));
    });
  }
  return new Promise(function (resolve, reject) {
    ws.onopen = function () { resolve({ call: call, close: function () { ws.close(); } }); };
    ws.onerror = function () { reject(new Error("cannot connect to Chrome")); };
  });
}

// Opens the folder (index.html, the deck) and waits for the deck. Returns { page, evaluate, waitFor, click, close },
// or null without Chrome. page(method, params) sends a DevTools command to the page.
async function openDeck(testName) {
  const binary = findChrome();
  if (!binary || typeof WebSocket !== "function") {
    const reason = !binary ? "no Chrome found (set CHROME=/path)" : "Node has no WebSocket (use Node 22 or newer)";
    if (process.env.A8E_REQUIRE_CDP === "1") throw new Error(reason);
    console.log("SKIP " + testName + ": " + reason);
    return null;
  }
  const server = await startServer();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "a8e-deck-"));
  const chrome = await startChrome(binary, userDir);
  const cdp = await connect(chrome.url);
  const close = function () {
    cdp.close();
    chrome.proc.kill("SIGKILL");
    server.close();
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* Chrome may still hold it */ }
  };
  try {
    const target = await cdp.call("Target.createTarget", { url: "about:blank" });
    const session = (await cdp.call("Target.attachToTarget", { targetId: target.targetId, flatten: true })).sessionId;
    const page = function (method, params) { return cdp.call(method, params, session); };
    const evaluate = async function (expression) {
      const r = await page("Runtime.evaluate", { expression: expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(expression + ": " + r.exceptionDetails.text + " " + ((r.exceptionDetails.exception || {}).description || ""));
      return r.result.value;
    };
    const waitFor = async function (expression, label) {
      const t0 = Date.now();
      for (;;) {
        let value = false;
        try { value = await evaluate(expression); } catch (e) { value = false; }
        if (value) return value;
        if (Date.now() - t0 > 20000) throw new Error("timed out waiting for " + label);
        await new Promise(function (r) { setTimeout(r, 100); });
      }
    };
    const click = async function (point) {
      await page("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
      await page("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 });
      await page("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 });
    };
    await page("Page.enable");
    await page("Page.navigate", { url: "http://127.0.0.1:" + server.address().port + "/" });
    await waitFor("window.DeckAppMainLoop && DeckAppMainLoop.layoutManager && DeckAppMainLoop.panelWidgets.length > 0 && document.querySelector('#cnv canvas.p5Canvas')", "the deck");
    return { page: page, evaluate: evaluate, waitFor: waitFor, click: click, close: close };
  } catch (error) {
    close();
    throw error;
  }
}

module.exports = { openDeck: openDeck };
