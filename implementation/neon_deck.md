# Neon Deck interface for the emulators

This document describes the Neon Deck page of jsA8E (`jsA8E/index.html`).
Since 2026-12-30 it is the main view: the folder URL and the desktop app open
it. The former page is the classic view, `jsA8E/classic.html`; the CLASSIC
button of the MACHINE panel opens it, and its deck button (next to the layout
buttons) comes back. The same is true in pce_ST, pce_MAC and v86_PC
(`web/index.html` and `web/classic.html`). It records the design rules, the
files, the problems we found and how we fixed them, and the test method.
The last part is a guide to build the same page in the sibling projects
(`pce_ST`, `pce_MAC`, `v86_PC`).

Status: feasibility test. The page works in headless Chrome with synthetic
ROMs. It did not run with real OS/BASIC ROMs in a test, against a real
WebDAV server, or in Tauri on a HiDPI screen. The legal review of p5.js and
Neon Deck is not done (see "Open items").

## Quick start for a new session

Read this part first. The study is done; do not repeat it.

- **Reference code:** `A8E/jsA8E/index.html` and `A8E/jsA8E/js/deck/*`
  (branch `neon_deck`). Copy from there.
- **Copy unchanged** (any emulator):
  - p5 and Neon Deck in `js/external/`;
  - the screen overlay with the `clip-path` holes (4.1) and the key and focus routing (4.2);
  - the drop resolver (4.3), the opaque panel frame (4.4), the presets (4.5) and the log sink (4.7);
  - the 30 fps setting, `Promise.resolve()` around proxy reads, and the telemetry counter math.
- **Port per emulator** (section 7):
  - `createApp` and the screen size;
  - ROMs and media, the key event shape and the special keys;
  - the MACHINE and MEDIA panels, the virtual keyboard, and the telemetry RAM values.
- **Never** change the base shell. The deck is a second page. Lint only
  `js/deck/**`. Mind CRLF line ends. Do not commit, push or merge unless
  asked.
- **Order of work:** SCREEN, MACHINE, MEDIA, PANELS and DATA FEED first.
  Then add the library, snapshots, remote and telemetry. Test in headless
  Chrome (section 6).

## 1. What Neon Deck is

Neon Deck (`../neon-deck-starter`) is a canvas application shell on p5.js
(global mode). It gives:

- movable and resizable panels (`DeckPanel`, `NeonDeckLayoutManager`), with
  their layout state in `localStorage`;
- canvas widgets (`DeckWidget` base): `DeckButton`, `DeckSelect`,
  `DeckCheckbox`, `DeckTextInput`, `DeckTextArea`, `DeckSlider`,
  `DeckSwitch`, `DeckNeedleDial`, `DeckProgressBar`, `DeckLedIndicator`,
  `DeckBadge`, `DeckDataTable`, `DeckTextListBox`, and more;
- themes (`UI.bg`, `UI.line`, `UI.amber`, `UI.pink`, `UI.text`, `UI.muted`,
  `UI.field`, `UI.surface`);
- a DATA FEED log (`TelemetryLog`, `LogWidget`);
- popups (`window.NeonDeck.confirm`), the DECK TOOLS panel (theme,
  fullscreen, ping, reset), and the main loop `window.DeckAppMainLoop`.

The deck uses the built bundle `dist/neon-deck.js` (made by
`bin/build-framework.js`) and `vendor/p5.js` (p5.js v1.4.1). Both files are
copied without changes into `jsA8E/js/external/`. `p5.js` is byte-identical
to the file in `neon-deck-starter` at commit `5360274`. `neon-deck.js` is the
bundle of commit `fb83a44` (2026-12-20). It has the panel header style of
commit `f6636b5` (`DeckAppConfig.panelHeaderStyle`, `"band"` or `"tab"`;
`NOTES.md`, entry of 2026-12-19) and popups that stay in view in a scrolled
window (`NOTES.md`, entry of 2026-12-20). Since 2026-12-30 it also has the
layout that follows the window (`fitPanels`, `fitLayout()`,
`NeonDeck.isLayoutFitted()`; `NOTES.md`, entry of 2026-12-30), built from the
`neon-deck-starter` commit `4795963`. Since 2027-01-01 it also has
`DeckCodeEditor` (the editor of the ASSEMBLER panel; `NOTES.md`, entry of
2027-01-01), built from the `neon-deck-starter` commit `f5da3d5`.

## 2. Design rules

1. **Separate page, no change to the base code.** The deck (`index.html`)
   and the classic view (`classic.html`) are two entry pages. The deck does
   not change `ui.js`, `js/app/*`, `js/core/*`, shaders or the C code. The
   only links between them are the CLASSIC button of the deck and the
   `#linkDeckView` link of the classic view (with its style in `style.css`).
2. **Same machine, other shell.** The deck loads the same core scripts as
   `classic.html`, in the same order, and calls the same app API
   (`A8EApp.create`, `A8EAppProxy`). It does not load `ui.js` or any
   `*_ui.js` file, because those files build the HTML interface.
3. **Reuse modules that have no DOM.** `gamepad.js`, `printer_paper.js`,
   `remote_workspace.js`, `remote_library.js`, `atr_inspector.js`, the disk
   library and the automation API are used as they are. When a `*_ui.js`
   file mixes logic and DOM (for example `remote_sync_ui.js`), the deck
   gets a small copy of the logic without DOM (`deck_remote.js`). It does
   not change the original file.
4. **One bridge between the deck and the emulator.** `deck_machine.js`
   (`window.A8EDeckMachine`) has every emulator action. It does not draw.
   The panels (`deck_panels.js`) draw and call the bridge. They never call
   the app directly for actions. They may read state, for example
   `app().isRunning()`.
5. **Same preferences as classic.html.** The deck uses the same storage keys
   (`a8e_vbxe`, `a8e.printerModel`, `a8e.remoteWorkspace.v1`, the IndexedDB
   snapshot quick slot, and the disk library). A setting made in one page
   applies in the other. The deck layout is the exception: Neon Deck
   stores it under its own page key (`DeckAppConfig.pageKey = "jsa8e_deck"`).
6. **The emulator screen stays a DOM canvas.** The emulator draws with WebGL
   (or Canvas 2D, or OffscreenCanvas in the worker). We do not copy frames
   into p5. A DOM canvas is put on top of the p5 canvas, in the SCREEN panel
   rectangle (see 4.1).
7. **Low cost.** The deck runs at 30 fps (`frameRate(30)` in `onReady`),
   because the emulator draws its own canvas. Lists rebuild only when their
   data changes (version counters). Telemetry samples only while its panel
   is visible.
8. **Generic code only.** No fixes for a specific program. Emulator behavior
   stays in the core.
9. **Small files, current JS.** `"use strict"` IIFE modules, `const`/`let`,
   classes for panels and widgets, ESLint clean on `js/deck/**`.

## 3. Files

All paths are relative to `jsA8E/`.

| File | Lines | Role |
|---|---|---|
| `index.html` | 150 | Entry page: CSS for the screen host, then the script list. |
| `js/deck/deck_boot.js` | 40 | Sets `window.A8E_BOOT_OPTIONS.videoStandard` (URL `a8e_video_standard`, then the stored preference, then NTSC). Must load before the core: on the main thread `hw.js` fixes the standard when `atari.js` loads. |
| `js/external/p5/p5.js` | 111k | p5.js v1.4.1. The only accepted external dependency of the experiment. |
| `js/external/neon-deck/neon-deck.js` | 12k | Neon Deck framework bundle. |
| `js/deck/deck_conf.js` | 8 | `window.DeckAppConfig` (page key, `panelHeaderStyle: "tab"`). Must load before `neon-deck.js`. |
| `js/deck/deck_machine.js` | 1.6k | `A8EDeckMachine`: the bridge (boot, screen, keys, media, drops, library, HostFS, VBXE, printer, debugger, snapshots, assembler, log). |
| `js/deck/deck_remote.js` | 330 | `A8EDeckRemote`: WebDAV sync logic of `remote_sync_ui.js` without DOM. |
| `js/deck/deck_telemetry.js` | 140 | `A8EDeckTelemetry`: read-only sampler for the TELEMETRY panel. |
| `js/deck/deck_widgets.js` | 640 | `A8EDeckWidgets`: deck widgets (`A8EButton`, `A8EList`, Atari keyboard, joystick, `PasswordInput`, `flowButtons`, `fitText`, `rgba`). |
| `js/deck/deck_layout.js` | 110 | `A8EDeckLayout`: layout presets, panel rectangles and the minimum canvas. Pure code (Node and page). |
| `js/deck/deck_panels.js` | 1.7k | All panels, preset switching, drop resolver, and `DeckAppMainLoop.configure(...)`. |
| `eslint.config.cjs` | | Ignores `js/external/**`; declares p5 globals for `js/deck/**` only. |

### Script order in index.html

1. `deck_boot.js` (the video standard for the core, as the inline script of
   `classic.html` does).
2. The jsA8E core, the same as `classic.html`, including the `fflate` CDN
   script (used only to open `.zip` disks; see "Open items").
3. Shared modules without DOM: `gamepad.js`, `printer_paper.js`,
   `remote_workspace.js`, `remote_library.js`.
4. `p5.js`, then `deck_conf.js`, then `neon-deck.js`.
5. `deck_machine.js`, `deck_remote.js`, `deck_telemetry.js`,
   `deck_layout.js`, `deck_widgets.js`, `deck_panels.js`. The last one calls
   `DeckAppMainLoop.configure(...)`; p5 starts after that.

### Panels

Each panel is a class with `fitToPanel(panel)`, `layout()`, `draw()`,
`drawContent()` and the mouse/key handlers. `ControlPanel` is the base: it
keeps a `controls` list, routes events to `activeControls()`, and paints an
opaque frame (see 4.4).

| Key | Class | classic.html part it copies |
|---|---|---|
| `screen` | `ScreenPanel` | Display, drive LEDs, status line, console keys (HELP, START, SELECT, OPTION, RESET). |
| `machine` | `MachinePanel` | Run/pause, power, audio, CRT, turbo, SIO turbo, OPTION at boot, keys PC, fullscreen, video, memory, VBXE, LEDs. |
| `panels` | `PanelsPanel` | Layout preset (EMULATION, WORK, DEVELOP) and show/hide buttons. |
| `media` | `MediaPanel` | OS ROM, BASIC ROM, boot disk, D1-D8. |
| `library` | `LibraryPanel` | Disk library: folders, cut/paste, trash, ATR inspector, export/import. |
| `hostfs` | `HostFsPanel` | H: files. |
| `assembler` | `AssemblerPanel` | Assembler editor (sources on H:): a `DeckCodeEditor` with 6502 colors, error lines, gutter breakpoints, LIST, FIND. |
| `debugger` | `DebuggerPanel` | Registers, step, breakpoints. |
| `snapshots` | `SnapshotPanel` | Quick save/load. |
| `printer` | `PrinterPanel` | P: model and paper. |
| `remote` | `RemotePanel` | WebDAV sync. |
| `keyboard` | `WidgetPanel(AtariKeyboardWidget)` | Virtual keyboard. |
| `joystick` | `WidgetPanel(JoystickWidget)` | Virtual joystick, also driven by a gamepad. |
| `feed` | `FeedPanel` | Neon Deck DATA FEED (the emulator log). |
| `telemetry` | `TelemetryPanel` | Deck only: live gauges (see 4.9). |

## 4. How it works

### 4.1 Emulator screen on top of the p5 canvas

- `createScreen()` makes `#deckScreenHost` (a `div`) with `canvas#screen`
  inside `#cnv`, next to the p5 canvas. CSS puts the host at `z-index: 1`,
  `position: absolute`.
- A deck control `screenSync` runs each frame. It sends the SCREEN panel
  rectangle to `M.layoutScreen(rect, holes)`.
- `holes` are the rectangles of every panel drawn after SCREEN (above it in
  the deck). `clipPathFor()` cuts them out of the host with
  `clip-path: path(evenodd, ...)`. So deck panels and popups that cover the
  screen stay visible, even though the DOM canvas is above the p5 canvas.
- The host is hidden when SCREEN is hidden or a popup is open.
- Styles are written only when the rectangle or the clip changes (a string
  key), so there is no layout work each frame.
- The canvas keeps the native aspect ratio (336x240 for A8E). With the
  worker or the CRT shader, `app.setRenderSize()` gets the size times
  `devicePixelRatio`.
- Fullscreen (F11 or the button) puts the host in fullscreen and removes
  the clip.

### 4.2 Keyboard and focus

- p5 and Neon Deck text widgets listen on `window`. Emulator keys must not
  reach them, so the screen canvas handles `keydown`/`keyup` and calls
  `e.stopPropagation()`.
- Physical keys are sent with the same event shape that `ui.js` sends to
  `app.onKeyDown` (`key`, `code`, `altGraph`, `ctrlKey`, `shiftKey`,
  `sourceToken: "phys:<code>"`).
- On blur, only physical keys are released. Virtual keys (deck keyboard,
  console keys) take focus away from the screen and must stay down until
  mouse release.
- `focusScreen()` is deferred with `setTimeout(0)`, because the p5
  `mousedown` default action takes the focus back.
- `focusGuard` (a deck control) clears `focused` on every canvas text field
  that was not clicked, so only one deck field gets typed keys.

### 4.3 File drops

- One set of `dragover`/`dragleave`/`drop` listeners on `document`.
- `M.setDropResolver(resolveDrop)`: the panels map a client point to the
  topmost visible panel under it. SCREEN mounts on D1 and boots. LIBRARY
  adds to the open folder. HOSTFS writes to H:. Other panels ignore the drop.
- Tauri gives paths, not `File` objects. `installTauriFileDropBridge()`
  reads them with the `read_dropped_file` command and uses the same router.

### 4.4 Overlapping panels

Neon Deck draws all panel frames first and then all panel contents, and its
panel fill is a little transparent. Panels that overlap then show each
other's content. `ControlPanel.drawFrame()` paints an opaque `UI.bg`
rectangle and draws the panel frame again before its content. The layout
order then gives the stacking.

### 4.5 Layout presets

- `LAYOUT_PRESETS` (`deck_layout.js`) lists the visible panels for
  EMULATION, WORK and DEVELOP, like the classic.html schemes.
  `defaultPanels(preset, viewW, viewH)` computes every panel rectangle from
  the window size.
- Three columns. The left one: the Neon Deck tools, PANELS, SNAPSHOTS. The
  middle one: the screen and the low row under it. The side one: MACHINE,
  MEDIA and one panel under them (data feed, telemetry, remote sync, and
  HostFS in DEVELOP). The panels of a column do not overlap and stay inside
  the canvas, also the panels that a preset hides (PANELS opens them in
  their preset rectangles). MEDIA gets shorter, to its minimum, to give
  TELEMETRY its 340 px. The low row keeps 320 px for its right part.
- The canvas is never smaller than `MIN_CANVAS` (1210 x 880), the size
  that holds every panel of every preset at its minimum size. In a smaller
  window the page scrolls: `index.html` has no `overflow: hidden`, and the
  canvas margins are 44 px (as in the layout), so a vertical scroll bar does
  not cause a horizontal one. The screen follows the window height, so it
  stays in view; in EMULATION the low-row panels open over the bottom of the
  screen.
- `applyLayoutPreset(name)` sets the preset in use, calls Neon Deck's
  `fitLayout()` and stores the name in `a8e_deck_layout_preset`.
- The configuration gives `fitPanels(view)`: `defaultPanels` of the preset in
  use for `view.width` x `view.height` (the window). Neon Deck calls it at
  start and on each new window size (fullscreen on and off, a maximized or
  resized window), so the panels fill the window. A refit changes only the
  rectangles: a panel opened or closed from PANELS stays so.
- When the user drags or resizes a panel, the layout stops following the
  window (`NeonDeck.isLayoutFitted()` is false). Choose the preset again to
  fit it to the window.
- Neon Deck restores a saved layout at start. A layout saved before
  2026-12-30 has no `layoutFitted`: it is kept and does not follow the window
  until a preset is chosen again. A new panel that is not in the saved state
  gets its default rectangle and is hidden in the WORK preset.

### 4.6 App creation

`createApp()` follows the order of `classic.html`: worker
(`A8EAppProxy`, if OffscreenCanvas is available), then WebGL, then
Canvas 2D. `a8e_renderer=2d` in the URL forces Canvas 2D. The proxy and the
direct app have the same method names, but proxy reads return promises.
Code that reads values must use `Promise.resolve(app.getX())`.

### 4.7 Log

`M.log(source, message, level)` queues entries until the panels call
`M.setLogSink()`. The sink writes to the Neon Deck `TelemetryLog`, which the
DATA FEED panel shows.

### 4.8 Remote sync

`deck_remote.js` has the same steps as `remote_sync_ui.js` (`establish`,
`connect`, `runSync`, `forget`, `cleanup`, auto sync every 60 s, stop after
5 min idle) and the same storage key. `describe()` returns
`{ led, label }` for the panel. `install(confirmFn)` runs after the boot,
because the sync needs the disk library. The merge question uses
`NeonDeck.confirm`.

### 4.9 Telemetry (deck only)

- `A8EDeckTelemetry.sample()` is called by the panel each frame. It sends at
  most one request every 250 ms: `getCounters()`, `getBankState()` and
  `readRange(0, $300)`. It only reads.
- CPU MHz and MIPS come from counter deltas. Speed % uses the real clock
  (PAL 1.773447 MHz, NTSC 1.78979 MHz). VBI/s comes from RTCLOK ($12-$14).
  When the counters move back (reset, snapshot), that step is skipped.
- RAM: OS free = MEMTOP ($2E5) - MEMLO ($2E7); BASIC free = MEMTOP - $90
  when PORTB enables BASIC. Register line: PORTB, SDMCTL, CHBAS, STICK0,
  STRIG0, RTCLOK, the XE bank. LED ATTRACT = bit 7 of ATRACT ($4D).
- Host JS heap from `performance.memory` (Chromium and WebView2 only).
- Widgets: two `DeckNeedleDial`, three `DeckProgressBar`, six
  `DeckLedIndicator`, and a 30 s speed trace drawn in p5.

## 5. Problems and fixes

| Problem | Fix |
|---|---|
| The emulator canvas is DOM and is always above p5, so it covered deck panels and popups. | Even-odd `clip-path` with holes for every panel above SCREEN; hide the host when a popup is open (4.1). |
| p5 and Neon Deck text fields got the emulator keys. | `stopPropagation()` on the screen canvas key events (4.2). |
| A click on a deck control took the focus from the screen; `focus()` in the same event did not work. | Deferred `focusScreen()` (4.2). |
| Two canvas text fields kept focus at the same time. | `focusGuard` control (4.2). |
| Overlapping panels were see-through. | Opaque `drawFrame()` (4.4). |
| Releasing all keys on blur also released mouse-held virtual keys. | Release only physical keys on blur (4.2). |
| The worker proxy library has no `renameFolder` (at first). | `libraryCall()` returns `null` for a missing method; the action logs "not supported" and RENAME is disabled. |
| `DeckSelect` has no `setBounds`. | `moveTo(x, y)` and set `.w`. |
| The VBXE select showed OFF after a change from code. | Sync the select from `M.state` in `drawContent()`. |
| Console keys covered the DOM screen by 3 px. | Buttons 13 px high at `panel.y + panel.h - 17`. |
| `formatSize()` uses `| 0`; a 4 GB heap limit became negative. | Own `mb()` formatter without `| 0` in the telemetry panel. |
| 11 launcher buttons did not fit in PANELS. | Buttons 18 px high with a 4 px gap. |
| `fitText` was not in scope in `deck_panels.js`. | Use `W.fitText` or the `maxW` option of `drawText`. |
| Merge of `main` into `neon_deck`: conflicts in `implementation/NOTES.md` and `implementation/jsA8E/UI.md`. | Keep both sides: the deck entry first, then the `main` entries; drop only lines that `main` replaced. No code file had a conflict, because the deck does not change base files. |
| After the merge the deck files had CRLF line ends (`core.autocrlf=true`); text replacements with `\n` failed. | Edit with a helper that converts CRLF to LF, edits, and writes CRLF back. Use `\r?\n` in regex. |
| The full-repo ESLint has errors in `js/app` and `js/core` from before. | Not ours; lint only `js/deck/**`. |
| New features on `main` (printer, VBXE, gamepad, console keys, remote sync, library folders/trash/export). | After each merge, compare `classic.html` and `ui.js` with the deck, and add what is missing through the bridge (third pass in NOTES.md). |

### Merge procedure (main into neon_deck)

1. `git merge main`. Expect conflicts only in docs.
2. For `NOTES.md` and `UI.md`, keep both entries in date order.
3. Compare the `<script>` list of `classic.html` with `index.html`. Add new
   core scripts in the same order. Add a new `js/app` module only if it has
   no DOM.
4. Check new app methods and options (`git diff <old>..main -- js/core/app_proxy.js js/app/ui.js`)
   and add them to the bridge and a panel.
5. Run the checks in section 6.

## 6. How to test

Tools (no new dependencies in the project):

- A static server: any small Node `http` server that serves the repo root,
  for example `node serve.js C:/Users/leori/GIT/A8E 8765`, then open
  `http://127.0.0.1:8765/jsA8E/index.html`.
- Headless Chrome through the DevTools protocol: a Node script that starts
  `chrome --headless=new --remote-debugging-port=9333`, opens the page,
  and runs a list of steps (`wait`, `eval`, `click`, `key`, `shot`).
  Node 22 has `fetch` and `WebSocket` built in.
- ESLint for the deck only:
  `NODE_PATH=<lint>/node_modules node <lint>/node_modules/eslint/bin/eslint.js "js/deck/**/*.js"`
  with ESLint installed outside the repo.

Repository tests (`npm run test:deck`):

- `jsA8E/tests/deck_layout.test.js` (Node only): every panel of every
  preset inside the canvas at its minimum size, in 10 window sizes; no
  overlap between the visible panels; the rule of each column.
- `jsA8E/tests/deck_layout_refit.test.js` (Chrome): DEVELOP follows a larger
  window and the window again; a panel the user drags stops it; WORK fits again.
- `jsA8E/tests/deck_panel_order.test.js`, `deck_snapshot_panel.test.js`
  and `deck_page_scroll.test.js` (harness in `jsA8E/tests/deck_cdp.js`)
  start their own server and Chrome: a panel opened from its launcher is on
  top; the SNAPSHOTS panel at its minimum size; a window smaller than the
  canvas scrolls to every panel. Without Chrome they print SKIP.

Synthetic ROM (no real ROMs in the repo): a 16 KB OS image with code at
$E000 and vectors at $FFFA. The telemetry test ROM enables the VBI NMI,
writes MEMTOP and MEMLO, and loops; the NMI increments RTCLOK:

```
E000 SEI; LDA #$40; STA $D40E; LDA #$1F; STA $2E5; LDA #$9C; STA $2E6
     LDA #$00; STA $2E7; LDA #$07; STA $2E8; loop: JMP loop
E01D INC $14; BNE +2; INC $13; RTI
FFFA NMI=$E01D RESET=$E000 IRQ=$E023
```

Load it with `A8EDeckMachine.app().loadOsRom(rom.buffer)` and a blank
8 KB BASIC ROM.

Checks that passed:

- Boot, run/pause, both backends at about 1.80 MHz, about 10 ms of p5 work
  per frame at 29 fps.
- START: CONSOL 7 -> 6 -> 7. Fake gamepad: left gives PORTA $FB; fire
  gives TRIG0 0, then 1.
- Library: folders, cut/paste, trash/restore, ATR inspection (a DOS 2 ATR
  shows its file), `.a8e` export. Drops reach the screen, library and H:.
- Printer paper and model. VBXE FX1.26 at $D640. Remote sync error state.
- Telemetry: NTSC 1.80 MHz = 100.5 %, ~60 VBI/s, 0.55 MIPS; turbo 7.2 MHz;
  pause goes to 0.
- ESLint on `js/deck/**`: 0 problems.

## 7. Guide for the sibling projects

The sibling web shells have the same structure as jsA8E: `web/classic.html`,
`web/js/app/ui.js` (DOM UI), `web/js/core/*_app.js` (machine API),
`web/js/core/app_proxy.js` (worker side), `web/emulator_worker.js`, and
shared modules (`gamepad.js`, `remote_workspace.js`, `remote_library.js`,
`disk_library.js`, `library_package.js`, `snapshot_codec.js`).

| | A8E (`jsA8E/`) | pce_ST (`web/`) | pce_MAC (`web/`) | v86_PC (`web/`) |
|---|---|---|---|---|
| App API | `A8EApp` | `PCE_STApp` (`js/core/st_app.js`) | `PCE_MACApp` (`js/core/mac_app.js`) | `V86_PCMachine` (`js/core/pc_machine.js`) |
| Worker proxy | `A8EAppProxy` | `PCE_STAppProxy` | `PCE_MACAppProxy` | no `app_proxy.js`; `ui.js` starts the worker (check `run_loop.js`) |
| Screen canvas | 336x240 | 640x400 | 512x342 | 720x400, plus `#crt` canvas |
| Special keys | HELP/START/SELECT/OPTION/RESET | F1-F10 (`function_keys_ui.js`) | none | F-keys (`function_keys_ui.js`) |
| Shared modules without DOM | gamepad, printer paper, remote | gamepad, joystick, remote (`keyboard.js` uses DOM) | remote (`keyboard.js` uses DOM) | sound, remote |
| Prefix for new globals | `A8EDeck*` | `PCE_STDeck*` | `PCE_MACDeck*` | `V86_PCDeck*` |

Check every row in the code before you use it: these names come from a
quick scan, not from a port.

### Steps

1. Read the project `CLAUDE.md`/`AGENTS.md` and `implementation/NOTES.md`.
   The sibling docs use simple English (ASD-STE100). Make a branch
   (for example `neon_deck`). Do not push or merge unless asked.
2. Copy `neon-deck.js` and `p5.js` from `neon-deck-starter` (`dist/` and
   `vendor/`) to `web/js/external/neon-deck/` and `web/js/external/p5/`.
   Keep them unchanged.
3. ESLint: ignore `js/external/**`; add the p5 globals block for
   `js/deck/**` (copy it from `jsA8E/eslint.config.cjs`).
4. Make `web/index.html`: copy the `<style>` block of `jsA8E/index.html`,
   then copy the core `<script>` list of `web/classic.html` without `ui.js`
   and the `*_ui.js` files. Add the shared modules that have no DOM. Then
   p5, `deck_conf.js` (page key such as `pce_st_deck`), `neon-deck.js`, and
   the deck scripts.
5. Copy `jsA8E/js/deck/` to `web/js/deck/` and adapt:
   - `deck_widgets.js`: keep `A8EButton`/`A8EList`/`PasswordInput`/helpers
     (rename the prefix). Replace the Atari keyboard widget with one for
     the target keyboard, or start with no virtual keyboard. The
     joystick widget is useful for the ST only.
   - `deck_machine.js`: this is the main port work. Keep the generic parts
     unchanged: screen overlay (4.1), key routing (4.2), drops (4.3), log,
     file pickers and downloads, library calls through `libraryCall()`,
     snapshots, and remote. Change `NATIVE_W`/`NATIVE_H`, `createApp()`
     (the project's app/proxy and renderer options), the ROM and media
     functions (floppies, hard disks instead of D1-D8), and the key event
     shape that the project's `ui.js` sends to the app. Remove A8E-only
     parts (VBXE, printer, HostFS, assembler, Atari debugger) unless the
     project has them.
   - `deck_remote.js`: compare with the project's `remote_sync_ui.js` (the
     shell code is shared, so it is mostly a rename).
   - `deck_panels.js`: keep `ControlPanel`, `WidgetPanel`, `FeedPanel`,
     `PanelsPanel`, `screenSync`, `focusGuard`, presets, `resolveDrop`, and
     the `configure(...)` call. Rebuild MACHINE and MEDIA from the
     project's `classic.html` controls. Replace the console keys with the
     project's special keys.
   - `deck_telemetry.js`: keep the counter math (MHz, speed %, MIPS, host
     heap). Check that `getCounters()` returns a cycle and an instruction
     counter, and use the project's real clock (ST: `ST_CPU_CLOCK` =
     8000000 in `st_app.js`; Mac Plus 7.8336 MHz; PC: the configured speed).
     Replace the Atari RAM values with values of the target system. Check
     them against the project reference before you use them. Candidates:
     - ST (TOS system variables): `_frclock` $466 (VBL count), `_hz_200`
       $4BA (200 Hz timer), `phystop` $42E, `_membot` $432, `_memtop` $436.
     - Mac (low-memory globals): `Ticks` $16A, `MemTop` $108,
       `ApplZone` $2AA, `HeapEnd` $114.
     - PC (BIOS data area): timer ticks $46C (18.2 Hz), base memory size
       $413 (KB), video mode $449.
6. Start with the SCREEN, MACHINE, MEDIA, PANELS and DATA FEED panels and
   test boot, run/pause, keys and drops. Then add the library, snapshots,
   remote and telemetry.
7. Test as in section 6 with the project's own test ROM or boot image.
   Check that `git diff main --stat` shows no base files.
8. Add an entry to the project `implementation/NOTES.md` and, if the
   project has one, its UI notes. Run the project test suite to show that
   nothing in the base changed.

### Things that are the same in all projects

- The screen overlay with the clip path, the deferred focus, the key
  `stopPropagation`, the opaque panel frame, the drop resolver, and the
  presets. Copy them as they are.
- The layout rule (three columns, a minimum canvas that holds every panel,
  the page scrolls in a smaller window). The siblings keep it in
  `deck_logic.js` (`defaultPanels`, `MIN_CANVAS`); A8E in `deck_layout.js`.
- The rule that proxy reads return promises (`Promise.resolve(...)`).
- The 30 fps deck frame rate.
- The CRLF note: if `core.autocrlf=true`, edit tools that match `\n` fail
  on these files.

## 8. Open items

- Legal review: p5.js v1.4.1 is LGPL-2.1 (the bundle also has MIT parts);
  `neon-deck-starter` has no license file. Decide before any release.
- `fflate` comes from a CDN (as in `classic.html`), only for `.zip` disks.
  For offline use: copy it to `js/external/` or use `DecompressionStream`.
  This also applies to `classic.html`.
- Not covered: real OS/BASIC boot test, library search and sort, the ATR
  editor, a mobile layout, a Tauri drop test on a HiDPI screen, a real
  WebDAV server test.
- Not ported on purpose: the Atari model color themes of `classic.html`
  (the deck uses Neon Deck themes) and the LED sprite.
