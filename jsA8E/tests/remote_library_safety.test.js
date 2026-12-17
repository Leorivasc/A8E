/* global console, process, require, setTimeout, Buffer */

// Guards against losing the remote library: no export while the local one is
// loading or unreadable, no publish over it from a blank library, and backups.
const assert = require("node:assert/strict");
const { loadContext, startServer, makeBrowser } = require("./remote_test_support.js");

// Just enough IndexedDB to hold the load back, or to make it fail.
function fakeIndexedDb(records, fail) {
  function request(result) {
    const req = { result: result };
    setTimeout(function () { if (req.onsuccess) req.onsuccess({ target: req }); }, 0);
    return req;
  }
  const db = {
    transaction: function () {
      return {
        objectStore: function (name) {
          return {
            getAll: function () { return request(name === "entries" ? records : []); },
            get: function () { return request(undefined); },
            put: function () {},
          };
        },
      };
    },
  };
  return {
    open: function () {
      const req = { result: db, error: new Error("fake open failure") };
      setTimeout(function () {
        if (fail) req.onerror();
        else req.onsuccess({ target: req });
      }, 20);
      return req;
    },
  };
}

async function main() {
  const context = loadContext();
  const create = function () { return context.window.A8EDiskLibrary.createApi().create({}); };

  // A manifest requested while the library is loading waits for it.
  context.indexedDB = fakeIndexedDb([{ id: "stored", name: "ONE.ATR", bytes: new Uint8Array(16) }]);
  context.console = { error: function () {}, log: console.log };
  const slow = create();
  slow.init();
  assert.equal((await slow.getManifest()).library.length, 1);

  // A library that could not be read is not an empty library.
  context.indexedDB = fakeIndexedDb([], true);
  const broken = create();
  await broken.init();
  await assert.rejects(broken.getManifest(), /could not be loaded/);
  await assert.rejects(broken.exportWorkspacePackage({}), /could not be loaded/);
  delete context.indexedDB;

  const remote = await startServer();
  try {
    const client = context.window.A8ERemoteWorkspace.createClient(
      { url: remote.url, user: "leo", password: "secret" });
    await client.connect();
    let saved = {};
    const makeSync = function (library, state) {
      return context.window.A8ERemoteLibrary.createSync(
        { client: client, library: library, state: state, save: function (s) { saved = s; } });
    };
    const read = function (name) { return JSON.parse(remote.files.get(name).body.toString()); };
    const daily = function () {
      return Array.from(remote.files.keys()).filter(function (name) {
        return /^library\.\d{4}-\d\d-\d\d\.bak\.json$/.test(name);
      });
    };

    const a = await makeBrowser(context);
    const syncA = makeSync(a);
    await syncA.prepare();
    await a.addFile("ONE.ATR", new Uint8Array(16).fill(1));
    await syncA.sync();
    assert.equal(remote.files.has("library.bak.json"), false, "nothing to back up on the first publish");

    // Each publish keeps the replaced manifest; the daily copy is not overwritten.
    await a.addFile("TWO.ATR", new Uint8Array(16).fill(2));
    await syncA.sync();
    assert.equal(read("library.bak.json").library.length, 1);
    await a.addFile("THREE.ATR", new Uint8Array(16).fill(3));
    await syncA.sync();
    assert.equal(read("library.bak.json").library.length, 2);
    assert.equal(daily().length, 1);
    assert.equal(read(daily()[0]).library.length, 1);

    // The saved connection survives but the local library is gone: the remote
    // is downloaded again, not replaced.
    const wiped = await makeBrowser(context);
    const report = await makeSync(wiped, saved).sync();
    assert.equal(report.downloaded, 3);
    assert.equal(wiped.listAllFiles().length, 3);
    assert.equal(read("library.json").library.length, 3);

    // Deleting everything on purpose still propagates.
    for (const file of wiped.listAllFiles()) await wiped.deleteFile(file.id);
    await makeSync(wiped, saved).sync();
    assert.equal(read("library.json").library.length, 0);
    assert.equal(read("library.bak.json").library.length, 3);

    // A damaged (empty) manifest does not replace the backup, nor allow cleanup.
    const empty = read("library.json");
    delete empty.tombstones;
    remote.files.set("library.json", { body: Buffer.from(JSON.stringify(empty)), etag: "\"damaged\"", modified: Date.now() });
    const b = await makeBrowser(context);
    await b.addFile("FOUR.ATR", new Uint8Array(16).fill(4));
    const removed = await makeSync(await makeBrowser(context), saved).collectGarbage({ minAgeMs: 0 });
    assert.equal(removed.deleted, 0);
    await makeSync(b).sync({ confirmMerge: function () { return true; } });
    assert.equal(read("library.bak.json").library.length, 3);
  } finally {
    remote.server.close();
  }
  await testLostEntries(context);
  console.log("remote_library_safety tests passed");
}

// An entry may only leave the remote index with a deletion record.
async function testLostEntries(context) {
  const remote = await startServer();
  try {
    const client = context.window.A8ERemoteWorkspace.createClient(
      { url: remote.url, user: "leo", password: "secret" });
    await client.connect();
    const makeSync = function (library, state, save) {
      return context.window.A8ERemoteLibrary.createSync(
        { client: client, library: library, state: state, save: save });
    };
    const paths = function (library) {
      return library.listAllFiles().map(function (file) {
        return library.getFolderPath(file.folderId).map(function (folder) { return folder.name; }).join("/") + "/" + file.name;
      }).sort();
    };
    const remoteEntries = function () {
      return JSON.parse(remote.files.get("library.json").body.toString()).library
        .map(function (entry) { return [entry.folderId, entry.name, entry.sha256].join("|"); }).sort();
    };
    const same = new Uint8Array(16).fill(7);

    // The same disk in two folders stays as two entries on every browser.
    let savedA = {};
    const a = await makeBrowser(context);
    const syncA = makeSync(a, {}, function (s) { savedA = s; });
    await syncA.prepare();
    const games = await a.createFolder("Games");
    await a.addFile("DISK.ATR", same);
    const copy = await a.addFile("DISK.ATR", same, games.id);
    await syncA.sync();
    let savedB = {};
    const b = await makeBrowser(context);
    await makeSync(b, {}, function (s) { savedB = s; }).sync();
    assert.deepEqual(paths(b), paths(a));
    await b.addFile("OTHER.ATR", new Uint8Array(16).fill(8));
    await makeSync(b, savedB, function (s) { savedB = s; }).sync();
    assert.equal(remoteEntries().length, 3);

    // Identical twins added independently are still deduplicated.
    const c = await makeBrowser(context);
    await c.addFile("DISK.ATR", same);
    await makeSync(c, {}).sync({ confirmMerge: function () { return true; } });
    assert.equal(c.listAllFiles().length, 3);

    // An entry that vanished locally without a deletion record comes back.
    await makeSync(a, savedA, function (s) { savedA = s; }).sync();
    const before = remoteEntries();
    await a.deleteFile(copy.id);
    await a.purgeTrash(copy.id);
    await a.dropTombstones([copy.id]);
    await makeSync(a, savedA, function (s) { savedA = s; }).sync();
    assert.deepEqual(remoteEntries(), before);
    assert.equal(a.listAllFiles().length, 3);

    // If it cannot be brought back, nothing is published.
    const forgetful = Object.assign({}, a, {
      getManifest: function () {
        return a.getManifest().then(function (manifest) {
          manifest.library = manifest.library.filter(function (entry) { return entry.id !== copy.id; });
          return manifest;
        });
      },
    });
    const puts = remote.stats.puts;
    await assert.rejects(makeSync(forgetful, savedA).sync(), /DISK\.ATR.*without having been deleted/);
    assert.deepEqual(remoteEntries(), before);
    assert.equal(remote.stats.puts, puts);
  } finally {
    remote.server.close();
  }
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
