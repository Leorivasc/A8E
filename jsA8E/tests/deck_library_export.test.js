"use strict";

// The Neon Deck page (index.html) in a real headless Chrome: EXPORT and WORKSPACE of the
// disk library download a ZIP package (.a8e), with the machine in the worker and on the
// main thread (?a8e_no_worker=1). Bug: on the main thread the library gives the package
// as an ArrayBuffer (result.buffer), the deck read result.bytes, and the download was a
// 9-byte file with the text "undefined".
//
// Same harness as deck_page_scroll.test.js: without Chrome it prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure.
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

// Exports the library (or the workspace) and returns the downloaded file: its name, its
// size and its first 4 bytes. The download itself is stopped (no click).
function exportExpression(workspaceOnly) {
  return `(async function () {
    var files = [];
    var create = URL.createObjectURL;
    var click = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = function (blob) { files.push({ blob: blob }); return create.call(URL, blob); };
    HTMLAnchorElement.prototype.click = function () { if (files.length) files[files.length - 1].name = this.download; };
    try {
      await A8EDeckMachine.exportLibrary(${workspaceOnly});
    } finally {
      URL.createObjectURL = create;
      HTMLAnchorElement.prototype.click = click;
    }
    if (files.length !== 1) return { count: files.length };
    var head = Array.from(new Uint8Array(await files[0].blob.slice(0, 4).arrayBuffer()));
    return { count: 1, name: files[0].name, size: files[0].blob.size, head: head };
  })()`;
}

async function main() {
  const deck = await openDeck("deck_library_export.test.js");
  if (!deck) return;
  try {
    for (const c of [{ query: "", label: "worker" }, { query: "?a8e_no_worker=1", label: "main thread" }]) {
      // Arrange: the deck with the machine in the worker or on the main thread.
      await deck.evaluate("location.href = location.pathname + '" + c.query + "'; true");
      await new Promise(function (r) { setTimeout(r, 500); });
      await deck.waitFor("window.A8EDeckMachine && window.DeckAppMainLoop && DeckAppMainLoop.ready && location.search === '" + c.query + "'", "the deck (" + c.label + ")");
      await deck.waitFor("(function () { var a = window.A8EDeckMachine; return !!(a && a.listLibraryFolders && a.listLibraryFolders('root')); })()", "the library (" + c.label + ")");
      for (const w of [{ only: false, name: "library.a8e" }, { only: true, name: "workspace.a8e" }]) {
        // Act: EXPORT or WORKSPACE.
        const file = await deck.evaluate(exportExpression(w.only));
        // Assert: one ZIP file (local file header "PK\3\4"), not the text "undefined".
        assert.strictEqual(file.count, 1, c.label + " " + w.name + ": one download");
        assert.strictEqual(file.name, w.name, c.label + ": file name");
        assert.deepStrictEqual(file.head, [0x50, 0x4b, 0x03, 0x04], c.label + " " + w.name + ": a ZIP package, got " + JSON.stringify(file));
        assert.ok(file.size >= 22, c.label + " " + w.name + ": size " + file.size);
      }
    }
    console.log("deck_library_export.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
