// Layout presets of the experimental deck page: the rectangle of every panel for each
// preset, computed from the size of the browser window. Pure code (Node and page): the
// page calls it from deck_panels.js; tests/deck_layout.test.js checks it in Node.
(function (root) {
  "use strict";

  // As the Emulation / Work / Development schemes of index.html. Each preset sets the
  // position and the visibility of every panel.
  const LAYOUT_PRESETS = {
    emulation: ["screen", "machine", "panels", "media", "telemetry"],
    work: ["screen", "machine", "panels", "media", "feed", "library", "hostfs"],
    development: ["screen", "machine", "panels", "media", "hostfs", "assembler", "debugger"],
  };
  const PRESET_NAMES = Object.keys(LAYOUT_PRESETS);

  // The smallest canvas of the deck page. It holds every panel of every preset at its
  // minimum size: in height the side column of EMULATION (MACHINE 220, MEDIA 260 and
  // TELEMETRY 340 px), in width the low row of WORK (disk library 360 and HostFS or the
  // printer 320 px). In a smaller window the page scrolls.
  const MIN_CANVAS = { w: 1210, h: 880 };

  function isPreset(name) {
    return Object.prototype.hasOwnProperty.call(LAYOUT_PRESETS, name);
  }

  // Every panel of the deck with its rectangle for the preset. visible tells if the preset
  // shows it.
  //
  // Three columns: the left one (Neon Deck tools, PANELS, SNAPSHOTS), the middle one (the
  // screen and the low row under it) and the side one (MACHINE, MEDIA and one panel under
  // them). The panels of a column never overlap and never go below the canvas.
  function defaultPanels(preset, viewW, viewH) {
    const name = isPreset(preset) ? preset : "work";
    const cw = Math.max(MIN_CANVAS.w, viewW - 44);
    const ch = Math.max(MIN_CANVAS.h, viewH - 44);
    // The screen follows the window (at least 700 px), not the canvas: in a short window
    // it stays in view and the page scrolls to the panels under it.
    const windowH = Math.max(700, viewH - 44);
    const gap = 10;
    const left = 160;
    const sideW = 330;
    const sideX = cw - sideW - 18;
    const screenW = sideX - gap - left;
    const fitH = Math.round((screenW - 12) / 1.4 + 42);
    // EMULATION gives the screen the full height; the others keep a tool row.
    const screenH = Math.min(fitH, name === "emulation" ? windowH - 40 : Math.round(windowH * 0.66));
    // The low row, at least as high as its tallest minimum (library, assembler, debugger).
    // In EMULATION the screen takes the whole height: the low-row panels (hidden there,
    // opened from PANELS) go up over the bottom of the screen to stay inside the canvas.
    const lowH = Math.max(200, ch - (28 + screenH + gap) - 12);
    const lowY = Math.min(28 + screenH + gap, ch - 12 - lowH);
    const keyboardW = Math.min(screenW - 200 - gap, 760);
    // The low row's right part (HostFS, debugger, printer) keeps its 320 px.
    const rightW = Math.max(320, screenW - Math.round(screenW * 0.55) - gap);
    const leftW = screenW - rightW - gap;
    const rightX = left + leftW + gap;
    // The side column: MACHINE, MEDIA, then the panel under them (DATA FEED, TELEMETRY,
    // REMOTE SYNC, and HostFS in DEVELOPMENT) to the bottom of the canvas. MEDIA ends
    // with the screen when it can, at most 330 px, and gets shorter (to its 260 px) to
    // leave TELEMETRY its 340 px. Outside EMULATION the other panels under MEDIA start
    // with the low row.
    const machineH = 220;
    const mediaY = 28 + machineH + gap;
    const mediaH = Math.max(260, Math.min(screenH - machineH - gap, 330, ch - 12 - 340 - gap - mediaY));
    const underMediaY = mediaY + mediaH + gap;
    const telemetryH = ch - 12 - underMediaY;
    const sideLowY = name === "emulation" ? underMediaY : Math.max(lowY, underMediaY);
    const sideLowH = ch - 12 - sideLowY;
    // The left column: Neon Deck tools (ends at y=288), PANELS, SNAPSHOTS.
    const panelsY = 298;
    const panelsH = 340;
    const snapY = panelsY + panelsH + gap;
    const snapH = Math.min(220, ch - snapY - 12);
    const panels = [
      { key: "screen", x: left, y: 28, w: screenW, h: screenH, label: "ATARI 800 XL", accent: "line", minSize: { w: 300, h: 240 } },
      { key: "machine", x: sideX, y: 28, w: sideW, h: machineH, label: "MACHINE", accent: "amber", minSize: { w: 260, h: 210 } },
      { key: "panels", x: 18, y: panelsY, w: 132, h: panelsH, label: "PANELS", accent: "amber", minSize: { w: 120, h: 330 } },
      { key: "media", x: sideX, y: 28 + machineH + gap, w: sideW, h: mediaH, label: "MEDIA", accent: "pink", minSize: { w: 260, h: 260 } },
      { key: "keyboard", x: left, y: lowY, w: keyboardW, h: lowH, label: "KEYBOARD", accent: "line", minSize: { w: 420, h: 170 } },
      { key: "joystick", x: left + keyboardW + gap, y: lowY, w: 200, h: lowH, label: "JOYSTICK", accent: "pink", minSize: { w: 180, h: 120 } },
      { key: "feed", x: sideX, y: sideLowY, w: sideW, h: sideLowH, label: "DATA FEED", accent: "line", minSize: { w: 220, h: 120 } },
      { key: "library", x: left, y: lowY, w: leftW, h: lowH, label: "DISK LIBRARY", accent: "amber", minSize: { w: 360, h: 200 } },
      // DEVELOPMENT puts H: in the side column, next to the assembler.
      name === "development"
        ? { key: "hostfs", x: sideX, y: sideLowY, w: sideW, h: sideLowH, label: "HOSTFS (H:)", accent: "amber", minSize: { w: 300, h: 160 } }
        : { key: "hostfs", x: rightX, y: lowY, w: rightW, h: lowH, label: "HOSTFS (H:)", accent: "amber", minSize: { w: 300, h: 160 } },
      { key: "assembler", x: left, y: lowY, w: leftW, h: lowH, label: "ASSEMBLER", accent: "line", minSize: { w: 320, h: 200 } },
      { key: "debugger", x: rightX, y: lowY, w: rightW, h: lowH, label: "DEBUGGER", accent: "pink", minSize: { w: 300, h: 200 } },
      { key: "snapshots", x: 18, y: snapY, w: 132, h: snapH, label: "SNAPSHOTS", accent: "amber", minSize: { w: 120, h: 160 } },
      { key: "printer", x: rightX, y: lowY, w: rightW, h: lowH, label: "PRINTER (P:)", accent: "line", minSize: { w: 320, h: 160 } },
      // EMULATION shows TELEMETRY in place of the DATA FEED.
      { key: "telemetry", x: sideX, y: underMediaY, w: sideW, h: telemetryH, label: "TELEMETRY", accent: "line", minSize: { w: 300, h: 340 } },
      { key: "remote", x: sideX, y: sideLowY, w: sideW, h: sideLowH, label: "REMOTE SYNC (WEBDAV)", accent: "pink", minSize: { w: 320, h: 230 } },
    ];
    const visible = new Set(LAYOUT_PRESETS[name]);
    for (const panel of panels) panel.visible = visible.has(panel.key);
    return panels;
  }

  const api = {
    LAYOUT_PRESETS: LAYOUT_PRESETS,
    PRESET_NAMES: PRESET_NAMES,
    MIN_CANVAS: MIN_CANVAS,
    isPreset: isPreset,
    defaultPanels: defaultPanels,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.A8EDeckLayout = api;
})(typeof window !== "undefined" ? window : this);
