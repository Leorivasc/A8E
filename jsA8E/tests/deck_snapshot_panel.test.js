"use strict";

// The SNAPSHOTS panel of the Neon Deck page (index.html) at its minimum size: the buttons
// and every text line must be inside the panel, with no overlap and no cut text. Before
// the fix the four buttons took four rows and the quick-slot line was below the panel.
// In a short window the panel itself must stay inside the canvas.
//
// Uses the harness of tests/deck_cdp.js (headless Chrome; SKIP without it).
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

async function main() {
  const deck = await openDeck("deck_snapshot_panel.test.js");
  if (!deck) return;
  try {
    // The deck reads the quick slot from the browser once it has started: wait for that
    // read, or it would replace the slot set below.
    await deck.waitFor("A8EDeckMachine.state.booted || A8EDeckMachine.state.bootError", "the deck started");
    await new Promise(function (r) { setTimeout(r, 1000); });
    // Arrange: a saved quick slot (only its description is drawn) and the panel at its
    // minimum size, the size it gets in a short window.
    await deck.evaluate(`(function () {
      A8EDeckMachine.state.quickSnapshot = { savedAt: Date.now(), byteLength: 123456 };
      var p = DeckAppMainLoop.layoutManager.getPanel('snapshots');
      DeckAppMainLoop.setPanelVisibility('snapshots', true);
      p.w = p.minSize.w; p.h = p.minSize.h;
      DeckAppMainLoop.syncPanelBoundComponents();
      return true;
    })()`);
    await new Promise(function (r) { setTimeout(r, 300); });

    // Act: read the layout of the panel.
    const box = await deck.evaluate(`(function () {
      var s = DeckAppMainLoop.panelWidgets.find(function (e) { return e.key === 'snapshots'; }).widget, p = s.panel;
      textSize(10);
      var lines = s.textLines();
      return { panel: { x: p.x, y: p.y, w: p.w, h: p.h }, bodyW: s.w, textY: s.textY, lineH: s.LINE_H, lines: lines,
        widths: lines.map(function (l) { return textWidth(l); }),
        buttons: s.tools.map(function (b) { return { label: b.label, x: b.x, y: b.y, w: b.w, h: b.h }; }) };
    })()`);

    // Assert
    assert.strictEqual(box.lines.length, 3, "the slot, its date and its size: " + JSON.stringify(box.lines));
    assert.strictEqual(box.lines[0], "Quick slot:");
    assert.strictEqual(box.lines[2], "120.6 KB");
    const bottom = box.panel.y + box.panel.h - 4;
    for (const b of box.buttons) {
      assert.ok(b.x >= box.panel.x && b.x + b.w <= box.panel.x + box.panel.w, b.label + " inside the panel width");
      assert.ok(b.y + b.h <= box.textY, b.label + " above the text");
    }
    assert.ok(box.textY + box.lines.length * box.lineH <= bottom, "the text ends at " + (box.textY + box.lines.length * box.lineH) + ", the panel at " + bottom);
    box.widths.forEach(function (w, i) { assert.ok(w <= box.bodyW, "line not cut: " + box.lines[i] + " (" + Math.round(w) + " > " + box.bodyW + ")"); });

    // In a short window (1100 x 700) the canvas has its minimum size and the page scrolls:
    // each preset must still put SNAPSHOTS inside the canvas.
    await deck.page("Emulation.setDeviceMetricsOverride", { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false });
    await deck.waitFor("window.innerHeight === 700 && height === A8EDeckLayout.MIN_CANVAS.h", "the minimum canvas");
    for (const preset of ["development", "emulation", "work"]) {
      await deck.evaluate("DeckAppMainLoop.panelWidgets.find(function (e) { return e.key === 'panels'; }).widget.presetSelect.setValue('" + preset + "'); true");
      const rect = await deck.evaluate("(function () { var p = DeckAppMainLoop.layoutManager.getPanel('snapshots'); return { x: p.x, y: p.y, w: p.w, h: p.h, cw: width, ch: height }; })()");
      assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= rect.cw && rect.y + rect.h <= rect.ch,
        preset + ": snapshots " + [rect.x, rect.y, rect.w, rect.h].join("/") + " is inside " + rect.cw + " x " + rect.ch);
      assert.ok(rect.h >= 160 && rect.w >= 120, preset + ": snapshots keeps its minimum size");
    }
    console.log("deck_snapshot_panel.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
