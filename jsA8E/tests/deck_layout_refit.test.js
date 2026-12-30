"use strict";

// The Neon Deck page (index.html) in a real headless Chrome: the layout preset follows the
// window. A new window size (fullscreen on or off, a maximized or resized window) fits the
// preset to that size, through Neon Deck's fitPanels; a panel the user drags stops it.
// Before the change only the canvas followed the window: the panels kept the size of the
// window where the preset was chosen.
//
// Same harness as deck_page_scroll.test.js: without Chrome it prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure.
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

async function main() {
  const deck = await openDeck("deck_layout_refit.test.js");
  if (!deck) return;
  const evaluate = deck.evaluate;
  const viewport = async function (width, height) {
    await deck.page("Emulation.setDeviceMetricsOverride", { width: width, height: height, deviceScaleFactor: 1, mobile: false });
    await deck.waitFor("window.innerWidth === " + width + " && window.innerHeight === " + height, width + "x" + height);
  };
  // True when the panel rectangles are the preset's for the window size.
  const isPreset = function (preset, width, height) {
    return "(function () { var want = A8EDeckLayout.defaultPanels('" + preset + "', " + width + ", " + height + ");" +
      " return want.every(function (p) { var q = DeckAppMainLoop.layoutManager.getPanel(p.key);" +
      " return q.x === p.x && q.y === p.y && q.w === p.w && q.h === p.h; }); })()";
  };
  const rect = function (key) {
    return evaluate("(function () { var p = DeckAppMainLoop.layoutManager.getPanel('" + key + "'); return [p.x, p.y, p.w, p.h]; })()");
  };
  const mouse = function (type, x, y, buttons) {
    return deck.page("Input.dispatchMouseEvent", { type: type, x: x, y: y, button: "left", buttons: buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
  };
  try {
    // Arrange: a window, the DEVELOP preset.
    await viewport(1280, 800);
    await evaluate("DeckAppMainLoop.panelWidgets.find(function (e) { return e.key === 'panels'; }).widget.presetSelect.setValue('development'); true");
    await deck.waitFor(isPreset("development", 1280, 800), "DEVELOP for 1280x800");

    // Act: a larger window (as fullscreen), then the window again. Assert: the preset fills each one.
    await viewport(1920, 1080);
    await deck.waitFor(isPreset("development", 1920, 1080), "DEVELOP for 1920x1080");
    await viewport(1280, 800);
    await deck.waitFor(isPreset("development", 1280, 800), "DEVELOP for 1280x800 again");
    assert.strictEqual(await evaluate("localStorage.getItem('a8e_deck_layout_preset')"), "development");

    // Arrange: the user drags MACHINE by its header (layout edit on).
    const from = await evaluate(`(function () {
      NeonDeck.setPanelLayoutEditMode(true);
      var p = DeckAppMainLoop.layoutManager.getPanel('machine'), r = document.querySelector('#cnv canvas.p5Canvas').getBoundingClientRect();
      return { x: r.left + p.x + 60, y: r.top + p.y + 10 };
    })()`);
    await mouse("mouseMoved", from.x, from.y, 0);
    await mouse("mousePressed", from.x, from.y, 1);
    for (let i = 1; i <= 5; i++) {
      await mouse("mouseMoved", from.x - 6 * i, from.y + 4 * i, 1);
      await new Promise(function (r) { setTimeout(r, 40); });
    }
    await mouse("mouseReleased", from.x - 30, from.y + 20, 0);
    await deck.waitFor("NeonDeck.isLayoutFitted() === false", "the user layout");
    const machine = await rect("machine");
    const screen = await rect("screen");

    // Act: a larger window. Assert: the layout made by hand stays.
    await viewport(1600, 1000);
    await new Promise(function (r) { setTimeout(r, 400); });
    assert.deepStrictEqual(await rect("machine"), machine, "the dragged panel stays");
    assert.deepStrictEqual(await rect("screen"), screen, "the other panels stay");

    // Act: the preset again. Assert: it fits this window and follows it again.
    await evaluate("DeckAppMainLoop.panelWidgets.find(function (e) { return e.key === 'panels'; }).widget.presetSelect.setValue('work'); true");
    await deck.waitFor(isPreset("work", 1600, 1000) + " && NeonDeck.isLayoutFitted()", "WORK for 1600x1000");
    console.log("deck_layout_refit.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
