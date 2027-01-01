"use strict";

// Renaming a disk of the library, in a real headless Chrome:
// - the deck (index.html), with the machine in the worker and on the main thread: the
//   selected disk, a name in the NAME field and RENAME. The disk keeps its drive, and the
//   drive (MEDIA) shows the new name. A name without the extension gets it; a name that
//   another disk of the folder has is refused.
// - the classic view (classic.html): the pen button of a disk row.
// Before the change the library had no rename for disks (only for folders).
//
// Same harness as deck_page_scroll.test.js: without Chrome it prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure.
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

const LIBRARY = "A8EDeckMachine.state.app.getDiskLibrary()";

async function main() {
  const deck = await openDeck("deck_library_rename.test.js");
  if (!deck) return;
  const evaluate = deck.evaluate;
  const waitFor = deck.waitFor;
  const fileNamed = function (name) {
    return LIBRARY + ".listFiles().find(function (f) { return f.name === " + JSON.stringify(name) + "; })";
  };
  // Selects the disk in DISK LIBRARY, types the name and clicks RENAME on the canvas.
  const renameOnDeck = async function (diskName, newName) {
    const point = await evaluate(`(function () {
      var p = DeckAppMainLoop.panelWidgets.find(function (e) { return e.key === 'library'; }).widget;
      var f = ${fileNamed(diskName)};
      p.folderId = 'root';
      p.list.selectedKey = 'file:' + f.id;
      p.nameInput.setValue(${JSON.stringify(newName)});
      var b = p.fileTools.find(function (t) { return t.label === 'RENAME'; });
      var c = document.querySelector('#cnv canvas.p5Canvas').getBoundingClientRect();
      return { x: c.left + b.x + b.w / 2, y: c.top + b.y + b.h / 2 };
    })()`);
    await deck.click(point);
  };
  try {
    await deck.page("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    for (const c of [{ query: "", label: "worker", disk: "W-DISK.ATR" }, { query: "?a8e_no_worker=1", label: "main thread", disk: "M-DISK.ATR" }]) {
      // Arrange: the deck, a blank disk in D1:, another disk in the same folder.
      await evaluate("location.href = location.pathname + '" + c.query + "'; true");
      await new Promise(function (r) { setTimeout(r, 500); });
      await waitFor("window.A8EDeckMachine && A8EDeckMachine.state.app && DeckAppMainLoop.ready && location.search === '" + c.query + "' && " + LIBRARY + " && " + LIBRARY + ".isRestored()", "the deck (" + c.label + ")");
      await evaluate(`(async function () {
        var l = ${LIBRARY};
        var disk = await l.createBlankAtr(${JSON.stringify(c.disk)}, 'root');
        await l.createBlankAtr('TAKEN-${c.label === "worker" ? "W" : "M"}.ATR', 'root');
        await A8EDeckMachine.mountLibraryFile(disk, 0);
        return true;
      })()`);
      await waitFor("A8EDeckMachine.state.driveNames[0] === " + JSON.stringify(c.disk), c.label + ": " + c.disk + " in D1:");

      // Act: RENAME with a name without the extension.
      await renameOnDeck(c.disk, "Renamed " + c.label);
      const want = "Renamed " + c.label + ".ATR";
      // Assert: the new name, with the extension; still in D1:, and the drive shows it.
      await waitFor(fileNamed(want), c.label + ": the new name");
      const inDrive = await evaluate("Promise.resolve(A8EDeckMachine.state.app.getMountedDiskForDeviceSlot(0)).then(function (d) { return d && d.libraryId; })");
      assert.strictEqual(inDrive, await evaluate(fileNamed(want) + ".id"), c.label + ": still in D1:");
      await waitFor("A8EDeckMachine.state.driveNames[0] === " + JSON.stringify(want), c.label + ": D1: shows the new name");

      // Act: the name of the other disk (other case). Assert: refused, the name stays.
      await renameOnDeck(want, "taken-" + (c.label === "worker" ? "w" : "m") + ".atr");
      await new Promise(function (r) { setTimeout(r, 400); });
      assert.ok(await evaluate("!!" + fileNamed(want)), c.label + ": a taken name is refused");
    }

    // The classic view: the pen of the disk row renames it (prompt answered "Classic").
    await evaluate("location.href = '/classic.html'; true");
    await waitFor("location.pathname === '/classic.html' && !!document.querySelector('button.disklib-rename-btn[title=\"Rename TAKEN-W.ATR\"]')", "the classic view with the library");
    await evaluate("window.prompt = function () { return 'Classic'; }; document.querySelector('button.disklib-rename-btn[title=\"Rename TAKEN-W.ATR\"]').click(); true");
    await waitFor("!!document.querySelector('button.disklib-rename-btn[title=\"Rename Classic.ATR\"]') && !document.querySelector('button.disklib-rename-btn[title=\"Rename TAKEN-W.ATR\"]')", "the classic row with the new name");
    console.log("deck_library_rename.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
