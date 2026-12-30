"use strict";

// The Neon Deck page (index.html) in a real headless Chrome: a panel opened from
// its launcher in the PANELS panel must be on top. The presets put some panels
// in the same place (the keyboard, the disk library and the assembler; the data
// feed and telemetry), and Neon Deck draws panels and gives them clicks in list
// order. Before the fix the keyboard opened under the disk library, so its keys
// did not get the clicks.
//
// The test starts its own static server and its own Chrome (CHROME=/path, or
// google-chrome / chromium on the PATH). It uses only Node's standard library
// (Node 22 or newer, for the built-in WebSocket). Without Chrome it prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure.
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

async function main() {
  const deck = await openDeck("deck_panel_order.test.js");
  if (!deck) return;
  const evaluate = deck.evaluate;
  const waitFor = deck.waitFor;
  const click = deck.click;
  try {
    // The client point at the center of a launcher button of the PANELS panel.
    const launcher = function (label) {
      return evaluate("(function(){var p=DeckAppMainLoop.panelWidgets.find(function(e){return e.key==='panels';}).widget;" +
        "var b=p.launchers.find(function(l){return l.label===" + JSON.stringify(label) + ";});" +
        "var c=document.querySelector('#cnv canvas.p5Canvas').getBoundingClientRect();" +
        "return {x:c.left+b.x+b.w/2,y:c.top+b.y+b.h/2};})()");
    };
    // The key of the panel on top at the center of a panel, and the key of the
    // last panel widget (the first one to get clicks).
    const topAt = function (key) {
      return evaluate("(function(){var d=DeckAppMainLoop;var p=d.layoutManager.getPanel(" + JSON.stringify(key) + ");" +
        "return [d.layoutManager.findTopPanel(p.x+p.w/2,p.y+p.h/2).key, d.panelWidgets[d.panelWidgets.length-1].key];})()");
    };

    // Arrange: the WORK preset shows the disk library where the keyboard opens.
    assert.deepStrictEqual(await evaluate("[DeckAppMainLoop.isPanelVisible('library'), DeckAppMainLoop.isPanelVisible('keyboard')]"), [true, false]);

    // Act: the KEYBOARD launcher.
    await click(await launcher("KEYBOARD"));
    await waitFor("DeckAppMainLoop.isPanelVisible('keyboard')", "the keyboard shown");

    // Assert: the keyboard is on top for drawing and for clicks.
    assert.deepStrictEqual(await topAt("keyboard"), ["keyboard", "keyboard"], "the keyboard opens on top of the disk library");

    // The disk library closed and opened again comes back on top.
    await click(await launcher("DISK LIBRARY"));
    await waitFor("!DeckAppMainLoop.isPanelVisible('library')", "the library hidden");
    await click(await launcher("DISK LIBRARY"));
    await waitFor("DeckAppMainLoop.isPanelVisible('library')", "the library shown");
    assert.deepStrictEqual(await topAt("library"), ["library", "library"], "the disk library opens on top of the keyboard");

    console.log("deck_panel_order.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
