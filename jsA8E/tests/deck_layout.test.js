/* global __dirname, console, process, require */
// The layout presets of the deck page (js/deck/deck_layout.js): every panel of every
// preset inside the canvas at its minimum size, no overlap between the visible panels,
// and the rule of each column. Node only; no browser.

const assert = require("node:assert/strict");
const path = require("node:path");
const Layout = require(path.join(__dirname, "..", "js", "deck", "deck_layout.js"));

const tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }

// Window sizes from smaller than the smallest canvas to a large screen.
const WINDOW_SIZES = [[300, 200], [1100, 700], [1100, 744], [1280, 720], [1366, 768], [1280, 800], [1200, 900],
  [1440, 900], [1920, 1080], [2560, 1440]];

// The canvas of the deck page for a window: the window less the margins, never smaller than
// MIN_CANVAS (the page then scrolls).
function canvasFor(size) {
  return { w: Math.max(Layout.MIN_CANVAS.w, size[0] - 44), h: Math.max(Layout.MIN_CANVAS.h, size[1] - 44) };
}

function finder(panels) {
  return function (key) { return panels.find(function (p) { return p.key === key; }); };
}

test("presets: EMULATION, WORK and DEVELOPMENT; each shows the screen and the main panels", function () {
  assert.deepEqual(Layout.PRESET_NAMES, ["emulation", "work", "development"]);
  for (const name of Layout.PRESET_NAMES) {
    for (const key of ["screen", "machine", "panels", "media"]) assert.ok(Layout.LAYOUT_PRESETS[name].indexOf(key) >= 0, name + " shows " + key);
  }
  assert.equal(Layout.isPreset("work"), true);
  assert.equal(Layout.isPreset("toString"), false, "not an inherited property");
});

test("presets: an unknown preset gives WORK", function () {
  assert.deepEqual(Layout.defaultPanels("nonsense", 1200, 900), Layout.defaultPanels("work", 1200, 900));
});

test("presets: every panel is inside the canvas at its minimum size or more, in every window size", function () {
  // Also the panels a preset hides: PANELS opens them in these rectangles.
  for (const size of WINDOW_SIZES) {
    const c = canvasFor(size);
    for (const name of Layout.PRESET_NAMES) {
      for (const p of Layout.defaultPanels(name, size[0], size[1])) {
        const where = size.join(" x ") + " " + name + ": " + p.key + " " + [p.x, p.y, p.w, p.h].join("/");
        assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= c.w && p.y + p.h <= c.h, where + " is inside " + c.w + " x " + c.h);
        assert.ok(p.w >= p.minSize.w && p.h >= p.minSize.h, where + " is at least its minimum size");
      }
    }
  }
});

test("presets: the visible panels of a preset do not overlap, in every window size", function () {
  for (const size of WINDOW_SIZES) {
    for (const name of Layout.PRESET_NAMES) {
      const shown = Layout.defaultPanels(name, size[0], size[1]).filter(function (p) { return p.visible; });
      for (let i = 0; i < shown.length; i++) {
        for (let j = i + 1; j < shown.length; j++) {
          const a = shown[i], b = shown[j];
          const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
          assert.equal(overlap, false, size.join(" x ") + " " + name + ": " + a.key + " overlaps " + b.key);
        }
      }
    }
  }
});

test("presets: the side column stacks MACHINE, MEDIA and the panel under them", function () {
  for (const size of WINDOW_SIZES) {
    for (const name of Layout.PRESET_NAMES) {
      const find = finder(Layout.defaultPanels(name, size[0], size[1]));
      const media = find("media");
      assert.equal(media.y, find("machine").y + find("machine").h + 10, "MEDIA is under MACHINE");
      const keys = name === "development" ? ["feed", "telemetry", "remote", "hostfs"] : ["feed", "telemetry", "remote"];
      for (const key of keys) {
        assert.ok(find(key).y >= media.y + media.h + 10, size.join(" x ") + " " + name + ": " + key + " is under MEDIA");
      }
    }
  }
});

test("presets: SNAPSHOTS is under PANELS in the left column", function () {
  for (const size of WINDOW_SIZES) {
    const find = finder(Layout.defaultPanels("work", size[0], size[1]));
    assert.equal(find("snapshots").x, find("panels").x);
    assert.equal(find("snapshots").y, find("panels").y + find("panels").h + 10);
  }
});

test("presets: in EMULATION the screen fits the window; the low row stays inside the canvas", function () {
  // In a wide window the height limits the screen.
  const find = finder(Layout.defaultPanels("emulation", 1920, 1000));
  assert.equal(find("screen").y + find("screen").h, 1000 - 44 - 12, "the screen ends 12 px above the canvas bottom");
  // The keyboard is hidden in EMULATION; PANELS opens it over the bottom of the screen.
  assert.equal(find("keyboard").y + find("keyboard").h, 1000 - 44 - 12);
});

test("presets: a small window gives the layout of the minimum canvas", function () {
  const small = Layout.defaultPanels("work", 300, 200);
  const large = Layout.defaultPanels("work", Layout.MIN_CANVAS.w + 44, Layout.MIN_CANVAS.h + 44);
  for (let i = 0; i < small.length; i++) {
    assert.equal(small[i].x, large[i].x, small[i].key + " x");
    assert.equal(small[i].w, large[i].w, small[i].key + " w");
  }
});

test("presets: the minimum canvas holds the tallest side column and the widest low row", function () {
  // Side column of EMULATION: MACHINE 220, MEDIA 260 at least, TELEMETRY 340, gaps and margins.
  assert.equal(Layout.MIN_CANVAS.h, 28 + 220 + 10 + 260 + 10 + 340 + 12);
  // Low row of WORK: the disk library (360) and HostFS or the printer (320) beside the side column.
  assert.ok(Layout.MIN_CANVAS.w - 518 >= 360 + 10 + 320);
});

async function main() {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
    } catch (error) {
      failed++;
      console.log("FAIL - " + t.name);
      console.log(error && error.stack ? error.stack : error);
    }
  }
  if (failed) {
    console.error(failed + " test(s) failed");
    process.exit(1);
  }
  console.log("deck_layout.test.js passed (" + tests.length + " tests)");
}

main();
