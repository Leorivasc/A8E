// Emulator bridge for the Neon Deck page (index.html), the main view.
//
// This file owns every DOM-side part of the deck page: the emulator screen
// canvas (laid over the p5 canvas), physical keyboard input, file pickers,
// downloads, ROM persistence, and the emulator app instance. The Neon Deck
// panels only call the actions exposed on window.A8EDeckMachine and read its
// state each frame. It reuses the same app, ROM library, snapshot storage,
// and localStorage preference keys as classic.html.
(function () {
  "use strict";

  const Util = window.A8EUtil;
  const NATIVE_W = 336;
  const NATIVE_H = 240;
  const DRIVE_COUNT = 8;
  const DRIVE_POLL_MS = 750;
  const ACTIVITY_MS = 900;
  const SNAPSHOT_DB = "a8e_snapshots";
  const SNAPSHOT_STORE = "slots";
  const SNAPSHOT_QUICK_KEY = "quick";

  const MEMORY_OPTIONS = [
    { value: "none", label: "64K" },
    { value: "130xe-128k", label: "128K 130XE" },
    { value: "rambo-192k", label: "192K RAMBO" },
    { value: "rambo-256k", label: "256K RAMBO" },
    { value: "rambo-320k", label: "320K RAMBO" },
    { value: "compy-320k", label: "320K COMPY" },
    { value: "rambo-576k", label: "576K RAMBO" },
    { value: "compy-576k", label: "576K COMPY" },
    { value: "rambo-1088k", label: "1088K RAMBO" },
    { value: "ultimate1mb", label: "U1MB (WIP)" },
  ];

  const state = {
    app: null,
    booted: false,
    bootError: "",
    canvas: null,
    host: null,
    useWorker: false,
    crtEnabled: true,
    videoStandard: "ntsc",
    memoryExpansion: "130xe-128k",
    vbxe: "off",
    renderer: "auto",
    printerModel: "1025",
    printerPaper: null,
    printerVersion: 0,
    romSources: { os: null, basic: null },
    storedRomCount: 0,
    driveNames: new Array(DRIVE_COUNT).fill(""),
    driveActivity: new Array(DRIVE_COUNT).fill(null),
    runPauseBusy: "",
    pressedCodes: new Set(),
    physicalKeys: new Map(),
    quickSnapshot: null,
    screenRect: null,
    renderW: 0,
    renderH: 0,
    debugState: null,
    disassembly: [],
    breakpoints: [],
  };

  let romLibrary = null;
  let romLibraryReady = Promise.resolve();
  let primaryDriveQueue = Promise.resolve();
  let logSink = null;
  const logQueue = [];

  // ---------------------------------------------------------------------
  // Telemetry: events are queued until the deck installs its DATA FEED.

  function log(source, message, level) {
    const entry = { source: source, message: String(message), level: level || "info" };
    if (logSink) logSink(entry);
    else logQueue.push(entry);
  }

  function setLogSink(fn) {
    logSink = typeof fn === "function" ? fn : null;
    while (logSink && logQueue.length) logSink(logQueue.shift());
  }

  function errorText(err, fallback) {
    return err && err.message ? err.message : fallback;
  }

  // ---------------------------------------------------------------------
  // Preferences shared with classic.html.

  function readStorage(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      if (window.localStorage) window.localStorage.setItem(key, String(value));
    } catch {
      // Preferences are optional.
    }
  }

  function readUrlParam(name) {
    try {
      return new URLSearchParams(window.location.search).get(name);
    } catch {
      return null;
    }
  }

  function normalizeVideoStandard(value) {
    const text = String(value || "").trim().toLowerCase();
    return text === "pal" || text === "ntsc" ? text : null;
  }

  function normalizeMemoryExpansion(value) {
    const text = String(value || "").trim().toLowerCase();
    return MEMORY_OPTIONS.some(function (option) { return option.value === text; })
      ? text
      : null;
  }

  function resolveWorkerPreference() {
    const noWorker = String(readUrlParam("a8e_no_worker") || "").toLowerCase();
    if (noWorker === "1" || noWorker === "true") return false;
    const worker = String(readUrlParam("a8e_worker") || "").toLowerCase();
    if (worker === "1" || worker === "true") return true;
    if (worker === "0" || worker === "false") return false;
    return null;
  }

  // ---------------------------------------------------------------------
  // Files: pickers and downloads.

  function pickFiles(accept, multiple) {
    return new Promise(function (resolve) {
      const input = document.createElement("input");
      input.type = "file";
      if (accept) input.accept = accept;
      input.multiple = !!multiple;
      input.style.display = "none";
      document.body.appendChild(input);
      input.addEventListener("change", function () {
        const files = Array.from(input.files || []);
        input.remove();
        resolve(files);
      });
      input.addEventListener("cancel", function () {
        input.remove();
        resolve([]);
      });
      input.click();
    });
  }

  function toArrayBuffer(bytes) {
    if (bytes instanceof ArrayBuffer) return bytes;
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
  }

  function downloadBytes(bytes, name, mimeType) {
    const blob = new Blob([bytes], { type: mimeType || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function extensionOf(name) {
    const text = String(name || "");
    const dot = text.lastIndexOf(".");
    return dot >= 0 ? text.slice(dot).toLowerCase() : "";
  }

  // Same ZIP rule as classic.html: the first ATR, else the first XEX.
  async function resolveDiskFile(file) {
    const raw = await Util.readFileAsArrayBuffer(file);
    if (extensionOf(file.name) !== ".zip") return { buffer: raw, name: file.name };
    const unzipSync = window.fflate && window.fflate.unzipSync;
    if (typeof unzipSync !== "function") throw new Error("ZIP support unavailable (fflate not loaded).");
    const entries = unzipSync(new Uint8Array(raw));
    const names = Object.keys(entries);
    const entryName =
      names.find(function (n) { return extensionOf(n) === ".atr"; }) ||
      names.find(function (n) { return extensionOf(n) === ".xex"; });
    if (!entryName) throw new Error("ZIP archive does not contain .atr or .xex files.");
    return { buffer: toArrayBuffer(entries[entryName]), name: entryName };
  }

  // ---------------------------------------------------------------------
  // Screen: a DOM canvas laid over the Neon Deck p5 canvas.

  function createScreen() {
    const container = document.getElementById("cnv");
    const host = document.createElement("div");
    host.id = "deckScreenHost";
    const canvas = document.createElement("canvas");
    canvas.id = "screen";
    canvas.width = NATIVE_W;
    canvas.height = NATIVE_H;
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Atari display");
    host.appendChild(canvas);
    container.appendChild(host);
    state.host = host;
    state.canvas = canvas;
  }

  function isScreenFullscreen() {
    return !!state.host && document.fullscreenElement === state.host;
  }

  // The DOM screen is always above the p5 canvas. Deck panels drawn on top
  // of the screen panel are cut out of it with an even-odd clip path.
  function clipPathFor(rect, holes) {
    let cuts = "";
    for (const hole of holes || []) {
      const x0 = Math.max(0, hole.x - rect.x);
      const y0 = Math.max(0, hole.y - rect.y);
      const x1 = Math.min(rect.w, hole.x + hole.w - rect.x);
      const y1 = Math.min(rect.h, hole.y + hole.h - rect.y);
      if (x1 > x0 && y1 > y0) cuts += " M" + x0 + " " + y0 + " H" + x1 + " V" + y1 + " H" + x0 + " Z";
    }
    return cuts ? "path(evenodd, 'M0 0 H" + rect.w + " V" + rect.h + " H0 Z" + cuts + "')" : "";
  }

  // Called by the deck each frame with the display area in p5 canvas
  // coordinates and the deck rectangles drawn above it. Pass null to hide.
  function layoutScreen(rect, holes) {
    const host = state.host;
    const canvas = state.canvas;
    if (!host || !canvas) return;
    if (!rect && !isScreenFullscreen()) {
      if (host.style.display !== "none") host.style.display = "none";
      state.screenRect = null;
      return;
    }
    if (host.style.display === "none") host.style.display = "";

    let areaW = NATIVE_W;
    let areaH = NATIVE_H;
    if (isScreenFullscreen()) {
      host.style.left = "";
      host.style.top = "";
      host.style.width = "";
      host.style.height = "";
      host.style.clipPath = "";
      areaW = window.innerWidth;
      areaH = window.innerHeight;
    } else {
      const clip = clipPathFor(rect, holes);
      const key = rect.x + ":" + rect.y + ":" + rect.w + ":" + rect.h + ":" + clip;
      if (state.screenRect !== key) {
        state.screenRect = key;
        host.style.left = rect.x + "px";
        host.style.top = rect.y + "px";
        host.style.width = rect.w + "px";
        host.style.height = rect.h + "px";
        host.style.clipPath = clip;
      }
      areaW = rect.w;
      areaH = rect.h;
    }

    const aspect = NATIVE_W / NATIVE_H;
    let cssW = Math.max(1, Math.floor(areaW));
    let cssH = Math.round(cssW / aspect);
    if (cssH > areaH) {
      cssH = Math.max(1, Math.floor(areaH));
      cssW = Math.round(cssH * aspect);
    }
    const nextW = cssW + "px";
    const nextH = cssH + "px";
    if (canvas.style.width !== nextW) canvas.style.width = nextW;
    if (canvas.style.height !== nextH) canvas.style.height = nextH;

    const app = state.app;
    if (!app || typeof app.setRenderSize !== "function") return;
    if (!state.useWorker && !canvas.classList.contains("crtEnabled")) return;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(NATIVE_W, Math.round(cssW * dpr));
    const targetH = Math.max(NATIVE_H, Math.round(cssH * dpr));
    if (targetW === state.renderW && targetH === state.renderH) return;
    state.renderW = targetW;
    state.renderH = targetH;
    if (!state.useWorker) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    app.setRenderSize(targetW, targetH);
  }

  function focusScreen() {
    // Deferred so a p5 mousedown default action cannot steal focus again.
    setTimeout(function () {
      if (state.canvas) state.canvas.focus({ preventScroll: true });
    }, 0);
  }

  function toggleScreenFullscreen() {
    if (!state.host) return;
    if (isScreenFullscreen()) {
      document.exitFullscreen().catch(function () {});
      return;
    }
    state.host.requestFullscreen().then(focusScreen).catch(function (err) {
      log("SCREEN", "Fullscreen refused: " + errorText(err, "unknown"), "warning");
    });
  }

  // ---------------------------------------------------------------------
  // App creation (worker first, then WebGL, then 2D, as in classic.html).

  function createApp(options) {
    return window.A8EApp.create(options);
  }

  async function bootApp() {
    const workerPreference = resolveWorkerPreference();
    const workerOptions = workerPreference === null
      ? {}
      : { worker: workerPreference, noWorker: workerPreference === false };
    state.useWorker = !!window.A8EApp.shouldUseWorker(
      Object.assign({ worker: null }, workerOptions),
    );

    const base = Object.assign({
      debugEl: null,
      crtEnabled: state.crtEnabled,
      audioEnabled: true,
      turbo: false,
      sioTurbo: false,
      optionOnStart: false,
      keyboardMappingMode: "translated",
      videoStandard: state.videoStandard,
      memoryExpansion: state.memoryExpansion,
      vbxe: vbxeConfig(state.vbxe),
      renderer: state.renderer,
      pokeyTrace: false,
    }, workerOptions);

    if (state.useWorker) {
      state.canvas.classList.add("crtEnabled");
      return createApp(Object.assign({ canvas: state.canvas, gl: null, ctx2d: null }, base));
    }

    let gl = null;
    // a8e_renderer=2d forces the Canvas 2D path, as in classic.html.
    const allowGl = state.renderer !== "2d";
    const glOptions = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    };
    try {
      gl = allowGl ? state.canvas.getContext("webgl2", glOptions) || state.canvas.getContext("webgl", glOptions) : null;
    } catch {
      gl = null;
    }
    if (gl) {
      try {
        if (window.A8EGlRenderer && window.A8EGlRenderer.loadShaderSources) {
          await window.A8EGlRenderer.loadShaderSources();
        }
        const app = createApp(Object.assign({ canvas: state.canvas, gl: gl, ctx2d: null }, base));
        state.canvas.classList.add("crtEnabled");
        return app;
      } catch (err) {
        log("SCREEN", "WebGL renderer failed, using 2D: " + errorText(err, "unknown"), "warning");
        const replacement = state.canvas.cloneNode(false);
        replacement.width = NATIVE_W;
        replacement.height = NATIVE_H;
        state.host.replaceChild(replacement, state.canvas);
        state.canvas = replacement;
      }
    }
    const ctx2d = state.canvas.getContext("2d", { alpha: false });
    return createApp(Object.assign({ canvas: state.canvas, gl: null, ctx2d: ctx2d }, base));
  }

  // ---------------------------------------------------------------------
  // Physical keyboard: the same event shape that ui.js sends to app.onKeyDown.

  function keyToken(e) {
    return e.code || String(e.key) + ":" + (e.location | 0);
  }

  function toEmulatorEvent(e, token) {
    return {
      key: e.key,
      code: e.code || "",
      altGraph: typeof e.getModifierState === "function" && e.getModifierState("AltGraph"),
      ctrlKey: !!e.ctrlKey,
      shiftKey: !!e.shiftKey,
      virtualCtrlKey: false,
      virtualShiftKey: false,
      sourceToken: "phys:" + token,
    };
  }

  function onScreenKeyDown(e) {
    // Keep the deck's p5 and text-widget listeners away from emulator input.
    e.stopPropagation();
    if (e.key === "Meta" || e.metaKey) return;
    if (e.key === "F11") {
      e.preventDefault();
      toggleScreenFullscreen();
      return;
    }
    const app = state.app;
    if (!app) return;
    const token = keyToken(e);
    const ev = toEmulatorEvent(e, token);
    state.physicalKeys.set(token, ev);
    if (e.code) state.pressedCodes.add(e.code);
    if (app.onKeyDown(ev)) e.preventDefault();
  }

  function onScreenKeyUp(e) {
    e.stopPropagation();
    if (e.key === "Meta" || e.metaKey) return;
    const app = state.app;
    if (!app) return;
    const token = keyToken(e);
    state.physicalKeys.delete(token);
    if (e.code) state.pressedCodes.delete(e.code);
    if (app.onKeyUp(toEmulatorEvent(e, token))) e.preventDefault();
  }

  // Release only physical keys. Virtual keys pressed with the mouse on the
  // deck move the focus away from the screen and must stay down.
  function onScreenBlur() {
    const app = state.app;
    state.physicalKeys.forEach(function (ev) {
      if (app) app.onKeyUp(ev);
    });
    state.physicalKeys.clear();
    state.pressedCodes.clear();
  }

  // Virtual keyboard, console keys, and joystick (deck widgets).
  function virtualKey(isDown, def, modifiers, sourceToken) {
    const app = state.app;
    if (!app) return;
    const ev = {
      key: def.key,
      code: def.code || "",
      ctrlKey: !!(modifiers && modifiers.ctrl),
      shiftKey: !!(modifiers && modifiers.shift),
      sourceToken: sourceToken,
    };
    if (typeof def.sdl === "number") ev.sdlSym = def.sdl;
    if (isDown) app.onKeyDown(ev);
    else app.onKeyUp(ev);
  }

  // ---------------------------------------------------------------------
  // ROMs, startup media, and drives.

  async function refreshStoredRomCount() {
    if (!romLibrary) return;
    try {
      await romLibraryReady;
      state.storedRomCount = (await romLibrary.list()).length;
    } catch {
      state.storedRomCount = 0;
    }
  }

  async function loadRomFromServerOrStorage(kind, serverBytes) {
    const app = state.app;
    if (serverBytes) {
      if (kind === "os") app.loadOsRom(serverBytes);
      else app.loadBasicRom(serverBytes);
      state.romSources[kind] = "server";
      return true;
    }
    if (!romLibrary) return false;
    const stored = await romLibrary.get(kind);
    if (!stored) return false;
    if (kind === "os") app.loadOsRom(stored.bytes);
    else app.loadBasicRom(stored.bytes);
    state.romSources[kind] = "browser";
    return true;
  }

  function queuePrimaryDrive(operation) {
    const next = primaryDriveQueue.catch(function () {}).then(operation);
    primaryDriveQueue = next.catch(function (err) {
      log("MEDIA", "Drive operation failed: " + errorText(err, "unknown"), "error");
    });
    return next;
  }

  function getLibrary() {
    const app = state.app;
    if (!app) return null;
    return typeof app.getDiskLibrary === "function" ? app.getDiskLibrary() : app.diskLibrary || null;
  }

  function waitForLibraryRestore() {
    const library = getLibrary();
    if (!library || typeof library.isRestored !== "function" || library.isRestored()) {
      return Promise.resolve();
    }
    return new Promise(function (resolve) {
      let unsubscribe = function () {};
      const check = function () {
        if (!library.isRestored()) return;
        unsubscribe();
        resolve();
      };
      unsubscribe = library.onChange(check);
      check();
    });
  }

  function mountToSlot(buffer, name, slot) {
    const app = state.app;
    if (typeof app.loadDiskToDeviceSlotDetailed === "function") {
      return Promise.resolve(app.loadDiskToDeviceSlotDetailed(buffer, name, slot, null));
    }
    app.loadDiskToDeviceSlot(buffer, name, slot);
    return Promise.resolve(null);
  }

  function restartMachine() {
    const app = state.app;
    if (!app.isReady()) return Promise.resolve();
    const wasRunning = app.isRunning();
    return Promise.resolve(app.reset()).then(function () {
      return wasRunning ? undefined : app.start();
    }).then(focusScreen);
  }

  // Waits until the library has put its D1: disk back. With bootMountedMedia (an OS ROM was
  // loaded) the machine then starts: from the D1: disk, or into BASIC when D1: is empty.
  function initializeStartupMedia(bootMountedMedia) {
    return queuePrimaryDrive(function () {
      return waitForLibraryRestore().then(function () {
        if (state.app.isReady() && bootMountedMedia) return restartMachine();
      });
    });
  }

  async function pickRom(kind) {
    const files = await pickFiles(".rom,.bin,application/octet-stream", false);
    if (!files.length) return;
    const file = files[0];
    try {
      const buffer = await Util.readFileAsArrayBuffer(file);
      if (romLibrary) {
        try {
          await romLibraryReady;
          await romLibrary.put(kind, buffer, { filename: file.name });
        } catch (err) {
          log("ROM", "Could not save ROM in this browser: " + errorText(err, "unknown"), "warning");
        }
      }
      if (kind === "os") state.app.loadOsRom(buffer);
      else state.app.loadBasicRom(buffer);
      state.romSources[kind] = "user";
      log("ROM", (kind === "os" ? "OS" : "BASIC") + " ROM loaded: " + file.name);
      await refreshStoredRomCount();
      if (kind === "os") await initializeStartupMedia(true);
    } catch (err) {
      log("ROM", "ROM load failed: " + errorText(err, "unknown"), "error");
    }
  }

  async function clearStoredRoms() {
    if (!romLibrary) return;
    try {
      await romLibrary.clear();
      state.romSources.os = null;
      state.romSources.basic = null;
      await refreshStoredRomCount();
      log("ROM", "Stored ROMs deleted from this browser");
    } catch (err) {
      log("ROM", "Could not delete stored ROMs: " + errorText(err, "unknown"), "error");
    }
  }

  // D1: with reboot (as the classic.html disk button), or any drive without.
  async function openDisk(slot, autostart) {
    const files = await pickFiles(".atr,.xex,.zip", false);
    if (!files.length) return;
    try {
      const resolved = await resolveDiskFile(files[0]);
      await queuePrimaryDrive(function () {
        return waitForLibraryRestore().then(function () {
          return mountToSlot(resolved.buffer, resolved.name, slot);
        }).then(function () {
          log("MEDIA", "Mounted " + resolved.name + " in D" + (slot + 1) + ":");
          refreshDriveNames();
          return autostart ? restartMachine() : undefined;
        });
      });
    } catch (err) {
      log("MEDIA", "Disk load failed: " + errorText(err, "unknown"), "error");
    }
  }

  async function mountDroppedFile(file) {
    const resolved = await resolveDiskFile(file);
    await queuePrimaryDrive(function () {
      return mountToSlot(resolved.buffer, resolved.name, 0).then(function () {
        log("MEDIA", "Dropped " + resolved.name + " in D1:");
        refreshDriveNames();
        return restartMachine();
      });
    });
  }

  // Drop routing. The panels set a resolver that maps a client point to
  // { kind: "screen" | "library" | "hostfs", folderId }.
  let dropResolver = null;

  function setDropResolver(resolver) {
    dropResolver = resolver;
  }

  function resolveDropTarget(clientX, clientY) {
    if (document.fullscreenElement) return { kind: "screen" };
    return dropResolver ? dropResolver(clientX, clientY) : { kind: "screen" };
  }

  async function dropFiles(files, clientX, clientY) {
    const target = resolveDropTarget(clientX, clientY);
    if (!target || !files.length) return;
    try {
      if (target.kind === "hostfs") {
        for (const file of files) await writeHostFile(file);
        return;
      }
      const disks = files.filter(function (f) { return [".atr", ".xex", ".zip"].includes(extensionOf(f.name)); });
      if (!disks.length) {
        log("MEDIA", "Drop ignored: use ATR, XEX, or ZIP files", "warn");
        return;
      }
      if (target.kind === "library") {
        const library = getLibrary();
        if (!library) return;
        for (const file of disks) {
          const resolved = await resolveDiskFile(file);
          await library.addFile(resolved.name, resolved.buffer, target.folderId || "root");
          log("LIBRARY", "Added " + resolved.name);
        }
        return;
      }
      await mountDroppedFile(disks[0]);
    } catch (err) {
      log("MEDIA", "Drop failed: " + errorText(err, "unknown"), "error");
    }
  }

  // Tauri gives file paths instead of File objects; the Rust command
  // read_dropped_file returns the bytes (same bridge as ui.js).
  function installTauriFileDropBridge() {
    const tauri = window.__TAURI__;
    const core = tauri && tauri.core;
    const webview = tauri && tauri.webview;
    if (!core || typeof core.invoke !== "function" || !webview || typeof webview.getCurrentWebview !== "function") return;
    let current;
    try {
      current = webview.getCurrentWebview();
    } catch (err) {
      log("SYSTEM", "Tauri drop bridge unavailable: " + errorText(err, "unknown"), "warn");
      return;
    }
    if (!current || typeof current.onDragDropEvent !== "function") return;
    Promise.resolve(current.onDragDropEvent(async function (event) {
      const payload = event && event.payload;
      if (!payload) return;
      const position = payload.position || {};
      if (payload.type === "over") {
        const target = resolveDropTarget(Number(position.x), Number(position.y));
        state.host.classList.toggle("dragOver", !!target && target.kind === "screen");
        return;
      }
      state.host.classList.remove("dragOver");
      if (payload.type !== "drop") return;
      const files = [];
      for (const path of payload.paths || []) {
        try {
          const bytes = await core.invoke("read_dropped_file", { path: path });
          const name = String(path).replace(/\\/g, "/").split("/").pop() || "dropped-file";
          files.push(new File([new Uint8Array(bytes)], name));
        } catch (err) {
          log("MEDIA", "Cannot read dropped file " + path + ": " + errorText(err, "unknown"), "error");
        }
      }
      await dropFiles(files, Number(position.x), Number(position.y));
    })).catch(function (err) {
      log("SYSTEM", "Tauri drop bridge unavailable: " + errorText(err, "unknown"), "warn");
    });
  }

  function unmountDrive(slot) {
    const app = state.app;
    if (!app) return;
    const library = getLibrary();
    const mountedFile = library && library.listFiles().find(function (f) {
      return (f.mountedSlot | 0) === slot;
    });
    if (mountedFile) {
      Promise.resolve(library.unmountFile(mountedFile.id)).then(refreshDriveNames);
    } else {
      app.unmountDeviceSlot(slot);
      refreshDriveNames();
    }
    log("MEDIA", "Unmounted D" + (slot + 1) + ":");
  }

  // The name a drive shows: the library name of its disk (the libraryId of the image in
  // the drive), so a renamed disk shows its new name (the emulator keeps the name it got
  // at the mount). A converted XEX runs as an ATR, as at the mount. A disk from outside
  // the library keeps the emulator's name.
  function driveLabel(info) {
    if (!info) return "";
    const library = getLibrary();
    const file = info.libraryId && library && typeof library.listFiles === "function"
      ? library.listFiles().find(function (f) { return f.id === info.libraryId; })
      : null;
    if (!file) return info.name ? String(info.name) : "";
    if (!file.converted) return file.name;
    const dot = file.name.lastIndexOf(".");
    return (dot > 0 ? file.name.substring(0, dot) : file.name) + ".ATR";
  }

  function refreshDriveNames() {
    const app = state.app;
    if (!app || typeof app.getMountedDiskForDeviceSlot !== "function") return;
    for (let slot = 0; slot < DRIVE_COUNT; slot++) {
      Promise.resolve(app.getMountedDiskForDeviceSlot(slot)).then(function (info) {
        state.driveNames[slot] = driveLabel(info);
      }).catch(function () {
        state.driveNames[slot] = "";
      });
    }
  }

  function getDriveActivity(slot) {
    const activity = state.driveActivity[slot];
    if (!activity || activity.until < performance.now()) return null;
    return activity.write ? "write" : "read";
  }

  // ---------------------------------------------------------------------
  // Run control.

  function runPause() {
    const app = state.app;
    if (!app || state.runPauseBusy) return;
    const action = app.isRunning() ? "pause" : "start";
    state.runPauseBusy = action;
    Promise.resolve(action === "pause" ? app.pause() : app.start())
      .then(function () {
        log("MACHINE", action === "pause" ? "Paused" : "Running");
      })
      .catch(function (err) {
        log("MACHINE", action + " failed: " + errorText(err, "unknown"), "error");
      })
      .finally(function () {
        state.runPauseBusy = "";
      });
    if (action === "start") focusScreen();
  }

  function powerCycle() {
    if (!state.app) return;
    state.app.powerCycle();
    log("MACHINE", "Power cycle");
    focusScreen();
  }

  function setCrtEnabled(enabled) {
    state.crtEnabled = !!enabled;
    writeStorage("a8e_crt_enabled", String(state.crtEnabled));
    if (state.app) state.app.setCrtEnabled(state.crtEnabled);
    if (state.canvas) state.canvas.classList.toggle("crtDisabled", !state.crtEnabled);
  }

  function setVideoStandard(value) {
    const next = normalizeVideoStandard(value);
    if (!next || next === state.videoStandard) return;
    writeStorage("a8e_video_standard", next);
    log("MACHINE", "Video standard " + next.toUpperCase() + ": reloading page");
    setTimeout(function () { window.location.reload(); }, 150);
  }

  // VBXE: the same preference strings and storage key as ui.js
  // ("off" or "<profile>-d600" / "<profile>-d700").
  const VBXE_OPTIONS = [
    { label: "OFF", value: "off" },
    { label: "FX1.20 D600", value: "fx1.20-d600" },
    { label: "FX1.20 D700", value: "fx1.20-d700" },
    { label: "FX1.24 D600", value: "fx1.24-d600" },
    { label: "FX1.24 D700", value: "fx1.24-d700" },
    { label: "FX1.26 D600", value: "fx1.26-d600" },
    { label: "FX1.26 D700", value: "fx1.26-d700" },
    { label: "FX1.26R D600", value: "fx1.26r-d600" },
    { label: "FX1.26R D700", value: "fx1.26r-d700" },
  ];

  function normalizeVbxe(value) {
    const text = String(value === undefined || value === null ? "" : value).trim().toLowerCase();
    if (!text) return null;
    const page = text.endsWith("-d700") || text === "d700" ? "-d700" : "-d600";
    const profile = text.replace(/-d[67]00$/, "");
    if (profile === "fx1.20" || profile === "fx120") return "fx1.20" + page;
    if (profile === "fx1.24" || profile === "fx124") return "fx1.24" + page;
    if (profile === "fx1.26r" || profile === "fx126r" || profile === "r") return "fx1.26r" + page;
    if (profile === "fx1.26" || profile === "fx126" || text === "d600" || text === "d700") return "fx1.26" + page;
    return "off";
  }

  function vbxeConfig(preference) {
    if (preference === "off") return { enabled: false, profile: "off", page: 0xd640 };
    return { enabled: true, profile: preference.slice(0, 6), page: preference.endsWith("-d700") ? 0xd740 : 0xd640 };
  }

  // A reset applies the new VBXE memory map cleanly, as in classic.html.
  function setVbxe(value) {
    const next = normalizeVbxe(value) || "off";
    if (next === state.vbxe) return;
    state.vbxe = next;
    writeStorage("a8e_vbxe", next);
    if (state.app && typeof state.app.reset === "function") state.app.reset({ vbxe: vbxeConfig(next) });
    log("MACHINE", "VBXE " + next.toUpperCase());
  }

  // ---------------------------------------------------------------------
  // Printer (P:): the paper is fed by the app SIO device events.

  function normalizePrinterModel(value) {
    return value === "820" || value === "1029" ? value : "1025";
  }

  function setPrinterModel(value) {
    state.printerModel = normalizePrinterModel(value);
    writeStorage("a8e.printerModel", state.printerModel);
    if (state.app && typeof state.app.setPrinterModel === "function") state.app.setPrinterModel(state.printerModel);
  }

  function installPrinter(app) {
    if (!window.A8EPrinterPaper) return;
    const paper = window.A8EPrinterPaper.attach(app);
    if (!paper) return;
    state.printerPaper = paper;
    state.printerModel = normalizePrinterModel(readStorage("a8e.printerModel"));
    if (typeof app.setPrinterModel === "function") app.setPrinterModel(state.printerModel);
    let announced = false;
    paper.onChange(function (lines) {
      state.printerVersion++;
      if (lines > 0 && !announced) log("PRINTER", "The Atari printed on P:. Open the PRINTER panel.");
      announced = lines > 0;
    });
  }

  function printerText() {
    return state.printerPaper ? state.printerPaper.toText() : "";
  }

  function savePrinterPaper(format) {
    const paper = state.printerPaper;
    if (!paper) return;
    const html = format === "html";
    downloadBytes(new TextEncoder().encode(html ? paper.toHtml() : paper.toText()),
      html ? "printer.html" : "printer.txt",
      html ? "text/html;charset=utf-8" : "text/plain;charset=utf-8");
  }

  function printPrinterPaper() {
    const paper = state.printerPaper;
    const win = paper && window.open("", "_blank");
    if (!win) return;
    win.document.open();
    win.document.write(paper.toHtml());
    win.document.close();
    win.focus();
    win.print();
  }

  function clearPrinterPaper() {
    if (state.printerPaper) state.printerPaper.clear();
  }

  function setMemoryExpansion(value) {
    const next = normalizeMemoryExpansion(value);
    if (!next || next === state.memoryExpansion) return;
    state.memoryExpansion = next;
    writeStorage("a8e_memory_expansion", next);
    if (state.app && typeof state.app.reset === "function") {
      state.app.reset({ memoryExpansion: next });
    }
    log("MACHINE", "Memory expansion " + next);
  }

  // ---------------------------------------------------------------------
  // Debugger.

  function refreshDebug() {
    const app = state.app;
    if (!app) return;
    const pending = typeof app.getDebugStateAsync === "function"
      ? app.getDebugStateAsync()
      : Promise.resolve(app.getDebugState());
    pending.then(function (debugState) {
      state.debugState = debugState || null;
      const automation = window.A8EAutomation;
      if (!debugState || !automation || !automation.debug) return null;
      return automation.debug.disassemble({
        pc: debugState.pc,
        beforeInstructions: 4,
        afterInstructions: 10,
      });
    }).then(function (result) {
      if (result && Array.isArray(result.instructions)) state.disassembly = result.instructions;
    }).catch(function () {
      // Debug views are informational.
    });
  }

  function debugStep(kind) {
    const app = state.app;
    if (!app) return;
    if (app.isRunning()) {
      log("DEBUG", "Pause the machine before stepping", "warning");
      return;
    }
    const call = kind === "over"
      ? app.stepOverAsync || app.stepOver
      : app.stepInstructionAsync || app.stepInstruction;
    Promise.resolve(call.call(app)).then(refreshDebug);
  }

  function setBreakpoints(list) {
    const unique = Array.from(new Set(list.map(function (a) { return a & 0xffff; })));
    unique.sort(function (a, b) { return a - b; });
    state.breakpoints = unique;
    if (state.app && typeof state.app.setBreakpoints === "function") {
      state.app.setBreakpoints(unique);
    }
  }

  function addBreakpoint(text) {
    const value = parseInt(String(text || "").replace(/^\$/, "").trim(), 16);
    if (!Number.isFinite(value) || value < 0 || value > 0xffff) {
      log("DEBUG", "Invalid breakpoint address: " + text, "warning");
      return false;
    }
    setBreakpoints(state.breakpoints.concat([value]));
    log("DEBUG", "Breakpoint $" + hex16(value));
    return true;
  }

  function hex16(value) {
    return (value & 0xffff).toString(16).toUpperCase().padStart(4, "0");
  }

  // ---------------------------------------------------------------------
  // Snapshots: same IndexedDB quick slot as the classic.html snapshot panel.

  function openSnapshotDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB is unavailable"));
        return;
      }
      const request = indexedDB.open(SNAPSHOT_DB, 1);
      request.onupgradeneeded = function () {
        const db = request.result;
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
          db.createObjectStore(SNAPSHOT_STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
    });
  }

  function snapshotStore(mode, operation) {
    return openSnapshotDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const request = operation(db.transaction(SNAPSHOT_STORE, mode).objectStore(SNAPSHOT_STORE));
        request.onsuccess = function () { resolve(request.result || null); };
        request.onerror = function () { reject(request.error); };
      });
    });
  }

  function refreshQuickSnapshot() {
    return snapshotStore("readonly", function (store) {
      return store.get(SNAPSHOT_QUICK_KEY);
    }).then(function (entry) {
      state.quickSnapshot = entry;
    }).catch(function () {
      state.quickSnapshot = null;
    });
  }

  async function captureSnapshot() {
    const automation = window.A8EAutomation;
    const result = automation && automation.system
      ? await automation.system.saveSnapshot()
      : await state.app.saveSnapshot({ savedRunning: !!state.app.isRunning() });
    const bytes = new Uint8Array(result && (result.buffer || result.bytes) ? result.buffer || result.bytes : 0);
    return { result: result || {}, bytes: bytes };
  }

  async function resumeAfterSnapshot(result) {
    if (!result.savedRunning) return;
    const automation = window.A8EAutomation;
    if (automation && automation.system) await automation.system.start();
    else state.app.start();
  }

  async function quickSave() {
    try {
      const captured = await captureSnapshot();
      const entry = {
        id: SNAPSHOT_QUICK_KEY,
        savedAt: typeof captured.result.savedAt === "number" ? captured.result.savedAt : Date.now(),
        byteLength: captured.bytes.length,
        mimeType: captured.result.mimeType || "application/x-a8e-snapshot",
        buffer: toArrayBuffer(captured.bytes),
      };
      await snapshotStore("readwrite", function (store) { return store.put(entry); });
      state.quickSnapshot = entry;
      await resumeAfterSnapshot(captured.result);
      log("SNAPSHOT", "Quick snapshot saved (" + entry.byteLength + " bytes)");
    } catch (err) {
      log("SNAPSHOT", "Save failed: " + errorText(err, "unknown"), "error");
    }
  }

  async function loadSnapshotBuffer(buffer, label) {
    try {
      const automation = window.A8EAutomation;
      if (automation && automation.system) {
        await automation.system.loadSnapshot(buffer, { resume: "saved" });
      } else {
        await state.app.loadSnapshot(buffer, { resume: "saved" });
      }
      refreshDriveNames();
      log("SNAPSHOT", label + " restored");
      await initializeStartupMedia(false);
      focusScreen();
    } catch (err) {
      log("SNAPSHOT", "Load failed: " + errorText(err, "unknown"), "error");
    }
  }

  function quickLoad() {
    if (!state.quickSnapshot || !state.quickSnapshot.buffer) {
      log("SNAPSHOT", "Quick slot is empty", "warning");
      return Promise.resolve();
    }
    return loadSnapshotBuffer(state.quickSnapshot.buffer.slice(0), "Quick snapshot");
  }

  async function exportSnapshot() {
    try {
      const captured = await captureSnapshot();
      const stamp = new Date(captured.result.savedAt || Date.now()).toISOString().replace(/[:.]/g, "-");
      downloadBytes(captured.bytes, "jsA8E-" + stamp + ".a8esnap", captured.result.mimeType);
      await resumeAfterSnapshot(captured.result);
      log("SNAPSHOT", "Snapshot exported");
    } catch (err) {
      log("SNAPSHOT", "Export failed: " + errorText(err, "unknown"), "error");
    }
  }

  async function importSnapshot() {
    const files = await pickFiles(".a8esnap,application/octet-stream", false);
    if (!files.length) return;
    const buffer = await Util.readFileAsArrayBuffer(files[0]);
    await loadSnapshotBuffer(buffer, files[0].name);
  }

  // ---------------------------------------------------------------------
  // HostFS (H:).

  function getHostFs() {
    const app = state.app;
    return app && app.hDevice && typeof app.hDevice.getHostFs === "function"
      ? app.hDevice.getHostFs()
      : null;
  }

  function listHostFiles() {
    const hostFs = getHostFs();
    if (!hostFs || (typeof hostFs.isReady === "function" && !hostFs.isReady())) return [];
    return hostFs.listFiles();
  }

  async function uploadHostFiles() {
    const hostFs = getHostFs();
    if (!hostFs) return;
    const files = await pickFiles("", true);
    for (const file of files) await writeHostFile(file);
  }

  async function writeHostFile(file) {
    const hostFs = getHostFs();
    if (!hostFs) return;
    const buffer = await Util.readFileAsArrayBuffer(file);
    if (hostFs.writeFile(file.name, new Uint8Array(buffer))) {
      log("HOSTFS", "Wrote " + file.name);
    } else {
      log("HOSTFS", "Could not write " + file.name + " (locked or invalid name)", "error");
    }
  }

  function downloadHostFile(name) {
    const hostFs = getHostFs();
    const data = hostFs && hostFs.readFile(name);
    if (!data) {
      log("HOSTFS", "Could not read " + name, "error");
      return;
    }
    downloadBytes(data, name);
  }

  function deleteHostFile(name) {
    const hostFs = getHostFs();
    if (hostFs && hostFs.deleteFile(name)) log("HOSTFS", "Deleted " + name);
  }

  // Same direct-loader rule as the classic.html HostFS play action.
  function runHostXex(name) {
    const hostFs = getHostFs();
    const data = hostFs && hostFs.readFile(name);
    if (!data) {
      log("HOSTFS", "Could not read " + name, "error");
      return;
    }
    queuePrimaryDrive(function () {
      return mountToSlot(toArrayBuffer(data), name, 0).then(function () {
        log("HOSTFS", "Running " + name + " from D1:");
        refreshDriveNames();
        return restartMachine();
      });
    });
  }

  // ---------------------------------------------------------------------
  // Disk library.

  function listLibraryFiles() {
    const library = getLibrary();
    return library ? library.listFiles() : [];
  }

  async function addLibraryFiles(folderId) {
    const library = getLibrary();
    if (!library) return;
    const files = await pickFiles(".atr,.xex", true);
    for (const file of files) {
      try {
        const buffer = await Util.readFileAsArrayBuffer(file);
        await library.addFile(file.name, buffer, folderId || "root");
        log("LIBRARY", "Added " + file.name);
      } catch (err) {
        log("LIBRARY", "Could not add " + file.name + ": " + errorText(err, "unknown"), "error");
      }
    }
  }

  function libraryAction(promise, success) {
    if (promise === null) {
      log("LIBRARY", "Operation not supported by this library backend", "error");
      return Promise.resolve();
    }
    return Promise.resolve(promise).then(function () {
      refreshDriveNames();
      if (success) log("LIBRARY", success);
    }).catch(function (err) {
      log("LIBRARY", errorText(err, "Library operation failed"), "error");
    });
  }

  function mountLibraryFile(info, slot) {
    const library = getLibrary();
    if (!library || !info) return Promise.resolve();
    return libraryAction(library.mountFile(info.id, slot), "Mounted " + info.name + " in D" + (slot + 1) + ":");
  }

  function unmountLibraryFile(info) {
    const library = getLibrary();
    if (!library || !info) return Promise.resolve();
    return libraryAction(library.unmountFile(info.id), "Unmounted " + info.name);
  }

  function deleteLibraryFile(info) {
    const library = getLibrary();
    if (!library || !info) return Promise.resolve();
    return libraryAction(library.deleteFile(info.id), "Moved " + info.name + " to trash");
  }

  function downloadLibraryFile(info) {
    const library = getLibrary();
    if (!library || !info) return Promise.resolve();
    return Promise.resolve(library.downloadFile(info.id)).then(function (result) {
      downloadBytes(result.buffer || result.bytes, result.name || info.name);
    }).catch(function (err) {
      log("LIBRARY", "Download failed: " + errorText(err, "unknown"), "error");
    });
  }

  function readLibraryBytes(info) {
    const library = getLibrary();
    if (!library || !info) return Promise.resolve(new Uint8Array(0));
    return Promise.resolve(library.downloadFile(info.id)).then(function (result) {
      if (result && result.buffer) return new Uint8Array(result.buffer);
      return new Uint8Array(result && result.bytes ? result.bytes : 0);
    });
  }

  // Folders, renames and trash. The panel asks canRenameLibraryFolder() before it
  // offers RENAME for a folder: a library without renameFolder cannot do it.

  function libraryCall(method) {
    const library = getLibrary();
    const args = Array.prototype.slice.call(arguments, 1);
    if (!library || typeof library[method] !== "function") return null;
    return library[method].apply(library, args);
  }

  function listLibraryFolders(parentId) {
    return libraryCall("listFolders", parentId || "root") || [];
  }

  function getLibraryFolderPath(id) {
    return libraryCall("getFolderPath", id || "root") || [{ id: "root", name: "Library" }];
  }

  function getLibraryFolder(id) {
    return libraryCall("getFolder", id || "root");
  }

  function canRenameLibraryFolder() {
    const library = getLibrary();
    return !!(library && typeof library.renameFolder === "function");
  }

  function createLibraryFolder(name, parentId) {
    return libraryAction(libraryCall("createFolder", name, parentId || "root"), "Created folder " + name);
  }

  function renameLibraryFolder(folder, name) {
    return libraryAction(libraryCall("renameFolder", folder.id, name), "Renamed folder to " + name);
  }

  // The library can add the extension, so the message uses the name it gives back.
  function renameLibraryFile(info, name) {
    const pending = libraryCall("renameFile", info.id, name);
    if (pending === null) return libraryAction(null);
    return libraryAction(Promise.resolve(pending).then(function (result) {
      log("LIBRARY", "Renamed " + info.name + " to " + (result && result.name ? result.name : String(name).trim()));
    }));
  }

  function deleteLibraryFolder(folder) {
    return libraryAction(libraryCall("deleteFolder", folder.id), "Deleted folder " + folder.name);
  }

  function moveLibraryFile(info, folderId) {
    return libraryAction(libraryCall("moveFile", info.id, folderId || "root"), "Moved " + info.name);
  }

  function listLibraryTrash() {
    return libraryCall("listTrash") || [];
  }

  function restoreLibraryTrash(entry) {
    return libraryAction(libraryCall("restoreTrash", entry.id), "Restored " + entry.name);
  }

  function purgeLibraryTrash(entry) {
    return libraryAction(libraryCall("purgeTrash", entry.id), "Purged " + entry.name);
  }

  // The package of an export: the worker proxy gives it as bytes (Uint8Array), the
  // library on the main thread as an ArrayBuffer (buffer). Without this a main-thread
  // export downloaded the text "undefined".
  function packageBytes(result) {
    if (result && result.bytes) return result.bytes;
    if (result && result.buffer) return new Uint8Array(result.buffer);
    throw new Error("the library export gave no data");
  }

  // Package export and import use the same .a8e format as classic.html.
  function exportLibrary(workspaceOnly) {
    const method = workspaceOnly ? "exportWorkspacePackage" : "exportPackage";
    const fileName = workspaceOnly ? "workspace.a8e" : "library.a8e";
    const pending = libraryCall(method, { fileName: fileName });
    if (!pending) {
      log("LIBRARY", "Package export unavailable", "error");
      return Promise.resolve();
    }
    log("LIBRARY", "Exporting " + fileName + "...");
    return Promise.resolve(pending).then(function (result) {
      downloadBytes(packageBytes(result), result.fileName || fileName);
      log("LIBRARY", "Exported " + (result.fileName || fileName));
    }).catch(function (err) {
      log("LIBRARY", "Export failed: " + errorText(err, "unknown"), "error");
    });
  }

  // askConfirm(message) returns a promise of a boolean.
  async function importLibrary(askConfirm) {
    const library = getLibrary();
    if (!library || typeof library.importPackage !== "function") {
      log("LIBRARY", "Package import unavailable", "error");
      return;
    }
    const files = await pickFiles(".a8e,.zip", false);
    if (!files.length) return;
    try {
      const bytes = new Uint8Array(await Util.readFileAsArrayBuffer(files[0]));
      const preview = await library.previewImport(new Uint8Array(bytes).buffer, {});
      const sum = (preview && preview.summary) || {};
      const message = "Add " + (sum.added || 0) + " entries, skip " + (sum.duplicates || 0) +
        " duplicates, keep " + (sum.conflicts || 0) + " conflict(s). Folders " +
        (sum.foldersAdded || 0) + ", mounts " + (sum.mounts || 0) + "." +
        (preview && preview.warning ? " " + preview.warning : "");
      if (!(await askConfirm(message))) {
        log("LIBRARY", "Import canceled");
        return;
      }
      const result = await library.importPackage(bytes.buffer, {});
      log("LIBRARY", "Imported " + ((result && result.summary && result.summary.added) || 0) + " entries");
      refreshDriveNames();
    } catch (err) {
      log("LIBRARY", "Import failed: " + errorText(err, "unknown"), "error");
    }
  }

  // ---------------------------------------------------------------------
  // Assembler: source files live on H:, as in the classic.html editor.

  function assemble(sourceText, sourceName, runAfter) {
    const hostFs = getHostFs();
    const core = window.A8EAssemblerCore;
    if (!hostFs || !core) {
      log("ASM", "Assembler or HostFS unavailable", "error");
      return null;
    }
    const normalize = function (raw) {
      const text = String(raw || "").trim();
      return typeof hostFs.normalizeName === "function" ? hostFs.normalizeName(text) || "" : text.toUpperCase();
    };
    let name = normalize(sourceName) || "SOURCE.ASM";
    if (name.indexOf(".") < 0) name = normalize(name + ".ASM");
    if (!hostFs.writeFile(name, new TextEncoder().encode(sourceText))) {
      log("ASM", "Could not save " + name + " (locked or invalid name)", "error");
      return null;
    }
    const outputName = normalize(name.replace(/\.[^.]*$/, "") + ".XEX");
    const result = core.assembleToXex(sourceText, {
      sourceName: name,
      includeResolver: function (includeName) {
        const base = String(includeName || "").replace(/\\/g, "/").split("/").pop();
        const candidates = [includeName, base];
        if (base.indexOf(".") < 0) candidates.push(base + ".INC", base + ".ASM");
        for (const candidate of candidates) {
          const data = hostFs.readFile(normalize(candidate));
          if (data) return new TextDecoder().decode(data);
        }
        return null;
      },
    });
    if (!result.ok) {
      log("ASM", "Assemble failed: " + result.error, "error");
      return result;
    }
    if (!hostFs.writeFile(outputName, result.bytes)) {
      log("ASM", "Could not write " + outputName, "error");
      return result;
    }
    const runText = result.runAddr === null ? "" : " RUN=$" + hex16(result.runAddr);
    log("ASM", "Assembled " + outputName + " (" + result.bytes.length + " bytes)" + runText);
    if (runAfter) runHostXex(outputName);
    return result;
  }

  function readHostText(name) {
    const hostFs = getHostFs();
    const data = hostFs && hostFs.readFile(name);
    return data ? new TextDecoder().decode(data) : null;
  }

  // ---------------------------------------------------------------------
  // Boot.

  function installScreenEvents() {
    const canvas = state.canvas;
    canvas.addEventListener("keydown", onScreenKeyDown);
    canvas.addEventListener("keyup", onScreenKeyUp);
    canvas.addEventListener("blur", onScreenBlur);
    window.addEventListener("blur", onScreenBlur);
    canvas.addEventListener("webglcontextlost", function (e) {
      e.preventDefault();
      if (state.app) state.app.pause();
    });
    canvas.addEventListener("webglcontextrestored", function () {
      window.location.reload();
    });
    // Drops land on the deck canvas, so the target comes from the panel
    // under the pointer (see setDropResolver), not from DOM drop zones.
    document.addEventListener("dragover", function (e) {
      e.preventDefault();
      const target = resolveDropTarget(e.clientX, e.clientY);
      state.host.classList.toggle("dragOver", !!target && target.kind === "screen");
    });
    document.addEventListener("dragleave", function (e) {
      if (!e.relatedTarget) state.host.classList.remove("dragOver");
    });
    document.addEventListener("drop", function (e) {
      e.preventDefault();
      state.host.classList.remove("dragOver");
      dropFiles(Array.from(e.dataTransfer ? e.dataTransfer.files : []), e.clientX, e.clientY);
    });
    installTauriFileDropBridge();
    document.addEventListener("fullscreenchange", function () {
      state.screenRect = null;
    });
  }

  async function boot() {
    state.crtEnabled = readStorage("a8e_crt_enabled") !== "false";
    state.videoStandard =
      normalizeVideoStandard(readUrlParam("a8e_video_standard")) ||
      normalizeVideoStandard(readStorage("a8e_video_standard")) ||
      "ntsc";
    state.memoryExpansion =
      normalizeMemoryExpansion(readUrlParam("a8e_memory_expansion")) ||
      normalizeMemoryExpansion(readStorage("a8e_memory_expansion")) ||
      "130xe-128k";
    state.vbxe =
      normalizeVbxe(readUrlParam("a8e_vbxe") || readUrlParam("vbxe")) ||
      normalizeVbxe(readStorage("a8e_vbxe")) ||
      "off";
    writeStorage("a8e_vbxe", state.vbxe);
    state.renderer = String(readUrlParam("a8e_renderer") || "").toLowerCase() === "2d" ? "2d" : "auto";
    createScreen();
    try {
      state.app = await bootApp();
    } catch (err) {
      state.bootError = errorText(err, "Emulator could not start");
      log("MACHINE", state.bootError, "error");
      return;
    }
    const app = state.app;
    state.canvas.classList.toggle("crtDisabled", !state.crtEnabled);
    installScreenEvents();
    log("MACHINE", "Emulator created (" + (state.useWorker ? "worker" : "main thread") + ", " +
      state.videoStandard.toUpperCase() + ", " + state.memoryExpansion + ")");

    if (window.A8ERomLibrary && window.A8ERomLibrary.createApi) {
      romLibrary = window.A8ERomLibrary.createApi().create();
      romLibraryReady = romLibrary.init().catch(function (err) {
        log("ROM", "ROM storage unavailable: " + errorText(err, "unknown"), "warning");
      });
    }

    if (typeof app.onDiskActivity === "function") {
      app.onDiskActivity(function (activity) {
        if (!activity) return;
        const slot = activity.deviceSlot | 0;
        if (slot < 0 || slot >= DRIVE_COUNT) return;
        const operation = String(activity.operation || "access").toLowerCase();
        state.driveActivity[slot] = {
          write: operation === "write" || operation === "format",
          until: performance.now() + ACTIVITY_MS,
        };
      });
    }
    if (typeof app.onDebugStateChange === "function") {
      app.onDebugStateChange(function (debugState) {
        state.debugState = debugState;
        if (debugState && debugState.reason === "breakpoint") {
          log("DEBUG", "Breakpoint hit at $" + hex16(debugState.pc), "warning");
          refreshDebug();
        }
      });
    }
    const library = getLibrary();
    if (library && typeof library.onChange === "function") library.onChange(refreshDriveNames);

    if (window.A8EAutomation && typeof window.A8EAutomation.attach === "function") {
      window.A8EAutomation.attach({
        app: app,
        canvas: state.canvas,
        focusCanvas: focusScreen,
        updateStatus: refreshDriveNames,
      });
    }
    installPrinter(app);
    window.peek = function (address) {
      return app.readMemory(address | 0) & 0xff;
    };
    window.addEventListener("beforeunload", function () {
      if (app.dispose) app.dispose();
    });

    state.booted = true;
    setInterval(refreshDriveNames, DRIVE_POLL_MS);
    refreshQuickSnapshot();

    const serverRoms = await Promise.all([
      Util.fetchOptional("../ATARIXL.ROM"),
      Util.fetchOptional("../ATARIBAS.ROM"),
    ]);
    try {
      await romLibraryReady;
      const osLoaded = await loadRomFromServerOrStorage("os", serverRoms[0]);
      await loadRomFromServerOrStorage("basic", serverRoms[1]);
      log("ROM", "OS " + (state.romSources.os || "missing") + ", BASIC " + (state.romSources.basic || "missing"),
        osLoaded ? "info" : "warning");
      await refreshStoredRomCount();
      await initializeStartupMedia(osLoaded);
    } catch (err) {
      log("ROM", "Auto-load error: " + errorText(err, "unknown"), "error");
    }
    refreshDriveNames();
  }

  window.A8EDeckMachine = {
    NATIVE_W: NATIVE_W,
    NATIVE_H: NATIVE_H,
    DRIVE_COUNT: DRIVE_COUNT,
    MEMORY_OPTIONS: MEMORY_OPTIONS,
    state: state,
    setLogSink: setLogSink,
    log: log,
    downloadBytes: downloadBytes,
    setDropResolver: setDropResolver,
    dropFiles: dropFiles,
    hex16: hex16,
    app: function () { return state.app; },
    // Screen
    layoutScreen: layoutScreen,
    focusScreen: focusScreen,
    toggleScreenFullscreen: toggleScreenFullscreen,
    isScreenFullscreen: isScreenFullscreen,
    // Machine
    runPause: runPause,
    powerCycle: powerCycle,
    setCrtEnabled: setCrtEnabled,
    setVideoStandard: setVideoStandard,
    setMemoryExpansion: setMemoryExpansion,
    VBXE_OPTIONS: VBXE_OPTIONS,
    setVbxe: setVbxe,
    // Printer
    setPrinterModel: setPrinterModel,
    printerText: printerText,
    savePrinterPaper: savePrinterPaper,
    printPrinterPaper: printPrinterPaper,
    clearPrinterPaper: clearPrinterPaper,
    getLibrary: getLibrary,
    virtualKey: virtualKey,
    // Media
    pickRom: pickRom,
    clearStoredRoms: clearStoredRoms,
    openDisk: openDisk,
    unmountDrive: unmountDrive,
    getDriveActivity: getDriveActivity,
    // Library
    listLibraryFiles: listLibraryFiles,
    addLibraryFiles: addLibraryFiles,
    mountLibraryFile: mountLibraryFile,
    unmountLibraryFile: unmountLibraryFile,
    deleteLibraryFile: deleteLibraryFile,
    downloadLibraryFile: downloadLibraryFile,
    readLibraryBytes: readLibraryBytes,
    listLibraryFolders: listLibraryFolders,
    getLibraryFolderPath: getLibraryFolderPath,
    getLibraryFolder: getLibraryFolder,
    canRenameLibraryFolder: canRenameLibraryFolder,
    createLibraryFolder: createLibraryFolder,
    renameLibraryFolder: renameLibraryFolder,
    renameLibraryFile: renameLibraryFile,
    deleteLibraryFolder: deleteLibraryFolder,
    moveLibraryFile: moveLibraryFile,
    listLibraryTrash: listLibraryTrash,
    restoreLibraryTrash: restoreLibraryTrash,
    purgeLibraryTrash: purgeLibraryTrash,
    exportLibrary: exportLibrary,
    importLibrary: importLibrary,
    // HostFS
    listHostFiles: listHostFiles,
    uploadHostFiles: uploadHostFiles,
    downloadHostFile: downloadHostFile,
    deleteHostFile: deleteHostFile,
    runHostXex: runHostXex,
    readHostText: readHostText,
    // Assembler
    assemble: assemble,
    // Debugger
    refreshDebug: refreshDebug,
    debugStep: debugStep,
    addBreakpoint: addBreakpoint,
    setBreakpoints: setBreakpoints,
    // Snapshots
    quickSave: quickSave,
    quickLoad: quickLoad,
    exportSnapshot: exportSnapshot,
    importSnapshot: importSnapshot,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
