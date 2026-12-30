"use strict";

// The Neon Deck page (index.html) in a real headless Chrome: a window smaller than the
// canvas scrolls to every panel, and a large window has no scroll bars. The canvas is
// never smaller than A8EDeckLayout.MIN_CANVAS (the size that holds every panel at its
// minimum size). Before the fix the page had overflow: hidden, so the panels past the
// window's edges could not be reached.
//
// Same harness as deck_panel_order.test.js: without Chrome it prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure.
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

async function main() {
  const deck = await openDeck("deck_page_scroll.test.js");
  if (!deck) return;
  const evaluate = deck.evaluate;
  const viewport = function (width, height) {
    return deck.page("Emulation.setDeviceMetricsOverride", { width: width, height: height, deviceScaleFactor: 1, mobile: false });
  };
  const sizes = function () {
    return evaluate(`(function () {
      var e = document.scrollingElement;
      return { scrollW: e.scrollWidth, scrollH: e.scrollHeight, clientW: e.clientWidth, clientH: e.clientHeight,
        canvasW: width, canvasH: height };
    })()`);
  };
  try {
    // Arrange: a window smaller than the minimum canvas, the EMULATION preset.
    await viewport(1000, 700);
    await deck.waitFor("window.innerHeight === 700 && height === A8EDeckLayout.MIN_CANVAS.h", "the minimum canvas");
    await evaluate("DeckAppMainLoop.panelWidgets.find(function (e) { return e.key === 'panels'; }).widget.presetSelect.setValue('emulation'); true");

    // Assert: the page scrolls over the whole canvas.
    let s = await sizes();
    assert.ok(s.scrollW >= s.canvasW && s.scrollH >= s.canvasH, "the page can scroll over the whole canvas: " + JSON.stringify(s));

    // Act: scroll to the bottom right. TELEMETRY, the last panel of the side column, is in
    // view, and the screen stays on its panel.
    await evaluate("window.scrollTo(1e6, 1e6); true");
    const view = await evaluate(`(function () {
      var c = document.querySelector('#cnv canvas.p5Canvas').getBoundingClientRect();
      var t = DeckAppMainLoop.layoutManager.getPanel('telemetry');
      // The screen host is placed in canvas coordinates (style left/top).
      var host = document.getElementById('deckScreenHost'), h = host.getBoundingClientRect();
      return { right: c.left + t.x + t.w, bottom: c.top + t.y + t.h, w: innerWidth, h: innerHeight,
        hostDx: h.left - (c.left + parseFloat(host.style.left)), hostDy: h.top - (c.top + parseFloat(host.style.top)) };
    })()`);
    assert.ok(view.right <= view.w && view.bottom <= view.h, "telemetry in view: " + JSON.stringify(view));
    assert.deepStrictEqual([Math.round(view.hostDx), Math.round(view.hostDy)], [0, 0], "the screen follows the page scroll");

    // A large window: no scroll bars.
    await viewport(1600, 1000);
    await deck.waitFor("height > A8EDeckLayout.MIN_CANVAS.h", "a larger canvas");
    s = await sizes();
    assert.ok(s.scrollW <= s.clientW && s.scrollH <= s.clientH, "no scroll bars: " + JSON.stringify(s));
    console.log("deck_page_scroll.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
