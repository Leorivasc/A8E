"use strict";

// On the Neon Deck page (index.html) a popup opens in the part of the page that the window
// shows, and opening it does not scroll the page. Before the fix (neon-deck-starter
// commit fb83a44) the box was in the middle of the full canvas, so in a window smaller
// than the canvas, scrolled to the bottom right, it was out of view and only the dark
// cover showed.
//
// Uses the harness of tests/deck_cdp.js (headless Chrome; SKIP without it).
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

async function main() {
  const deck = await openDeck("deck_popup_view.test.js");
  if (!deck) return;
  const evaluate = deck.evaluate;
  try {
    // Arrange: a window smaller than the minimum canvas, scrolled to the bottom right.
    // The scroll bars come after the resize; scroll again when the page is settled.
    await deck.page("Emulation.setDeviceMetricsOverride", { width: 600, height: 400, deviceScaleFactor: 1, mobile: false });
    await deck.waitFor("window.innerHeight === 400 && height === A8EDeckLayout.MIN_CANVAS.h", "the minimum canvas");
    await evaluate("window.scrollTo(1e6, 1e6); true");
    await sleep(500);
    await evaluate("window.scrollTo(1e6, 1e6); true");
    await sleep(200);
    const before = await evaluate("[Math.round(scrollX), Math.round(scrollY)]");
    assert.ok(before[0] > 0 && before[1] > 0, "the page is scrolled: " + before);

    // Act: open an alert.
    await evaluate("window.NeonDeck.alert({ title: 'TEST', message: 'Hello' }); true");
    await sleep(300);
    const r = await evaluate(`(function () {
      var c = document.querySelector('#cnv canvas.p5Canvas').getBoundingClientRect();
      var k = c.width / width, b = DeckAppMainLoop.popupManager.getPopupBounds();
      return { open: DeckAppMainLoop.popupManager.isOpen(), scroll: [Math.round(scrollX), Math.round(scrollY)],
        left: c.left + b.x * k, top: c.top + b.y * k, right: c.left + (b.x + b.w) * k, bottom: c.top + (b.y + b.h) * k,
        w: innerWidth, h: innerHeight };
    })()`);
    await evaluate("DeckAppMainLoop.popupManager.close(true); true");

    // Assert: the box is inside the window and the scroll position is the same.
    assert.strictEqual(r.open, true);
    assert.deepStrictEqual(r.scroll, before, "the page did not scroll");
    assert.ok(r.left >= 0 && r.top >= 0 && r.right <= r.w && r.bottom <= r.h, "the popup is in view: " + JSON.stringify(r));
    console.log("deck_popup_view.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
