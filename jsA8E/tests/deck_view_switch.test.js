"use strict";

// The Neon Deck page is the main view: the folder URL (index.html) opens the deck, the
// CLASSIC button of the MACHINE panel opens the classic view (classic.html) after a
// confirmation, and the classic view links back to the deck.
//
// The test starts its own static server and its own Chrome (CHROME=/path, or
// google-chrome / chromium on the PATH). It uses only Node's standard library
// (Node 22 or newer, for the built-in WebSocket). Without Chrome it prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure.
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

async function main() {
  const deck = await openDeck("deck_view_switch.test.js");
  if (!deck) return;
  const evaluate = deck.evaluate;
  const waitFor = deck.waitFor;
  try {
    // Arrange: openDeck opened the folder URL, so the deck is the main view.
    assert.strictEqual(await evaluate("location.pathname"), "/");
    assert.strictEqual(await evaluate("document.title"), "jsA8E");

    // Act: the CLASSIC button, then OK in the confirmation.
    const point = await evaluate("(function(){var p=DeckAppMainLoop.panelWidgets.find(function(e){return e.key==='machine';}).widget;" +
      "var b=p.toggles.find(function(t){return t.label==='CLASSIC';});" +
      "var c=document.querySelector('#cnv canvas.p5Canvas').getBoundingClientRect();" +
      "return {x:c.left+b.x+b.w/2,y:c.top+b.y+b.h/2};})()");
    await deck.click(point);
    await waitFor("DeckAppMainLoop.popupManager.isOpen()", "the confirmation");
    await evaluate("DeckAppMainLoop.popupManager.close(true); true");

    // Assert: the classic view is open, and it links back to the deck.
    await waitFor("location.pathname === '/classic.html' && document.readyState === 'complete' && !!document.getElementById('linkDeckView')", "the classic view");
    assert.strictEqual(await evaluate("document.title"), "jsA8E (classic view)");
    assert.strictEqual(await evaluate("document.getElementById('linkDeckView').getAttribute('href')"), "index.html");

    await evaluate("document.getElementById('linkDeckView').click(); true");
    await waitFor("location.pathname === '/index.html' && window.DeckAppMainLoop && DeckAppMainLoop.panelWidgets.length > 0", "the deck again");
    console.log("deck_view_switch.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
