/* global __dirname, console, process, require, setTimeout, clearTimeout */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadApi() {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "js", "core", "disk_library.js"),
    "utf8",
  );
  const context = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    Uint8Array: Uint8Array,
    ArrayBuffer: ArrayBuffer,
    Date: Date,
    Math: Math,
    Object: Object,
    String: String,
    Number: Number,
    Boolean: Boolean,
    TextEncoder: TextEncoder,
    TextDecoder: TextDecoder,
    Map: Map,
    Set: Set,
    Error: Error,
  };
  context.window = context;
  context.self = context;
  vm.createContext(context);
  ["library_archive.js", "library_package.js", "atr_inspector.js", "disk_library.js"].forEach(function (file) {
    const fileSource = file === "disk_library.js"
      ? source
      : fs.readFileSync(path.join(__dirname, "..", "js", "core", file), "utf8");
    vm.runInContext(fileSource, context, { filename: file });
  });
  return context.window.A8EDiskLibrary.createApi();
}

async function main() {
  const mounted = new Map();
  const unmounted = [];
  let nextImageIndex = 0;
  const api = loadApi();
  const library = api.create({
    mountDisk: function (bytes, name, slot) {
      const imageIndex = nextImageIndex++;
      mounted.set(slot, { imageIndex: imageIndex, bytes: new Uint8Array(bytes), name: name });
      return { imageIndex: imageIndex, deviceSlot: slot };
    },
    unmountDisk: function (slot) {
      unmounted.push(slot);
      mounted.delete(slot);
    },
    getDiskImageBytes: function (imageIndex) {
      for (const item of mounted.values()) {
        if (item.imageIndex === imageIndex) return item.bytes;
      }
      return null;
    },
  });

  await library.init();
  assert.equal(library.isReady(), true);
  const storage = await library.getStorageEstimate();
  assert.equal(storage.supported, false);
  assert.equal(library.isRestored(), false);
  await library.restoreMounts();
  assert.equal(library.isRestored(), true);
  const atr = await library.addFile("GAME.ATR", new Uint8Array([1, 2, 3]));
  assert.equal(atr.name, "GAME.ATR");
  assert.equal(library.listFiles()[0].mountedSlot, -1);
  const invalidReport = await library.verifyFile(atr.id);
  assert.equal(invalidReport.valid, false);

  await library.mountFile(atr.id, 0);
  assert.equal(library.listFiles()[0].mountedSlot, 0);
  const firstMount = mounted.get(0);
  firstMount.bytes[1] = 9;
  library.onDiskMediaChanged(firstMount.imageIndex);

  const downloaded = await library.downloadFile(atr.id);
  assert.equal(downloaded.name, "GAME.ATR");
  assert.deepEqual(Array.from(new Uint8Array(downloaded.buffer)), [1, 9, 3]);
  assert.equal(library.listFiles()[0].dirty, false);
  const changedHistory = await library.exportPackage({ fileName: "history.a8e" });
  const changedManifest = await library.inspectPackage(changedHistory.buffer);
  assert.ok(changedManifest.manifest.library[0].revisions.length >= 2);
  const revisions = library.listRevisions(atr.id);
  assert.ok(revisions.length >= 2);
  await library.selectRevision(atr.id, revisions[0].id);
  const restoredRevision = await library.downloadFile(atr.id);
  assert.deepEqual(Array.from(new Uint8Array(restoredRevision.buffer)), [1, 2, 3]);

  const second = await library.addFile("SECOND.ATR", new Uint8Array([4]));
  await library.mountFile(second.id, 0);
  const files = library.listFiles();
  assert.equal(files.find(function (file) { return file.id === atr.id; }).mountedSlot, -1);
  assert.equal(files.find(function (file) { return file.id === second.id; }).mountedSlot, 0);
  assert.deepEqual(unmounted, [0]);

  const exported = await library.exportPackage({
    libraryVersion: 3,
    createdAt: "2026-10-08T15:00:00Z",
  });
  assert.ok(exported.buffer && exported.buffer.byteLength > 0);
  const inspected = await library.inspectPackage(exported.buffer);
  assert.equal(inspected.manifest.schemaVersion, 1);
  assert.equal(inspected.manifest.libraryVersion, 3);
  assert.equal(inspected.manifest.library.length, 2);
  assert.equal(inspected.manifest.workspace.devices.D1, second.id);
  const workspaceExport = await library.exportWorkspacePackage();
  const workspacePackage = await library.inspectPackage(workspaceExport.buffer);
  assert.equal(workspacePackage.manifest.scope, "workspace");
  assert.equal(workspacePackage.manifest.library.length, 1);
  assert.equal(workspacePackage.manifest.library[0].id, second.id);
  assert.equal(workspacePackage.manifest.workspace.devices.D1, second.id);

  await library.deleteFile(second.id);
  assert.equal(library.listFiles().length, 1);
  assert.equal(library.listTrash().length, 1);
  assert.equal(library.listTrash()[0].id, second.id);
  await library.restoreTrash(second.id);
  assert.equal(library.listFiles().length, 2);
  await library.deleteFile(second.id);
  await library.purgeTrash(second.id);
  assert.equal(library.listTrash().length, 0);
  const imported = await library.importPackage(exported.buffer);
  assert.equal(imported.summary.added, 1);
  assert.equal(imported.summary.duplicates, 1);
  assert.equal(imported.restoredMounts.length, 1);
  assert.equal(library.listFiles().length, 2);
  await assert.rejects(library.importPackage(new Uint8Array([1, 2, 3])), /Invalid A8E ZIP archive/);
  assert.equal(library.listFiles().length, 2);
  const folder = await library.createFolder("Projects");
  const folderFile = await library.addFile("FOLDER.ATR", new Uint8Array([5]), folder.id);
  const rootSameName = await library.addFile("FOLDER.ATR", new Uint8Array([6]), "root");
  assert.equal(rootSameName.name, "FOLDER.ATR");
  const blank = await library.createBlankAtr("EMPTY.ATR", folder.id);
  assert.equal(blank.format, "atr");
  assert.equal(blank.size, 16 + 720 * 128);
  const blankDownload = await library.downloadFile(blank.id);
  const blankBytes = new Uint8Array(blankDownload.buffer);
  assert.equal(blankBytes[0], 0x96);
  assert.equal(blankBytes[1], 0x02);
  assert.equal(blankBytes[4], 0x80);
  const blankReport = await library.verifyFile(blank.id);
  assert.equal(blankReport.valid, true);
  assert.equal(blankReport.filesystemKnown, false);
  assert.equal(library.listFiles(folder.id).length, 2);
  assert.ok(library.listFiles(folder.id).some(function (file) { return file.id === folderFile.id; }));
  assert.ok(library.listFiles(folder.id).some(function (file) { return file.id === blank.id; }));
  await library.deleteFile(rootSameName.id);
  await library.moveFile(folderFile.id, "root");
  assert.equal(library.listFiles(folder.id).length, 1);
  await library.deleteFile(blank.id);
  assert.equal(library.listFiles(folder.id).length, 0);
  const purgedOld = await library.purgeTrashBefore(Date.now() + 1);
  assert.equal(purgedOld, 2);
  assert.equal(library.listTrash().length, 0);
  await library.deleteFolder(folder.id);
  // renameFile: the extension stays, a name without it gets the old one, a name another
  // disk of the folder has (any case) is refused, metaModified moves (remote sync), and a
  // mounted disk stays in its drive.
  const renameA = await library.addFile("RENAME-A.ATR", new Uint8Array([7]));
  const renameB = await library.addFile("RENAME-B.ATR", new Uint8Array([8]));
  await library.mountFile(renameA.id, 0);
  const unmountedBefore = unmounted.length;
  const renamed = await library.renameFile(renameA.id, "  Renamed.ATR  ");
  assert.equal(renamed.name, "Renamed.ATR");
  assert.equal(renamed.mountedSlot, 0, "the disk stays mounted");
  assert.equal(unmounted.length, unmountedBefore, "no unmount");
  assert.equal((await library.renameFile(renameA.id, "No extension")).name, "No extension.ATR");
  await assert.rejects(library.renameFile(renameA.id, "rename-b.atr"), /already exists/);
  await assert.rejects(library.renameFile(renameA.id, "   "), /Invalid disk name/);
  await assert.rejects(library.renameFile("no-such-id", "X.ATR"), /not found/);
  await assert.rejects(library.renameFile(renameA.id, "OTHER.XEX"), /must keep the \.atr extension/);
  assert.equal(library.listFiles().find(function (f) { return f.id === renameA.id; }).name, "No extension.ATR");
  const renameExport = await library.inspectPackage((await library.exportPackage({})).buffer);
  const renameRecord = renameExport.manifest.library.find(function (e) { return e.id === renameA.id; });
  assert.equal(renameRecord.name, "No extension.ATR");
  assert.ok(Date.parse(renameRecord.metaModifiedAt) > 0, "metaModifiedAt for remote sync");
  await library.unmountFile(renameA.id);
  await library.deleteFile(renameA.id);
  await library.deleteFile(renameB.id);
  console.log("disk_library.test.js passed");
}

main().catch(function (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
