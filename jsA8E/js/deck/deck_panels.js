// Neon Deck panels for the jsA8E deck page (index.html), the main view.
//
// Each panel mirrors one part of the classic.html interface. Panels draw on
// the p5 canvas and call window.A8EDeckMachine for every emulator action.
// The emulator screen is the only DOM element; the SCREEN panel positions it.
(function () {
  "use strict";

  const M = window.A8EDeckMachine;
  const W = window.A8EDeckWidgets;
  const A8EButton = W.A8EButton;
  const rgba = W.rgba;
  const textControls = [];
  const telemetryLog = new window.TelemetryLog(400);
  let screenPanel = null;
  let assemblerPanel = null;
  let libraryPanel = null;

  M.setLogSink(function (entry) {
    telemetryLog.emit(entry.source, entry.message, { level: entry.level });
  });

  function app() {
    return M.app();
  }

  function appFlag(getter) {
    const a = app();
    return !!(a && typeof a[getter] === "function" && a[getter]());
  }

  function deck() {
    return window.DeckAppMainLoop;
  }

  function isPanelVisible(key) {
    return !!deck().layoutManager && deck().isPanelVisible(key);
  }

  // A copy of the list with the items of the key moved to the end, in the same
  // order. Neon Deck draws panels and gives them clicks in list order, so the
  // last one is on top.
  function moveToEnd(list, key) {
    const rest = list.filter(function (item) { return item.key !== key; });
    const moved = list.filter(function (item) { return item.key === key; });
    return rest.concat(moved);
  }

  // A panel opened from a launcher comes to the top: presets put some panels in
  // the same place (the keyboard, the disk library and the assembler; the data
  // feed and telemetry). The order is not saved; a reload starts from the
  // preset's order.
  function bringToFront(key) {
    const d = deck();
    d.layoutManager.panelLayout = moveToEnd(d.layoutManager.panelLayout, key);
    d.panelWidgets = moveToEnd(d.panelWidgets, key);
  }

  function togglePanel(key) {
    const show = !isPanelVisible(key);
    deck().setPanelVisibility(key, show);
    if (show) bringToFront(key);
  }

  function confirmThen(title, message, action) {
    window.NeonDeck.confirm({ title: title, message: message, confirmLabel: "OK" }).then(function (ok) {
      if (ok) action();
    });
  }

  // The URL options (a8e_video_standard, a8e_no_worker...) go with the page.
  function openClassicView() {
    window.location.href = "classic.html" + window.location.search;
  }

  function button(label, opts) {
    return new A8EButton(label, opts);
  }

  function drawText(value, x, y, opts) {
    const options = opts || {};
    push();
    noStroke();
    fill(rgba(UI[options.color || "text"]));
    textSize(options.size || 10);
    textAlign(options.align || LEFT, options.valign || TOP);
    text(options.maxW ? W.fitText(value, options.maxW) : value, x, y);
    pop();
  }

  function drawLed(x, y, state, label) {
    const colors = { off: null, on: UI.amber, read: UI.amber, write: UI.pink, error: [255, 70, 70] };
    const lit = colors[state] || null;
    push();
    stroke(rgba(UI.muted, 160));
    fill(lit ? rgba(lit, 240) : rgba(UI.surface, 255));
    circle(x, y, 9);
    pop();
    if (label) drawText(label, x + 9, y, { valign: CENTER, color: "muted" });
  }

  function formatSize(bytes) {
    const n = bytes | 0;
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
    if (n >= 1024) return (n / 1024).toFixed(1) + " KB";
    return n + " B";
  }

  // -------------------------------------------------------------------
  // Base panel: owns child controls and routes every input event to them.

  class ControlPanel {
    constructor() {
      this.x = 0;
      this.y = 0;
      this.w = 1;
      this.h = 1;
      this.controls = [];
    }

    add(control) {
      this.controls.push(control);
      if (control instanceof window.DeckTextInput || control instanceof window.DeckTextArea) {
        textControls.push(control);
      }
      return control;
    }

    fitToPanel(panel) {
      this.panel = panel;
      this.x = panel.x + 10;
      this.y = panel.y + 28;
      this.w = Math.max(60, panel.w - 20);
      this.h = Math.max(40, panel.h - 38);
      this.layout();
    }

    layout() {}

    // Panels with several modes return only the controls of the active mode.
    activeControls() {
      return this.controls;
    }

    getMinPanelSize() {
      return { w: 220, h: 120 };
    }

    drawContent() {}

    // Neon Deck draws every panel frame first and every panel content after.
    // Drawing the own frame again here keeps overlapped panels opaque: each
    // panel covers the panels that come before it in the layout order.
    drawFrame() {
      const panel = this.panel;
      if (!panel) return;
      // The Neon Deck panel fill is slightly transparent: paint an opaque base.
      push();
      noStroke();
      fill(rgba(UI.bg));
      rect(panel.x, panel.y, panel.w, panel.h, 6);
      pop();
      deck().drawPanel(panel);
    }

    draw() {
      this.drawFrame();
      this.drawContent();
      const controls = this.activeControls();
      for (const control of controls) control.draw();
      for (const control of controls) {
        if (control instanceof A8EButton) control.drawTooltip();
      }
    }

    handleMousePressed(mx, my) {
      let consumed = false;
      for (const control of this.activeControls()) {
        const handler = control.handleMousePressed || control.handleMouse;
        if (handler && handler.call(control, mx, my)) consumed = true;
      }
      return consumed;
    }

    handleMouseDragged(mx, my) {
      for (const control of this.activeControls()) {
        if (control.handleMouseDragged && control.handleMouseDragged(mx, my)) return true;
      }
      return false;
    }

    handleMouseReleased() {
      for (const control of this.activeControls()) {
        if (control.handleMouseReleased) control.handleMouseReleased();
      }
    }

    handleWheel(event) {
      for (const control of this.activeControls()) {
        if (control.handleWheel && control.handleWheel(event) === false) return false;
      }
      return true;
    }

    handleKeyPressed(pressedKey, pressedKeyCode) {
      for (const control of this.activeControls()) {
        if (control.handleKeyPressed && control.handleKeyPressed(pressedKey, pressedKeyCode)) return true;
      }
      return false;
    }

    handleDomKeyDown(event) {
      for (const control of this.activeControls()) {
        if (control.handleDomKeyDown && control.handleDomKeyDown(event)) return true;
      }
      return false;
    }

    handlePasteText(value) {
      for (const control of this.activeControls()) {
        if (control.handlePasteText && control.handlePasteText(value)) return true;
      }
      return false;
    }
  }

  // -------------------------------------------------------------------
  // SCREEN: positions the DOM emulator canvas over the panel body.

  // Console keys under the display, as the classic.html console key bar:
  // the key is held while the mouse button is down.
  const CONSOLE_BAR = [
    { label: "HELP", key: "F1", code: "F1", sdl: 282 },
    { label: "START", key: "F4", code: "F4", sdl: 285 },
    { label: "SELECT", key: "F3", code: "F3", sdl: 284 },
    { label: "OPTION", key: "F2", code: "F2", sdl: 283 },
    { label: "RESET", key: "F5", code: "F5", sdl: 286 },
  ];

  class ScreenPanel extends ControlPanel {
    constructor() {
      super();
      this.rect = null;
      this.consoleKeys = CONSOLE_BAR.map((def) => this.add(button(def.label, {
        w: 46,
        h: 13,
        accent: def.label === "RESET" ? "pink" : "amber",
        onClick: function () {
          M.virtualKey(true, def, null, "consolekey:" + def.code);
          M.focusScreen();
        },
        onRelease: function () { M.virtualKey(false, def, null, "consolekey:" + def.code); },
      })));
    }

    fitToPanel(panel) {
      this.panel = panel;
      // Leave the bottom-right corner free for the Neon Deck resize handle.
      this.rect = {
        x: Math.round(panel.x + 6),
        y: Math.round(panel.y + 24),
        w: Math.max(40, Math.round(panel.w - 12)),
        h: Math.max(30, Math.round(panel.h - 42)),
      };
      this.footerY = panel.y + panel.h - 14;
      this.footerX = panel.x + 10;
      // Right-aligned, clear of the resize handle in the corner.
      let kx = panel.x + panel.w - 28 - CONSOLE_BAR.length * 50;
      for (const key of this.consoleKeys) {
        // The DOM display ends 18 px above the panel bottom.
        key.moveTo(kx, panel.y + panel.h - 17);
        kx += 50;
      }
    }

    getMinPanelSize() {
      return { w: 300, h: 240 };
    }

    // The black display area is the DOM host itself (see index.html). Neon
    // Deck draws all panel frames before all panel contents, so a fill here
    // would cover the frame of a panel placed above the screen.
    draw() {
      this.drawFrame();
      const state = M.state;
      for (let slot = 0; slot < M.DRIVE_COUNT; slot++) {
        drawLed(this.footerX + 6 + slot * 30, this.footerY, M.getDriveActivity(slot) || "off", "D" + (slot + 1));
      }
      const a = app();
      const status = state.bootError ? "ERROR: " + state.bootError
        : !a ? "STARTING" : a.isRunning() ? "RUNNING" : a.isReady() ? "PAUSED" : "NEEDS OS AND BASIC ROM";
      const vbxe = state.vbxe !== "off" ? "  VBXE " + state.vbxe.toUpperCase() : "";
      drawText(status + "  " + state.videoStandard.toUpperCase() + "  " + (state.useWorker ? "WORKER" : "MAIN THREAD") + vbxe,
        this.footerX + 250, this.footerY, { valign: CENTER, color: "muted", maxW: Math.max(40, this.consoleKeys[0].x - this.footerX - 260) });
      for (const key of this.consoleKeys) key.draw();
    }

    handleMousePressed(mx, my) {
      if (super.handleMousePressed(mx, my)) return true;
      if (!W.inside(this.rect, mx, my)) return false;
      M.focusScreen();
      return true;
    }
  }

  // Keeps the DOM screen in step with the deck: hidden with its panel,
  // hidden while a modal popup must be visible above it, and cut where a
  // panel that Neon Deck draws later (so on top) overlaps it.
  const screenSync = {
    key: "screenSync",
    draw: function (context) {
      const visible = context.isPanelVisible("screen") && !context.popupManager.isOpen();
      if (!visible || !screenPanel || !screenPanel.rect) {
        M.layoutScreen(null);
        return;
      }
      const panels = context.getLayoutManager().getDrawablePanels();
      const index = panels.findIndex(function (panel) { return panel.key === "screen"; });
      const holes = panels.slice(index + 1).map(function (panel) {
        return { x: panel.x, y: panel.y, w: panel.w, h: panel.h };
      });
      M.layoutScreen(screenPanel.rect, holes);
    },
  };

  // Clicking anywhere blurs canvas text fields that were not clicked, so
  // only one deck field takes typed keys.
  const focusGuard = {
    key: "focusGuard",
    handleMousePressed: function (mx, my) {
      for (const control of textControls) {
        if (!W.inside(control.getLayoutBounds(), mx, my)) control.focused = false;
      }
      return false;
    },
  };

  // -------------------------------------------------------------------
  // MACHINE: lifecycle, toggles, video, memory, and panel launcher.

  // -------------------------------------------------------------------
  // PANELS: layout preset and one button per optional panel.

  const LAUNCHERS = [
    ["KEYBOARD", "keyboard"], ["JOYSTICK", "joystick"], ["DISK LIBRARY", "library"],
    ["HOSTFS", "hostfs"], ["ASSEMBLER", "assembler"], ["DEBUGGER", "debugger"],
    ["SNAPSHOTS", "snapshots"], ["PRINTER", "printer"], ["REMOTE SYNC", "remote"],
    ["DATA FEED", "feed"], ["TELEMETRY", "telemetry"],
  ];

  class PanelsPanel extends ControlPanel {
    constructor() {
      super();
      this.presetSelect = this.add(new window.DeckSelect(0, 0, 100, 22, [
        { label: "EMULATION", value: "emulation" },
        { label: "WORK", value: "work" },
        { label: "DEVELOP", value: "development" },
      ], storedPreset(), { onChange: applyLayoutPreset }));
      this.launchers = LAUNCHERS.map((entry) => this.add(button(entry[0], {
        w: 100,
        h: 18,
        accent: "amber",
        tooltip: "Show or hide the " + entry[0] + " panel",
        isActive: function () { return isPanelVisible(entry[1]); },
        onClick: function () { togglePanel(entry[1]); },
      })));
    }

    getMinPanelSize() {
      return { w: 120, h: 330 };
    }

    layout() {
      const w = this.w;
      this.presetSelect.moveTo(this.x, this.y + 14);
      this.presetSelect.w = w;
      for (const b of this.launchers) b.w = w;
      W.flowButtons(this.launchers, this.x, this.y + 58, w, 4);
    }

    drawContent() {
      drawText("LAYOUT", this.x, this.y, { color: "muted" });
      drawText("SHOW / HIDE", this.x, this.y + 44, { color: "muted" });
    }
  }

  class MachinePanel extends ControlPanel {
    constructor() {
      super();
      this.runButton = this.add(button("RUN", {
        w: 70,
        getLabel: function () {
          const busy = M.state.runPauseBusy;
          if (busy) return busy === "start" ? "STARTING" : "PAUSING";
          return appFlag("isRunning") ? "PAUSE" : "RUN";
        },
        isActive: function () { return appFlag("isRunning"); },
        isDisabled: function () { return !app() || !app().isReady(); },
        tooltip: "Start or pause emulation",
        onClick: M.runPause,
      }));
      this.toggles = [
        this.add(button("POWER", { tooltip: "Full machine restart (power cycle)", onClick: M.powerCycle })),
        this.add(button("AUDIO", {
          tooltip: "Emulator audio on/off",
          isActive: function () { return appFlag("getAudioEnabled"); },
          onClick: function () { app().setAudioEnabled(!appFlag("getAudioEnabled")); },
        })),
        this.add(button("CRT", {
          tooltip: "CRT filter on/off",
          isActive: function () { return M.state.crtEnabled; },
          onClick: function () { M.setCrtEnabled(!M.state.crtEnabled); },
        })),
        this.add(button("TURBO", {
          tooltip: "CPU turbo",
          isActive: function () { return appFlag("getTurbo"); },
          onClick: function () { app().setTurbo(!appFlag("getTurbo")); },
        })),
        this.add(button("SIO TURBO", {
          w: 72,
          tooltip: "SIO turbo",
          isActive: function () { return appFlag("getSioTurbo"); },
          onClick: function () { app().setSioTurbo(!appFlag("getSioTurbo")); },
        })),
        this.add(button("OPTION@BOOT", {
          w: 86,
          tooltip: "Hold OPTION during boot (BASIC off)",
          isActive: function () { return appFlag("getOptionOnStart"); },
          onClick: function () { app().setOptionOnStart(!appFlag("getOptionOnStart")); },
        })),
        this.add(button("KEYMAP", {
          getLabel: function () {
            const a = app();
            return a && a.getKeyboardMappingMode() === "original" ? "KEYS ORIG" : "KEYS PC";
          },
          w: 72,
          tooltip: "Keyboard mapping: translated (PC) or original Atari positions",
          isActive: function () { return !!app() && app().getKeyboardMappingMode() === "translated"; },
          onClick: function () {
            const a = app();
            a.setKeyboardMappingMode(a.getKeyboardMappingMode() === "original" ? "translated" : "original");
          },
        })),
        this.add(button("FULLSCREEN", {
          w: 80,
          tooltip: "Atari display fullscreen (F11 on the display)",
          onClick: M.toggleScreenFullscreen,
        })),
        // The classic view is the other page (classic.html). It shares the library,
        // the preferences and the snapshots, but the machine starts again there.
        this.add(button("CLASSIC", {
          tooltip: "Open the classic view (the machine restarts there)",
          onClick: function () {
            confirmThen("CLASSIC VIEW", "Open the classic view? The machine restarts there.", openClassicView);
          },
        })),
      ];
      this.videoSelect = this.add(new window.DeckSelect(0, 0, 90, 22, [
        { label: "NTSC", value: "ntsc" },
        { label: "PAL", value: "pal" },
      ], M.state.videoStandard, { onChange: M.setVideoStandard }));
      this.memorySelect = this.add(new window.DeckSelect(0, 0, 130, 22, M.MEMORY_OPTIONS,
        M.state.memoryExpansion, { onChange: M.setMemoryExpansion, maxVisible: 10 }));
      // VBXE restarts the machine, as the classic.html selector does.
      this.vbxeSelect = this.add(new window.DeckSelect(0, 0, 130, 22, M.VBXE_OPTIONS,
        M.state.vbxe, { onChange: M.setVbxe, maxVisible: 9 }));
    }

    getMinPanelSize() {
      return { w: 260, h: 250 };
    }

    layout() {
      this.runButton.moveTo(this.x, this.y);
      const bottom = W.flowButtons([this.runButton].concat(this.toggles), this.x, this.y, this.w, 6);
      this.selectY = bottom + 10;
      this.videoSelect.moveTo(this.x + 44, this.selectY);
      this.memorySelect.moveTo(this.x + 44 + 90 + 54, this.selectY);
      this.vbxeY = this.selectY + 30;
      this.vbxeSelect.moveTo(this.x + 44, this.vbxeY);
      this.ledY = this.vbxeY + 38;
    }

    drawContent() {
      drawText("VIDEO", this.x, this.selectY + 11, { valign: CENTER, color: "muted" });
      drawText("MEMORY", this.x + 140, this.selectY + 11, { valign: CENTER, color: "muted" });
      const a = app();
      drawLed(this.x + 5, this.ledY, a && a.isRunning() ? "on" : "off", "RUN");
      drawLed(this.x + 60, this.ledY, a && a.hasOsRom() ? "on" : "error", "OS ROM");
      drawLed(this.x + 135, this.ledY, a && a.hasBasicRom() ? "on" : "off", "BASIC ROM");
      drawText("VBXE", this.x, this.vbxeY + 11, { valign: CENTER, color: "muted" });
      // Follow changes made elsewhere (automation API, URL), as syncVbxeUi in ui.js.
      if (!this.vbxeSelect.isOpen && this.vbxeSelect.value !== M.state.vbxe) this.vbxeSelect.value = M.state.vbxe;
    }
  }

  // -------------------------------------------------------------------
  // MEDIA: ROMs and the eight drives.

  class MediaPanel extends ControlPanel {
    constructor() {
      super();
      this.top = [
        this.add(button("OS ROM", { tooltip: "Load ATARIXL.ROM", onClick: function () { M.pickRom("os"); } })),
        this.add(button("BASIC ROM", { w: 70, tooltip: "Load ATARIBAS.ROM", onClick: function () { M.pickRom("basic"); } })),
        this.add(button("FORGET ROMS", {
          w: 84,
          tooltip: "Delete the ROMs saved in this browser",
          isDisabled: function () { return M.state.storedRomCount === 0; },
          onClick: function () {
            confirmThen("FORGET ROMS", "Delete the user ROMs saved in this browser?", M.clearStoredRoms);
          },
        })),
        this.add(button("BOOT DISK", {
          w: 76,
          accent: "pink",
          tooltip: "Open ATR/XEX/ZIP in D1: and restart",
          onClick: function () { M.openDisk(0, true); },
        })),
      ];
      this.driveRows = [];
      for (let slot = 0; slot < M.DRIVE_COUNT; slot++) {
        this.driveRows.push({
          open: this.add(button("OPEN", { w: 44, h: 18, tooltip: "Mount without restart", onClick: function () { M.openDisk(slot, false); } })),
          eject: this.add(button("EJECT", {
            w: 44,
            h: 18,
            isDisabled: function () { return !M.state.driveNames[slot]; },
            onClick: function () { M.unmountDrive(slot); },
          })),
        });
      }
    }

    getMinPanelSize() {
      return { w: 260, h: 260 };
    }

    layout() {
      const bottom = W.flowButtons(this.top, this.x, this.y, this.w, 6);
      this.rowsY = bottom + 10;
      this.rowH = Math.max(20, Math.min(26, (this.y + this.h - this.rowsY) / M.DRIVE_COUNT));
      this.driveRows.forEach((row, slot) => {
        const ry = this.rowsY + slot * this.rowH;
        row.eject.moveTo(this.x + this.w - 44, ry);
        row.open.moveTo(this.x + this.w - 94, ry);
      });
    }

    drawContent() {
      for (let slot = 0; slot < M.DRIVE_COUNT; slot++) {
        const cy = this.rowsY + slot * this.rowH + 9;
        drawLed(this.x + 5, cy, M.getDriveActivity(slot) || "off", "D" + (slot + 1) + ":");
        const name = M.state.driveNames[slot];
        drawText(name || "(empty)", this.x + 42, cy, {
          valign: CENTER,
          color: name ? "text" : "muted",
          maxW: this.w - 42 - 100,
        });
      }
    }
  }

  // -------------------------------------------------------------------
  // DISK LIBRARY: files stored in the browser and their drive mounts.

  class LibraryPanel extends ControlPanel {
    constructor() {
      super();
      this.mode = "files";
      this.folderId = "root";
      this.cutFile = null;
      this.atr = null;
      this.preview = null;
      this.buildFilesMode();
      this.buildTrashMode();
      this.buildAtrMode();
    }

    // FILES mode: the current folder, its subfolders, and its files.
    buildFilesMode() {
      this.list = this.add(new W.A8EList({
        columns: [
          { key: "name", label: "NAME", width: 5 },
          { key: "type", label: "TYPE", width: 1.2 },
          { key: "size", label: "SIZE", width: 1.6, align: "right" },
          { key: "drive", label: "DRIVE", width: 1.3 },
        ],
        emptyText: "Folder is empty. Use ADD.",
        getRowKey: function (row) { return row.kind + ":" + row.id; },
        onActivate: (row) => this.activate(row),
      }));
      this.slotSelect = this.add(new window.DeckSelect(0, 0, 54, 22,
        Array.from({ length: M.DRIVE_COUNT }, function (_, i) { return { label: "D" + (i + 1) + ":", value: i }; }),
        0, {}));
      this.nameInput = this.add(new window.DeckTextInput(0, 0, 110, 22, "", { placeholder: "NAME", maxLength: 40 }));
      const file = () => this.selectedOf("file");
      const folder = () => this.selectedOf("folder");
      const name = () => String(this.nameInput.getValue() || "").trim();
      const noFile = function () { return !file(); };
      this.fileTools = [
        this.slotSelect,
        this.add(button("ADD", { w: 40, tooltip: "Add ATR/XEX files to this folder", onClick: () => M.addLibraryFiles(this.folderId) })),
        this.add(button("MOUNT", { w: 50, isDisabled: noFile, onClick: () => M.mountLibraryFile(file(), this.slotSelect.getValue() | 0) })),
        this.add(button("UNMOUNT", {
          w: 60,
          isDisabled: function () { return !file() || file().mountedSlot < 0; },
          onClick: function () { M.unmountLibraryFile(file()); },
        })),
        this.add(button("SAVE", { w: 40, isDisabled: noFile, tooltip: "Download file", onClick: function () { M.downloadLibraryFile(file()); } })),
        this.add(button("DELETE", {
          w: 52,
          isDisabled: function () { return !file() && !folder(); },
          onClick: function () {
            const info = file();
            if (info) {
              confirmThen("DELETE", "Move " + info.name + " to the library trash?", function () { M.deleteLibraryFile(info); });
              return;
            }
            const dir = folder();
            confirmThen("DELETE", "Delete the empty folder " + dir.name + "?", function () { M.deleteLibraryFolder(dir); });
          },
        })),
        this.add(button("INSPECT", {
          w: 58,
          tooltip: "Show the files inside an ATR image",
          isDisabled: function () { return !file() || file().format !== "atr" || !window.A8EAtrInspector; },
          onClick: () => this.openAtr(file()),
        })),
        this.nameInput,
        this.add(button("NEW DIR", {
          w: 58,
          isDisabled: function () { return !name(); },
          onClick: () => {
            M.createLibraryFolder(name(), this.folderId);
            this.nameInput.setValue("");
          },
        })),
        // RENAME gives the selected disk or folder (one row is selected) the NAME field.
        this.add(button("RENAME", {
          w: 54,
          tooltip: "Rename the selected disk or folder to the NAME field",
          isDisabled: function () { return !name() || !(file() || (folder() && M.canRenameLibraryFolder())); },
          onClick: () => {
            if (file()) M.renameLibraryFile(file(), name());
            else M.renameLibraryFolder(folder(), name());
            this.nameInput.setValue("");
          },
        })),
        this.add(button("CUT", {
          w: 36,
          tooltip: "Mark the file to move it with PASTE",
          isDisabled: noFile,
          onClick: () => { this.cutFile = file(); },
        })),
        this.add(button("PASTE", {
          w: 46,
          tooltip: "Move the marked file into this folder",
          isDisabled: () => !this.cutFile || this.cutFile.folderId === this.folderId,
          onClick: () => {
            M.moveLibraryFile(this.cutFile, this.folderId);
            this.cutFile = null;
          },
        })),
        this.add(button("TRASH", { w: 46, accent: "pink", onClick: () => this.setMode("trash") })),
        this.add(button("EXPORT", { w: 52, tooltip: "Download the full library as .a8e", onClick: function () { M.exportLibrary(false); } })),
        this.add(button("WORKSPACE", { w: 72, tooltip: "Download only the mounted disks as .a8e", onClick: function () { M.exportLibrary(true); } })),
        this.add(button("IMPORT", {
          w: 52,
          tooltip: "Import an .a8e library package",
          onClick: function () {
            M.importLibrary(function (message) {
              return window.NeonDeck.confirm({ title: "IMPORT", message: message, confirmLabel: "IMPORT" });
            });
          },
        })),
      ];
      this.fileControls = this.fileTools.concat([this.list]);
    }

    // TRASH mode: deleted files, newest first.
    buildTrashMode() {
      this.trashList = this.add(new W.A8EList({
        columns: [
          { key: "name", label: "NAME", width: 5 },
          { key: "size", label: "SIZE", width: 1.6, align: "right" },
          { key: "deleted", label: "DELETED", width: 3 },
        ],
        emptyText: "Trash is empty.",
        getRowKey: function (row) { return row.entry.id; },
      }));
      const entry = () => {
        const row = this.trashList.getSelected();
        return row ? row.entry : null;
      };
      const none = function () { return !entry(); };
      this.trashTools = [
        this.add(button("BACK", { w: 44, onClick: () => this.setMode("files") })),
        this.add(button("RESTORE", { w: 60, isDisabled: none, onClick: function () { M.restoreLibraryTrash(entry()); } })),
        this.add(button("PURGE", {
          w: 48,
          accent: "pink",
          isDisabled: none,
          onClick: function () {
            const item = entry();
            confirmThen("PURGE", "Delete " + item.name + " forever?", function () { M.purgeLibraryTrash(item); });
          },
        })),
      ];
      this.trashControls = this.trashTools.concat([this.trashList]);
    }

    // ATR mode: read-only view of the DOS 2 directory of an ATR image.
    buildAtrMode() {
      this.atrList = this.add(new W.A8EList({
        columns: [
          { key: "name", label: "FILE", width: 3 },
          { key: "sectors", label: "SECTORS", width: 1.5, align: "right" },
          { key: "start", label: "START", width: 1.3, align: "right" },
          { key: "status", label: "STATUS", width: 1.6 },
        ],
        emptyText: "No files in the directory.",
        getRowKey: function (row) { return row.name + "#" + row.start; },
        onActivate: (row) => this.previewAtrEntry(row.entry),
      }));
      this.previewList = this.add(new W.A8EList({
        columns: [{ key: "text", label: "", width: 1 }],
        rowH: 13,
        emptyText: "Select a file and use VIEW.",
        getRowKey: function (row) { return row.index; },
      }));
      const entry = () => {
        const row = this.atrList.getSelected();
        return row ? row.entry : null;
      };
      const none = function () { return !entry(); };
      this.atrTools = [
        this.add(button("BACK", { w: 44, onClick: () => this.setMode("files") })),
        this.add(button("VIEW", { w: 44, isDisabled: none, onClick: () => this.previewAtrEntry(entry()) })),
        this.add(button("EXTRACT", { w: 60, isDisabled: none, tooltip: "Download the file", onClick: () => this.extractAtrEntry(entry()) })),
      ];
      this.atrControls = this.atrTools.concat([this.atrList, this.previewList]);
    }

    activeControls() {
      if (this.mode === "trash") return this.trashControls;
      if (this.mode === "atr") return this.atrControls;
      return this.fileControls;
    }

    setMode(mode) {
      this.mode = mode;
      if (mode !== "atr") {
        this.atr = null;
        this.preview = null;
      }
      this.layout();
    }

    selectedOf(kind) {
      const row = this.list.getSelected();
      return row && row.kind === kind ? row.item : null;
    }

    activate(row) {
      if (row.kind === "file") {
        M.mountLibraryFile(row.item, this.slotSelect.getValue() | 0);
        return;
      }
      this.folderId = row.kind === "up" ? row.id : row.item.id;
      this.list.clearSelection();
    }

    openAtr(info) {
      M.readLibraryBytes(info).then((bytes) => {
        this.atr = { info: info, bytes: bytes, inspection: window.A8EAtrInspector.inspect(bytes) };
        this.preview = null;
        this.atrList.clearSelection();
        this.setMode("atr");
        // An image without a known filesystem shows its raw bytes.
        if (this.atr.inspection.valid && !this.atr.inspection.filesystem) this.setPreview(hexLines(bytes));
      }).catch(function (err) {
        M.log("LIBRARY", "Cannot inspect " + info.name + ": " + (err && err.message ? err.message : err), "error");
      });
    }

    extractEntry(entry) {
      return window.A8EAtrInspector.extractFile(this.atr.bytes, this.atr.inspection, entry);
    }

    previewAtrEntry(entry) {
      try {
        const bytes = this.extractEntry(entry);
        const inspector = window.A8EAtrInspector;
        const lines = looksLikeText(entry.name, bytes) && typeof inspector.decodeAtascii === "function"
          ? inspector.decodeAtascii(bytes).split("\n")
          : hexLines(bytes);
        this.setPreview(lines);
      } catch (err) {
        M.log("LIBRARY", "Cannot read " + entry.name + ": " + (err && err.message ? err.message : err), "error");
      }
    }

    extractAtrEntry(entry) {
      try {
        M.downloadBytes(this.extractEntry(entry), entry.name || "file.bin");
      } catch (err) {
        M.log("LIBRARY", "Cannot extract " + entry.name + ": " + (err && err.message ? err.message : err), "error");
      }
    }

    setPreview(lines) {
      this.preview = lines;
      this.previewList.clearSelection();
      this.previewList.setRows(lines.map(function (line, index) { return { index: index, text: line }; }));
      this.layout();
    }

    getMinPanelSize() {
      return { w: 360, h: 200 };
    }

    layout() {
      const tools = this.mode === "trash" ? this.trashTools : this.mode === "atr" ? this.atrTools : this.fileTools;
      const bottom = W.flowButtons(tools, this.x, this.y, this.w, 6);
      // One text line under the buttons: the folder path or the ATR summary.
      this.infoY = bottom + 6;
      const listY = bottom + 22;
      const listH = this.y + this.h - listY;
      this.list.setBounds(this.x, listY, this.w, listH);
      this.trashList.setBounds(this.x, listY, this.w, listH);
      const split = this.preview ? Math.round(listH * 0.45) : listH;
      this.atrList.setBounds(this.x, listY, this.w, split);
      this.previewList.setBounds(this.x, listY + split + 6, this.w, Math.max(0, listH - split - 6));
    }

    drawContent() {
      if (this.mode === "trash") return this.drawTrash();
      if (this.mode === "atr") return this.drawAtr();
      return this.drawFiles();
    }

    drawFiles() {
      // The folder may be gone after a delete or an import.
      if (!M.getLibraryFolder(this.folderId)) this.folderId = "root";
      const folderId = this.folderId;
      const path = M.getLibraryFolderPath(folderId);
      const rows = [];
      if (path.length > 1) rows.push({ kind: "up", id: path[path.length - 2].id, name: "..", type: "DIR" });
      for (const folder of M.listLibraryFolders(folderId)) {
        rows.push({ kind: "folder", id: folder.id, item: folder, name: "[" + folder.name + "]", type: "DIR", color: "line" });
      }
      for (const info of M.listLibraryFiles()) {
        if (String(info.folderId || "root") !== folderId) continue;
        rows.push({
          kind: "file",
          id: info.id,
          item: info,
          name: info.name + (info.dirty ? " *" : ""),
          type: String(info.format || "").toUpperCase(),
          size: formatSize(info.size),
          drive: info.mountedSlot >= 0 ? "D" + (info.mountedSlot + 1) + ":" : "",
          color: info.mountedSlot >= 0 ? "amber" : null,
        });
      }
      this.list.setRows(rows);
      const where = path.map(function (p) { return p.name; }).join(" / ");
      drawText(where + (this.cutFile ? "   CUT: " + this.cutFile.name : ""), this.x, this.infoY, { color: "muted", maxW: this.w });
    }

    drawTrash() {
      this.trashList.setRows(M.listLibraryTrash().map(function (entry) {
        return {
          entry: entry,
          name: entry.name,
          size: entry.size ? formatSize(entry.size) : "",
          deleted: entry.deletedAt ? new Date(entry.deletedAt).toLocaleString() : "",
        };
      }));
      drawText("TRASH: deleted files stay here until PURGE", this.x, this.infoY, { color: "muted" });
    }

    drawAtr() {
      if (!this.atr) {
        this.setMode("files");
        return;
      }
      const inspection = this.atr.inspection;
      let info;
      if (!inspection.valid) {
        info = "INVALID ATR: " + inspection.error;
      } else {
        const header = inspection.header;
        info = (inspection.filesystem ? inspection.filesystem.name : "Unknown filesystem") + " | " +
          header.sectorSize + "-byte sectors | " + header.totalSectors + " sectors";
      }
      drawText(this.atr.info.name + ": " + info, this.x, this.infoY, { color: inspection.valid ? "muted" : "pink", maxW: this.w });
      const entries = inspection.valid && inspection.filesystem ? inspection.entries : [];
      this.atrList.setRows(entries.map(function (entry) {
        return {
          entry: entry,
          name: entry.name,
          sectors: String(entry.sectors),
          start: String(entry.startSector),
          status: entry.locked ? "LOCKED" : entry.open ? "OPEN" : "READY",
        };
      }));
    }
  }

  function looksLikeText(name, bytes) {
    if (/\.(txt|doc|lst|bas|asm|cfg)$/i.test(name || "")) return true;
    const count = Math.min(bytes.length, 4096);
    if (!count) return false;
    let printable = 0;
    for (let i = 0; i < count; i++) {
      const code = bytes[i] & 0x7f;
      if (code === 0x1b || code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code <= 0x7e)) printable++;
    }
    return printable / count >= 0.85;
  }

  function hexLines(bytes) {
    const lines = [];
    const length = Math.min(bytes.length, 4096);
    for (let offset = 0; offset < length; offset += 8) {
      const hex = [];
      let ascii = "";
      for (let i = offset; i < Math.min(offset + 8, length); i++) {
        hex.push(bytes[i].toString(16).padStart(2, "0").toUpperCase());
        ascii += bytes[i] >= 0x20 && bytes[i] <= 0x7e ? String.fromCharCode(bytes[i]) : ".";
      }
      lines.push(offset.toString(16).padStart(4, "0").toUpperCase() + "  " + hex.join(" ").padEnd(24) + "  " + ascii);
    }
    if (bytes.length > length) lines.push("... " + (bytes.length - length) + " more bytes");
    return lines;
  }

  // -------------------------------------------------------------------
  // HOSTFS: the H: device files.

  class HostFsPanel extends ControlPanel {
    constructor() {
      super();
      this.list = this.add(new W.A8EList({
        columns: [
          { key: "name", label: "NAME", width: 4 },
          { key: "size", label: "SIZE", width: 1.6, align: "right" },
          { key: "lock", label: "", width: 0.8 },
        ],
        emptyText: "H: is empty. Use UPLOAD.",
        getRowKey: function (row) { return row.name; },
      }));
      const selectedName = () => {
        const row = this.list.getSelected();
        return row ? row.name : "";
      };
      const none = function () { return !selectedName(); };
      this.tools = [
        this.add(button("UPLOAD", { w: 56, onClick: M.uploadHostFiles })),
        this.add(button("SAVE", { w: 44, isDisabled: none, tooltip: "Download file", onClick: function () { M.downloadHostFile(selectedName()); } })),
        this.add(button("DELETE", {
          w: 54,
          isDisabled: none,
          onClick: function () {
            const name = selectedName();
            confirmThen("DELETE", "Delete H:" + name + "?", function () { M.deleteHostFile(name); });
          },
        })),
        this.add(button("RUN XEX", {
          w: 60,
          accent: "pink",
          isDisabled: function () { return !/\.XEX$/i.test(selectedName()); },
          onClick: function () { M.runHostXex(selectedName()); },
        })),
        this.add(button("EDIT", {
          w: 44,
          tooltip: "Open the file in the assembler",
          isDisabled: none,
          onClick: function () {
            assemblerPanel.loadSource(selectedName());
            if (!isPanelVisible("assembler")) togglePanel("assembler");
          },
        })),
      ];
    }

    getMinPanelSize() {
      return { w: 300, h: 160 };
    }

    layout() {
      const bottom = W.flowButtons(this.tools, this.x, this.y, this.w, 6);
      this.list.setBounds(this.x, bottom + 8, this.w, this.y + this.h - bottom - 8);
    }

    drawContent() {
      this.list.setRows(M.listHostFiles().map(function (file) {
        return { name: file.name, size: formatSize(file.size), lock: file.locked ? "LOCK" : "" };
      }));
    }
  }

  // -------------------------------------------------------------------
  // ASSEMBLER: source on H:, assemble to XEX, run from D1:. The editor is a Neon Deck
  // DeckCodeEditor: 6502 colors (the runs of A8EAssemblerCore.tokenizeLine, as in
  // classic.html), the lines of the errors, breakpoints in the gutter, and a listing
  // column (address and bytes of each line).
  //
  // The gutter shows the last assembly. After an edit the source does not match it: the
  // markers and the listing go away until the next ASSEMBLE. A breakpoint belongs to a
  // source line: the next assembly finds the same line text (the nearest one, so lines
  // added or removed above it do not matter) and moves the breakpoint to its new address.

  const SAMPLE_SOURCE = [
    "; Neon Deck sample: cycles the background color.",
    "        *= $2000",
    "START   LDA $D40B      ; VCOUNT",
    "        STA $D01A      ; COLBK",
    "        JMP START",
    "        RUN START",
    "",
  ].join("\n");

  // Theme colors of the token kinds.
  const ASM_COLORS = {
    comment: "muted", string: "amber", number: "amber", label: "pink",
    mnemonic: "line", directive: "pink", register: "line",
  };
  const ASM_LISTING_CHARS = 13; // "2000 A9 01 8D": the address and the first 3 bytes.
  const ASM_LOGGED_ERRORS = 20;

  function tokenizeAsm(line) {
    const core = window.A8EAssemblerCore;
    if (!core || typeof core.tokenizeLine !== "function") return [];
    return core.tokenizeLine(line).map(function (run) {
      return { start: run.start, end: run.end, color: ASM_COLORS[run.kind] || "text" };
    });
  }

  function hex8(value) {
    return (value & 0xff).toString(16).toUpperCase().padStart(2, "0");
  }

  // The value of a number literal ($hex, %binary, 0x hex, decimal), or null.
  function asmNumberValue(word) {
    let match = /^\$([0-9A-F]+)$/i.exec(word) || /^0X([0-9A-F]+)$/i.exec(word);
    if (match) return parseInt(match[1], 16);
    match = /^%([01]+)$/.exec(word);
    if (match) return parseInt(match[1], 2);
    return /^\d+$/.test(word) ? parseInt(word, 10) : null;
  }

  // The line (from 1) of newLines with the text of oldLines[line - 1], nearest to line; 0
  // when there is none.
  function findSameLine(oldLines, newLines, line) {
    const text = oldLines[line - 1];
    for (let distance = 0; distance < newLines.length; distance += 1) {
      if (newLines[line - 1 + distance] === text) return line + distance;
      if (distance && newLines[line - 1 - distance] === text) return line - distance;
    }
    return 0;
  }

  class AssemblerPanel extends ControlPanel {
    constructor() {
      super();
      this.nameInput = this.add(new window.DeckTextInput(0, 0, 140, 22, "SOURCE.ASM", { placeholder: "NAME.ASM", maxLength: 32 }));
      this.findInput = this.add(new window.DeckTextInput(0, 0, 90, 22, "", {
        placeholder: "FIND",
        maxLength: 40,
        onSubmit: (value) => this.find(value),
      }));
      this.built = null;
      this.errors = [];
      this.errorIndex = 0;
      this.listing = false;
      this.debugLine = 0;
      this.debugPc = -1;
      this.editor = this.add(new window.DeckCodeEditor(0, 0, 200, 100, SAMPLE_SOURCE, {
        textSize: 11,
        lineHeight: 14,
        tabStops: [9, 17],
        maxLength: 200000,
        tokenize: tokenizeAsm,
        gutterText: (line) => this.listingText(line),
        hoverText: (word) => this.hoverText(word.word),
        onGutterClick: (line) => this.toggleBreakpoint(line),
        onWordClick: (info) => this.goToLabel(info.word.word),
      }));
      this.tools = [
        this.add(button("LOAD", { w: 44, tooltip: "Load the named file from H:", onClick: () => this.loadSource(this.nameInput.getValue()) })),
        this.add(button("ASSEMBLE", { w: 70, onClick: () => this.build(false) })),
        this.add(button("RUN", { w: 44, accent: "pink", tooltip: "Save, assemble, and run from D1:", onClick: () => this.build(true) })),
        this.add(button("LIST", {
          w: 40,
          tooltip: "Show the address and the bytes of each line (after ASSEMBLE)",
          isActive: () => this.listing,
          onClick: () => this.setListing(!this.listing),
        })),
        this.add(button("ERR >", {
          w: 46,
          tooltip: "Go to the next error",
          isDisabled: () => !this.errors.length,
          onClick: () => this.showError(this.errorIndex + 1),
        })),
      ];
      this.status = "";
    }

    getMinPanelSize() {
      return { w: 320, h: 200 };
    }

    loadSource(name) {
      const textValue = M.readHostText(name);
      if (textValue === null) {
        M.log("ASM", "Could not read H:" + name, "warning");
        return;
      }
      this.nameInput.setValue(name);
      this.editor.setValue(textValue, { emitChange: false });
      this.editor.goToLine(1);
      this.built = null;
      this.setErrors([]);
      this.updateEditorMarks();
      M.log("ASM", "Loaded H:" + name);
    }

    build(runAfter) {
      const result = M.assemble(this.editor.getValue(), this.nameInput.getValue(), runAfter);
      if (!result) return;
      if (!result.ok) {
        this.setErrors(result.errors || [{ lineNo: null, message: result.error }]);
        this.updateEditorMarks();
        return;
      }
      this.moveBreakpoints(result);
      this.built = {
        lines: this.editor.getValue().split("\n"),
        value: this.editor.getValue(),
        lineAddressMap: result.lineAddressMap || {},
        addressLineMap: result.addressLineMap || {},
        lineBytesMap: result.lineBytesMap || {},
        symbols: result.symbols || {},
      };
      this.setErrors([]);
      this.status = "OK " + result.bytes.length + " bytes";
      this.updateEditorMarks();
    }

    // The errors of the last assembly: their lines are highlighted, the first one is
    // shown, and the DATA FEED lists them.
    setErrors(errors) {
      this.errors = errors.map(function (entry) {
        return { lineNo: entry && entry.lineNo > 0 ? entry.lineNo : 0, message: String((entry && entry.message) || entry || "") };
      });
      this.errorIndex = 0;
      if (!this.errors.length) {
        this.status = "";
        return;
      }
      if (this.errors.length > 1) {
        for (const entry of this.errors.slice(0, ASM_LOGGED_ERRORS)) M.log("ASM", entry.message, "error");
        if (this.errors.length > ASM_LOGGED_ERRORS) {
          M.log("ASM", "... " + (this.errors.length - ASM_LOGGED_ERRORS) + " more errors", "error");
        }
      }
      this.showError(0);
    }

    showError(index) {
      if (!this.errors.length) return;
      this.errorIndex = index % this.errors.length;
      const entry = this.errors[this.errorIndex];
      const count = this.errors.length > 1 ? " (" + (this.errorIndex + 1) + "/" + this.errors.length + ")" : "";
      this.status = "ERROR " + entry.message + count;
      if (entry.lineNo) this.editor.goToLine(entry.lineNo);
    }

    isBuildCurrent() {
      return !!this.built && this.built.value === this.editor.getValue();
    }

    listingText(line) {
      if (!this.isBuildCurrent()) return "";
      const address = this.built.lineAddressMap[line];
      if (address === undefined) return "";
      const bytes = (this.built.lineBytesMap[line] || []).slice(0, 3).map(hex8).join(" ");
      return M.hex16(address) + " " + bytes;
    }

    setListing(on) {
      this.listing = on;
      this.editor.gutterTextWidth = on ? ASM_LISTING_CHARS : 0;
      if (on && !this.isBuildCurrent()) M.log("ASM", "The listing shows after ASSEMBLE", "info");
    }

    toggleBreakpoint(line) {
      if (!this.isBuildCurrent()) {
        M.log("ASM", this.built ? "The source changed: ASSEMBLE again to set a breakpoint" : "ASSEMBLE first to set a breakpoint", "warning");
        return;
      }
      const address = this.built.lineAddressMap[line];
      if (address === undefined) {
        M.log("ASM", "Line " + line + " has no code", "warning");
        return;
      }
      const list = M.state.breakpoints;
      if (list.indexOf(address) >= 0) {
        M.setBreakpoints(list.filter(function (a) { return a !== address; }));
        M.log("DEBUG", "Breakpoint $" + M.hex16(address) + " removed (line " + line + ")");
      } else {
        M.setBreakpoints(list.concat([address]));
        M.log("DEBUG", "Breakpoint $" + M.hex16(address) + " (line " + line + ")");
      }
    }

    // A breakpoint on a line of the last assembly goes to the new address of the same line
    // text, or away when that line is gone or has no code now. Other breakpoints (set by
    // address in DEBUGGER) stay.
    moveBreakpoints(result) {
      if (!this.built) return;
      const newLines = this.editor.getValue().split("\n");
      const newAddresses = result.lineAddressMap || {};
      const next = [];
      for (const address of M.state.breakpoints) {
        const line = this.built.addressLineMap[address];
        if (line === undefined) {
          next.push(address);
          continue;
        }
        const moved = findSameLine(this.built.lines, newLines, line);
        if (moved && newAddresses[moved] !== undefined) next.push(newAddresses[moved]);
        else M.log("DEBUG", "Breakpoint $" + M.hex16(address) + " removed: its line changed", "warning");
      }
      const same = next.length === M.state.breakpoints.length &&
        next.every(function (a, i) { return a === M.state.breakpoints[i]; });
      if (!same) M.setBreakpoints(next);
    }

    hoverText(word) {
      const upper = word.toUpperCase();
      const symbols = this.built ? this.built.symbols : {};
      if (Object.prototype.hasOwnProperty.call(symbols, upper)) {
        const value = symbols[upper];
        return upper + " = $" + (value > 0xff ? M.hex16(value) : hex8(value)) + " (" + value + ")";
      }
      const value = asmNumberValue(word);
      if (value === null || value > 0xffffff) return "";
      return "$" + value.toString(16).toUpperCase() + " = " + value + " = %" + value.toString(2);
    }

    // Ctrl+click on a word: goes to the line where the label is defined (a label in
    // column 1, or a word with a colon).
    goToLabel(word) {
      const wanted = word.replace(/:$/, "").toUpperCase();
      const count = this.editor.getLineCount();
      for (let line = 1; line <= count; line += 1) {
        const text = this.editor.getLineText(line);
        const match = /^([A-Za-z_.@][\w.@]*):?(?=\s|=|$)/.exec(text) || /^\s*([A-Za-z_.@][\w.@]*):/.exec(text);
        if (match && match[1].toUpperCase() === wanted) {
          this.editor.goToLine(line);
          return;
        }
      }
      M.log("ASM", "No label " + wanted + " in this source", "info");
    }

    find(query) {
      if (!query) return;
      if (!this.editor.find(query)) M.log("ASM", "Not found: " + query, "info");
    }

    // Ctrl+F in the editor goes to the FIND field (with the selected word). Enter in the
    // field finds the next match; F3 in the editor does the same.
    handleDomKeyDown(event) {
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && (event.key || "").toLowerCase() === "f" && (this.editor.focused || this.findInput.focused)) {
        const selected = this.editor.getSelectedText();
        if (selected && selected.indexOf("\n") < 0) this.findInput.setValue(selected);
        this.editor.focused = false;
        this.findInput.focused = true;
        return true;
      }
      return super.handleDomKeyDown(event);
    }

    // The gutter follows the last assembly and the machine: breakpoint markers, the
    // error lines, and the line of the PC while the machine is paused.
    updateEditorMarks() {
      const editor = this.editor;
      const current = this.isBuildCurrent();
      editor.clearLineMarkers();
      editor.clearLineHighlights();
      for (const entry of this.errors) {
        if (entry.lineNo) editor.setLineHighlight(entry.lineNo, "pink");
      }
      if (!current) {
        this.debugPc = -1;
        return;
      }
      for (const address of M.state.breakpoints) {
        const line = this.built.addressLineMap[address];
        if (line !== undefined) editor.setLineMarker(line, "pink");
      }
      const debugState = M.state.debugState;
      const paused = !!M.state.app && !M.state.app.isRunning();
      const line = paused && debugState ? this.built.addressLineMap[debugState.pc] : undefined;
      if (line === undefined) {
        this.debugPc = -1;
        return;
      }
      editor.setLineHighlight(line, "line");
      if (debugState.pc !== this.debugPc) {
        this.debugPc = debugState.pc;
        editor.goToLine(line);
      }
    }

    layout() {
      this.nameInput.moveTo(this.x, this.y);
      const toolsBottom = W.flowButtons(this.tools, this.x + 150, this.y, this.w - 150 - 96, 6);
      this.findInput.moveTo(this.x + this.w - 90, this.y);
      const top = Math.max(this.y + 24, toolsBottom) + 6;
      this.editor.moveTo(this.x, top);
      this.editor.w = this.w;
      this.editor.h = Math.max(60, this.y + this.h - 18 - top);
    }

    drawContent() {
      this.updateEditorMarks();
      drawText(this.status, this.x, this.y + this.h - 12, {
        color: this.status.startsWith("ERROR") ? "pink" : "muted",
        maxW: this.w,
      });
    }
  }

  // -------------------------------------------------------------------
  // DEBUGGER: registers, disassembly, stepping, and breakpoints.

  class DebuggerPanel extends ControlPanel {
    constructor() {
      super();
      this.tools = [
        this.add(button("PAUSE", {
          w: 50,
          getLabel: function () { return appFlag("isRunning") ? "PAUSE" : "CONT"; },
          tooltip: "Pause or continue",
          isDisabled: function () { return !app() || !app().isReady(); },
          onClick: M.runPause,
        })),
        this.add(button("STEP", { w: 44, onClick: function () { M.debugStep("into"); } })),
        this.add(button("OVER", { w: 44, tooltip: "Step over", onClick: function () { M.debugStep("over"); } })),
      ];
      this.bpInput = this.add(new window.DeckTextInput(0, 0, 64, 22, "", {
        placeholder: "$ADDR",
        maxLength: 5,
        onSubmit: (value) => this.addBreakpoint(value),
      }));
      this.bpTools = [
        this.add(button("ADD BP", { w: 54, onClick: () => this.addBreakpoint(this.bpInput.getValue()) })),
        this.add(button("CLEAR", { w: 48, onClick: function () { M.setBreakpoints([]); } })),
      ];
      this.lastRefresh = 0;
    }

    addBreakpoint(value) {
      if (M.addBreakpoint(value)) this.bpInput.setValue("");
    }

    getMinPanelSize() {
      return { w: 300, h: 200 };
    }

    layout() {
      const bottom = W.flowButtons(this.tools, this.x, this.y, this.w, 6);
      this.bpInput.moveTo(this.x, bottom + 6);
      W.flowButtons(this.bpTools, this.x + 72, bottom + 6, this.w - 72, 6);
      this.infoY = bottom + 36;
    }

    drawContent() {
      // Refresh while visible: often when paused, slowly while running.
      const now = performance.now();
      const interval = appFlag("isRunning") ? 500 : 150;
      if (now - this.lastRefresh > interval) {
        this.lastRefresh = now;
        M.refreshDebug();
      }
      const s = M.state.debugState;
      const hex8 = function (v) { return (v & 0xff).toString(16).toUpperCase().padStart(2, "0"); };
      let y = this.infoY;
      if (s) {
        const flags = "NV-BDIZC".split("").map(function (f, i) {
          return s.p & (0x80 >> i) ? f : ".";
        }).join("");
        drawText("PC $" + M.hex16(s.pc) + "  A $" + hex8(s.a) + "  X $" + hex8(s.x) + "  Y $" + hex8(s.y) +
          "  SP $" + hex8(s.sp) + "  P " + flags, this.x, y, { maxW: this.w });
        y += 14;
        drawText("CYCLES " + s.cycleCounter + "  INSTR " + s.instructionCounter, this.x, y, { color: "muted", maxW: this.w });
        y += 16;
      }
      const bps = M.state.breakpoints.map(function (a) { return "$" + M.hex16(a); }).join(" ");
      drawText("BREAKPOINTS " + (bps || "none"), this.x, y, { color: "muted", maxW: this.w });
      y += 16;
      const lineH = 13;
      for (const ins of M.state.disassembly) {
        if (y + lineH > this.y + this.h) break;
        const bytes = ins.bytes.map(hex8).join(" ").padEnd(9, " ");
        drawText((ins.current ? "> " : "  ") + "$" + M.hex16(ins.address) + "  " + bytes + "  " + ins.text,
          this.x, y, { color: ins.current ? "amber" : "text", maxW: this.w });
        y += lineH;
      }
    }
  }

  // -------------------------------------------------------------------
  // SNAPSHOTS: quick slot shared with classic.html, export, and import.

  // The panel is narrow (112 px of content in the left column) and short (122 px at its
  // minimum height): the buttons are in a 2 x 2 grid and the text is in short lines.
  const SNAPSHOT_BUTTON_H = 22;
  const SNAPSHOT_GAP = 5;
  const SNAPSHOT_LINE_H = 13;

  class SnapshotPanel extends ControlPanel {
    constructor() {
      super();
      this.LINE_H = SNAPSHOT_LINE_H;
      this.tools = [
        this.add(button("SAVE", { h: SNAPSHOT_BUTTON_H, tooltip: "Save the machine in the quick slot", onClick: M.quickSave })),
        this.add(button("LOAD", {
          h: SNAPSHOT_BUTTON_H,
          tooltip: "Restore the machine from the quick slot",
          isDisabled: function () { return !M.state.quickSnapshot; },
          onClick: M.quickLoad,
        })),
        this.add(button("EXPORT", { h: SNAPSHOT_BUTTON_H, onClick: M.exportSnapshot })),
        this.add(button("IMPORT", { h: SNAPSHOT_BUTTON_H, onClick: M.importSnapshot })),
      ];
    }

    getMinPanelSize() {
      return { w: 120, h: 160 };
    }

    layout() {
      const bw = Math.floor((this.w - SNAPSHOT_GAP) / 2);
      this.tools.forEach((b, i) => {
        b.w = bw;
        b.moveTo(this.x + (i % 2) * (bw + SNAPSHOT_GAP), this.y + Math.floor(i / 2) * (SNAPSHOT_BUTTON_H + SNAPSHOT_GAP));
      });
      this.textY = this.y + 2 * (SNAPSHOT_BUTTON_H + SNAPSHOT_GAP) + 3;
    }

    // The quick slot in short lines: its state, then the date and the size of the snapshot.
    textLines() {
      const entry = M.state.quickSnapshot;
      if (!entry) return ["Quick slot: empty"];
      return [
        "Quick slot:",
        new Date(entry.savedAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }),
        formatSize(entry.byteLength),
      ];
    }

    drawContent() {
      const colors = ["muted", "text", "muted"];
      this.textLines().forEach((value, i) => {
        drawText(value, this.x, this.textY + i * SNAPSHOT_LINE_H, { color: colors[i], maxW: this.w });
      });
    }
  }

  // -------------------------------------------------------------------
  // Simple wrappers for the keyboard, joystick, and DATA FEED panels.

  class WidgetPanel extends ControlPanel {
    constructor(widget) {
      super();
      this.widget = this.add(widget);
    }

    fitToPanel(panel) {
      this.panel = panel;
      this.widget.fitToPanel(panel);
    }

    getMinPanelSize() {
      return this.widget.getMinPanelSize ? this.widget.getMinPanelSize() : { w: 200, h: 120 };
    }
  }

  class FeedPanel extends WidgetPanel {
    constructor() {
      super(new window.LogWidget(telemetryLog));
    }

    handleMousePressed(mx, my) {
      return this.widget.box.handleMousePressed(mx, my);
    }

    handleMouseDragged(mx, my) {
      return this.widget.box.handleMouseDragged(mx, my);
    }

    handleMouseReleased() {
      this.widget.box.handleMouseRelease();
    }

    handleWheel(event) {
      if (!W.inside(this.widget.box, mouseX, mouseY)) return true;
      this.widget.box.handleWheel(event);
      return false;
    }
  }

  // -------------------------------------------------------------------
  // Default layout: computed once from the window size; the user can move,
  // resize, show, and hide panels, and Neon Deck saves the result.

  // -------------------------------------------------------------------
  // PRINTER: the paper of the emulated P: printer (1025, 1029 or 820).

  class PrinterPanel extends ControlPanel {
    constructor() {
      super();
      this.modelSelect = this.add(new window.DeckSelect(0, 0, 124, 22, [
        { label: "1025 (80 COL)", value: "1025" },
        { label: "1029 (GRAPHICS)", value: "1029" },
        { label: "820 (40 COL)", value: "820" },
      ], M.state.printerModel, { onChange: M.setPrinterModel }));
      const empty = function () { return !M.state.printerPaper || !M.printerText(); };
      this.tools = [
        this.modelSelect,
        this.add(button(".TXT", { w: 40, isDisabled: empty, tooltip: "Save the paper as a text file", onClick: function () { M.savePrinterPaper("text"); } })),
        this.add(button(".HTML", { w: 46, isDisabled: empty, tooltip: "Save the paper as an HTML page", onClick: function () { M.savePrinterPaper("html"); } })),
        this.add(button("PRINT", { w: 44, isDisabled: empty, tooltip: "Print to paper or PDF", onClick: M.printPrinterPaper })),
        this.add(button("CLEAR", {
          w: 46,
          accent: "pink",
          isDisabled: empty,
          tooltip: "Tear off the paper",
          onClick: function () { confirmThen("CLEAR", "Tear off the printed paper?", M.clearPrinterPaper); },
        })),
      ];
      this.paper = this.add(new W.A8EList({
        columns: [{ key: "text", label: "", width: 1 }],
        rowH: 13,
        mono: true,
        emptyText: "No output yet. LPRINT or any P: write prints here.",
        getRowKey: function (row) { return row.index; },
      }));
      this.version = -1;
      this.lineCount = 0;
    }

    getMinPanelSize() {
      return { w: 320, h: 160 };
    }

    layout() {
      const bottom = W.flowButtons(this.tools, this.x, this.y, this.w, 6);
      this.infoY = bottom + 6;
      this.paper.setBounds(this.x, bottom + 22, this.w, this.y + this.h - bottom - 22);
    }

    drawContent() {
      // The stored model is read after boot, when this panel already exists.
      if (!this.modelSelect.isOpen && this.modelSelect.value !== M.state.printerModel) {
        this.modelSelect.value = M.state.printerModel;
      }
      if (this.version !== M.state.printerVersion) {
        this.version = M.state.printerVersion;
        const textValue = M.printerText();
        const lines = textValue ? textValue.replace(/\n$/, "").split("\n") : [];
        this.lineCount = lines.length;
        this.paper.setRows(lines.map(function (line, index) { return { index: index, text: line }; }));
        this.paper.scrollToEnd();
      }
      drawText(M.state.printerPaper ? this.lineCount + " LINES" : "PRINTER UNAVAILABLE", this.x, this.infoY, { color: "muted" });
    }
  }

  // -------------------------------------------------------------------
  // REMOTE SYNC: WebDAV workspace or library sync (deck_remote.js).

  const REMOTE_LEDS = { off: "off", busy: "read", pending: "write", on: "on", error: "error" };

  class RemotePanel extends ControlPanel {
    constructor() {
      super();
      const R = window.A8EDeckRemote;
      const settings = R.getSettings();
      this.urlInput = this.add(new window.DeckTextInput(0, 0, 200, 22, settings.url, {
        placeholder: "https://server/remote.php/dav/files/USER/A8E/",
        maxLength: 300,
      }));
      this.userInput = this.add(new window.DeckTextInput(0, 0, 120, 22, settings.user, { placeholder: "USER", maxLength: 120 }));
      this.passInput = this.add(new W.PasswordInput(0, 0, 120, 22, "", { placeholder: "APP PASSWORD", maxLength: 200 }));
      this.scopeSelect = this.add(new window.DeckSelect(0, 0, 150, 22, [
        { label: "MOUNTED DISKS", value: "workspace" },
        { label: "WHOLE LIBRARY", value: "library" },
      ], settings.scope, {}));
      this.rememberBox = this.add(new window.DeckCheckbox(0, 0, "REMEMBER PASSWORD", settings.remember, { w: 140 }));
      this.autoBox = this.add(new window.DeckCheckbox(0, 0, "AUTO SYNC", settings.auto, { w: 90 }));
      const busy = function () { return R.isRunning(); };
      this.tools = [
        this.add(button("CONNECT", {
          w: 62,
          accent: "pink",
          isDisabled: busy,
          tooltip: "Test the WebDAV folder and start the first sync",
          onClick: () => this.connect(),
        })),
        this.add(button("SYNC", {
          w: 44,
          isDisabled: function () { return !R.isConnected() || busy(); },
          onClick: function () { R.runSync(); },
        })),
        this.add(button("CLEAN UP", {
          w: 62,
          tooltip: "Delete unused remote files older than 7 days",
          isDisabled: function () { return !R.canCleanup(); },
          onClick: function () {
            confirmThen("CLEAN UP", "Delete remote files that no library entry references (only files older than 7 days)? The local library is not changed.", R.cleanup);
          },
        })),
        this.add(button("FORGET", {
          w: 54,
          isDisabled: busy,
          tooltip: "Disconnect and remove the stored settings",
          onClick: () => {
            confirmThen("FORGET", "Disconnect and remove the stored remote settings?", () => {
              R.forget();
              this.urlInput.setValue("");
              this.userInput.setValue("");
              this.passInput.setValue("");
            });
          },
        })),
      ];
    }

    connect() {
      const R = window.A8EDeckRemote;
      R.connect({
        url: this.urlInput.getValue(),
        user: String(this.userInput.getValue() || "").trim(),
        pass: this.passInput.getValue(),
        scope: this.scopeSelect.getValue(),
        auto: this.autoBox.isChecked(),
        remember: this.rememberBox.isChecked(),
      }).then((ok) => {
        if (ok) this.passInput.setValue("");
      });
    }

    getMinPanelSize() {
      return { w: 320, h: 230 };
    }

    layout() {
      const x = this.x;
      const w = this.w;
      this.urlInput.moveTo(x + 40, this.y);
      this.urlInput.w = w - 40;
      const half = Math.floor((w - 46) / 2);
      this.userInput.moveTo(x + 40, this.y + 28);
      this.userInput.w = half;
      this.passInput.moveTo(x + 46 + half, this.y + 28);
      this.passInput.w = w - 46 - half;
      this.scopeSelect.moveTo(x + 40, this.y + 56);
      this.rememberBox.moveTo(x, this.y + 84);
      this.autoBox.moveTo(x + 150, this.y + 84);
      const bottom = W.flowButtons(this.tools, x, this.y + 112, w, 6);
      this.ledY = bottom + 16;
      this.statusY = bottom + 30;
    }

    drawContent() {
      const R = window.A8EDeckRemote;
      drawText("URL", this.x, this.y + 11, { valign: CENTER, color: "muted" });
      drawText("LOGIN", this.x, this.y + 39, { valign: CENTER, color: "muted" });
      drawText("SYNC", this.x, this.y + 67, { valign: CENTER, color: "muted" });
      if (!R.isAvailable()) {
        drawText("Remote sync scripts are not loaded.", this.x, this.ledY, { valign: CENTER, color: "pink" });
        return;
      }
      const view = R.describe();
      drawLed(this.x + 5, this.ledY, REMOTE_LEDS[view.led] || "off", "");
      drawText(view.label, this.x + 16, this.ledY, { valign: CENTER, maxW: this.w - 16 });
      drawText(R.getStatus(), this.x, this.statusY, { color: "muted", maxW: this.w });
    }
  }

  // -------------------------------------------------------------------
  // TELEMETRY: live machine values on Neon Deck gauges. Display only.

  function hex(value, digits) {
    return "$" + (value >>> 0).toString(16).toUpperCase().padStart(digits, "0");
  }

  function kb(bytes) {
    return (bytes / 1024).toFixed(1) + "K";
  }

  // The heap limit can pass 2 GB, so no "| 0" here (see formatSize).
  function mb(bytes) {
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  // Speed history, 0-200 % of the real clock, with the 100 % line dashed.
  function drawSpeedTrace(history, x, y, w, h, online) {
    const yOf = function (pct) {
      return y + h - 2 - (Math.min(200, Math.max(0, pct)) / 200) * (h - 4);
    };
    push();
    noStroke();
    fill(rgba(UI.field, 235));
    rect(x, y, w, h, 4);
    stroke(rgba(UI.line, 26));
    strokeWeight(1);
    for (let i = 1; i < 12; i++) line(x + (w * i) / 12, y + 2, x + (w * i) / 12, y + h - 2);
    for (let i = 1; i < 4; i++) line(x + 2, y + (h * i) / 4, x + w - 2, y + (h * i) / 4);
    stroke(rgba(UI.amber, 140));
    for (let dx = 2; dx < w - 2; dx += 8) line(x + dx, yOf(100), x + Math.min(w - 2, dx + 4), yOf(100));
    noStroke();
    fill(rgba(UI.muted));
    textSize(9);
    textAlign(LEFT, TOP);
    text("SPEED % / 30 S", x + 4, y + 3);
    if (!online || history.length < 2) {
      if (Math.floor(frameCount / 15) % 2 === 0) {
        fill(rgba(UI.pink));
        textSize(12);
        textAlign(CENTER, CENTER);
        text(online ? "SYNCING" : "NO SIGNAL", x + w / 2, y + h / 2);
      }
      pop();
      return;
    }
    const step = (w - 4) / (window.A8EDeckTelemetry.HISTORY - 1);
    const x0 = x + w - 2 - (history.length - 1) * step;
    noStroke();
    fill(rgba(UI.line, 36));
    beginShape();
    vertex(x0, y + h - 2);
    history.forEach(function (pct, i) { vertex(x0 + i * step, yOf(pct)); });
    vertex(x + w - 2, y + h - 2);
    endShape(CLOSE);
    noFill();
    for (const pass of [[6, 50], [1.5, 255]]) {
      stroke(rgba(UI.line, pass[1]));
      strokeWeight(pass[0]);
      beginShape();
      history.forEach(function (pct, i) { vertex(x0 + i * step, yOf(pct)); });
      endShape();
    }
    noStroke();
    fill(rgba(UI.pink));
    circle(x + w - 2, yOf(history[history.length - 1]), 6);
    pop();
  }

  class TelemetryPanel extends ControlPanel {
    constructor() {
      super();
      const Dial = window.DeckNeedleDial;
      const Bar = window.DeckProgressBar;
      // Pink: slow, line: real speed, amber: turbo.
      const speedZones = [{ limit: 0.45, color: "pink" }, { limit: 0.55, color: "line" }, { limit: 1, color: "amber" }];
      this.speedDial = this.add(new Dial(0, 0, 150, 88, 0, { min: 0, max: 200, label: "SPEED %", zones: speedZones }));
      this.clockDial = this.add(new Dial(0, 0, 150, 88, 0, { min: 0, max: 4, decimals: 2, label: "CPU MHZ", zones: speedZones }));
      const freeZones = [{ limit: 0.15, color: "pink" }, { limit: 0.4, color: "amber" }, { limit: 1, color: "line" }];
      const usedZones = [{ limit: 0.6, color: "line" }, { limit: 0.85, color: "amber" }, { limit: 1, color: "pink" }];
      const barOpts = function (zones) { return { min: 0, max: 1, showValue: false, zones: zones }; };
      this.bars = [
        this.add(new Bar(0, 0, 100, 6, 0, barOpts(freeZones))),
        this.add(new Bar(0, 0, 100, 6, 0, barOpts(freeZones))),
        this.add(new Bar(0, 0, 100, 6, 0, barOpts(usedZones))),
      ];
      this.barText = ["", "", ""];
      const Led = window.DeckLedIndicator;
      this.leds = ["RUN", "TURBO", "AUDIO", "BASIC", "VBXE", "ATTRACT"].map((label) => {
        return this.add(new Led(0, 0, 12, { label: label, pulse: label === "ATTRACT" }));
      });
    }

    getMinPanelSize() {
      return { w: 300, h: 340 };
    }

    // Fixed rows: dials 88, readout 18, bars 3 x 28, LEDs 34, registers 28.
    layout() {
      const x = this.x;
      const w = this.w;
      const half = Math.floor(w / 2);
      this.speedDial.moveTo(x, this.y);
      this.speedDial.w = half;
      this.clockDial.moveTo(x + half, this.y);
      this.clockDial.w = w - half;
      this.readoutY = this.y + 92;
      this.traceY = this.y + 110;
      this.traceH = Math.max(32, this.h - 110 - 84 - 34 - 28 - 12);
      const barsY = this.traceY + this.traceH + 8;
      this.barY = this.bars.map((bar, i) => {
        const rowY = barsY + i * 28;
        bar.moveTo(x + 4, rowY + 14);
        bar.w = w - 8;
        return rowY;
      });
      const ledY = barsY + 84;
      const slot = w / this.leds.length;
      this.leds.forEach((led, i) => led.moveTo(Math.round(x + slot * i + slot / 2 - 6), ledY));
      this.regsY = ledY + 34;
    }

    update(data) {
      const a = app();
      this.speedDial.setValue(data.online ? data.speedPct : 0);
      this.clockDial.setValue(data.online ? data.mhz : 0);
      const ratio = function (part, whole) { return whole > 0 ? part / whole : 0; };
      this.bars[0].setValue(ratio(data.osFree, data.osTotal));
      this.barText[0] = "OS FREE  " + kb(data.osFree) + " / " + kb(data.osTotal);
      const basicOn = data.basicFree >= 0;
      this.bars[1].setValue(basicOn ? ratio(data.basicFree, data.osTotal) : 0);
      this.barText[1] = basicOn ? "BASIC FREE  " + kb(data.basicFree) : "BASIC FREE  ROM OFF";
      const heap = data.heap;
      this.bars[2].setValue(heap ? ratio(heap.used, heap.limit) : 0);
      this.barText[2] = heap ? "HOST JS HEAP  " + mb(heap.used) + " / " + mb(heap.limit) : "HOST JS HEAP  N/A";
      const flags = [
        appFlag("isRunning") ? 1 : 0,
        appFlag("getTurbo") ? 2 : 0,
        appFlag("getAudioEnabled") ? 1 : 0,
        basicOn ? 1 : 0,
        M.state.vbxe !== "off" ? 2 : 0,
        data.attract ? 3 : 0,
      ];
      this.leds.forEach((led, i) => led.setValue(a && data.online ? flags[i] : 0));
    }

    drawContent() {
      const data = window.A8EDeckTelemetry.sample();
      this.update(data);
      const readout = data.online
        ? data.standard.toUpperCase() + "  " + data.vbiHz.toFixed(1) + " VBI/S  " + data.mips.toFixed(2) + " MIPS  DECK " + Math.round(frameRate()) + " FPS"
        : "MACHINE OFFLINE";
      drawText(readout, this.x + this.w / 2, this.readoutY, { align: CENTER, color: data.online ? "line" : "pink", maxW: this.w });
      drawSpeedTrace(data.history, this.x, this.traceY, this.w, this.traceH, data.online);
      this.barY.forEach((rowY, i) => drawText(this.barText[i], this.x, rowY, { color: "muted", maxW: this.w }));
      const r = data.regs;
      if (!r) return;
      const bank = data.bank && data.bank.memoryExpansion;
      const lines = [
        "PORTB " + hex(r.portB, 2) + "  DMACTL " + hex(r.dmactl, 2) + "  CHBAS " + hex(r.chbas, 2) +
          (bank && bank.enabled ? "  BANK " + bank.currentBank + "/" + bank.bankCount : ""),
        "STICK0 " + hex(r.stick, 1) + "  STRIG0 " + r.trig + "  RTCLOK " + hex(r.rtclok, 6),
      ];
      push();
      textFont("monospace");
      noStroke();
      fill(rgba(UI.amber));
      textSize(10);
      textAlign(LEFT, TOP);
      lines.forEach((value, i) => text(W.fitText(value, this.w), this.x, this.regsY + i * 13));
      pop();
    }
  }

  // Layout presets (js/deck/deck_layout.js), as the Emulation / Work /
  // Development schemes of classic.html.
  const Layout = window.A8EDeckLayout;
  const PRESET_STORAGE_KEY = "a8e_deck_layout_preset";

  function storedPreset() {
    try {
      const value = window.localStorage.getItem(PRESET_STORAGE_KEY);
      return Layout.isPreset(value) ? value : "work";
    } catch {
      return "work";
    }
  }

  function defaultPanels(preset) {
    return Layout.defaultPanels(preset, window.innerWidth, window.innerHeight);
  }

  // The preset in use. Neon Deck calls fitPanels with each new window size (fullscreen on
  // and off, a resized window) until the user moves or resizes a panel.
  let currentPreset = storedPreset();

  function fitPanels(view) {
    return Layout.defaultPanels(currentPreset, view.width, view.height);
  }

  function applyLayoutPreset(name) {
    const d = deck();
    if (!d.layoutManager || !Layout.isPreset(name)) return;
    currentPreset = name;
    d.fitLayout();
    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, name);
    } catch {
      // The preset still applies without storage.
    }
    M.log("DECK", "Layout preset " + name.toUpperCase());
  }

  // Maps a drop point to the topmost visible panel under it. The screen,
  // the disk library, and HostFS accept files; other panels ignore drops.
  function resolveDrop(clientX, clientY) {
    const canvas = document.querySelector("#cnv canvas.p5Canvas");
    const d = deck();
    if (!canvas || !d.layoutManager) return { kind: "screen" };
    const bounds = canvas.getBoundingClientRect();
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    const panels = d.layoutManager.getDrawablePanels();
    for (let i = panels.length - 1; i >= 0; i--) {
      const panel = panels[i];
      if (!panel.contains(x, y)) continue;
      if (panel.key === "screen") return { kind: "screen" };
      if (panel.key === "hostfs") return { kind: "hostfs" };
      if (panel.key === "library") return { kind: "library", folderId: libraryPanel ? libraryPanel.folderId : "root" };
      return null;
    }
    return null;
  }

  // Panels are created in p5 setup, when the p5 global functions exist.
  function createPanels() {
    screenPanel = new ScreenPanel();
    assemblerPanel = new AssemblerPanel();
    libraryPanel = new LibraryPanel();
    M.setDropResolver(resolveDrop);
    const joystick = new W.JoystickWidget(M);
    // Physical gamepads drive the same joystick path as the on-screen stick.
    if (window.A8EGamepad) {
      window.A8EGamepad.install(function (pad) { joystick.setGamepad(pad); });
    }
    // Remote sync needs the disk library, so it starts after the boot.
    const remoteStart = setInterval(function () {
      if (!M.state.booted && !M.state.bootError) return;
      clearInterval(remoteStart);
      if (window.A8EDeckRemote && M.state.booted) {
        window.A8EDeckRemote.install(function (message) {
          return window.NeonDeck.confirm({ title: "REMOTE MERGE", message: message, confirmLabel: "MERGE" });
        });
      }
    }, 500);
    const panelWidgets = {
      screen: screenPanel,
      machine: new MachinePanel(),
      panels: new PanelsPanel(),
      media: new MediaPanel(),
      keyboard: new WidgetPanel(new W.AtariKeyboardWidget(M)),
      joystick: new WidgetPanel(joystick),
      feed: new FeedPanel(),
      library: libraryPanel,
      hostfs: new HostFsPanel(),
      assembler: assemblerPanel,
      debugger: new DebuggerPanel(),
      snapshots: new SnapshotPanel(),
      printer: new PrinterPanel(),
      remote: new RemotePanel(),
      telemetry: new TelemetryPanel(),
    };
    return Object.keys(panelWidgets).map(function (key) {
      return { key: key, widget: panelWidgets[key] };
    });
  }

  const DECK_FPS = 30;

  deck().configure({
    title: "jsA8E NEON DECK",
    subtitleX: 190,
    minCanvasWidth: Layout.MIN_CANVAS.w,
    minCanvasHeight: Layout.MIN_CANVAS.h,
    canvasMarginX: 44,
    canvasMarginY: 44,
    panels: defaultPanels(storedPreset()),
    fitPanels: fitPanels,
    createPanelWidgets: createPanels,
    // The emulator draws its own canvas, so the deck UI does not need 60 fps.
    // 30 fps halves the p5 cost and keeps the LEDs and hover feedback smooth.
    onReady: function () {
      frameRate(DECK_FPS);
    },
    createControls: function () {
      return [screenSync, focusGuard];
    },
    getTelemetryLog: function () {
      return telemetryLog;
    },
    onPing: function () {
      const a = app();
      if (!a) return;
      Promise.resolve(a.getCounters()).then(function (c) {
        if (c) M.log("MACHINE", "Cycles " + c.cycleCounter + ", instructions " + c.instructionCounter);
      });
    },
    getDiagnostics: function () {
      return {
        emulator: {
          booted: M.state.booted,
          worker: M.state.useWorker,
          running: appFlag("isRunning"),
          p5FrameRate: Math.round(frameRate()),
        },
      };
    },
  });
})();
