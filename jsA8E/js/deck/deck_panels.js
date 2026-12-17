// Neon Deck panels for the experimental jsA8E deck page (deck.html).
//
// Each panel mirrors one part of the index.html interface. Panels draw on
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

  function togglePanel(key) {
    deck().setPanelVisibility(key, !isPanelVisible(key));
  }

  function confirmThen(title, message, action) {
    window.NeonDeck.confirm({ title: title, message: message, confirmLabel: "OK" }).then(function (ok) {
      if (ok) action();
    });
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
      this.buttons = [];
    }

    add(control) {
      this.controls.push(control);
      if (control instanceof A8EButton) this.buttons.push(control);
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
      for (const control of this.controls) control.draw();
      for (const control of this.buttons) control.drawTooltip();
    }

    handleMousePressed(mx, my) {
      let consumed = false;
      for (const control of this.controls) {
        const handler = control.handleMousePressed || control.handleMouse;
        if (handler && handler.call(control, mx, my)) consumed = true;
      }
      return consumed;
    }

    handleMouseDragged(mx, my) {
      for (const control of this.controls) {
        if (control.handleMouseDragged && control.handleMouseDragged(mx, my)) return true;
      }
      return false;
    }

    handleMouseReleased() {
      for (const control of this.controls) {
        if (control.handleMouseReleased) control.handleMouseReleased();
      }
    }

    handleWheel(event) {
      for (const control of this.controls) {
        if (control.handleWheel && control.handleWheel(event) === false) return false;
      }
      return true;
    }

    handleKeyPressed(pressedKey, pressedKeyCode) {
      for (const control of this.controls) {
        if (control.handleKeyPressed && control.handleKeyPressed(pressedKey, pressedKeyCode)) return true;
      }
      return false;
    }

    handleDomKeyDown(event) {
      for (const control of this.controls) {
        if (control.handleDomKeyDown && control.handleDomKeyDown(event)) return true;
      }
      return false;
    }

    handlePasteText(value) {
      for (const control of this.controls) {
        if (control.handlePasteText && control.handlePasteText(value)) return true;
      }
      return false;
    }
  }

  // -------------------------------------------------------------------
  // SCREEN: positions the DOM emulator canvas over the panel body.

  class ScreenPanel extends ControlPanel {
    constructor() {
      super();
      this.rect = null;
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
    }

    getMinPanelSize() {
      return { w: 300, h: 240 };
    }

    // The black display area is the DOM host itself (see deck.html). Neon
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
      drawText(status + "  " + state.videoStandard.toUpperCase() + "  " + (state.useWorker ? "WORKER" : "MAIN THREAD"),
        this.footerX + 250, this.footerY, { valign: CENTER, color: "muted" });
    }

    handleMousePressed(mx, my) {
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
      ];
      this.videoSelect = this.add(new window.DeckSelect(0, 0, 90, 22, [
        { label: "NTSC", value: "ntsc" },
        { label: "PAL", value: "pal" },
      ], M.state.videoStandard, { onChange: M.setVideoStandard }));
      this.memorySelect = this.add(new window.DeckSelect(0, 0, 130, 22, M.MEMORY_OPTIONS,
        M.state.memoryExpansion, { onChange: M.setMemoryExpansion, maxVisible: 10 }));
      const launchers = [
        ["KEYBOARD", "keyboard"], ["JOYSTICK", "joystick"], ["LIBRARY", "library"],
        ["HOSTFS", "hostfs"], ["ASSEMBLER", "assembler"], ["DEBUGGER", "debugger"],
        ["SNAPSHOTS", "snapshots"], ["DATA FEED", "feed"],
      ];
      this.launchers = launchers.map((entry) => this.add(button(entry[0], {
        w: 74,
        h: 20,
        accent: "amber",
        tooltip: "Show or hide the " + entry[0] + " panel",
        isActive: function () { return isPanelVisible(entry[1]); },
        onClick: function () { togglePanel(entry[1]); },
      })));
    }

    getMinPanelSize() {
      return { w: 260, h: 250 };
    }

    layout() {
      this.runButton.moveTo(this.x, this.y);
      let bottom = W.flowButtons([this.runButton].concat(this.toggles), this.x, this.y, this.w, 6);
      this.selectY = bottom + 10;
      this.videoSelect.moveTo(this.x + 44, this.selectY);
      this.memorySelect.moveTo(this.x + 44 + 90 + 54, this.selectY);
      this.ledY = this.selectY + 38;
      bottom = this.ledY + 18;
      this.launchY = bottom;
      W.flowButtons(this.launchers, this.x, bottom + 14, this.w, 6);
    }

    drawContent() {
      drawText("VIDEO", this.x, this.selectY + 11, { valign: CENTER, color: "muted" });
      drawText("MEMORY", this.x + 140, this.selectY + 11, { valign: CENTER, color: "muted" });
      const a = app();
      drawLed(this.x + 5, this.ledY, a && a.isRunning() ? "on" : "off", "RUN");
      drawLed(this.x + 60, this.ledY, a && a.hasOsRom() ? "on" : "error", "OS ROM");
      drawLed(this.x + 135, this.ledY, a && a.hasBasicRom() ? "on" : "off", "BASIC ROM");
      drawText("PANELS", this.x, this.launchY, { color: "muted" });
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
      this.list = this.add(new W.A8EList({
        columns: [
          { key: "name", label: "NAME", width: 5 },
          { key: "type", label: "TYPE", width: 1.2 },
          { key: "size", label: "SIZE", width: 1.6, align: "right" },
          { key: "drive", label: "DRIVE", width: 1.3 },
        ],
        emptyText: "Library is empty. Use ADD.",
        getRowKey: function (row) { return row.info.id; },
      }));
      this.slotSelect = this.add(new window.DeckSelect(0, 0, 54, 22,
        Array.from({ length: M.DRIVE_COUNT }, function (_, i) { return { label: "D" + (i + 1) + ":", value: i }; }),
        0, {}));
      const selected = () => {
        const row = this.list.getSelected();
        return row ? row.info : null;
      };
      const none = function () { return !selected(); };
      this.tools = [
        this.add(button("ADD", { w: 44, tooltip: "Add ATR/XEX files to the library", onClick: M.addLibraryFiles })),
        this.add(button("MOUNT", {
          w: 52,
          isDisabled: none,
          onClick: () => { M.mountLibraryFile(selected(), this.slotSelect.getValue() | 0); },
        })),
        this.add(button("UNMOUNT", {
          w: 62,
          isDisabled: function () { return !selected() || selected().mountedSlot < 0; },
          onClick: function () { M.unmountLibraryFile(selected()); },
        })),
        this.add(button("SAVE", { w: 44, isDisabled: none, tooltip: "Download file", onClick: function () { M.downloadLibraryFile(selected()); } })),
        this.add(button("DELETE", {
          w: 54,
          isDisabled: none,
          onClick: function () {
            const info = selected();
            confirmThen("DELETE", "Move " + info.name + " to the library trash?", function () { M.deleteLibraryFile(info); });
          },
        })),
      ];
    }

    getMinPanelSize() {
      return { w: 330, h: 180 };
    }

    layout() {
      this.slotSelect.moveTo(this.x, this.y);
      const bottom = W.flowButtons(this.tools, this.x + 60, this.y, this.w - 60, 6);
      this.list.setBounds(this.x, bottom + 8, this.w, this.y + this.h - bottom - 8);
    }

    drawContent() {
      this.list.setRows(M.listLibraryFiles().map(function (info) {
        return {
          info: info,
          name: info.name + (info.dirty ? " *" : ""),
          type: String(info.format || "").toUpperCase(),
          size: formatSize(info.size),
          drive: info.mountedSlot >= 0 ? "D" + (info.mountedSlot + 1) + ":" : "",
          color: info.mountedSlot >= 0 ? "amber" : null,
        };
      }));
    }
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
  // ASSEMBLER: source on H:, assemble to XEX, run from D1:.

  const SAMPLE_SOURCE = [
    "; Neon Deck sample: cycles the background color.",
    "        *= $2000",
    "START   LDA $D40B      ; VCOUNT",
    "        STA $D01A      ; COLBK",
    "        JMP START",
    "        RUN START",
    "",
  ].join("\n");

  class AssemblerPanel extends ControlPanel {
    constructor() {
      super();
      this.nameInput = this.add(new window.DeckTextInput(0, 0, 140, 22, "SOURCE.ASM", { placeholder: "NAME.ASM", maxLength: 32 }));
      this.editor = this.add(new window.DeckTextArea(0, 0, 200, 100, SAMPLE_SOURCE, {
        editable: true,
        textSize: 11,
        lineHeight: 14,
        maxLength: 200000,
      }));
      this.tools = [
        this.add(button("LOAD", { w: 44, tooltip: "Load the named file from H:", onClick: () => this.loadSource(this.nameInput.getValue()) })),
        this.add(button("ASSEMBLE", { w: 70, onClick: () => this.build(false) })),
        this.add(button("RUN", { w: 44, accent: "pink", tooltip: "Save, assemble, and run from D1:", onClick: () => this.build(true) })),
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
      M.log("ASM", "Loaded H:" + name);
    }

    build(runAfter) {
      const result = M.assemble(this.editor.getValue(), this.nameInput.getValue(), runAfter);
      if (!result) return;
      this.status = result.ok
        ? "OK " + result.bytes.length + " bytes"
        : "ERROR " + result.error;
    }

    layout() {
      this.nameInput.moveTo(this.x, this.y);
      W.flowButtons(this.tools, this.x + 150, this.y, this.w - 150, 6);
      this.editor.moveTo(this.x, this.y + 30);
      this.editor.w = this.w;
      this.editor.h = Math.max(60, this.h - 48);
    }

    drawContent() {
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
  // SNAPSHOTS: quick slot shared with index.html, export, and import.

  class SnapshotPanel extends ControlPanel {
    constructor() {
      super();
      this.tools = [
        this.add(button("QUICK SAVE", { w: 80, onClick: M.quickSave })),
        this.add(button("QUICK LOAD", { w: 80, isDisabled: function () { return !M.state.quickSnapshot; }, onClick: M.quickLoad })),
        this.add(button("EXPORT", { w: 60, onClick: M.exportSnapshot })),
        this.add(button("IMPORT", { w: 60, onClick: M.importSnapshot })),
      ];
    }

    getMinPanelSize() {
      return { w: 120, h: 160 };
    }

    layout() {
      this.infoY = W.flowButtons(this.tools, this.x, this.y, this.w, 6) + 10;
    }

    drawContent() {
      const entry = M.state.quickSnapshot;
      const info = entry
        ? "Quick slot: " + new Date(entry.savedAt).toLocaleString() + " (" + formatSize(entry.byteLength) + ")"
        : "Quick slot is empty";
      drawText(info, this.x, this.infoY, { color: "muted", maxW: this.w });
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

  function defaultPanels() {
    const cw = Math.max(1100, window.innerWidth - 44);
    const ch = Math.max(700, window.innerHeight - 44);
    const gap = 10;
    const left = 160;
    const sideW = 330;
    const sideX = cw - sideW - 18;
    const screenW = sideX - gap - left;
    const screenH = Math.min(Math.round((screenW - 12) / 1.4 + 42), Math.round(ch * 0.66));
    const lowY = 28 + screenH + gap;
    const lowH = Math.max(170, ch - lowY - 12);
    const keyboardW = Math.min(screenW - 200 - gap, 760);
    const machineH = 300;
    return [
      { key: "screen", x: left, y: 28, w: screenW, h: screenH, label: "ATARI 800 XL", accent: "line", minSize: { w: 300, h: 240 } },
      { key: "machine", x: sideX, y: 28, w: sideW, h: machineH, label: "MACHINE", accent: "amber", minSize: { w: 260, h: 250 } },
      { key: "media", x: sideX, y: 28 + machineH + gap, w: sideW, h: screenH - machineH - gap, label: "MEDIA", accent: "pink", minSize: { w: 260, h: 260 } },
      { key: "keyboard", x: left, y: lowY, w: keyboardW, h: lowH, label: "KEYBOARD", accent: "line", minSize: { w: 420, h: 170 }, visible: false },
      { key: "joystick", x: left + keyboardW + gap, y: lowY, w: 200, h: lowH, label: "JOYSTICK", accent: "pink", minSize: { w: 180, h: 120 }, visible: false },
      { key: "feed", x: sideX, y: lowY, w: sideW, h: lowH, label: "DATA FEED", accent: "line", minSize: { w: 220, h: 120 } },
      { key: "library", x: left, y: lowY, w: Math.round(screenW * 0.55), h: lowH, label: "DISK LIBRARY", accent: "amber", minSize: { w: 330, h: 180 }, visible: false },
      { key: "hostfs", x: left + Math.round(screenW * 0.55) + gap, y: lowY, w: Math.round(screenW * 0.45) - gap, h: lowH, label: "HOSTFS (H:)", accent: "amber", minSize: { w: 300, h: 160 }, visible: false },
      { key: "assembler", x: left, y: lowY, w: Math.round(screenW * 0.55), h: lowH, label: "ASSEMBLER", accent: "line", minSize: { w: 320, h: 200 }, visible: false },
      { key: "debugger", x: left + Math.round(screenW * 0.55) + gap, y: lowY, w: Math.round(screenW * 0.45) - gap, h: lowH, label: "DEBUGGER", accent: "pink", minSize: { w: 300, h: 200 }, visible: false },
      { key: "snapshots", x: 18, y: 300, w: 132, h: 200, label: "SNAPSHOTS", accent: "amber", minSize: { w: 120, h: 160 }, visible: false },
    ];
  }

  // Panels are created in p5 setup, when the p5 global functions exist.
  function createPanels() {
    screenPanel = new ScreenPanel();
    assemblerPanel = new AssemblerPanel();
    const panelWidgets = {
      screen: screenPanel,
      machine: new MachinePanel(),
      media: new MediaPanel(),
      keyboard: new WidgetPanel(new W.AtariKeyboardWidget(M)),
      joystick: new WidgetPanel(new W.JoystickWidget(M)),
      feed: new FeedPanel(),
      library: new LibraryPanel(),
      hostfs: new HostFsPanel(),
      assembler: assemblerPanel,
      debugger: new DebuggerPanel(),
      snapshots: new SnapshotPanel(),
    };
    return Object.keys(panelWidgets).map(function (key) {
      return { key: key, widget: panelWidgets[key] };
    });
  }

  deck().configure({
    title: "jsA8E NEON DECK",
    subtitleX: 190,
    minCanvasWidth: 1100,
    minCanvasHeight: 700,
    canvasMarginX: 24,
    canvasMarginY: 24,
    panels: defaultPanels(),
    createPanelWidgets: createPanels,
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
