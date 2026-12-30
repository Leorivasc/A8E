"use strict";

// The video standard (NTSC or PAL) chosen on the Neon Deck page (index.html) must reach the
// emulated machine, with the emulator in the worker and on the main thread (the main
// thread is the default in Firefox and in the desktop app). Bug: on the main thread the
// machine always started in NTSC. hw.js fixes the standard when atari.js loads and reads
// it from window.A8E_BOOT_OPTIONS (or the URL); classic.html sets that object from the
// stored preference before the core scripts, the deck page did not.
//
// The machine's standard is read from GTIA's PAL register ($D014: 0x01 PAL, 0x0F NTSC).
// Uses the harness of tests/deck_cdp.js (headless Chrome; SKIP without it).
const assert = require("assert");
const { openDeck } = require("./deck_cdp.js");

async function main() {
  const deck = await openDeck("deck_video_standard.test.js");
  if (!deck) return;
  try {
    await deck.waitFor("A8EDeckMachine.state.booted || A8EDeckMachine.state.bootError", "the deck started");
    const cases = [
      { standard: "pal", query: "?a8e_no_worker=1", worker: false, d014: 0x01 },
      { standard: "ntsc", query: "?a8e_no_worker=1", worker: false, d014: 0x0f },
      { standard: "pal", query: "", worker: true, d014: 0x01 },
      { standard: "ntsc", query: "", worker: true, d014: 0x0f },
    ];
    for (const c of cases) {
      const label = c.standard + (c.worker ? " in the worker" : " on the main thread");
      // Arrange: the stored preference, as the deck's MACHINE panel writes it, then a reload.
      await deck.evaluate("localStorage.setItem('a8e_video_standard', '" + c.standard + "'); " +
        "location.href = location.pathname + '" + c.query + "'; true");
      await new Promise(function (r) { setTimeout(r, 1000); });
      await deck.waitFor("window.A8EDeckMachine && A8EDeckMachine.state.app && (A8EDeckMachine.state.booted || A8EDeckMachine.state.bootError)", label + ": the deck started");

      // Act: read what the deck shows and what the machine is.
      const got = await deck.evaluate(`(async function () {
        var s = A8EDeckMachine.state;
        return { worker: !!s.useWorker, deck: s.videoStandard, machine: s.app.getVideoStandard(),
          d014: await Promise.resolve(s.app.readMemory(0xD014)) };
      })()`);

      // Assert
      assert.strictEqual(got.worker, c.worker, label + ": worker");
      assert.strictEqual(got.deck, c.standard, label + ": the deck's choice");
      assert.strictEqual(got.machine, c.standard, label + ": the machine's standard");
      assert.strictEqual(got.d014, c.d014, label + ": GTIA PAL register $D014");
    }
    console.log("deck_video_standard.test.js passed");
  } finally {
    deck.close();
  }
}

main().catch(function (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
