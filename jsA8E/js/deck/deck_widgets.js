// Canvas widgets for the Neon Deck page (index.html), the main view.
//
// These widgets extend the Neon Deck set with what jsA8E needs: stateful
// toolbar buttons, a selectable file list, the Atari 800 XL keyboard, and a
// CX40-style joystick. They draw with p5 and read colors from the active
// Neon Deck theme (the global UI object).
(function () {
  "use strict";

  function rgba(colorArray, alpha) {
    return color(colorArray[0], colorArray[1], colorArray[2], alpha === undefined ? 255 : alpha);
  }

  function inside(bounds, mx, my) {
    return mx >= bounds.x && mx <= bounds.x + bounds.w && my >= bounds.y && my <= bounds.y + bounds.h;
  }

  // Text that does not fit is cut with an ellipsis.
  function fitText(value, maxWidth) {
    let text = String(value);
    if (textWidth(text) <= maxWidth) return text;
    while (text.length > 1 && textWidth(text + "...") > maxWidth) text = text.slice(0, -1);
    return text + "...";
  }

  // Sets the text size, made smaller when the text is wider than maxWidth.
  function fitTextSize(value, size, maxWidth) {
    textSize(size);
    const measured = textWidth(String(value));
    if (measured > maxWidth && measured > 0) textSize(Math.max(5, (size * maxWidth) / measured));
  }

  // -------------------------------------------------------------------
  // Button with optional active, busy, and disabled states.

  class A8EButton {
    constructor(label, opts) {
      const options = opts || {};
      this.x = 0;
      this.y = 0;
      this.w = options.w || 64;
      this.h = options.h || 24;
      this.label = label;
      this.onClick = options.onClick || function () {};
      this.onRelease = options.onRelease || null;
      this.isActive = options.isActive || null;
      this.isDisabled = options.isDisabled || null;
      this.getLabel = options.getLabel || null;
      this.tooltip = options.tooltip || "";
      this.accent = options.accent || "line";
      this.pressed = false;
    }

    moveTo(x, y) {
      this.x = x;
      this.y = y;
    }

    setBounds(x, y, w, h) {
      this.x = x;
      this.y = y;
      this.w = w;
      this.h = h;
    }

    getLayoutBounds() {
      return { x: this.x, y: this.y, w: this.w, h: this.h };
    }

    contains(mx, my) {
      return inside(this, mx, my);
    }

    draw() {
      const accent = UI[this.accent] || UI.line;
      const disabled = !!(this.isDisabled && this.isDisabled());
      const active = !!(this.isActive && this.isActive());
      const hovered = !disabled && this.contains(mouseX, mouseY);
      push();
      strokeWeight(1);
      stroke(rgba(accent, disabled ? 50 : active || hovered ? 230 : 120));
      if (this.pressed) fill(rgba(accent, 120));
      else if (active) fill(rgba(accent, 70));
      else fill(rgba(UI.field, hovered ? 250 : 215));
      rect(this.x, this.y, this.w, this.h, 5);
      noStroke();
      fill(rgba(UI.text, disabled ? 90 : 255));
      textAlign(CENTER, CENTER);
      textSize(10);
      const label = this.getLabel ? this.getLabel() : this.label;
      text(fitText(label, this.w - 6), this.x + this.w / 2, this.y + this.h / 2 + 1);
      pop();
    }

    drawTooltip() {
      if (!this.tooltip || !this.contains(mouseX, mouseY)) return;
      push();
      textSize(10);
      const w = textWidth(this.tooltip) + 12;
      const x = Math.min(mouseX + 12, width - w - 4);
      const y = Math.min(mouseY + 16, height - 24);
      stroke(rgba(UI.line, 160));
      fill(rgba(UI.surface, 245));
      rect(x, y, w, 20, 4);
      noStroke();
      fill(rgba(UI.text));
      textAlign(LEFT, CENTER);
      text(this.tooltip, x + 6, y + 10);
      pop();
    }

    handleMousePressed(mx, my) {
      if (!this.contains(mx, my)) return false;
      if (this.isDisabled && this.isDisabled()) return true;
      this.pressed = true;
      this.onClick();
      return true;
    }

    handleMouseReleased() {
      if (this.pressed && this.onRelease) this.onRelease();
      this.pressed = false;
    }
  }

  // Lays out buttons left to right and wraps to the next row.
  function flowButtons(buttons, x, y, maxW, gap) {
    let cx = x;
    let cy = y;
    let rowH = 0;
    for (const button of buttons) {
      if (cx > x && cx + button.w > x + maxW) {
        cx = x;
        cy += rowH + gap;
        rowH = 0;
      }
      button.moveTo(cx, cy);
      cx += button.w + gap;
      rowH = Math.max(rowH, button.h);
    }
    return cy + rowH;
  }

  // -------------------------------------------------------------------
  // Selectable list with fixed rows, columns, and wheel scrolling.

  class A8EList {
    constructor(opts) {
      const options = opts || {};
      this.x = 0;
      this.y = 0;
      this.w = 1;
      this.h = 1;
      this.rowH = options.rowH || 18;
      this.columns = options.columns || [{ key: "text", label: "", width: 1 }];
      this.emptyText = options.emptyText || "Empty";
      this.rows = [];
      this.selectedKey = null;
      this.scroll = 0;
      this.onSelect = options.onSelect || null;
      this.onActivate = options.onActivate || null;
      this.mono = !!options.mono;
      this.lastPress = { key: null, time: 0 };
      this.getRowKey = options.getRowKey || function (row) { return row.key; };
    }

    setBounds(x, y, w, h) {
      this.x = x;
      this.y = y;
      this.w = w;
      this.h = h;
    }

    setRows(rows) {
      this.rows = rows || [];
      const keys = this.rows.map(this.getRowKey);
      if (this.selectedKey !== null && !keys.includes(this.selectedKey)) this.selectedKey = null;
      this.scroll = Math.max(0, Math.min(this.scroll, this.maxScroll()));
    }

    clearSelection() {
      this.selectedKey = null;
      this.scroll = 0;
    }

    getSelected() {
      const getKey = this.getRowKey;
      const key = this.selectedKey;
      return this.rows.find(function (row) { return getKey(row) === key; }) || null;
    }

    visibleRows() {
      return Math.max(1, Math.floor((this.h - this.rowH) / this.rowH));
    }

    maxScroll() {
      return Math.max(0, this.rows.length - this.visibleRows());
    }

    columnX() {
      const total = this.columns.reduce(function (sum, c) { return sum + c.width; }, 0);
      const out = [];
      let cx = this.x + 6;
      for (const column of this.columns) {
        const w = ((this.w - 12) * column.width) / total;
        out.push({ x: cx, w: w, column: column });
        cx += w;
      }
      return out;
    }

    scrollToEnd() {
      this.scroll = this.maxScroll();
    }

    draw() {
      push();
      if (this.mono) textFont("monospace");
      stroke(rgba(UI.line, 90));
      fill(rgba(UI.surface, 235));
      rect(this.x, this.y, this.w, this.h, 4);
      const cols = this.columnX();
      noStroke();
      textSize(10);
      textAlign(LEFT, CENTER);
      fill(rgba(UI.muted));
      for (const c of cols) {
        if (!c.column.label) continue;
        const right = c.column.align === "right";
        textAlign(right ? RIGHT : LEFT, CENTER);
        text(fitText(c.column.label, c.w - 4), right ? c.x + c.w - 4 : c.x, this.y + this.rowH / 2);
      }
      stroke(rgba(UI.line, 60));
      line(this.x + 4, this.y + this.rowH, this.x + this.w - 4, this.y + this.rowH);
      noStroke();
      if (!this.rows.length) {
        fill(rgba(UI.muted));
        textAlign(CENTER, CENTER);
        text(this.emptyText, this.x + this.w / 2, this.y + this.rowH + (this.h - this.rowH) / 2);
        pop();
        return;
      }
      const count = this.visibleRows();
      for (let i = 0; i < count; i++) {
        const row = this.rows[this.scroll + i];
        if (!row) break;
        const ry = this.y + this.rowH * (i + 1);
        const selected = this.getRowKey(row) === this.selectedKey;
        const hovered = mouseX >= this.x && mouseX <= this.x + this.w && mouseY >= ry && mouseY < ry + this.rowH;
        if (selected || hovered) {
          fill(rgba(UI.line, selected ? 70 : 25));
          rect(this.x + 2, ry, this.w - 4, this.rowH);
        }
        for (const c of cols) {
          const value = row[c.column.key];
          fill(rgba(row.color ? UI[row.color] || UI.text : UI.text));
          textAlign(c.column.align === "right" ? RIGHT : LEFT, CENTER);
          const tx = c.column.align === "right" ? c.x + c.w - 4 : c.x;
          text(fitText(value === undefined ? "" : value, c.w - 4), tx, ry + this.rowH / 2);
        }
      }
      if (this.rows.length > count) {
        const trackH = this.h - this.rowH - 4;
        const thumbH = Math.max(12, (trackH * count) / this.rows.length);
        const thumbY = this.y + this.rowH + 2 + ((trackH - thumbH) * this.scroll) / this.maxScroll();
        fill(rgba(UI.line, 110));
        rect(this.x + this.w - 5, thumbY, 3, thumbH, 2);
      }
      pop();
    }

    handleMousePressed(mx, my) {
      if (!inside(this, mx, my)) return false;
      const index = Math.floor((my - this.y) / this.rowH) - 1;
      const row = index >= 0 ? this.rows[this.scroll + index] : null;
      if (row) {
        const key = this.getRowKey(row);
        const now = Date.now();
        const isDouble = this.lastPress.key === key && now - this.lastPress.time < 400;
        this.selectedKey = key;
        this.lastPress = { key: isDouble ? null : key, time: now };
        if (this.onSelect) this.onSelect(row);
        if (isDouble && this.onActivate) this.onActivate(row);
      }
      return true;
    }

    handleWheel(event) {
      if (!inside(this, mouseX, mouseY)) return true;
      const step = event && event.delta > 0 ? 1 : -1;
      this.scroll = Math.max(0, Math.min(this.maxScroll(), this.scroll + step));
      return false;
    }
  }

  // -------------------------------------------------------------------
  // Atari 800 XL keyboard: same keys, codes, and SDL symbols as classic.html.

  function k(main, key, code, opts) {
    return Object.assign({ main: main, key: key, code: code, w: 1 }, opts || {});
  }

  const KEY_ROWS = [
    [
      k("ESC", "Escape", "Escape", { w: 1.25 }),
      k("1", "1", "Digit1", { top: "!" }), k("2", "2", "Digit2", { top: "\"" }),
      k("3", "3", "Digit3", { top: "#" }), k("4", "4", "Digit4", { top: "$" }),
      k("5", "5", "Digit5", { top: "%" }), k("6", "6", "Digit6", { top: "&" }),
      k("7", "7", "Digit7", { top: "'" }), k("8", "8", "Digit8", { top: "@" }),
      k("9", "9", "Digit9", { top: "(" }), k("0", "0", "Digit0", { top: ")" }),
      k("<", "-", "Minus", { top: "CLEAR", sdl: 45 }),
      k(">", "=", "Equal", { top: "INSERT", sdl: 61 }),
      k("BACK S", "Backspace", "Backspace", { top: "DELETE" }),
      k("BREAK", "F8", "F8", { sdl: 289 }),
    ],
    [
      k("TAB", "Tab", "Tab", { w: 1.75, top: "CLR SET" }),
      k("Q", "q", "KeyQ"), k("W", "w", "KeyW"), k("E", "e", "KeyE"), k("R", "r", "KeyR"),
      k("T", "t", "KeyT"), k("Y", "y", "KeyY"), k("U", "u", "KeyU"), k("I", "i", "KeyI"),
      k("O", "o", "KeyO"), k("P", "p", "KeyP"),
      k("- _", "[", "BracketLeft", { top: "↑", sdl: 91 }),
      k("= |", "]", "BracketRight", { top: "↓", sdl: 93 }),
      k("RETURN", "Enter", "Enter", { w: 1.5 }),
    ],
    [
      k("CONTROL", null, "", { w: 2, modifier: "ctrl" }),
      k("A", "a", "KeyA"), k("S", "s", "KeyS"), k("D", "d", "KeyD"), k("F", "f", "KeyF"),
      k("G", "g", "KeyG"), k("H", "h", "KeyH"), k("J", "j", "KeyJ"), k("K", "k", "KeyK"),
      k("L", "l", "KeyL"),
      k(";", ";", "Semicolon", { top: ":" }),
      k("+ \\", "'", "Quote", { top: "←" }),
      k("* ^", "\\", "Backslash", { top: "→", sdl: 92 }),
      k("CAPS", "CapsLock", "CapsLock", { w: 1.25, sdl: 301 }),
    ],
    [
      k("SHIFT", null, "", { w: 2.5, modifier: "shift" }),
      k("Z", "z", "KeyZ"), k("X", "x", "KeyX"), k("C", "c", "KeyC"), k("V", "v", "KeyV"),
      k("B", "b", "KeyB"), k("N", "n", "KeyN"), k("M", "m", "KeyM"),
      k(",", ",", "Comma", { top: "[" }), k(".", ".", "Period", { top: "]" }),
      k("/", "/", "Slash", { top: "?" }),
      k("SHIFT", null, "", { w: 1.75, modifier: "shift" }),
      k("◩", "F6", "F6", { sdl: 287 }),
    ],
    [
      k("", " ", "Space", { w: 8.5, offset: 3.25 }),
    ],
  ];

  const CONSOLE_KEYS = [
    k("RESET", "F5", "F5", { sdl: 286 }),
    k("OPTION", "F2", "F2", { sdl: 283 }),
    k("SELECT", "F3", "F3", { sdl: 284 }),
    k("START", "F4", "F4", { sdl: 285 }),
    k("HELP", "F1", "F1", { sdl: 282 }),
  ];

  class AtariKeyboardWidget {
    constructor(machine) {
      this.machine = machine;
      this.x = 0;
      this.y = 0;
      this.w = 1;
      this.h = 1;
      this.keys = [];
      this.modifiers = { shift: false, ctrl: false };
      this.held = null;
      this.tapCounter = 0;
    }

    fitToPanel(panel) {
      this.x = panel.x + 10;
      this.y = panel.y + 28;
      this.w = Math.max(200, panel.w - 20);
      this.h = Math.max(100, panel.h - 38);
      this.layout();
    }

    getMinPanelSize() {
      return { w: 420, h: 170 };
    }

    layout() {
      // Main block is 15.25 keys wide; the console keys sit to its right.
      const units = 15.25 + 0.4 + 2.2;
      const unit = Math.min(this.w / units, this.h / 5.2);
      const gap = Math.max(1, unit * 0.08);
      this.keys = [];
      KEY_ROWS.forEach((row, r) => {
        let cx = this.x + (row[0].offset || 0) * unit;
        const cy = this.y + r * unit;
        for (const def of row) {
          this.keys.push({ def: def, x: cx + gap / 2, y: cy + gap / 2, w: def.w * unit - gap, h: unit - gap });
          cx += def.w * unit;
        }
      });
      const sideX = this.x + 15.65 * unit;
      const sideW = 2.2 * unit;
      CONSOLE_KEYS.forEach((def, i) => {
        this.keys.push({ def: def, side: true, x: sideX, y: this.y + i * unit + gap, w: sideW, h: unit - gap * 2 });
      });
      this.unit = unit;
    }

    isKeyLit(entry) {
      const def = entry.def;
      if (def.modifier) return this.modifiers[def.modifier];
      if (this.held && this.held.entry === entry) return true;
      return !!def.code && this.machine.state.pressedCodes.has(def.code);
    }

    draw() {
      push();
      textAlign(CENTER, CENTER);
      for (const entry of this.keys) {
        const lit = this.isKeyLit(entry);
        const hovered = inside(entry, mouseX, mouseY);
        const accent = entry.side ? UI.amber : UI.line;
        stroke(rgba(accent, lit ? 255 : hovered ? 200 : 90));
        fill(lit ? rgba(accent, 120) : rgba(entry.side ? UI.panelAlt || UI.panel : UI.field, 235));
        rect(entry.x, entry.y, entry.w, entry.h, 4);
        noStroke();
        const def = entry.def;
        const size = Math.max(7, Math.min(12, this.unit * 0.3));
        const cx = entry.x + entry.w / 2;
        if (def.top) {
          fill(rgba(UI.muted));
          fitTextSize(def.top, size * 0.75, entry.w - 4);
          text(def.top, cx, entry.y + entry.h * 0.28);
          fill(rgba(UI.text));
          fitTextSize(def.main, size, entry.w - 4);
          text(def.main, cx, entry.y + entry.h * 0.66);
        } else {
          fill(rgba(UI.text));
          fitTextSize(def.main, size, entry.w - 4);
          text(def.main, cx, entry.y + entry.h / 2);
        }
      }
      pop();
    }

    setShift(active) {
      if (this.modifiers.shift === active) return;
      this.modifiers.shift = active;
      // The emulator tracks Shift as its own key, as in classic.html.
      this.machine.virtualKey(active, { key: "Shift", code: "ShiftLeft" },
        { shift: active }, "modifier:shift");
    }

    handleMousePressed(mx, my) {
      const entry = this.keys.find(function (candidate) { return inside(candidate, mx, my); });
      if (!entry) return false;
      const def = entry.def;
      if (def.modifier === "shift") {
        this.setShift(!this.modifiers.shift);
        return true;
      }
      if (def.modifier === "ctrl") {
        this.modifiers.ctrl = !this.modifiers.ctrl;
        return true;
      }
      this.releaseHeld();
      const token = "deckkey:" + ++this.tapCounter;
      this.held = {
        entry: entry,
        token: token,
        modifiers: { shift: this.modifiers.shift, ctrl: this.modifiers.ctrl },
      };
      this.machine.virtualKey(true, def, this.held.modifiers, token);
      return true;
    }

    releaseHeld() {
      if (!this.held) return;
      const held = this.held;
      this.held = null;
      this.machine.virtualKey(false, held.entry.def, held.modifiers, held.token);
      // Shift and Control latch for one key, as on the classic.html keyboard.
      if (held.modifiers.shift) this.setShift(false);
      if (held.modifiers.ctrl) this.modifiers.ctrl = false;
    }

    handleMouseReleased() {
      this.releaseHeld();
    }
  }

  // -------------------------------------------------------------------
  // Joystick: arrow keys and Left Control, as on the classic.html CX40.

  const JOY_DIRECTIONS = {
    up: { key: "ArrowUp", code: "ArrowUp", sdl: 273 },
    down: { key: "ArrowDown", code: "ArrowDown", sdl: 274 },
    left: { key: "ArrowLeft", code: "ArrowLeft", sdl: 276 },
    right: { key: "ArrowRight", code: "ArrowRight", sdl: 275 },
  };
  const JOY_FIRE = { key: "Control", code: "ControlLeft", sdl: 306 };
  const JOY_DEAD_ZONE = 0.3;

  class JoystickWidget {
    constructor(machine) {
      this.machine = machine;
      this.x = 0;
      this.y = 0;
      this.w = 1;
      this.h = 1;
      this.stick = { x: 0, y: 0, r: 1 };
      this.fire = { x: 0, y: 0, r: 1 };
      this.dragging = false;
      this.offset = { x: 0, y: 0 };
      this.pressed = { up: false, down: false, left: false, right: false, fire: false };
    }

    fitToPanel(panel) {
      this.x = panel.x + 10;
      this.y = panel.y + 28;
      this.w = Math.max(120, panel.w - 20);
      this.h = Math.max(80, panel.h - 38);
      const r = Math.min(this.h * 0.42, this.w * 0.26);
      this.stick = { x: this.x + r + 8, y: this.y + this.h / 2, r: r };
      const fr = Math.max(14, r * 0.42);
      this.fire = { x: this.x + this.w - fr - 10, y: this.y + this.h / 2, r: fr };
    }

    getMinPanelSize() {
      return { w: 180, h: 120 };
    }

    setInput(name, active) {
      if (this.pressed[name] === active) return;
      this.pressed[name] = active;
      const def = name === "fire" ? JOY_FIRE : JOY_DIRECTIONS[name];
      this.machine.virtualKey(active, def, null, "deckjoy:" + name);
    }

    // Physical gamepad state from A8EGamepad (only changes are reported).
    setGamepad(pad) {
      if (this.dragging) return;
      for (const name of ["up", "down", "left", "right", "fire"]) this.setInput(name, !!pad[name]);
      const r = this.stick.r * 0.7;
      this.offset = { x: ((pad.right ? 1 : 0) - (pad.left ? 1 : 0)) * r, y: ((pad.down ? 1 : 0) - (pad.up ? 1 : 0)) * r };
    }

    updateDirections(dx, dy) {
      const r = this.stick.r;
      const len = Math.hypot(dx, dy);
      const scale = len > r ? r / len : 1;
      this.offset = { x: dx * scale, y: dy * scale };
      const nx = this.offset.x / r;
      const ny = this.offset.y / r;
      this.setInput("up", ny < -JOY_DEAD_ZONE);
      this.setInput("down", ny > JOY_DEAD_ZONE);
      this.setInput("left", nx < -JOY_DEAD_ZONE);
      this.setInput("right", nx > JOY_DEAD_ZONE);
    }

    draw() {
      push();
      const s = this.stick;
      stroke(rgba(UI.line, 120));
      fill(rgba(UI.surface, 235));
      circle(s.x, s.y, s.r * 2);
      noStroke();
      const glow = rgba(UI.line, 150);
      const arc = s.r * 0.85;
      fill(glow);
      if (this.pressed.up) circle(s.x, s.y - arc, 8);
      if (this.pressed.down) circle(s.x, s.y + arc, 8);
      if (this.pressed.left) circle(s.x - arc, s.y, 8);
      if (this.pressed.right) circle(s.x + arc, s.y, 8);
      stroke(rgba(UI.muted, 200));
      strokeWeight(Math.max(4, s.r * 0.22));
      line(s.x, s.y, s.x + this.offset.x, s.y + this.offset.y);
      noStroke();
      fill(rgba(UI.pink || UI.line));
      circle(s.x + this.offset.x, s.y + this.offset.y, s.r * 0.6);

      const f = this.fire;
      stroke(rgba(UI.amber || UI.line, 220));
      strokeWeight(1);
      fill(this.pressed.fire ? rgba(UI.amber || UI.line, 230) : rgba(UI.field, 235));
      circle(f.x, f.y, f.r * 2);
      noStroke();
      fill(rgba(UI.text));
      textAlign(CENTER, CENTER);
      textSize(10);
      text("FIRE", f.x, f.y);
      pop();
    }

    handleMousePressed(mx, my) {
      if (Math.hypot(mx - this.fire.x, my - this.fire.y) <= this.fire.r) {
        this.setInput("fire", true);
        return true;
      }
      if (Math.hypot(mx - this.stick.x, my - this.stick.y) <= this.stick.r) {
        this.dragging = true;
        this.updateDirections(mx - this.stick.x, my - this.stick.y);
        return true;
      }
      return false;
    }

    handleMouseDragged(mx, my) {
      if (!this.dragging) return false;
      this.updateDirections(mx - this.stick.x, my - this.stick.y);
      return true;
    }

    handleMouseReleased() {
      this.setInput("fire", false);
      if (!this.dragging) return;
      this.dragging = false;
      this.updateDirections(0, 0);
    }
  }

  // Text input that hides its value, for the remote sync password.
  class PasswordInput extends window.DeckTextInput {
    draw() {
      const value = this.value;
      this.value = "*".repeat(value.length);
      super.draw();
      this.value = value;
    }
  }

  window.A8EDeckWidgets = {
    rgba: rgba,
    fitText: fitText,
    inside: inside,
    flowButtons: flowButtons,
    A8EButton: A8EButton,
    A8EList: A8EList,
    AtariKeyboardWidget: AtariKeyboardWidget,
    JoystickWidget: JoystickWidget,
    PasswordInput: PasswordInput,
  };
})();
