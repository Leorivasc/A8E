"use strict";

// The ASSEMBLER panel of the deck (index.html) in a real headless Chrome. Its editor is a
// Neon Deck DeckCodeEditor:
// - an error highlights its line, the cursor goes there, the status shows it;
// - 6502 colors come from A8EAssemblerCore.tokenizeLine;
// - LIST shows the address and the bytes of each line after ASSEMBLE;
// - a click in the gutter sets a breakpoint at the address of the line (and removes it);
//   the next ASSEMBLE moves it with its line text, also when lines are added above;
// - while the machine is paused, the line of the PC is highlighted;
// - hover text gives the value of a symbol or a number; Ctrl+click goes to a label;
// - Ctrl+F goes to the FIND field; Enter there finds the text; Tab goes to column 9.
// Before the change the panel was a plain DeckTextArea with none of these.
//
// Same harness as deck_page_scroll.test.js: without Chrome it prints SKIP;
// A8E_REQUIRE_CDP=1 makes that a failure.
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

const PANEL = "DeckAppMainLoop.panelWidgets.find(function (e) { return e.key === 'assembler'; }).widget";
const EDITOR = PANEL + ".editor";

const SOURCE_WITH_ERROR = [
  "        *= $2000",
  "START   LDA #1",
  "        JMP NOWHERE",
  "        RUN START",
].join("\n");

async function main() {
  const deck = await openDeck("deck_assembler_editor.test.js");
  if (!deck) return;
  const evaluate = deck.evaluate;
  const waitFor = deck.waitFor;
  const frames = function (count) {
    return evaluate("new Promise(function (r) { var f = frameCount + " + (count || 3) + "; (function w() { frameCount >= f ? r(true) : requestAnimationFrame(w); })(); })");
  };
  // A point of the canvas in page coordinates.
  const pagePoint = function (canvasExpr) {
    return evaluate("(function () { var p = " + canvasExpr + "; var c = document.querySelector('#cnv canvas.p5Canvas').getBoundingClientRect(); return { x: c.left + p.x, y: c.top + p.y }; })()");
  };
  const key = async function (keyValue, code, keyCode, modifiers, textValue) {
    await deck.page("Input.dispatchKeyEvent", { type: "keyDown", key: keyValue, code: code, windowsVirtualKeyCode: keyCode, modifiers: modifiers || 0, text: textValue || "" });
    await deck.page("Input.dispatchKeyEvent", { type: "keyUp", key: keyValue, code: code, windowsVirtualKeyCode: keyCode, modifiers: modifiers || 0 });
    await frames(2);
  };
  // The middle of a row of the gutter, or of the text lane, in canvas coordinates.
  const rowPoint = function (line, lane) {
    return "(function () { var e = " + EDITOR + "; return { x: " + (lane ? "e.getTextLane().x + 4" : "e.x + 6") +
      ", y: e.y + e.padding + (" + line + " - 1 - e.scrollLine) * e.lineHeight + e.lineHeight / 2 }; })()";
  };

  try {
    await deck.page("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor("window.A8EDeckMachine && A8EDeckMachine.state.app && DeckAppMainLoop.ready && window.A8EAssemblerCore && " + PANEL, "the deck");
    await evaluate(`(function () {
      var d = DeckAppMainLoop;
      d.setPanelVisibility('assembler', true);
      var last = function (list) { return list.filter(function (i) { return i.key !== 'assembler'; }).concat(list.filter(function (i) { return i.key === 'assembler'; })); };
      d.layoutManager.panelLayout = last(d.layoutManager.panelLayout);
      d.panelWidgets = last(d.panelWidgets);
      ${EDITOR}.setValue(${JSON.stringify(SOURCE_WITH_ERROR)}, { emitChange: false });
      return true;
    })()`);
    await frames(3);

    // 1. An error: line 3 is highlighted, the cursor is on it, the status shows it.
    const failed = await evaluate(`(function () {
      var p = ${PANEL}; p.build(false);
      var e = p.editor;
      return { status: p.status, highlight: e.getLineHighlights().get(3) || null, line: e.getCursorPosition().line, errors: p.errors.length };
    })()`);
    assert.strictEqual(failed.highlight, "pink", "error line highlight: " + JSON.stringify(failed));
    assert.strictEqual(failed.line, 3);
    assert.ok(/^ERROR .*NOWHERE/.test(failed.status), failed.status);

    // 2. Colors: the runs of the shared tokenizer.
    const runs = await evaluate(`JSON.stringify(${EDITOR}.getLineRuns("START   LDA #1 ; c").filter(function (r) { return r.color !== "text"; }))`);
    assert.strictEqual(runs, JSON.stringify([{ start: 8, end: 11, color: "line" }, { start: 13, end: 14, color: "amber" }, { start: 15, end: 18, color: "muted" }]));

    // 3. Fixed source: ASSEMBLE is OK, the error highlight goes away, LIST (a real click)
    //    shows "address bytes" for each line with code.
    const ok = await evaluate(`(function () {
      var p = ${PANEL}; var e = p.editor;
      e.setValue(e.getValue().replace("NOWHERE", "START"), { emitChange: false });
      p.build(false);
      return { status: p.status, errors: p.errors.length };
    })()`);
    assert.ok(/^OK \d+ bytes$/.test(ok.status), ok.status);
    assert.strictEqual(ok.errors, 0);
    await frames(2);
    assert.strictEqual(await evaluate(EDITOR + ".getLineHighlights().size"), 0);
    await deck.click(await pagePoint(`(function () { var b = ${PANEL}.tools.find(function (t) { return t.label === 'LIST'; }); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; })()`));
    await frames(2);
    const listing = await evaluate(`[${EDITOR}.gutterTextWidth, ${PANEL}.listingText(1), ${PANEL}.listingText(2), ${PANEL}.listingText(3)]`);
    assert.deepStrictEqual(listing, [13, "", "2000 A9 01", "2002 4C 00 20"]);

    // 4. A real click in the gutter of line 3 sets a breakpoint at $2002; a second click removes it.
    await deck.click(await pagePoint(rowPoint(3, false)));
    await frames(3);
    const set = await evaluate(`[A8EDeckMachine.state.breakpoints.slice(), ${EDITOR}.getLineMarkers().get(3) || null]`);
    assert.deepStrictEqual(set, [[0x2002], "pink"]);
    await deck.click(await pagePoint(rowPoint(3, false)));
    await frames(3);
    assert.deepStrictEqual(await evaluate("A8EDeckMachine.state.breakpoints.slice()"), []);
    await deck.click(await pagePoint(rowPoint(3, false)));
    await frames(2);

    // 5. Two lines added above, then ASSEMBLE: the breakpoint follows "JMP START" to line 5
    //    and its new address $2004. Before ASSEMBLE, the gutter has no marker (old assembly).
    const moved = await evaluate(`(function () {
      var p = ${PANEL}; var e = p.editor;
      e.setSelectionRange(e.getIndexFromPosition(2, 1), e.getIndexFromPosition(2, 1));
      e.insertText("        NOP\\n        NOP\\n");
      p.updateEditorMarks();
      var staleMarkers = e.getLineMarkers().size;
      p.build(false);
      p.updateEditorMarks();
      return { stale: staleMarkers, breakpoints: A8EDeckMachine.state.breakpoints.slice(), marker: e.getLineMarkers().get(5) || null, text: e.getLineText(5) };
    })()`);
    assert.deepStrictEqual(moved, { stale: 0, breakpoints: [0x2004], marker: "pink", text: "        JMP START" });

    // 6. The machine is paused (no ROM here) and its PC is $2004: line 5 is highlighted.
    const debugLine = await evaluate(`(function () {
      var p = ${PANEL};
      A8EDeckMachine.state.debugState = { pc: 0x2004, a: 0, x: 0, y: 0, sp: 0xff, p: 0 };
      var paused = !A8EDeckMachine.state.app.isRunning();
      p.updateEditorMarks();
      var result = { paused: paused, highlight: p.editor.getLineHighlights().get(5) || null, line: p.editor.getCursorPosition().line };
      A8EDeckMachine.state.debugState = null;
      return result;
    })()`);
    assert.deepStrictEqual(debugLine, { paused: true, highlight: "line", line: 5 });

    // 7. Hover text and Ctrl+click (onWordClick) on a label.
    const info = await evaluate(`(function () {
      var p = ${PANEL}; var e = p.editor;
      e.goToLine(1);
      e.onWordClick({ word: { word: "START" } });
      return [p.hoverText("START"), p.hoverText("$D01A"), p.hoverText("%101"), p.hoverText("LDA"), e.getCursorPosition().line];
    })()`);
    assert.deepStrictEqual(info, ["START = $2002 (8194)", "$D01A = 53274 = %1101000000011010", "$5 = 5 = %101", "", 4]);

    // 8. Ctrl+F (real keys) goes to FIND with the selected text; Enter finds the next match.
    await evaluate(`(function () {
      var e = ${EDITOR};
      e.focused = true;
      e.setSelectionRange(e.getIndexFromPosition(5, 9), e.getIndexFromPosition(5, 12));
      return true;
    })()`);
    await key("f", "KeyF", 70, 2);
    const findState = await evaluate(`[${PANEL}.findInput.focused, ${EDITOR}.focused, ${PANEL}.findInput.getValue()]`);
    assert.deepStrictEqual(findState, [true, false, "JMP"]);
    await key("Enter", "Enter", 13, 0, "\r");
    const found = await evaluate(`(function () { var e = ${EDITOR}; var r = e.getSelectionRange(); return [e.getPositionFromIndex(r.start).line, e.getSelectedText()]; })()`);
    assert.deepStrictEqual(found, [5, "JMP"], "Enter in FIND wraps to the only JMP");

    // 9. A real click in the text and Tab on an empty line: spaces to column 9.
    await evaluate(`(function () { var e = ${EDITOR}; e.setValue(e.getValue() + "\\n", { emitChange: false }); return true; })()`);
    const lastLine = await evaluate(EDITOR + ".getLineCount()");
    await deck.click(await pagePoint(rowPoint(lastLine, true)));
    await frames(2);
    await key("Tab", "Tab", 9);
    const tabbed = await evaluate(`[${EDITOR}.focused, JSON.stringify(${EDITOR}.getLineText(${lastLine}))]`);
    assert.deepStrictEqual(tabbed, [true, JSON.stringify("        ")]);

    console.log("deck_assembler_editor.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
