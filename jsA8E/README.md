# jsA8E (Browser Port)

> Hardware emulation reference: Before implementing any Atari 800 XL PAL/NTSC hardware emulation, use the [AHRM](/AHRM/index.md) as reference.

Browser-based Atari 800 XL emulator port of the native C/SDL `A8E` implementation.

## Runtime Overview

- No build step required (plain HTML + JS modules).
- WebGL2/WebGL path uses shader-based decode + CRT post-process.
- If WebGL is unavailable (or shader/program init fails), rendering falls back to 2D canvas.
- Audio uses `AudioWorklet` when available, with `ScriptProcessorNode` fallback.

## Current Emulation Status

### VBXE

VBXE is optional and disabled by default. Select FX 1.20, FX 1.24, FX 1.26,
or FX 1.26r and either the `$D600` or `$D700` page from the machine settings.
The selected profile is persisted and rebuilding the machine applies the
corresponding memory map. When VBXE is enabled, jsA8E uses the worker
OffscreenCanvas when available; main-thread WebGL and Canvas 2D remain
supported fallbacks.

The practical compatibility milestone is complete: the device covers its
registers, 512 KiB VRAM, XDL graphics/text paths, attribute maps, MEMAC,
blitter, completion IRQ, snapshots, and the supplied real-software gates.
The remaining work is primarily mid-scanline overlay/map spans, broader
GTIA-special and collision differentials, exact blitter phase timing, and
visual Altirra comparison. Worker/fallback parity has a Chromium smoke test;
an automated browser regression remains.

VBXE is experimental: the known differences from Altirra, the open validation
gaps and the test-infrastructure issues are listed in
[Known issues and pending work](../implementation/VBXE_ROADMAP.md#known-issues-and-pending-work).
`npm run test:vbxe:browser` needs Chromium over CDP on port 9222 and drives
the page it finds there, so use a throw-away browser for it.

For the implementation contract, support matrix, diagrams, test commands, and
stage exit criteria, see [`../implementation/VBXE.md`](../implementation/VBXE.md)
and [`../implementation/VBXE_ROADMAP.md`](../implementation/VBXE_ROADMAP.md).

Notes for running VBXE software: the D600 blitter demo asks `E:` for a line
when BASIC is enabled, so enable Option-on-Start (BASIC off) or press ENTER
and then a key, as in Altirra. Popeye needs `START` twice (title to menu, menu
to game). Large XEXs load at normal SIO speed and take thousands of frames.

VBXE regression commands:

```sh
cd jsA8E
npm run test:vbxe:full
```

The current JS renderer includes the raster-timing pass:

- visible playfield/background rendering is on the per-color-clock path
- visible player/missile output is interleaved on the scanline timing path
- visible blank/background-only lines now spend the leading color-burst clocks invisibly before drawing the rest of the line
- VBI and DLI NMIs follow the AHRM cycle-7/cycle-8 latch and gating model
- VSCROL uses the live mode-line row counter and documented deadline behavior
- mid-scanline CHBASE writes use the AHRM two-color-clock delayed latch

The browser timing pass now covers the legacy-style active-line geometry, HSCROL handling, visible PMG interleaving, blank-line color-burst behavior, VBI/DLI timing, VSCROL, and CHBASE timing. Remaining work is broader regression verification against raster-effect content and any localized title-specific differences that show up during that sweep. The current verification checklist lives in [../legacy/COLOR_CLOCK_ACCURACY.md](../legacy/COLOR_CLOCK_ACCURACY.md).

## Extended Memory

The Memory selector and automation API support the AHRM profiles below:

The browser UI defaults to NTSC timing and 128K (130XE) memory when no
explicit or saved machine preference exists. PAL and 64K remain selectable.

| Profile | Automation value |
|---------|------------------|
| 64K | `none` |
| 128K (130XE) | `130xe-128k` |
| 192K (RAMBO) | `rambo-192k` |
| 256K (RAMBO) | `rambo-256k` |
| 320K (RAMBO) | `rambo-320k` |
| 320K (COMPY) | `compy-320k` |
| 576K (RAMBO) | `rambo-576k` |
| 576K (COMPY) | `compy-576k` |
| 1088K (RAMBO) | `rambo-1088k` |
| Ultimate1MB (1MB) | `ultimate1mb` *(WIP)* |

RAMBO and COMPY bank layouts, CPU/ANTIC windows, BASIC/Self-Test overlays,
and bank persistence are implemented. Ultimate1MB currently provides the AHRM
memory mapping and UCTL (`$D380`), UAUX (`$D381`), and COLDF (`$D383`) register
behavior, with UCTL modes for 64K, 320K RAMBO, 576K COMPY, and 1088K-compatible
mapping. Ultimate1MB BIOS/flash, RTC, PBI devices, and external peripherals
are not yet emulated.

## Run

Serve from HTTP (not `file://`) because shader and optional ROM auto-load use `fetch()`:

```sh
python -m http.server 8000
# open http://localhost:8000/jsA8E/
```

The folder opens the main view, the Neon Deck page (`index.html`). The classic
view is `classic.html`: the CLASSIC button of the deck's MACHINE panel opens
it, and its deck button (next to the layout buttons) comes back. Both views
share the disk library, the preferences and the snapshots.

## Tauri Desktop Shell

The optional `../src-tauri/` project wraps this same static frontend in a
native Tauri window. Browser development remains available with the command
above. For native development, keep the server running and launch Tauri from
the repository root:

```sh
cargo tauri dev --config src-tauri/tauri.conf.json
```

Tauri development uses `http://127.0.0.1:8090/jsA8E/`, so start the server on
port `8090` for that mode. This port is only a development-server requirement;
the packaged AppImage embeds the frontend, uses Tauri's internal asset
protocol, and does not open a local TCP listening port.

Release builds package `jsA8E/` into the desktop application. The native
WebView has no browser tab bar, allowing AtariWriter `Ctrl+letter` commands to
reach the emulator without browser chrome shortcuts competing for them.

From the repository root, Linux packaging can be run with:

```sh
./scripts/build-tauri-linux.sh
```

Tauri build requirements are platform-specific. Rust, Cargo, the Tauri CLI,
and Python are only needed for development or packaging. Windows uses
WebView2, macOS uses its system WebKit, and Linux uses WebKitGTK supplied by
the distribution. The generated Linux package declares its WebKitGTK and GTK
runtime dependencies, so the release target should use a known Debian/Ubuntu
baseline or another distribution-specific package format. See
[`../implementation/tauri.md`](../implementation/tauri.md) for the complete
portability notes. The current frontend still references Font Awesome and
`fflate` from CDNs; these should be made local for an offline desktop release.

## Build Version Tooltip

- Tooltip version text is loaded from `jsA8E/version.json` at runtime.
- The GitHub workflow `.github/workflows/update-jsa8e-version.yml` updates that file automatically when a release is published.
- Local/manual update is just:
  - set `jsA8E/version.json` to the new tag (for example `v1.3.0`)
  - commit and push

## ROM and Boot Requirements

Required ROM files:

- `ATARIXL.ROM` (16 KB)
- `ATARIBAS.ROM` (8 KB)

Behavior:

- The emulator only becomes start-ready after both ROMs are loaded.
- Load ROMs via the top bar file inputs, or
- Serve from repo root and let auto-load try `../ATARIXL.ROM` and `../ATARIBAS.ROM`.
- If a server ROM is absent, a previously selected user ROM is restored from
  origin-scoped IndexedDB. New file-input selections replace the saved copy;
  the trash button in the secondary controls deletes both saved ROMs. The
  browser does not send these selected ROM bytes to the project server.
- After the server and IndexedDB checks, a popup appears if one or both ROMs
  are still missing. It names the missing ROM and provides direct **Load OS
  ROM** and **Load BASIC ROM** actions. The popup closes automatically once
  both ROMs are loaded, or can be dismissed temporarily.
- Disk image/program load (`Open Disk`) accepts `.atr`, `.xex`, and `.zip`.
  - `.zip` archives are scanned for the first `.atr` (preferred) or `.xex` entry and loaded directly.
  - `.xex` files are converted in-memory to an ATR-compatible boot stream using the same XEX boot loader logic as the native path.
  - Headerless, standard-geometry sector dumps described by AHRM Appendix B are accepted and normalized internally as ATR media; ambiguous raw-image sizes are rejected.
- When D1 is empty at startup, the machine starts into Atari BASIC, as the
  real machine does; the library puts back the disk that was in D1 before,
  and the machine boots from it.
  Loading a disk through **Open Disk** restarts into it.
  The Disk Library status confirms each mount action without prompting for a
  reset. Drive changes take effect without restarting, so the running program
  can request another side; use **Full Reset** when you want to boot from the
  current D1 image. The start waits until the Atari OS ROM is loaded.

## Full Library

Open **Disk Library** from the browser workspace to manage ATR and XEX media
without restarting the emulator. The library supports folders, nested uploads,
global search, per-file download/move/delete actions, blank ATR creation, and
mounting or unmounting entries in the D1:-D8: workspace. The mounted-devices
panel shows the logical path and current state of each occupied drive.

The toolbar also provides:

- ATR/XEX and mounted/dirty/clean filters, plus name/type/size/modified sorting;
- complete-library export and mounted-workspace export as `.a8e` packages;
- package import with validation preview, confirmation, progress, and
  cancellation;
- recoverable Trash with restore, permanent purge, and age-based purge;
- browser storage-capacity reporting.

Selecting an ATR opens a read-only contents view. Recognized DOS 2.x/MyDOS
images expose their directory and internal-file download, ATASCII preview, and
hexadecimal fallback. The ATR integrity action checks geometry, VTOC bounds,
directory records, sector chains, sharing, cycles, and payload lengths. Unknown
filesystems remain usable and are reported as unrecognized rather than being
modified.

Packages use the dependency-free `.a8e` format: `library.json` plus
content-addressed payloads in `blobs/`. Imports validate paths, hashes,
formats, schema compatibility, and configurable size limits before the
transaction commits. Equal content is deduplicated. Divergent content is
preserved non-destructively; an incoming name collision in the same folder is
renamed with filesystem-style suffixes such as `file(1).atr` and
`file(2).atr`. No generic binary merge is attempted for ATR/XEX files.

### Remote library sync (optional, WebDAV)

The title bar of the Disk Library has a sync control (LED + button, gear for
settings). It synchronizes the library with a WebDAV folder (tested with
Nextcloud) so several browsers can share one library:

- **Mounted disks only** (one `workspace.a8e`) or **Whole library**
  (`library.json` + `blobs/`, only missing files are transferred);
- writes are guarded by ETag preconditions, merges are non-destructive
  (divergent edits keep both variants, deletions go to Trash, a later edit
  always beats a delete);
- deletions, folder renames and entry moves propagate; the remote is polled
  every minute and an *Update* indicator appears when it changed, with an
  automatic sync after 5 minutes without activity (optional);
- the application password is kept in memory only unless you opt in to
  "Remember the password on this device" (stored unencrypted, reconnects on
  load); the server must allow CORS for the jsA8E origin;
- "Clean up remote" removes remote files that no entry references any more
  (older than 7 days; needs `DELETE` in the server CORS methods).

Server setup, protocol, sequence diagrams and limitations are documented in
`implementation/OnlineDrive.md`. Native A8E does not have remote sync yet.

The browser library is backed by IndexedDB and preserves folders, revisions,
preferred revisions, metadata, and workspace assignments between sessions.
For the shared package contract and native parity details, see the [Full
Library implementation notes](../implementation/full_library.md).

## Controls

See the [root README](../README.md#controls) for the shared keyboard, joystick, and console key mappings.

Additional browser-only triggers:

| Key | Function |
|-----|----------|
| Right Control | TRIG2 |
| F1 | HELP |
| **F11** | Toggle fullscreen mode. A brief overlay also shows "Press Escape or F11 to exit fullscreen" when entering. |

## UI Toggles / Features

- **CRT** toggles the display filter without restarting emulation. Turn it off for sharp palette pixels without curvature, scanlines, or color bleeding. The preference is saved between sessions; CRT is on by default.

- Start/Pause, Reset, Fullscreen
- PAL/NTSC selector for video standard selection at boot
- CPU Turbo (`~4x` speed multiplier)
- SIO Turbo (accelerates SIO transfer timing only)
- Audio On/Off
- On-screen joystick panel toggle
- On-screen Atari keyboard toggle
- Keyboard map toggle (translated symbol mapping for local keyboard layouts vs. original Atari layout)
- Option-on-Start toggle (off by default; hold OPTION during boot for BASIC-off style boot behavior)

On smaller/mobile layouts, the virtual keyboard starts hidden by default.
Mobile layouts also replace the stacked desktop tool column with a fixed
bottom action bar and one focused, scrollable tool overlay at a time. The
`More` sheet keeps CRT, turbo, fullscreen, ROM, assembler, snapshot, and
machine settings available without crowding the main emulator view.

For quick hardware checks from the browser console, `window.peek(address)` is available after boot. A useful example is `peek(53268)`, which reads the GTIA PAL/NTSC detect register and now returns `1` in PAL and `15` in NTSC.

## HostFS (H: Device)

The H: device panel exposes a virtual host filesystem to the emulated Atari.

- Upload files or entire folders via the toolbar or drag-and-drop.
- Files are accessible from the Atari via the `H:` device (e.g. `OPEN #1,4,0,"H:FILE.TXT"`).
- Select files to download them to the browser or delete them.
- File list supports sorting by name, type, and size.
- `.XEX` files have a row-level **Run** action that reads the file from H:,
  loads it into D1:, and starts the emulator. This is a direct emulator action;
  it does not add an Atari-side CIO command for executing files through H:.

To use it, open the HostFS panel, locate an existing `.XEX`, and click the
play icon in that file's action column. The status bar reports the load and
run state. The emulator must have its ROMs loaded and be ready before running
the file.

## Assembler

The built-in 6502 assembler editor integrates with HostFS.

- Source files are read from and written to HostFS (`H:`).
- **Assemble** compiles the source and writes a `.XEX` to HostFS.
- **Run** saves, assembles, loads the resulting XEX into D1:, and starts the emulator.

Keyboard shortcuts:

| Shortcut | Function |
|----------|----------|
| Ctrl+S | Save source to HostFS |
| Ctrl+Shift+B | Assemble |
| Ctrl+Enter | Run (save → assemble → load → start) |

### Debugger

The assembler panel includes a source-level debugger:

- Set breakpoints by clicking in the gutter.
- Execution pauses when a breakpoint address is hit.
- **Step** — execute the next instruction and pause again.
- **Step Over** — execute a subroutine call without stepping into it.
- **Continue** — resume execution until the next breakpoint.

The current debugger is intended for single-source 6502/XEX development. It
does not yet provide conditional breakpoints, memory watchpoints, direct
register editing, call-stack/watch windows, or integrated memory and
disassembly panels. The CPU implements all 151 official NMOS 6502 opcodes and
a broad set of undocumented opcodes; the full coverage and the unsupported
unstable encodings are documented in
[`implementation/jsA8E/COMPILER_DEBUGGER.md`](../implementation/jsA8E/COMPILER_DEBUGGER.md).

## Automation API

jsA8E now exposes a stable automation surface through `window.A8EAutomation` in the browser and `createHeadlessAutomation(...)` in Node.

The full public API reference lives in [AUTOMATION.md](AUTOMATION.md). This README keeps the short overview in sync with that document.

Primary domains:

- `whenReady()`, `getCapabilities()`, `getSystemState()`
- `system.*` for lifecycle, boot/reset options, cache-busting reload, wait helpers, and snapshot save/load
- `media.*` for ROM and disk control, including `loadRomFromUrl(...)`, `mountDiskFromUrl(...)`, and mounted-media queries
- `input.*` for keyboard, joystick, and console keys, including `getConsoleKeyState()` and timed console-key presses
- `debug.*` for breakpoints, stepping, counters, memory, trace, source context, disassembly, and `runUntilPcOrSnapshot(...)`
- `dev.*` for HostFS access, file-state helpers, assembly, `runXex(...)`, and `runXexFromUrl(...)`
- `artifacts.*` for screenshot/artifact capture, including `captureFailureState(...)`
- `events.*` for `attached`, progress, pause, fault, `debugState`, build, and HostFS subscriptions

Reset-time bank overrides are available for bring-up flows that need a specific boot mapping. `system.reset({ portB: 0xFF })`, `system.boot({ portB: 0xFF })`, and `dev.runXex({ ..., resetOptions: { portB: 0xFF } })` apply the initial PIA `PORTB` value before the cold-reset memory map is built. The browser UI also exposes a memory-profile selector, and the same reset path accepts `memoryExpansion` for 64K, 130XE, RAMBO, COMPY-style bank maps, and the initial Ultimate1MB 1MB model.

Ultimate1MB currently implements the AHRM memory mapping and the essential `UCTL ($D380)`, `UAUX ($D381)`, and `COLDF ($D383)` register behavior. `UCTL` modes `00`, `01`, `10`, and `11` select 64K, 320K RAMBO, 576K COMPY, and 1088K-compatible mappings respectively. BIOS selection, flash storage, RTC, PBI devices, and external peripherals are not yet emulated.

Worker-backed control calls now acknowledge completion before `system.start()`, `system.pause()`, and `system.reset()` resolve, and `getSystemState({ timeoutMs })` returns partial state with an `error` object instead of hanging forever when one backend read stalls. For deterministic headless/manual fallback, boot with `?a8e_worker=0` (or set `window.A8E_BOOT_OPTIONS = { worker: false }` before `ui.js` runs) to force the main-thread backend.

Flat compatibility aliases still exist, so earlier calls such as `start()`, `runUntilPc()`, or `captureScreenshot()` continue to work.

### MCP server

Full guide: [implementation/MCP.md](../implementation/MCP.md).

For Codex-style MCP clients, `mcp_server.js` exposes the same headless runtime through a local stdio bridge. Start it with `npm run mcp` from `jsA8E/`. It keeps the server surface small and maps grouped automation actions through `get_capabilities`, `get_system_state`, and `call_automation`.

The `printer` domain (`getText`, `getHtml`, `getLines`, `getLineCount`, `clear`, `getModel`, `setModel`) reads what the emulated SIO printer printed.

Binary inputs use base64 strings or local file paths, and screenshot results return an MCP image content block plus base64 data in `structuredContent`.

### Browser-less Node bootstrap

jsA8E now also ships a supported Node bootstrap at `jsA8E/headless.js` for browser-less automation.

- For external agents, CI harnesses, screenshot/snapshot jobs, and other scripted control flows, this is the preferred integration path.
- `createHeadlessAutomation(options)` loads the same core and automation scripts into a Node `vm` context, creates the no-worker app backend, and attaches the normal grouped automation API.
- `options.roms.os` and `options.roms.basic` accept `ArrayBuffer`, typed arrays, `Buffer`, byte arrays, or filesystem paths.
- Headless mode uses the 2D/software renderer, keeps audio disabled by default, and drives continuous execution through a synthetic `requestAnimationFrame` loop so wait helpers and `system.start()` work without a browser.
- `HostFS` falls back to the existing in-memory mode unless you inject your own `indexedDB` global through `options.globals`.

Use the browser-attached `window.A8EAutomation` facade mainly for in-page tooling, manual experiments, or browser harnesses that specifically need to live inside the emulator page.

Example:

All URL-based loaders (`loadRomFromUrl`, `mountDiskFromUrl`, `runXexFromUrl`) share the same deterministic fetch controls: `cacheBust`, `cacheBustParam`, `cache`, `credentials`, `mode`, and `fetch` / `requestInit`.

```js
const api = await window.A8EAutomation.whenReady();
await api.media.loadOsRomFromUrl("/roms/ATARIXL.ROM", { cacheBust: "build-20260311" });
await api.media.loadBasicRomFromUrl("/roms/ATARIBAS.ROM", { cacheBust: "build-20260311" });

const build = await api.dev.assembleSource({
  name: "HELLO.ASM",
  text: ".ORG $2000\nSTART: JMP START\n.RUN START\n",
});

await api.debug.setBreakpoints([0x2000]);
await api.dev.runXex({ build });
const stop = await api.debug.waitForBreakpoint({ timeoutMs: 5000 });

const cpu = stop.debugState;
const sourceContext = await api.debug.getSourceContext({
  pc: cpu.pc,
  beforeLines: 5,
  afterLines: 5,
});
const disassembly = await api.debug.disassemble({
  pc: cpu.pc,
  beforeInstructions: 8,
  afterInstructions: 8,
});
const snapshot = await api.system.saveSnapshot();
const failure = await api.debug.runUntilPcOrSnapshot(0x2000, {
  maxInstructions: 500000,
  screenshot: true,
  ranges: [{ label: "DOSVEC", start: 10, length: 4 }],
});
await api.system.loadSnapshot(snapshot.bytes, { resume: "saved" });
```

Headless example:

```js
const path = require("node:path");
const { createHeadlessAutomation } = require("./headless");

const runtime = await createHeadlessAutomation({
  roms: {
    os: path.resolve("..", "ATARIXL.ROM"),
    basic: path.resolve("..", "ATARIBAS.ROM"),
  },
  turbo: true,
});

const api = runtime.api;
await api.system.start();
await api.system.waitForCycles({ count: 20000, timeoutMs: 5000 });
await api.system.pause();

await runtime.dispose();
```

`captureScreenshot()` returns PNG data. `collectArtifacts()` and `captureFailureState()` now return schema-versioned JSON bundles (`artifactSchemaVersion: "2"`) that include debug state, counters, trace tail, bank state, mounted media, console-key state, memory dumps, optional disassembly/source context, and optional screenshots. Wait helpers such as `waitForPc()` / `waitForBreakpoint()` return these structured failure bundles on timeout instead of only throwing a generic timeout error.

`getCapabilities()` also returns the current automation contract/version flags (`apiVersion`, `artifactSchemaVersion`) and feature booleans such as `worker`, `hostfs`, `assembler`, `urlRomLoad`, `urlDiskLoad`, `urlXexLoad`, `progressEvents`, `snapshots`, and `resetPortBOverride`. `getSystemState()` reports the current ROM/media/debug snapshot, console-key state, HostFS summary, and the last assembler build record.

Additional helpers for tool-driven input:

- `input.focusDisplay()`
- `input.keyDown(eventLike)`, `input.keyUp(eventLike)`, `input.tapKey(eventLike, options)`
- `input.typeText(text, options)`
- `input.setJoystick({ up, down, left, right, trigger })`
- `input.getConsoleKeyState()`
- `input.setConsoleKeys({ option, select, start })`
- `input.pressConsoleKey("start", { holdMs: 200 })`
- `input.releaseAllInputs()`
- `system.waitForFrames({ count })`, `system.waitForCycles({ count })`
- `system.saveSnapshot(options)`, `system.loadSnapshot(data, options)`
- `dev.renameHostFile(oldName, newName)`, `dev.lockHostFile(name)`, `dev.unlockHostFile(name)`
- `dev.getHostFileStatus(name)`, `dev.waitForHostFsFile(name, options)`, `dev.getLastBuildResult(options)`
- `system.reload({ cacheBust: true })`
- `events.subscribe(handler)` for all automation events
- `events.subscribe("progress", handler)` for fetch/boot/wait checkpoints



