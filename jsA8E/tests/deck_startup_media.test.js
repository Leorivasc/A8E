"use strict";

// The start of the machine in a real headless Chrome: with an empty library, D1: stays
// empty, in the deck (index.html, with the worker and on the main thread) and in the
// classic view (classic.html). Before, both views put the built-in standby.xex (a
// "load a disk" screen) in an empty D1: and started it, so the machine never started
// into BASIC, and a disk mounted in D1: during that download was replaced.
//
// Same harness as deck_page_scroll.test.js: without Chrome it prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure.
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

// The time the old code needed to download and mount standby.xex from the local server
// was below 1 second; wait longer than that after the library restore.
const SETTLE_MS = 2500;

async function main() {
  const deck = await openDeck("deck_startup_media.test.js");
  if (!deck) return;
  const evaluate = deck.evaluate;
  const waitFor = deck.waitFor;
  try {
    const views = [
      { path: "/", query: "", label: "deck, worker", app: "A8EDeckMachine.state.app", ready: "window.A8EDeckMachine && A8EDeckMachine.state.app && DeckAppMainLoop.ready" },
      { path: "/", query: "?a8e_no_worker=1", label: "deck, main thread", app: "A8EDeckMachine.state.app", ready: "window.A8EDeckMachine && A8EDeckMachine.state.app && DeckAppMainLoop.ready" },
      { path: "/classic.html", query: "", label: "classic view", app: "A8EUI.getApp()", ready: "window.A8EUI && A8EUI.getApp()" },
    ];
    for (const v of views) {
      // Arrange: open the view and wait for the library restore (an empty library).
      await evaluate("location.href = " + JSON.stringify(v.path + v.query) + "; true");
      await new Promise(function (r) { setTimeout(r, 500); });
      const library = v.app + ".getDiskLibrary()";
      await waitFor("location.pathname === " + JSON.stringify(v.path) + " && location.search === " + JSON.stringify(v.query) +
        " && " + v.ready + " && " + library + " && " + library + ".isRestored()", v.label + ": the library restore");
      await new Promise(function (r) { setTimeout(r, SETTLE_MS); });

      // Assert: no standby.xex download, and nothing in D1:.
      const result = JSON.parse(await evaluate(`(async function () {
        var app = ${v.app};
        var disk = await Promise.resolve(app.getMountedDiskForDeviceSlot(0));
        var standby = performance.getEntriesByType("resource").filter(function (e) { return /standby\\.xex/i.test(e.name); }).length;
        return JSON.stringify({ disk: disk ? (disk.name || true) : null, standby: standby });
      })()`));
      assert.strictEqual(result.standby, 0, v.label + ": standby.xex was downloaded");
      assert.strictEqual(result.disk, null, v.label + ": D1: has a disk at start: " + JSON.stringify(result.disk));
    }
    console.log("deck_startup_media.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
