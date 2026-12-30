"use strict";

// The panel headers of the Neon Deck page (index.html) are drawn as a solid tab in the
// frame color, from the top-left corner, as wide as the label, with a diagonal right edge.
// They are not a full-width translucent strip ("band"). deck_conf.js chooses the style
// with DeckAppConfig.panelHeaderStyle.
//
// Uses the harness of tests/deck_cdp.js (headless Chrome; SKIP without it).
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

function near(a, b) {
  return a.every(function (v, i) { return Math.abs(v - b[i]) <= 40; });
}

async function main() {
  const deck = await openDeck("deck_panel_header.test.js");
  if (!deck) return;
  try {
    // Arrange: only DECK TOOLS stays visible, so that no other panel covers its header.
    const result = await deck.evaluate(`(function () {
      var m = DeckAppMainLoop;
      var panels = m.layoutManager.getDrawablePanels();
      var styles = panels.map(function (p) { return p.resolveHeaderStyle ? p.resolveHeaderStyle(m.config.panelHeaderStyle) : 'none'; });
      panels.forEach(function (p) { if (p.key !== 'tools') m.setPanelVisibility(p.key, false); });
      return { pageStyle: m.config.panelHeaderStyle || '', styles: Array.from(new Set(styles)) };
    })()`);
    await new Promise(function (r) { setTimeout(r, 300); });

    // Act: read canvas pixels in the tab, right of the tab above the body, and in the body.
    const px = await deck.evaluate(`(function () {
      var p = DeckAppMainLoop.layoutManager.getPanel('tools');
      var c = document.querySelector('#cnv canvas.p5Canvas');
      var d = c.width / c.getBoundingClientRect().width;
      var ctx = c.getContext('2d');
      function at(x, y) { return Array.from(ctx.getImageData(Math.round(x * d), Math.round(y * d), 1, 1).data.slice(0, 3)); }
      var f = UI.panelFrame || UI[p.accent] || UI.line;
      return { frame: [f[0], f[1], f[2]], tab: at(p.x + 4, p.y + 16), band: at(p.x + p.w - 8, p.y + 6),
        body: at(p.x + p.w - 8, p.y + 40) };
    })()`);

    // Assert
    assert.strictEqual(result.pageStyle, "tab");
    assert.deepStrictEqual(result.styles, ["tab"]);
    assert.ok(near(px.tab, px.frame), "the tab is solid in the frame color: " + px.tab + " vs " + px.frame);
    assert.ok(!near(px.band, px.frame), "right of the tab, above the body, there is no header: " + px.band);
    assert.ok(!near(px.body, px.frame), "the body is not in the frame color: " + px.body);
    console.log("deck_panel_header.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
